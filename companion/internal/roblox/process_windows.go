//go:build windows

package roblox

import (
	"strings"
	"unsafe"

	"golang.org/x/sys/windows"
)

// IsRobloxRunning checks running Windows processes natively via Toolhelp32 snapshot.
func IsRobloxRunning() *bool {
	snap, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return nil
	}
	defer windows.CloseHandle(snap)

	var pe windows.ProcessEntry32
	pe.Size = uint32(unsafe.Sizeof(pe))
	if err := windows.Process32First(snap, &pe); err != nil {
		return nil
	}
	found := false
	for {
		name := windows.UTF16ToString(pe.ExeFile[:])
		if strings.EqualFold(name, "RobloxPlayerBeta.exe") {
			found = true
			break
		}
		if err := windows.Process32Next(snap, &pe); err != nil {
			break
		}
	}
	return &found
}
