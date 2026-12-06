//go:build linux

package roblox

import (
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

var (
	digitsRe      = regexp.MustCompile(`^\d+$`)
	linuxRobloxRe = regexp.MustCompile(`(?i)^(sober|RobloxPlayerBet|RobloxPlayerBeta\.exe)$`)
)

// IsRobloxRunning checks /proc/<pid>/comm for Sober or RobloxPlayerBeta.
func IsRobloxRunning() *bool {
	entries, err := os.ReadDir("/proc")
	if err != nil {
		return nil
	}
	found := false
	for _, entry := range entries {
		if !digitsRe.MatchString(entry.Name()) {
			continue
		}
		raw, err := os.ReadFile(filepath.Join("/proc", entry.Name(), "comm"))
		if err != nil {
			continue
		}
		if linuxRobloxRe.MatchString(strings.TrimSpace(string(raw))) {
			found = true
			break
		}
	}
	return &found
}
