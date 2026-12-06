package applog

import (
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"sync"
	"time"
)

// DefaultPath returns the OS-standard log file path, honoring RT_APP_LOG.
func DefaultPath() string {
	return DefaultPathFor(os.Getenv, runtime.GOOS)
}

// DefaultPathFor computes the default log path for a given OS and env lookup.
func DefaultPathFor(getenv func(string) string, goos string) string {
	if p := getenv("RT_APP_LOG"); p != "" {
		return p
	}
	home, _ := os.UserHomeDir()
	switch goos {
	case "windows":
		base := getenv("LOCALAPPDATA")
		if base == "" {
			base = filepath.Join(home, "AppData", "Local")
		}
		return filepath.Join(base, "SCR-Companion", "companion.log")
	case "darwin":
		return filepath.Join(home, "Library", "Logs", "SCR-Companion", "companion.log")
	default:
		base := getenv("XDG_STATE_HOME")
		if base == "" {
			base = filepath.Join(home, ".local", "state")
		}
		return filepath.Join(base, "scr-companion", "companion.log")
	}
}

// Logger writes timestamped lines to stdout (optional) and a rotated session log file.
// Lines logged before Open() are buffered so a second instance exiting early does not
// rotate the running instance's log file.
type Logger struct {
	mu      sync.Mutex
	path    string
	echo    bool
	opened  bool
	file    *os.File
	fileStr string
	pending []string
}

func New(logPath string, echo bool) *Logger {
	return &Logger{
		path: logPath,
		echo: echo,
	}
}

func (l *Logger) Logf(format string, args ...any) {
	msg := fmt.Sprintf(format, args...)
	l.Log(msg)
}

func (l *Logger) Log(msg string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.echo {
		fmt.Println(msg)
	}
	line := fmt.Sprintf("%s  %s\n", time.Now().UTC().Format("2006-01-02T15:04:05.000Z"), msg)
	if !l.opened {
		l.pending = append(l.pending, line)
		return
	}
	l.writeLocked(line)
}

func (l *Logger) writeLocked(line string) {
	if l.file == nil {
		return
	}
	_, _ = l.file.WriteString(line)
}

// Open rotates the previous session log to *.old.log, opens the new file,
// and flushes buffered startup lines.
func (l *Logger) Open() string {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.opened {
		return l.fileStr
	}
	l.opened = true
	if err := os.MkdirAll(filepath.Dir(l.path), 0o755); err == nil {
		ext := filepath.Ext(l.path)
		old := l.path[:len(l.path)-len(ext)] + ".old" + ext
		if _, err := os.Stat(l.path); err == nil {
			_ = os.Rename(l.path, old)
		}
		if f, err := os.OpenFile(l.path, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644); err == nil {
			l.file = f
			l.fileStr = l.path
		} else if l.echo {
			fmt.Fprintf(os.Stderr, "app log disabled (%s): %v\n", l.path, err)
		}
	}
	for _, line := range l.pending {
		l.writeLocked(line)
	}
	l.pending = nil
	return l.fileStr
}

func (l *Logger) File() string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.fileStr
}

func (l *Logger) Close() {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.file != nil {
		_ = l.file.Close()
		l.file = nil
	}
}
