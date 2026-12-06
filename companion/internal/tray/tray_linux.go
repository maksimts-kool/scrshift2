//go:build linux

package tray

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/godbus/dbus/v5"
	"github.com/godbus/dbus/v5/introspect"

	"github.com/maksimts-kool/scrshift2/companion/internal/icons"
	"github.com/maksimts-kool/scrshift2/companion/internal/updates"
)

const (
	sniWatcher = "org.kde.StatusNotifierWatcher"
	sniPath    = dbus.ObjectPath("/StatusNotifierItem")
	menuPath   = dbus.ObjectPath("/MenuBar")
	sniIface   = "org.kde.StatusNotifierItem"
	menuIface  = "com.canonical.dbusmenu"
)

const (
	menuIDVersion   int32 = 1
	menuIDStatus    int32 = 2
	menuIDSep1      int32 = 3
	menuIDOpenSite  int32 = 4
	menuIDOpenLog   int32 = 5
	menuIDOpenLogs  int32 = 6
	menuIDSep2      int32 = 7
	menuIDUpdates   int32 = 8
	menuIDSep3      int32 = 9
	menuIDQuit      int32 = 10
)

const sniIntrospectXML = `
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
  <interface name="org.freedesktop.DBus.Properties">
    <method name="Get">
      <arg name="interface" type="s" direction="in"/>
      <arg name="property" type="s" direction="in"/>
      <arg name="value" type="v" direction="out"/>
    </method>
    <method name="GetAll">
      <arg name="interface" type="s" direction="in"/>
      <arg name="properties" type="a{sv}" direction="out"/>
    </method>
  </interface>
  <interface name="org.freedesktop.DBus.Introspectable">
    <method name="Introspect"><arg name="xml" type="s" direction="out"/></method>
  </interface>
</node>`

const menuIntrospectXML = `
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
  <interface name="org.freedesktop.DBus.Properties">
    <method name="Get">
      <arg name="interface" type="s" direction="in"/>
      <arg name="property" type="s" direction="in"/>
      <arg name="value" type="v" direction="out"/>
    </method>
    <method name="GetAll">
      <arg name="interface" type="s" direction="in"/>
      <arg name="properties" type="a{sv}" direction="out"/>
    </method>
  </interface>
  <interface name="org.freedesktop.DBus.Introspectable">
    <method name="Introspect"><arg name="xml" type="s" direction="out"/></method>
  </interface>
</node>`

type sniPixmap struct {
	Width  int32
	Height int32
	Data   []byte
}

type sniToolTip struct {
	IconName   string
	IconPixmap []sniPixmap
	Title      string
	Desc       string
}

type menuNode struct {
	ID       int32
	Props    map[string]dbus.Variant
	Children []dbus.Variant
}

type menuGroupProp struct {
	ID    int32
	Props map[string]dbus.Variant
}

type menuEvent struct {
	ID        int32
	EventID   string
	Data      dbus.Variant
	Timestamp uint32
}

type linuxTray struct {
	cfg     Config
	conn    *dbus.Conn
	busName string
	pixmaps map[icons.State][]sniPixmap

	mu         sync.Mutex
	state      icons.State
	title      string
	detail     string
	logDir     string
	appLog     string
	update     *updates.State
	checking   bool
	toldUpdate string
	menuSig    string
	revision   uint32
	quitOnce   sync.Once
	quitCh     chan struct{}
}

func buildPixmaps() map[icons.State][]sniPixmap {
	out := make(map[icons.State][]sniPixmap, 3)
	for _, st := range []icons.State{icons.StateReady, icons.StateWaiting, icons.StateProblem} {
		list := make([]sniPixmap, 0, 3)
		for _, sz := range []int{22, 32, 48} {
			list = append(list, sniPixmap{
				Width:  int32(sz),
				Height: int32(sz),
				Data:   icons.DrawARGB32(st, sz),
			})
		}
		out[st] = list
	}
	return out
}

