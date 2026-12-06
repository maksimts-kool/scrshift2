package roblox

import (
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"
)

// DefaultLogDirs returns the standard Roblox log directory for the current OS.
func DefaultLogDirs() []string {
	return DefaultLogDirsFor(os.Getenv, runtime.GOOS)
}

func DefaultLogDirsFor(getenv func(string) string, goos string) []string {
	home, _ := os.UserHomeDir()
	switch goos {
	case "windows":
		local := getenv("LOCALAPPDATA")
		if local == "" {
			local = filepath.Join(home, "AppData", "Local")
		}
		return []string{filepath.Join(local, "Roblox", "logs")}
	case "darwin":
		return []string{filepath.Join(home, "Library", "Logs", "Roblox")}
	default:
		// Linux: Sober (Flatpak) writes stock Roblox logs under appData/logs
		return []string{
			filepath.Join(home, ".var", "app", "org.vinegarhq.Sober", "data", "sober", "appData", "logs"),
		}
	}
}

type LogFileInfo struct {
	File  string
	Mtime time.Time
}

// FindLatestLog locates the newest non-Studio .log file across dirs.
func FindLatestLog(dirs []string) *LogFileInfo {
	var best *LogFileInfo
	for _, dir := range dirs {
		entries, err := os.ReadDir(dir)
		if err != nil {
			continue
		}
		for _, entry := range entries {
			name := entry.Name()
			if !strings.HasSuffix(name, ".log") || strings.Contains(strings.ToLower(name), "studio") {
				continue
			}
			full := filepath.Join(dir, name)
			info, err := os.Stat(full)
			if err != nil || info.IsDir() {
				continue
			}
			if best == nil || info.ModTime().After(best.Mtime) {
				best = &LogFileInfo{File: full, Mtime: info.ModTime()}
			}
		}
	}
	return best
}

// Watcher tails the newest Roblox log file and folds it into live state.
type Watcher struct {
	mu            sync.Mutex
	dirs          []string
	logFn         func(string)
	robloxRunning func() *bool

	state       *LogState
	processSeen *bool
	probing     bool
	lastSummary string
	hasSummary  bool
	file        *string
	mtime       *time.Time
	offset      int64
	partial     string
	running     bool
	stopCh      chan struct{}
	errMsg      *string
	lastScan    time.Time
}

type WatcherOptions struct {
	Dirs          []string
	Log           func(string)
	RobloxRunning func() *bool
}

func NewWatcher(opts WatcherOptions) *Watcher {
	dirs := opts.Dirs
	if len(dirs) == 0 {
		dirs = DefaultLogDirs()
	}
	logFn := opts.Log
	if logFn == nil {
		logFn = func(string) {}
	}
	probeFn := opts.RobloxRunning
	if probeFn == nil {
		probeFn = IsRobloxRunning
	}
	return &Watcher{
		dirs:          append([]string(nil), dirs...),
		logFn:         logFn,
		robloxRunning: probeFn,
		state:         NewLogState(),
	}
}

func (w *Watcher) Start() {
	w.mu.Lock()
	if w.running {
		w.mu.Unlock()
		return
	}
	w.running = true
	stopCh := make(chan struct{})
	w.stopCh = stopCh
	dirsJoined := strings.Join(w.dirs, ", ")
	w.mu.Unlock()

	w.logFn("Watching for Roblox logs in " + dirsJoined)
	w.tick()

	go func() {
		ticker := time.NewTicker(1 * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-stopCh:
				return
			case <-ticker.C:
				w.tick()
			}
		}
	}()
}

func (w *Watcher) Stop() {
	w.mu.Lock()
	if !w.running {
		w.mu.Unlock()
		return
	}
	close(w.stopCh)
	w.stopCh = nil
	w.running = false
	w.hasSummary = false
	w.lastSummary = ""
	w.mu.Unlock()

	w.logFn("Stopped reading the Roblox log")
}

func (w *Watcher) robloxNowLocked(now time.Time) *bool {
	if w.mtime != nil && now.Sub(*w.mtime) < freshWindow {
		t := true
		return &t
	}
	if w.processSeen != nil {
		return cloneBoolPtr(w.processSeen)
	}
	if w.mtime == nil {
		return nil
	}
	v := now.Sub(*w.mtime) <= staleWindow
	return &v
}

func (w *Watcher) probe() {
	w.mu.Lock()
	if w.probing {
		w.mu.Unlock()
		return
	}
	w.probing = true
	fn := w.robloxRunning
	w.mu.Unlock()

	go func() {
		res := fn()
		w.mu.Lock()
		w.processSeen = res
		w.probing = false
		w.mu.Unlock()
		w.logChanges()
	}()
}

