//go:build windows

package tray

import (
	"context"
	"fmt"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"syscall"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"

	"github.com/maksimts-kool/scrshift2/companion/internal/icons"
	"github.com/maksimts-kool/scrshift2/companion/internal/updates"
)

var (
	user32   = windows.NewLazySystemDLL("user32.dll")
	shell32  = windows.NewLazySystemDLL("shell32.dll")
	kernel32 = windows.NewLazySystemDLL("kernel32.dll")

	procRegisterClassExW         = user32.NewProc("RegisterClassExW")
	procCreateWindowExW          = user32.NewProc("CreateWindowExW")
	procDestroyWindow            = user32.NewProc("DestroyWindow")
	procDefWindowProcW           = user32.NewProc("DefWindowProcW")
	procGetMessageW              = user32.NewProc("GetMessageW")
	procTranslateMessage         = user32.NewProc("TranslateMessage")
	procDispatchMessageW         = user32.NewProc("DispatchMessageW")
	procPostQuitMessage          = user32.NewProc("PostQuitMessage")
	procPostMessageW             = user32.NewProc("PostMessageW")
	procRegisterWindowMessageW   = user32.NewProc("RegisterWindowMessageW")
	procCreatePopupMenu          = user32.NewProc("CreatePopupMenu")
	procAppendMenuW              = user32.NewProc("AppendMenuW")
	procTrackPopupMenu           = user32.NewProc("TrackPopupMenu")
	procDestroyMenu              = user32.NewProc("DestroyMenu")
	procGetCursorPos             = user32.NewProc("GetCursorPos")
	procSetForegroundWindow      = user32.NewProc("SetForegroundWindow")
	procCreateIconFromResourceEx = user32.NewProc("CreateIconFromResourceEx")
	procDestroyIcon              = user32.NewProc("DestroyIcon")

	procShellNotifyIconW = shell32.NewProc("Shell_NotifyIconW")
	procShellExecuteW    = shell32.NewProc("ShellExecuteW")
	procGetModuleHandleW = kernel32.NewProc("GetModuleHandleW")
)

const (
	wmNull      = 0x0000
	wmDestroy   = 0x0002
	wmCommand   = 0x0111
	wmLButtonUp = 0x0202
	wmRButtonUp = 0x0205
	wmApp       = 0x8000

	wmTrayCallback = wmApp + 1
	wmRefresh      = wmApp + 2
	wmBalloon      = wmApp + 3
	wmQuitTray     = wmApp + 4

	nimAdd    = 0x00000000
	nimModify = 0x00000001
	nimDelete = 0x00000002

	nifMessage = 0x00000001
	nifIcon    = 0x00000002
	nifTip     = 0x00000004
	nifInfo    = 0x00000010

	niifInfo    = 0x00000001
	niifWarning = 0x00000002

	mfString    = 0x00000000
	mfGrayed    = 0x00000001
	mfSeparator = 0x00000800

	tpmRightButton = 0x0002
	tpmBottomAlign = 0x0020

	cmdOpenSite = 1001
	cmdOpenLog  = 1002
	cmdOpenDir  = 1003
	cmdUpdates  = 1004
	cmdQuit     = 1005
)

type wndClassExW struct {
	Size       uint32
	Style      uint32
	WndProc    uintptr
	ClsExtra   int32
	WndExtra   int32
	Instance   windows.Handle
	Icon       windows.Handle
	Cursor     windows.Handle
	Background windows.Handle
	MenuName   *uint16
	ClassName  *uint16
	IconSm     windows.Handle
}

type point struct {
	X, Y int32
}

type msg struct {
	Hwnd    windows.Handle
	Message uint32
	WParam  uintptr
	LParam  uintptr
	Time    uint32
	Pt      point
}

type notifyIconDataW struct {
	Size             uint32
	Hwnd             windows.Handle
	ID               uint32
	Flags            uint32
	CallbackMessage  uint32
	Icon             windows.Handle
	Tip              [128]uint16
	State            uint32
	StateMask        uint32
	Info             [256]uint16
	TimeoutOrVersion uint32
	InfoTitle        [64]uint16
	InfoFlags        uint32
	GuidItem         windows.GUID
	BalloonIcon      windows.Handle
}

type balloonMsg struct {
	title string
	body  string
	flags uint32
}

type winTray struct {
	cfg            Config
	hwnd           windows.Handle
	taskbarCreated uint32
	hicons         map[icons.State]windows.Handle

	mu             sync.Mutex
	state          icons.State
	title          string
	summary        string
	logDir         string
	appLog         string
	update         *updates.State
	checking       bool
	toldUpdate     string
	pendingBalloon []balloonMsg
	quitOnce       sync.Once
}

var (
	activeWinMu sync.Mutex
	activeWin   *winTray
)