func runPlatform(ctx context.Context, cfg Config) error {
	conn, err := dbus.SessionBusPrivate()
	if err != nil {
		return ErrNoTray
	}
	defer conn.Close()
	if err := conn.Auth(nil); err != nil {
		return ErrNoTray
	}
	if err := conn.Hello(); err != nil {
		return ErrNoTray
	}

	var hasWatcher bool
	err = conn.BusObject().Call("org.freedesktop.DBus.NameHasOwner", 0, sniWatcher).Store(&hasWatcher)
	if err != nil || !hasWatcher {
		return ErrNoTray
	}

	t := &linuxTray{
		cfg:      cfg,
		conn:     conn,
		busName:  fmt.Sprintf("org.kde.StatusNotifierItem-%d-1", os.Getpid()),
		pixmaps:  buildPixmaps(),
		state:    icons.StateWaiting,
		title:    "SCR companion",
		detail:   "Starting...",
		revision: 1,
		quitCh:   make(chan struct{}),
	}

	if err := t.export(); err != nil {
		return err
	}
	t.register()

	// Watch for StatusNotifierWatcher restarts (e.g. plasmashell restart).
	sigCh := make(chan *dbus.Signal, 8)
	conn.Signal(sigCh)
	_ = conn.AddMatchSignal(
		dbus.WithMatchObjectPath("/org/freedesktop/DBus"),
		dbus.WithMatchInterface("org.freedesktop.DBus"),
		dbus.WithMatchMember("NameOwnerChanged"),
		dbus.WithMatchArg(0, sniWatcher),
	)

	t.poll()
	t.notify(
		"SCR companion is running",
		"It sits in the system tray - real time works while it's there. Quit it from the tray icon.",
	)

	ticker := time.NewTicker(3 * time.Second)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return nil
		case <-t.quitCh:
			return nil
		case <-ticker.C:
			t.poll()
		case sig, ok := <-sigCh:
			if !ok {
				return nil
			}
			if sig.Name == "org.freedesktop.DBus.NameOwnerChanged" && len(sig.Body) >= 3 {
				if newOwner, ok := sig.Body[2].(string); ok && newOwner != "" {
					t.register()
				}
			}
		}
	}
}

func (t *linuxTray) export() error {
	sniObj := &sniHandler{t: t}
	menuObj := &menuHandler{t: t}

	if err := t.conn.Export(sniObj, sniPath, sniIface); err != nil {
		return err
	}
	if err := t.conn.Export(&sniProps{t: t}, sniPath, "org.freedesktop.DBus.Properties"); err != nil {
		return err
	}
	if err := t.conn.Export(introspect.Introspectable(sniIntrospectXML), sniPath, "org.freedesktop.DBus.Introspectable"); err != nil {
		return err
	}

	if err := t.conn.Export(menuObj, menuPath, menuIface); err != nil {
		return err
	}
	if err := t.conn.Export(&menuProps{}, menuPath, "org.freedesktop.DBus.Properties"); err != nil {
		return err
	}
	if err := t.conn.Export(introspect.Introspectable(menuIntrospectXML), menuPath, "org.freedesktop.DBus.Introspectable"); err != nil {
		return err
	}

	_, err := t.conn.RequestName(t.busName, dbus.NameFlagDoNotQueue)
	return err
}

func (t *linuxTray) register() {
	obj := t.conn.Object(sniWatcher, "/StatusNotifierWatcher")
	if err := obj.Call(sniWatcher+".RegisterStatusNotifierItem", 0, t.busName).Err; err != nil && t.cfg.Log != nil {
		t.cfg.Log("tray: could not register with StatusNotifierWatcher: " + err.Error())
	}
}

func (t *linuxTray) notify(summary, body string) {
	obj := t.conn.Object("org.freedesktop.Notifications", "/org/freedesktop/Notifications")
	call := obj.Call(
		"org.freedesktop.Notifications.Notify",
		0,
		"SCR companion",
		uint32(0),
		"scr-companion",
		summary,
		body,
		[]string{},
		map[string]dbus.Variant{},
		int32(6000),
	)
	if call.Err != nil {
		_ = exec.Command("notify-send", "-a", "SCR companion", summary, body).Start()
	}
}

func (t *linuxTray) openTarget(target string) {
	if target == "" {
		return
	}
	if err := exec.Command("xdg-open", target).Start(); err != nil {
		t.notify("Couldn't open it", target+"\n"+err.Error())
	}
}

func (t *linuxTray) openSite() {
	t.openTarget(strings.TrimRight(t.cfg.SiteURL, "/") + "/realtime")
}