func (w *Watcher) tick() {
	now := time.Now()
	needScan := false

	w.mu.Lock()
	if w.file == nil || now.Sub(w.lastScan) > 5*time.Second {
		w.lastScan = now
		needScan = true
	}
	dirs := append([]string(nil), w.dirs...)
	curFile := cloneStrPtr(w.file)
	w.mu.Unlock()

	if needScan {
		w.probe()
		if latest := FindLatestLog(dirs); latest != nil {
			if curFile == nil || latest.File != *curFile {
				w.logFn("Reading Roblox log " + latest.File)
				w.mu.Lock()
				f := latest.File
				w.file = &f
				w.offset = 0
				w.partial = ""
				w.state = NewLogState()
				w.mu.Unlock()
			}
		}
	}

	if err := w.readNew(); err != nil {
		w.mu.Lock()
		msg := err.Error()
		w.errMsg = &msg
		w.mu.Unlock()
	} else {
		w.mu.Lock()
		w.errMsg = nil
		w.mu.Unlock()
	}

	w.logChanges()
}

func (w *Watcher) readNew() error {
	w.mu.Lock()
	if w.file == nil {
		w.mu.Unlock()
		return nil
	}
	filePath := *w.file
	offset := w.offset
	partial := w.partial
	w.mu.Unlock()

	info, err := os.Stat(filePath)
	if err != nil {
		return err
	}
	mtime := info.ModTime()
	size := info.Size()

	reset := false
	if size < offset {
		offset = 0
		partial = ""
		reset = true
	}

	var chunk []byte
	if size > offset {
		f, err := os.Open(filePath)
		if err != nil {
			return err
		}
		defer f.Close()
		if _, err := f.Seek(offset, io.SeekStart); err != nil {
			return err
		}
		chunk = make([]byte, size-offset)
		n, err := io.ReadFull(f, chunk)
		if err != nil && err != io.EOF && err != io.ErrUnexpectedEOF {
			return err
		}
		chunk = chunk[:n]
		offset += int64(n)
	}

	w.mu.Lock()
	defer w.mu.Unlock()
	if w.file == nil || *w.file != filePath {
		return nil
	}
	w.mtime = &mtime
	if reset {
		w.state = NewLogState()
	}
	w.offset = offset
	if len(chunk) == 0 {
		w.partial = partial
		return nil
	}

	text := partial + string(chunk)
	text = strings.ReplaceAll(text, "\r\n", "\n")
	lines := strings.Split(text, "\n")
	if len(lines) > 0 {
		w.partial = lines[len(lines)-1]
		lines = lines[:len(lines)-1]
	} else {
		w.partial = ""
	}
	for _, line := range lines {
		if ev := ParseLogLine(line); ev != nil {
			w.state.ApplyEvent(ev)
		}
	}
	return nil
}

func (w *Watcher) logChanges() {
	st := w.GetStatus()
	summary := StatusSummary(st)

	w.mu.Lock()
	if w.hasSummary && summary == w.lastSummary {
		w.mu.Unlock()
		return
	}
	if !w.running && st.Phase == "stopped" && !w.hasSummary {
		w.mu.Unlock()
		return
	}
	w.lastSummary = summary
	w.hasSummary = true
	dirsJoined := strings.Join(w.dirs, ", ")
	w.mu.Unlock()

	extra := ""
	switch {
	case st.Phase == "no-log":
		extra = " (looked in " + dirsJoined + ")"
	case st.Phase == "ready" && st.UserID != nil:
		extra = fmt.Sprintf(" (Roblox user %d)", *st.UserID)
	}
	w.logFn("Status: " + summary + extra)
}

func (w *Watcher) GetStatus() WatcherStatus {
	w.mu.Lock()
	defer w.mu.Unlock()
	now := time.Now()
	rob := w.robloxNowLocked(now)
	feed := w.state.Snapshot(SnapshotOptions{
		LogFile: w.file,
		Mtime:   w.mtime,
		Now:     now,
		Roblox:  rob,
	})
	phase := "stopped"
	if w.running {
		switch {
		case w.errMsg != nil:
			phase = "error"
		case w.file == nil:
			phase = "no-log"
		case !feed.InGame:
			phase = "waiting"
		default:
			phase = "ready"
		}
	}
	dirs := make([]string, len(w.dirs))
	copy(dirs, w.dirs)
	return WatcherStatus{
		Phase:      phase,
		LogFile:    cloneStrPtr(w.file),
		LogDirs:    dirs,
		UserID:     cloneInt64Ptr(feed.UserID),
		InGame:     feed.InGame,
		Stale:      feed.Stale,
		LastLineAt: cloneStrPtr(feed.LastLineAt),
		Error:      cloneStrPtr(w.errMsg),
		Roblox:     cloneBoolPtr(rob),
		InScr:      w.state.InGame && w.state.Scr,
	}
}

func (w *Watcher) GetFeed() Feed {
	w.mu.Lock()
	defer w.mu.Unlock()
	now := time.Now()
	return w.state.Snapshot(SnapshotOptions{
		LogFile: w.file,
		Mtime:   w.mtime,
		Now:     now,
		Roblox:  w.robloxNowLocked(now),
	})
}