func createPNGIcon(state icons.State) windows.Handle {
	data := icons.DrawPNG(state, 32)
	if len(data) == 0 {
		return 0
	}
	h, _, _ := procCreateIconFromResourceEx.Call(
		uintptr(unsafe.Pointer(&data[0])),
		uintptr(len(data)),
		1,          // fIcon = TRUE
		0x00030000, // dwVer
		32,
		32,
		0, // LR_DEFAULTCOLOR
	)
	return windows.Handle(h)
}

func copyUTF16(dst []uint16, s string) {
	u, err := windows.UTF16FromString(s)
	if err != nil {
		return
	}
	if len(u) > len(dst) {
		u = u[:len(dst)]
		u[len(u)-1] = 0
	}
	copy(dst, u)
}

func shellOpen(target string) {
	if target == "" {
		return
	}
	verb, _ := windows.UTF16PtrFromString("open")
	file, _ := windows.UTF16PtrFromString(target)
	_, _, _ = procShellExecuteW.Call(0, uintptr(unsafe.Pointer(verb)), uintptr(unsafe.Pointer(file)), 0, 0, 1)
}

func runPlatform(ctx context.Context, cfg Config) error {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()

	t := &winTray{
		cfg:     cfg,
		state:   icons.StateWaiting,
		title:   "SCR companion",
		summary: "Starting...",
		hicons: map[icons.State]windows.Handle{
			icons.StateReady:   createPNGIcon(icons.StateReady),
			icons.StateWaiting: createPNGIcon(icons.StateWaiting),
			icons.StateProblem: createPNGIcon(icons.StateProblem),
		},
	}
	defer func() {
		for _, h := range t.hicons {
			if h != 0 {
				_, _, _ = procDestroyIcon.Call(uintptr(h))
			}
		}
	}()

	activeWinMu.Lock()
	activeWin = t
	activeWinMu.Unlock()
	defer func() {
		activeWinMu.Lock()
		activeWin = nil
		activeWinMu.Unlock()
	}()

	hInst, _, _ := procGetModuleHandleW.Call(0)
	className, _ := windows.UTF16PtrFromString("SCRCompanionTrayClass")
	tbName, _ := windows.UTF16PtrFromString("TaskbarCreated")
	tbMsg, _, _ := procRegisterWindowMessageW.Call(uintptr(unsafe.Pointer(tbName)))
	t.taskbarCreated = uint32(tbMsg)

	wc := wndClassExW{
		Size:      uint32(unsafe.Sizeof(wndClassExW{})),
		WndProc:   syscall.NewCallback(wndProc),
		Instance:  windows.Handle(hInst),
		ClassName: className,
	}
	_, _, _ = procRegisterClassExW.Call(uintptr(unsafe.Pointer(&wc)))

	hwnd, _, err := procCreateWindowExW.Call(
		0,
		uintptr(unsafe.Pointer(className)),
		uintptr(unsafe.Pointer(className)),
		0, 0, 0, 0, 0, 0, 0, hInst, 0,
	)
	if hwnd == 0 {
		return fmt.Errorf("CreateWindowExW failed: %w", err)
	}
	t.hwnd = windows.Handle(hwnd)

	t.addIcon()
	defer t.deleteIcon()

	t.poll()
	t.queueBalloon(
		"SCR companion is running",
		"It sits in the tray (bottom right) - real time works while it's there. Right-click it to quit.",
		niifInfo,
	)

	// Background poller + context watcher
	done := make(chan struct{})
	defer close(done)
	go func() {
		ticker := time.NewTicker(3 * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				_, _, _ = procPostMessageW.Call(uintptr(t.hwnd), wmQuitTray, 0, 0)
				return
			case <-done:
				return
			case <-ticker.C:
				t.poll()
			}
		}
	}()

	var m msg
	for {
		ret, _, _ := procGetMessageW.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0)
		if int32(ret) <= 0 {
			break
		}
		_, _, _ = procTranslateMessage.Call(uintptr(unsafe.Pointer(&m)))
		_, _, _ = procDispatchMessageW.Call(uintptr(unsafe.Pointer(&m)))
	}
	return nil
}

func (t *winTray) tipTextLocked() string {
	tip := "SCR companion - " + t.summary
	if t.update != nil && t.update.Available && t.update.Latest != nil {
		tip = fmt.Sprintf("SCR companion - update v%s - %s", *t.update.Latest, t.summary)
	}
	return tip
}