func (t *linuxTray) poll() {
	st := t.cfg.Status()

	var logDir string
	if st.LogFile != nil && *st.LogFile != "" {
		logDir = filepath.Dir(*st.LogFile)
	} else if len(st.LogDirs) > 0 {
		logDir = st.LogDirs[0]
	}

	appLog := ""
	if st.AppLog != nil {
		appLog = *st.AppLog
	}

	title := "SCR companion"
	if st.Version != "" {
		title = "SCR companion v" + st.Version
	}

	var notifyUpdate *updates.State
	t.mu.Lock()
	t.logDir = logDir
	t.appLog = appLog
	t.title = title
	if st.Update != nil {
		cp := *st.Update
		t.update = &cp
		if cp.Available && cp.Latest != nil && *cp.Latest != t.toldUpdate {
			t.toldUpdate = *cp.Latest
			notifyUpdate = &cp
		}
	}
	t.mu.Unlock()

	if notifyUpdate != nil && notifyUpdate.Latest != nil {
		t.notify(
			fmt.Sprintf("SCR companion v%s is out", *notifyUpdate.Latest),
			fmt.Sprintf("You have v%s. Download it from the tray menu.", notifyUpdate.Current),
		)
	}

	summary := st.Summary
	if summary == "" {
		summary = st.Phase
	}
	switch st.Phase {
	case "ready":
		t.setState(icons.StateReady, summary, "")
	case "waiting":
		t.setState(icons.StateWaiting, summary, "")
	case "no-log":
		t.setState(icons.StateProblem, summary, "Looked in "+strings.Join(st.LogDirs, ", "))
	case "stopped":
		if t.cfg.StartWatch != nil {
			t.cfg.StartWatch()
		}
	default:
		t.setState(icons.StateProblem, summary, "")
	}
}

func (t *linuxTray) setState(state icons.State, detail, extra string) {
	text := detail
	if extra != "" {
		text += "\n" + extra
	}
	t.mu.Lock()
	iconChanged := state != t.state
	t.state = state
	t.detail = text
	t.mu.Unlock()

	if iconChanged {
		_ = t.conn.Emit(sniPath, sniIface+".NewIcon")
	}
	t.refresh()
}

func (t *linuxTray) tooltipLocked() string {
	text := t.detail
	if t.update != nil && t.update.Available && t.update.Latest != nil {
		text += fmt.Sprintf("\nUpdate available: v%s", *t.update.Latest)
	}
	return text
}

func (t *linuxTray) menuItemsLocked() []menuGroupProp {
	sep := map[string]dbus.Variant{"type": dbus.MakeVariant("separator")}
	var updProps map[string]dbus.Variant
	switch {
	case t.checking:
		updProps = map[string]dbus.Variant{
			"label":   dbus.MakeVariant("Checking for updates..."),
			"enabled": dbus.MakeVariant(false),
		}
	case t.update != nil && t.update.Available && t.update.Latest != nil:
		updProps = map[string]dbus.Variant{
			"label": dbus.MakeVariant(fmt.Sprintf("Download update v%s...", *t.update.Latest)),
		}
	default:
		updProps = map[string]dbus.Variant{
			"label": dbus.MakeVariant("Check for updates"),
		}
	}
	firstLine := strings.SplitN(t.detail, "\n", 2)[0]
	return []menuGroupProp{
		{ID: menuIDVersion, Props: map[string]dbus.Variant{"label": dbus.MakeVariant(t.title), "enabled": dbus.MakeVariant(false)}},
		{ID: menuIDStatus, Props: map[string]dbus.Variant{"label": dbus.MakeVariant("Status: " + firstLine), "enabled": dbus.MakeVariant(false)}},
		{ID: menuIDSep1, Props: sep},
		{ID: menuIDOpenSite, Props: map[string]dbus.Variant{"label": dbus.MakeVariant("Open shift generator")}},
		{ID: menuIDOpenLog, Props: map[string]dbus.Variant{"label": dbus.MakeVariant("Open companion log"), "enabled": dbus.MakeVariant(t.appLog != "")}},
		{ID: menuIDOpenLogs, Props: map[string]dbus.Variant{"label": dbus.MakeVariant("Open Roblox log folder"), "enabled": dbus.MakeVariant(t.logDir != "")}},
		{ID: menuIDSep2, Props: sep},
		{ID: menuIDUpdates, Props: updProps},
		{ID: menuIDSep3, Props: sep},
		{ID: menuIDQuit, Props: map[string]dbus.Variant{"label": dbus.MakeVariant("Quit companion")}},
	}
}

