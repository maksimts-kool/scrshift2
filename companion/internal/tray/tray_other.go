//go:build !linux && !windows

package tray

import "context"

func runPlatform(ctx context.Context, cfg Config) error {
	return ErrNoTray
}