func (t *winTray) addIcon() {
	t.mu.Lock()
	icon := t.hicons[t.state]
	tip := t.tipTextLocked()
	t.mu.Unlock()

	var nid notifyIconDataW
	nid.Size = uint32(unsafe.Sizeof(nid))
	nid.Hwnd = t.hwnd
	nid.ID = 1
	nid.Flags = nifMessage | nifIcon | nifTip
	nid.CallbackMessage = wmTrayCallback
	nid.Icon = icon
	copyUTF16(nid.Tip[:], tip)
	_, _, _ = procShellNotifyIconW.Call(nimAdd, uintptr(unsafe.Pointer(&nid)))
}

func (t *winTray) updateIcon() {
	t.mu.Lock()
	icon := t.hicons[t.state]
	tip := t.tipTextLocked()
	t.mu.Unlock()

	var nid notifyIconDataW
	nid.Size = uint32(unsafe.Sizeof(nid))
	nid.Hwnd = t.hwnd
	nid.ID = 1
	nid.Flags = nifIcon | nifTip
	nid.Icon = icon
	copyUTF16(nid.Tip[:], tip)
	_, _, _ = procShellNotifyIconW.Call(nimModify, uintptr(unsafe.Pointer(&nid)))
}

func (t *winTray) flushBalloons() {
	t.mu.Lock()
	queue := t.pendingBalloon
	t.pendingBalloon = nil
	t.mu.Unlock()

	for _, b := range queue {
		var nid notifyIconDataW
		nid.Size = uint32(unsafe.Sizeof(nid))
		nid.Hwnd = t.hwnd
		nid.ID = 1
		nid.Flags = nifInfo
		nid.InfoFlags = b.flags
		copyUTF16(nid.InfoTitle[:], b.title)
		copyUTF16(nid.Info[:], b.body)
		_, _, _ = procShellNotifyIconW.Call(nimModify, uintptr(unsafe.Pointer(&nid)))
	}
}

func (t *winTray) deleteIcon() {
	var nid notifyIconDataW
	nid.Size = uint32(unsafe.Sizeof(nid))
	nid.Hwnd = t.hwnd
	nid.ID = 1
	_, _, _ = procShellNotifyIconW.Call(nimDelete, uintptr(unsafe.Pointer(&nid)))
}

func (t *winTray) queueBalloon(title, body string, flags uint32) {
	t.mu.Lock()
	t.pendingBalloon = append(t.pendingBalloon, balloonMsg{title: title, body: body, flags: flags})
	t.mu.Unlock()
	_, _, _ = procPostMessageW.Call(uintptr(t.hwnd), wmBalloon, 0, 0)
}

func (t *winTray) poll() {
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

	summary := st.Summary
	if summary == "" {
		summary = st.Phase
	}

	state := icons.StateProblem
	switch st.Phase {
	case "ready":
		state = icons.StateReady
	case "waiting":
		state = icons.StateWaiting
	case "stopped":
		state = icons.StateWaiting
		if t.cfg.StartWatch != nil {
			t.cfg.StartWatch()
		}
	}

	var notifyUpdate *updates.State
	t.mu.Lock()
	t.state = state
	t.title = title
	t.summary = summary
	t.logDir = logDir
	t.appLog = appLog
	if st.Update != nil {
		cp := *st.Update
		t.update = &cp
		if cp.Available && cp.Latest != nil && *cp.Latest != t.toldUpdate {
			t.toldUpdate = *cp.Latest
			notifyUpdate = &cp
		}
	}
	t.mu.Unlock()

	_, _, _ = procPostMessageW.Call(uintptr(t.hwnd), wmRefresh, 0, 0)

	if notifyUpdate != nil && notifyUpdate.Latest != nil {
		t.queueBalloon(
			fmt.Sprintf("SCR companion v%s is out", *notifyUpdate.Latest),
			fmt.Sprintf("You have v%s. Right-click the tray icon to download it.", notifyUpdate.Current),
			niifInfo,
		)
	}
}