func (t *linuxTray) refresh() {
	t.mu.Lock()
	items := t.menuItemsLocked()
	sig := fmt.Sprintf("%v|%s|%s", items, t.tooltipLocked(), t.title)
	if sig == t.menuSig {
		t.mu.Unlock()
		return
	}
	t.menuSig = sig
	t.revision++
	rev := t.revision
	t.mu.Unlock()

	_ = t.conn.Emit(sniPath, sniIface+".NewToolTip")
	_ = t.conn.Emit(sniPath, sniIface+".NewTitle")
	_ = t.conn.Emit(menuPath, menuIface+".LayoutUpdated", rev, int32(0))
}

func (t *linuxTray) checkUpdates() {
	t.mu.Lock()
	if t.checking || t.cfg.CheckUpdate == nil {
		t.mu.Unlock()
		return
	}
	t.checking = true
	t.mu.Unlock()
	t.refresh()

	go func() {
		upd := t.cfg.CheckUpdate(context.Background())
		t.mu.Lock()
		t.checking = false
		cp := upd
		t.update = &cp
		if upd.Available {
			t.toldUpdate = "" // announce again since user asked
		}
		t.mu.Unlock()

		switch {
		case upd.Error != nil && *upd.Error != "":
			t.notify("Couldn't check for updates", *upd.Error)
		case upd.Available && upd.Latest != nil:
			t.mu.Lock()
			t.toldUpdate = *upd.Latest
			t.mu.Unlock()
			t.notify(
				fmt.Sprintf("SCR companion v%s is out", *upd.Latest),
				fmt.Sprintf("You have v%s. Download it from the tray menu.", upd.Current),
			)
		default:
			t.notify("SCR companion is up to date", fmt.Sprintf("v%s is the newest version.", upd.Current))
		}
		t.refresh()
	}()
}

func (t *linuxTray) handleClick(id int32) {
	t.mu.Lock()
	appLog := t.appLog
	logDir := t.logDir
	upd := t.update
	t.mu.Unlock()

	switch id {
	case menuIDOpenSite:
		t.openSite()
	case menuIDOpenLog:
		if appLog != "" {
			t.openTarget(appLog)
		}
	case menuIDOpenLogs:
		if logDir != "" {
			t.openTarget(logDir)
		}
	case menuIDUpdates:
		if upd != nil && upd.Available {
			target := upd.URL
			if target == "" {
				target = t.cfg.ReleasesURL
			}
			t.openTarget(target)
		} else {
			t.checkUpdates()
		}
	case menuIDQuit:
		t.quitOnce.Do(func() {
			close(t.quitCh)
			if t.cfg.OnQuit != nil {
				go t.cfg.OnQuit()
			}
		})
	}
}

// ---------- D-Bus handlers ----------

type sniHandler struct{ t *linuxTray }

func (h *sniHandler) Activate(x, y int32) *dbus.Error {
	go h.t.openSite()
	return nil
}

func (h *sniHandler) ContextMenu(x, y int32) *dbus.Error       { return nil }
func (h *sniHandler) SecondaryActivate(x, y int32) *dbus.Error { return nil }
func (h *sniHandler) Scroll(delta int32, orient string) *dbus.Error {
	return nil
}

type sniProps struct{ t *linuxTray }

func (p *sniProps) all() map[string]dbus.Variant {
	p.t.mu.Lock()
	st := p.t.state
	title := p.t.title
	tip := p.t.tooltipLocked()
	p.t.mu.Unlock()

	pix := p.t.pixmaps[st]
	return map[string]dbus.Variant{
		"Category":          dbus.MakeVariant("ApplicationStatus"),
		"Id":                dbus.MakeVariant("scr-companion"),
		"Title":             dbus.MakeVariant(title),
		"Status":            dbus.MakeVariant("Active"),
		"WindowId":          dbus.MakeVariant(int32(0)),
		"IconName":          dbus.MakeVariant(""),
		"IconPixmap":        dbus.MakeVariant(pix),
		"AttentionIconName": dbus.MakeVariant(""),
		"ToolTip":           dbus.MakeVariant(sniToolTip{IconName: "", IconPixmap: pix, Title: title, Desc: tip}),
		"ItemIsMenu":        dbus.MakeVariant(false),
		"Menu":              dbus.MakeVariant(menuPath),
	}
}

