package tray

import (
	"context"
	"errors"

	"github.com/maksimts-kool/scrshift2/companion/internal/api"
	"github.com/maksimts-kool/scrshift2/companion/internal/updates"
)

// ErrNoTray is returned when the desktop environment has no system tray host.
var ErrNoTray = errors.New("no system tray available")

// Config wires the tray UI to the companion backend.
type Config struct {
	SiteURL     string
	ReleasesURL string
	Status      func() api.StatusResponse
	StartWatch  func()
	CheckUpdate func(context.Context) updates.State
	OnQuit      func()
	Log         func(string)
}

// Run starts the OS-native system tray and blocks until ctx is cancelled or Quit is clicked.
func Run(ctx context.Context, cfg Config) error {
	return runPlatform(ctx, cfg)
}
