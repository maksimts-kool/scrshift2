#!/usr/bin/env python3
"""System-tray front end for the SCR real-time companion on Linux.

Starts the companion (server.mjs) as a child process and shows a tray icon
for it: a coloured dot for the state (green = in SCR, amber = waiting for the
game, red = problem), a tooltip, and a menu with the companion's version and
status, links to the shift generator, the companion's own log and the Roblox
log folder, an update check, and quit (which stops the companion too).

The icon speaks the StatusNotifierItem + com.canonical.dbusmenu D-Bus
protocols directly through Gio, so it needs nothing beyond python3-gi, which
desktop distros ship: it shows up on KDE Plasma, and on GNOME with the
AppIndicator extension (Ubuntu has it by default), Cinnamon, XFCE, ...

Exit codes: 0 = quit normally, 3 = no tray on this desktop (the launcher then
runs the companion in a terminal instead), 1 = the companion failed.

Usage: tray.py NODE SERVER_MJS
"""
import json
import os
import signal
import subprocess
import sys
import threading
import time
import urllib.request

import gi

gi.require_version("Gio", "2.0")
gi.require_version("GLib", "2.0")
from gi.repository import Gio, GLib  # noqa: E402

try:  # GLib.unix_signal_add moved to GLibUnix in newer PyGObject
    gi.require_version("GLibUnix", "2.0")
    from gi.repository import GLibUnix  # noqa: E402

    def on_signal(sig, cb):
        GLibUnix.signal_add(GLib.PRIORITY_DEFAULT, sig, cb)
except (ValueError, ImportError):

    def on_signal(sig, cb):
        GLib.unix_signal_add(GLib.PRIORITY_DEFAULT, sig, cb)

PORT = int(os.environ.get("RT_PORT", "8788"))
API = f"http://127.0.0.1:{PORT}/api/rt"
SITE = os.environ.get("SCR_SITE", "https://scrshift2.vercel.app")
RELEASES = "https://github.com/maksimts-kool/scrshift2/releases"
WATCHER = "org.kde.StatusNotifierWatcher"
ITEM_PATH = "/StatusNotifierItem"
MENU_PATH = "/MenuBar"

SNI_XML = """
<node>
  <interface name="org.kde.StatusNotifierItem">
    <property name="Category" type="s" access="read"/>
    <property name="Id" type="s" access="read"/>
    <property name="Title" type="s" access="read"/>
    <property name="Status" type="s" access="read"/>
    <property name="WindowId" type="i" access="read"/>
    <property name="IconName" type="s" access="read"/>
    <property name="IconPixmap" type="a(iiay)" access="read"/>
    <property name="AttentionIconName" type="s" access="read"/>
    <property name="ToolTip" type="(sa(iiay)ss)" access="read"/>
    <property name="ItemIsMenu" type="b" access="read"/>
    <property name="Menu" type="o" access="read"/>
    <method name="ContextMenu"><arg name="x" type="i" direction="in"/><arg name="y" type="i" direction="in"/></method>
    <method name="Activate"><arg name="x" type="i" direction="in"/><arg name="y" type="i" direction="in"/></method>
    <method name="SecondaryActivate"><arg name="x" type="i" direction="in"/><arg name="y" type="i" direction="in"/></method>
    <method name="Scroll"><arg name="delta" type="i" direction="in"/><arg name="orientation" type="s" direction="in"/></method>
    <signal name="NewIcon"/>
    <signal name="NewToolTip"/>
    <signal name="NewTitle"/>
    <signal name="NewStatus"><arg name="status" type="s"/></signal>
  </interface>
</node>
"""

