//go:build !linux && !windows

package roblox

import (
	"os/exec"
	"runtime"
	"strings"
)

func IsRobloxRunning() *bool {
	if runtime.GOOS == "darwin" {
		out, err := exec.Command("pgrep", "-x", "RobloxPlayer").Output()
		found := err == nil && strings.TrimSpace(string(out)) != ""
		return &found
	}
	return nil
}