func (p *sniProps) Get(iface, prop string) (dbus.Variant, *dbus.Error) {
	if iface != sniIface && iface != "" {
		return dbus.Variant{}, dbus.MakeFailedError(fmt.Errorf("unknown interface %s", iface))
	}
	v, ok := p.all()[prop]
	if !ok {
		return dbus.Variant{}, dbus.MakeFailedError(fmt.Errorf("unknown property %s", prop))
	}
	return v, nil
}

func (p *sniProps) GetAll(iface string) (map[string]dbus.Variant, *dbus.Error) {
	return p.all(), nil
}

type menuHandler struct{ t *linuxTray }

func (m *menuHandler) GetLayout(parentID, recursionDepth int32, propNames []string) (uint32, menuNode, *dbus.Error) {
	m.t.mu.Lock()
	rev := m.t.revision
	items := m.t.menuItemsLocked()
	m.t.mu.Unlock()

	children := make([]dbus.Variant, 0, len(items))
	for _, it := range items {
		children = append(children, dbus.MakeVariant(menuNode{
			ID:       it.ID,
			Props:    it.Props,
			Children: []dbus.Variant{},
		}))
	}
	root := menuNode{
		ID:       0,
		Props:    map[string]dbus.Variant{"children-display": dbus.MakeVariant("submenu")},
		Children: children,
	}
	return rev, root, nil
}

func (m *menuHandler) GetGroupProperties(ids []int32, propNames []string) ([]menuGroupProp, *dbus.Error) {
	m.t.mu.Lock()
	items := m.t.menuItemsLocked()
	m.t.mu.Unlock()

	if len(ids) == 0 {
		return items, nil
	}
	want := make(map[int32]bool, len(ids))
	for _, id := range ids {
		want[id] = true
	}
	out := make([]menuGroupProp, 0, len(ids))
	for _, it := range items {
		if want[it.ID] {
			out = append(out, it)
		}
	}
	return out, nil
}

func (m *menuHandler) GetProperty(id int32, name string) (dbus.Variant, *dbus.Error) {
	m.t.mu.Lock()
	items := m.t.menuItemsLocked()
	m.t.mu.Unlock()
	for _, it := range items {
		if it.ID == id {
			if v, ok := it.Props[name]; ok {
				return v, nil
			}
		}
	}
	return dbus.MakeVariant(""), nil
}

func (m *menuHandler) Event(id int32, eventID string, data dbus.Variant, ts uint32) *dbus.Error {
	if eventID == "clicked" {
		go m.t.handleClick(id)
	}
	return nil
}

func (m *menuHandler) EventGroup(events []menuEvent) ([]int32, *dbus.Error) {
	for _, ev := range events {
		if ev.EventID == "clicked" {
			id := ev.ID
			go m.t.handleClick(id)
		}
	}
	return []int32{}, nil
}

func (m *menuHandler) AboutToShow(id int32) (bool, *dbus.Error) {
	return false, nil
}

func (m *menuHandler) AboutToShowGroup(ids []int32) ([]int32, []int32, *dbus.Error) {
	return []int32{}, []int32{}, nil
}

type menuProps struct{}

func (p *menuProps) all() map[string]dbus.Variant {
	return map[string]dbus.Variant{
		"Version":       dbus.MakeVariant(uint32(3)),
		"TextDirection": dbus.MakeVariant("ltr"),
		"Status":        dbus.MakeVariant("normal"),
		"IconThemePath": dbus.MakeVariant([]string{}),
	}
}

func (p *menuProps) Get(iface, prop string) (dbus.Variant, *dbus.Error) {
	v, ok := p.all()[prop]
	if !ok {
		return dbus.Variant{}, dbus.MakeFailedError(fmt.Errorf("unknown property %s", prop))
	}
	return v, nil
}

func (p *menuProps) GetAll(iface string) (map[string]dbus.Variant, *dbus.Error) {
	return p.all(), nil
}