func (t *winTray) showMenu() {
	hMenu, _, _ := procCreatePopupMenu.Call()
	if hMenu == 0 {
		return
	}
	defer procDestroyMenu.Call(hMenu)

	appendItem := func(flags uintptr, id uintptr, text string) {
		var ptr uintptr
		if text != "" {
			u, _ := windows.UTF16PtrFromString(text)
			ptr = uintptr(unsafe.Pointer(u))
		}
		_, _, _ = procAppendMenuW.Call(hMenu, flags, id, ptr)
	}

	t.mu.Lock()
	title := t.title
	summary := t.summary
	hasLog := t.appLog != ""
	hasDir := t.logDir != ""
	checking := t.checking
	upd := t.update
	t.mu.Unlock()

	appendItem(mfString|mfGrayed, 0, title)
	appendItem(mfString|mfGrayed, 0, "Status: "+summary)
	appendItem(mfSeparator, 0, "")
	appendItem(mfString, cmdOpenSite, "Open shift generator")
	logFlags := uintptr(mfString)
	if !hasLog {
		logFlags |= mfGrayed
	}
	appendItem(logFlags, cmdOpenLog, "Open companion log")
	dirFlags := uintptr(mfString)
	if !hasDir {
		dirFlags |= mfGrayed
	}
	appendItem(dirFlags, cmdOpenDir, "Open Roblox log folder")
	appendItem(mfSeparator, 0, "")

	switch {
	case checking:
		appendItem(mfString|mfGrayed, cmdUpdates, "Checking for updates...")
	case upd != nil && upd.Available && upd.Latest != nil:
		appendItem(mfString, cmdUpdates, fmt.Sprintf("Download update v%s...", *upd.Latest))
	default:
		appendItem(mfString, cmdUpdates, "Check for updates")
	}
	appendItem(mfSeparator, 0, "")
	appendItem(mfString, cmdQuit, "Quit companion")

	var pt point
	_, _, _ = procGetCursorPos.Call(uintptr(unsafe.Pointer(&pt)))
	_, _, _ = procSetForegroundWindow.Call(uintptr(t.hwnd))
	_, _, _ = procTrackPopupMenu.Call(
		hMenu,
		tpmRightButton|tpmBottomAlign,
		uintptr(pt.X),
		uintptr(pt.Y),
		0,
		uintptr(t.hwnd),
		0,
	)
	_, _, _ = procPostMessageW.Call(uintptr(t.hwnd), wmNull, 0, 0)
}

func (t *winTray) handleCommand(id uintptr) {
	t.mu.Lock()
	appLog := t.appLog
	logDir := t.logDir
	upd := t.update
	t.mu.Unlock()

	switch id {
	case cmdOpenSite:
		shellOpen(strings.TrimRight(t.cfg.SiteURL, "/") + "/realtime")
	case cmdOpenLog:
		shellOpen(appLog)
	case cmdOpenDir:
		shellOpen(logDir)
	case cmdUpdates:
		if upd != nil && upd.Available {
			target := upd.URL
			if target == "" {
				target = t.cfg.ReleasesURL
			}
			shellOpen(target)
		} else {
			t.checkUpdates()
		}
	case cmdQuit:
		t.quitOnce.Do(func() {
			_, _, _ = procDestroyWindow.Call(uintptr(t.hwnd))
			if t.cfg.OnQuit != nil {
				go t.cfg.OnQuit()
			}
		})
	}
}

func (t *winTray) checkUpdates() {
	t.mu.Lock()
	if t.checking || t.cfg.CheckUpdate == nil {
		t.mu.Unlock()
		return
	}
	t.checking = true
	t.mu.Unlock()

	go func() {
		upd := t.cfg.CheckUpdate(context.Background())
		t.mu.Lock()
		t.checking = false
		cp := upd
		t.update = &cp
		if upd.Available && upd.Latest != nil {
			t.toldUpdate = *upd.Latest
		}
		t.mu.Unlock()

		_, _, _ = procPostMessageW.Call(uintptr(t.hwnd), wmRefresh, 0, 0)
		switch {
		case upd.Error != nil && *upd.Error != "":
			t.queueBalloon("Couldn't check for updates", *upd.Error, niifWarning)
		case upd.Available && upd.Latest != nil:
			t.queueBalloon(
				fmt.Sprintf("SCR companion v%s is out", *upd.Latest),
				fmt.Sprintf("You have v%s. Right-click the tray icon to download it.", upd.Current),
				niifInfo,
			)
		default:
			t.queueBalloon("SCR companion is up to date", fmt.Sprintf("v%s is the newest version.", upd.Current), niifInfo)
		}
	}()
}

func wndProc(hwnd windows.Handle, message uint32, wParam, lParam uintptr) uintptr {
	activeWinMu.Lock()
	t := activeWin
	activeWinMu.Unlock()

	if t != nil {
		if t.taskbarCreated != 0 && message == t.taskbarCreated {
			t.addIcon()
			return 0
		}
		switch message {
		case wmTrayCallback:
			switch lParam {
			case wmLButtonUp:
				shellOpen(strings.TrimRight(t.cfg.SiteURL, "/") + "/realtime")
			case wmRButtonUp:
				t.showMenu()
			}
			return 0
		case wmCommand:
			t.handleCommand(wParam & 0xffff)
			return 0
		case wmRefresh:
			t.updateIcon()
			return 0
		case wmBalloon:
			t.flushBalloons()
			return 0
		case wmQuitTray:
			_, _, _ = procDestroyWindow.Call(uintptr(hwnd))
			return 0
		case wmDestroy:
			_, _, _ = procPostQuitMessage.Call(0)
			return 0
		}
	}
	ret, _, _ := procDefWindowProcW.Call(uintptr(hwnd), uintptr(message), wParam, lParam)
	return ret
}