MENU_XML = """
<node>
  <interface name="com.canonical.dbusmenu">
    <property name="Version" type="u" access="read"/>
    <property name="TextDirection" type="s" access="read"/>
    <property name="Status" type="s" access="read"/>
    <property name="IconThemePath" type="as" access="read"/>
    <method name="GetLayout">
      <arg type="i" name="parentId" direction="in"/>
      <arg type="i" name="recursionDepth" direction="in"/>
      <arg type="as" name="propertyNames" direction="in"/>
      <arg type="u" name="revision" direction="out"/>
      <arg type="(ia{sv}av)" name="layout" direction="out"/>
    </method>
    <method name="GetGroupProperties">
      <arg type="ai" name="ids" direction="in"/>
      <arg type="as" name="propertyNames" direction="in"/>
      <arg type="a(ia{sv})" name="properties" direction="out"/>
    </method>
    <method name="GetProperty">
      <arg type="i" name="id" direction="in"/>
      <arg type="s" name="name" direction="in"/>
      <arg type="v" name="value" direction="out"/>
    </method>
    <method name="Event">
      <arg type="i" name="id" direction="in"/>
      <arg type="s" name="eventId" direction="in"/>
      <arg type="v" name="data" direction="in"/>
      <arg type="u" name="timestamp" direction="in"/>
    </method>
    <method name="EventGroup">
      <arg type="a(isvu)" name="events" direction="in"/>
      <arg type="ai" name="idErrors" direction="out"/>
    </method>
    <method name="AboutToShow">
      <arg type="i" name="id" direction="in"/>
      <arg type="b" name="needUpdate" direction="out"/>
    </method>
    <method name="AboutToShowGroup">
      <arg type="ai" name="ids" direction="in"/>
      <arg type="ai" name="updatesNeeded" direction="out"/>
      <arg type="ai" name="idErrors" direction="out"/>
    </method>
    <signal name="ItemsPropertiesUpdated">
      <arg type="a(ia{sv})" name="updatedProps"/>
      <arg type="a(ias)" name="removedProps"/>
    </signal>
    <signal name="LayoutUpdated">
      <arg type="u" name="revision"/>
      <arg type="i" name="parent"/>
    </signal>
    <signal name="ItemActivationRequested">
      <arg type="i" name="id"/>
      <arg type="u" name="timestamp"/>
    </signal>
  </interface>
</node>
"""

COLORS = {
    "ready": (0x2E, 0x9E, 0x4F),  # green
    "waiting": (0xE0, 0x9B, 0x1A),  # amber
    "problem": (0xD3, 0x3B, 0x3B),  # red
}


def draw_icon(rgb, size):
    """Coloured disc with a white train front, as ARGB32 (network byte order)."""
    ss = 4  # supersampling for smooth edges
    n = size * ss
    c = (n - 1) / 2
    r = n / 2 - 0.5

    def inside(px, py):
        # body: rounded rectangle
        bx0, bx1, by0, by1 = 0.30 * n, 0.70 * n, 0.20 * n, 0.72 * n
        rad = 0.08 * n
        if bx0 <= px <= bx1 and by0 <= py <= by1:
            cx = min(max(px, bx0 + rad), bx1 - rad)
            cy = min(max(py, by0 + rad), by1 - rad)
            if (px - cx) ** 2 + (py - cy) ** 2 <= rad * rad:
                # windscreen and lamps are cut out of the body
                if 0.36 * n <= px <= 0.64 * n and 0.28 * n <= py <= 0.46 * n:
                    return "hole"
                for lx in (0.39 * n, 0.61 * n):
                    if (px - lx) ** 2 + (py - 0.61 * n) ** 2 <= (0.045 * n) ** 2:
                        return "hole"
                return "white"
        # wheels / skirt
        if 0.36 * n <= px <= 0.64 * n and 0.74 * n <= py <= 0.80 * n:
            return "white"
        return None

    out = bytearray()
    for y in range(size):
        for x in range(size):
            acc_a = acc_r = acc_g = acc_b = 0
            for sy in range(ss):
                for sx in range(ss):
                    px, py = x * ss + sx, y * ss + sy
                    if (px - c) ** 2 + (py - c) ** 2 > r * r:
                        continue
                    part = inside(px, py)
                    col = (255, 255, 255) if part == "white" else rgb
                    acc_a += 255
                    acc_r += col[0]
                    acc_g += col[1]
                    acc_b += col[2]
            k = ss * ss
            a = acc_a // k
            if a:
                out += bytes((a, acc_r // (acc_a // 255), acc_g // (acc_a // 255), acc_b // (acc_a // 255)))
            else:
                out += b"\0\0\0\0"
    return bytes(out)


ICONS = {
    key: [(s, s, draw_icon(rgb, s)) for s in (22, 32, 48)]
    for key, rgb in COLORS.items()
}


def http(method, path, timeout=1.5):
    req = urllib.request.Request(f"{API}{path}", method=method)
    with urllib.request.urlopen(req, timeout=timeout) as res:
        return json.loads(res.read().decode() or "null")


def notify(summary, body=""):
    try:
        subprocess.Popen(
            ["notify-send", "-a", "SCR companion", "-i", "train", summary, body],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
    except OSError:
        pass


class Tray:
    def __init__(self, node, server):
        self.loop = GLib.MainLoop()
        self.bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
        self.state = "waiting"
        self.title = "SCR companion"
        self.detail = "Starting..."
        self.log_dir = None
        self.app_log = None
        self.version = None
        self.update = None  # last update-check result from the companion
        self.checking = False  # "Check for updates" clicked, waiting for the answer
        self.told_update = None  # version we already sent a notification about
        self.menu_sig = None
        self.revision = 1
        self.child = None
        self.node, self.server = node, server
        self.registered_name = f"org.kde.StatusNotifierItem-{os.getpid()}-1"

    # ---------- companion process ----------

    def start_companion(self):
        # replace an instance that's already running (e.g. started twice)
        try:
            http("POST", "/quit")
            for _ in range(20):
                time.sleep(0.15)
                try:
                    http("GET", "/status", timeout=0.3)
                except Exception:
                    break
        except Exception:
            pass
        self.child = subprocess.Popen(
            [self.node, self.server],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
        )
        if self.wait_up():
            http("POST", "/start")

    def wait_up(self):
        for _ in range(40):
            if self.child.poll() is not None:
                return False
            try:
                http("GET", "/status", timeout=0.3)
                return True
            except Exception:
                time.sleep(0.1)
        return False

    def poll(self):
        if self.child and self.child.poll() is not None:
            err = (self.child.stderr.read() or b"").decode(errors="replace").strip()
            where = f"\nDetails: {self.app_log}" if self.app_log else ""
            notify("SCR companion stopped", (err[-300:] or f"exit code {self.child.returncode}") + where)
            self.quit(code=1)
            return False
        try:
            st = http("GET", "/status")
        except Exception as e:  # starting up, or busy
            self.set_state("waiting", "Starting...", str(e))
            return True
        self.log_dir = os.path.dirname(st["logFile"]) if st.get("logFile") else (st.get("logDirs") or [None])[0]
        self.app_log = st.get("appLog")
        self.version = st.get("version")
        self.title = f"SCR companion v{self.version}" if self.version else "SCR companion"
        self.set_update(st.get("update"))
        phase = st.get("phase")
        summary = st.get("summary") or phase
        if phase == "ready":
            self.set_state("ready", summary)
        elif phase == "waiting":
            self.set_state("waiting", summary)
        elif phase == "no-log":
            self.set_state("problem", summary, "Looked in " + ", ".join(st.get("logDirs") or []))
        elif phase == "stopped":
            try:
                http("POST", "/start")
            except Exception:
                pass
        else:
            self.set_state("problem", summary)
        return True

    def set_update(self, update):
        self.update = update
        if update and update.get("available") and update.get("latest") != self.told_update:
            self.told_update = update.get("latest")
            notify(
                f"SCR companion v{update['latest']} is out",
                f"You have v{update.get('current')}. Download it from the tray menu.",
            )
        self.refresh()

    def check_updates(self):
        """Menu: ask the companion to check GitHub now, report the answer."""
        if self.checking:
            return
        self.checking = True
        self.refresh()

        def work():
            try:
                st = http("POST", "/update-check", timeout=20)
                upd = st.get("update") or {}
            except Exception as e:  # noqa: BLE001
                upd = {"error": str(e)}
            GLib.idle_add(done, upd)

        def done(upd):
            self.checking = False
            if upd.get("error"):
                notify("Couldn't check for updates", upd["error"])
            elif upd.get("available"):
                self.told_update = None  # notify again: they asked
            else:
                notify("SCR companion is up to date", f"v{upd.get('current')} is the newest version.")
            self.set_update(upd if "current" in upd else self.update)
            return False

        threading.Thread(target=work, daemon=True).start()

    # ---------- tray state ----------

    def set_state(self, state, detail, extra=""):
        text = detail + (f"\n{extra}" if extra else "")
        if (state, text) == (self.state, self.detail):
            return
        icon_changed = state != self.state
        self.state, self.detail = state, text
        if icon_changed:
            self.emit(ITEM_PATH, "org.kde.StatusNotifierItem", "NewIcon")
        self.refresh()

    def tooltip(self):
        text = self.detail
        upd = self.update or {}
        if upd.get("available"):
            text += f"\nUpdate available: v{upd.get('latest')}"
        return text

    def refresh(self):
        """Re-announces the tooltip and menu when what they show changed."""
        sig = (repr(self.menu_items()), self.tooltip(), self.title)
        if sig == self.menu_sig:
            return
        self.menu_sig = sig
        self.emit(ITEM_PATH, "org.kde.StatusNotifierItem", "NewToolTip")
        self.emit(ITEM_PATH, "org.kde.StatusNotifierItem", "NewTitle")
        self.revision += 1
        self.emit(
            MENU_PATH,
            "com.canonical.dbusmenu",
            "LayoutUpdated",
            GLib.Variant("(ui)", (self.revision, 0)),
        )

    def emit(self, path, iface, name, params=None):
        try:
            self.bus.emit_signal(None, path, iface, name, params)
        except GLib.Error:
            pass

    # ---------- StatusNotifierItem ----------

    def sni_property(self, conn, sender, path, iface, prop):
        v = {
            "Category": GLib.Variant("s", "ApplicationStatus"),
            "Id": GLib.Variant("s", "scr-companion"),
            "Title": GLib.Variant("s", self.title),
            "Status": GLib.Variant("s", "Active"),
            "WindowId": GLib.Variant("i", 0),
            "IconName": GLib.Variant("s", ""),
            "IconPixmap": GLib.Variant("a(iiay)", ICONS[self.state]),
            "AttentionIconName": GLib.Variant("s", ""),
            "ToolTip": GLib.Variant(
                "(sa(iiay)ss)", ("", ICONS[self.state], self.title, self.tooltip())
            ),
            "ItemIsMenu": GLib.Variant("b", False),
            "Menu": GLib.Variant("o", MENU_PATH),
        }
        return v.get(prop)

    def sni_call(self, conn, sender, path, iface, method, params, invocation):
        if method == "Activate":
            self.open_site()
        invocation.return_value(None)

    # ---------- dbusmenu ----------

    # menu item ids
    VERSION, STATUS, OPEN_SITE, OPEN_APP_LOG, OPEN_LOGS, UPDATES, QUIT = 1, 2, 4, 5, 6, 8, 10

    def menu_items(self):
        s = lambda v: GLib.Variant("s", v)  # noqa: E731
        b = lambda v: GLib.Variant("b", v)  # noqa: E731
        sep = {"type": s("separator")}
        upd = self.update or {}
        if self.checking:
            updates = {"label": s("Checking for updates..."), "enabled": b(False)}
        elif upd.get("available"):
            updates = {"label": s(f"Download update v{upd.get('latest')}...")}
        else:
            updates = {"label": s("Check for updates")}
        return [
            (self.VERSION, {"label": s(self.title)}),
            (self.STATUS, {"label": s("Status: " + self.detail.split("\n")[0])}),
            (3, sep),
            (self.OPEN_SITE, {"label": s("Open shift generator")}),
            (self.OPEN_APP_LOG, {"label": s("Open companion log"), "enabled": b(bool(self.app_log))}),
            (self.OPEN_LOGS, {"label": s("Open Roblox log folder"), "enabled": b(bool(self.log_dir))}),
            (7, sep),
            (self.UPDATES, updates),
            (9, sep),
            (self.QUIT, {"label": s("Quit companion")}),
        ]

    def layout(self):
        children = [
            GLib.Variant("(ia{sv}av)", (i, props, [])) for i, props in self.menu_items()
        ]
        return (0, {"children-display": GLib.Variant("s", "submenu")}, children)

    def menu_property(self, conn, sender, path, iface, prop):
        return {
            "Version": GLib.Variant("u", 3),
            "TextDirection": GLib.Variant("s", "ltr"),
            "Status": GLib.Variant("s", "normal"),
            "IconThemePath": GLib.Variant("as", []),
        }.get(prop)

    def menu_call(self, conn, sender, path, iface, method, params, invocation):
        items = dict(self.menu_items())
        if method == "GetLayout":
            invocation.return_value(
                GLib.Variant("(u(ia{sv}av))", (self.revision, self.layout()))
            )
        elif method == "GetGroupProperties":
            ids = params.unpack()[0]
            out = [(i, items[i]) for i in (ids or items.keys()) if i in items]
            invocation.return_value(GLib.Variant("(a(ia{sv}))", (out,)))
        elif method == "GetProperty":
            i, name = params.unpack()
            invocation.return_value(GLib.Variant("(v)", (items.get(i, {}).get(name, GLib.Variant("s", "")),)))
        elif method == "Event":
            i, event = params.unpack()[:2]
            invocation.return_value(None)
            if event == "clicked":
                GLib.idle_add(self.clicked, i)
        elif method == "EventGroup":
            for i, event, _data, _ts in params.unpack()[0]:
                if event == "clicked":
                    GLib.idle_add(self.clicked, i)
            invocation.return_value(GLib.Variant("(ai)", ([],)))
        elif method == "AboutToShow":
            invocation.return_value(GLib.Variant("(b)", (False,)))
        elif method == "AboutToShowGroup":
            invocation.return_value(GLib.Variant("(aiai)", ([], [])))
        else:
            invocation.return_value(None)

    def clicked(self, i):
        upd = self.update or {}
        if i == self.VERSION:
            self.open_uri(f"{RELEASES}/tag/companion-v{self.version}" if self.version else RELEASES)
        elif i == self.STATUS and self.app_log:
            self.open_uri(GLib.filename_to_uri(self.app_log, None))
        elif i == self.OPEN_SITE:
            self.open_site()
        elif i == self.OPEN_APP_LOG and self.app_log:
            self.open_uri(GLib.filename_to_uri(self.app_log, None))
        elif i == self.OPEN_LOGS and self.log_dir:
            self.open_uri(GLib.filename_to_uri(self.log_dir, None))
        elif i == self.UPDATES:
            if upd.get("available"):
                self.open_uri(upd.get("url") or RELEASES)
            else:
                self.check_updates()
        elif i == self.QUIT:
            self.quit()
        return False

    def open_site(self):
        self.open_uri(SITE)

    @staticmethod
    def open_uri(uri):
        try:
            Gio.AppInfo.launch_default_for_uri(uri, None)
        except GLib.Error as e:
            notify("Couldn't open it", f"{uri}\n{e.message}")

    # ---------- wiring ----------

    def register(self, *_args):
        try:
            self.bus.call_sync(
                WATCHER, "/StatusNotifierWatcher", WATCHER, "RegisterStatusNotifierItem",
                GLib.Variant("(s)", (self.registered_name,)), None,
                Gio.DBusCallFlags.NONE, 2000, None,
            )
        except GLib.Error as e:
            print(f"tray: could not register with {WATCHER}: {e.message}", file=sys.stderr)

    def run(self):
        sni = Gio.DBusNodeInfo.new_for_xml(SNI_XML).interfaces[0]
        menu = Gio.DBusNodeInfo.new_for_xml(MENU_XML).interfaces[0]
        self.bus.register_object(ITEM_PATH, sni, self.sni_call, self.sni_property, None)
        self.bus.register_object(MENU_PATH, menu, self.menu_call, self.menu_property, None)
        Gio.bus_own_name_on_connection(
            self.bus, self.registered_name, Gio.BusNameOwnerFlags.NONE, None, None
        )
        # (re)register whenever a tray host appears, e.g. after plasmashell restarts
        Gio.bus_watch_name_on_connection(
            self.bus, WATCHER, Gio.BusNameWatcherFlags.NONE, self.register, None
        )
        self.start_companion()
        self.poll()
        GLib.timeout_add_seconds(3, self.poll)
        for sig in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
            on_signal(sig, self.quit)
        notify(
            "SCR companion is running",
            "It sits in the system tray - real time works while it's there. Quit it from the tray icon.",
        )
        self.exit_code = 0
        self.loop.run()
        return self.exit_code

    def quit(self, *_args, code=0):
        self.exit_code = code
        if self.child and self.child.poll() is None:
            self.child.terminate()
            try:
                self.child.wait(3)
            except subprocess.TimeoutExpired:
                self.child.kill()
        self.loop.quit()
        return False


def tray_available(bus):
    try:
        res = bus.call_sync(
            "org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus",
            "NameHasOwner", GLib.Variant("(s)", (WATCHER,)), None,
            Gio.DBusCallFlags.NONE, 1000, None,
        )
        return res.unpack()[0]
    except GLib.Error:
        return False


def main():
    if len(sys.argv) != 3:
        print(__doc__, file=sys.stderr)
        return 2
    try:
        bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
    except GLib.Error:
        return 3
    if not tray_available(bus):
        return 3
    return Tray(sys.argv[1], sys.argv[2]).run()


if __name__ == "__main__":
    sys.exit(main())
