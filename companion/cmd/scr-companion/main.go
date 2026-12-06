package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"net"
	"net/http"
	"os"
	"os/signal"
	"runtime"
	"strings"
	"syscall"
	"time"

	"github.com/maksimts-kool/scrshift2/companion/internal/api"
	"github.com/maksimts-kool/scrshift2/companion/internal/applog"
	"github.com/maksimts-kool/scrshift2/companion/internal/roblox"
	"github.com/maksimts-kool/scrshift2/companion/internal/tray"
	"github.com/maksimts-kool/scrshift2/companion/internal/updates"
	"github.com/maksimts-kool/scrshift2/companion/internal/version"
)

const updateInterval = 6 * time.Hour

func main() {
	noTray := flag.Bool("no-tray", false, "run without a system tray icon")
	showVersion := flag.Bool("version", false, "print companion version and exit")
	flag.Parse()

	if *showVersion {
		fmt.Printf("scr-companion v%s (%s/%s)\n", version.Version, runtime.GOOS, runtime.GOARCH)
		return
	}

	useTray := !*noTray && os.Getenv("SCR_NO_TRAY") == ""
	log := applog.New(applog.DefaultPath(), !useTray)
	defer log.Close()

	log.Logf("SCR real-time companion v%s (%s/%s)", version.Version, runtime.GOOS, runtime.GOARCH)

	host := os.Getenv("RT_HOST")
	if host == "" {
		host = "127.0.0.1"
	}
	port := os.Getenv("RT_PORT")
	if port == "" {
		port = "8788"
	}
	addr := net.JoinHostPort(host, port)

	// Replace an instance that's already running (e.g., launched twice or after upgrade).
	replaceExisting(addr)

	var logDirs []string
	if envDir := strings.TrimSpace(os.Getenv("RT_LOG_DIR")); envDir != "" {
		logDirs = []string{envDir}
	}

	var allowOrigins []string
	if raw := os.Getenv("RT_ALLOW_ORIGIN"); raw != "" {
		for _, part := range strings.Split(raw, ",") {
			p := strings.TrimRight(strings.TrimSpace(part), "/")
			if p != "" {
				allowOrigins = append(allowOrigins, p)
			}
		}
	}

	siteURL := os.Getenv("SCR_SITE")
	if siteURL == "" {
		siteURL = version.DefaultSite
	}

	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()

	watcher := roblox.NewWatcher(roblox.WatcherOptions{
		Dirs: logDirs,
		Log:  log.Log,
	})
	updater := updates.NewChecker(version.Version, updates.WithLogger(log.Log))

	apiServer := api.New(api.Options{
		Watcher:      watcher,
		AllowOrigins: allowOrigins,
		Version:      version.Version,
		AppLog:       log.File,
		UpdateState:  updater.Get,
		CheckUpdate:  updater.Check,
		OnQuit: func() {
			log.Log("Quit requested")
			cancel()
		},
		Log: log.Log,
	})

	ln, err := net.Listen("tcp", addr)
	if err != nil {
		log.Logf("Could not listen on %s: %v", addr, err)
		os.Exit(1)
	}

	if opened := log.Open(); opened != "" {
		log.Logf("App log: %s", opened)
	}
	log.Logf("Listening on http://%s", addr)

	httpSrv := &http.Server{
		Handler:           apiServer,
		ReadHeaderTimeout: 5 * time.Second,
	}
	go func() {
		if err := httpSrv.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Logf("HTTP server error: %v", err)
			cancel()
		}
	}()

	watcher.Start()

	if os.Getenv("RT_NO_UPDATE_CHECK") == "" {
		go func() {
			updater.Check(ctx)
			ticker := time.NewTicker(updateInterval)
			defer ticker.Stop()
			for {
				select {
				case <-ctx.Done():
					return
				case <-ticker.C:
					updater.Check(ctx)
				}
			}
		}()
	}

	if useTray {
		err := tray.Run(ctx, tray.Config{
			SiteURL:     siteURL,
			ReleasesURL: version.ReleasesPage,
			Status:      apiServer.Status,
			StartWatch:  watcher.Start,
			CheckUpdate: updater.Check,
			OnQuit:      cancel,
			Log:         log.Log,
		})
		if errors.Is(err, tray.ErrNoTray) {
			log.Log("No system tray detected; running in foreground (Ctrl+C to stop).")
			<-ctx.Done()
		} else if err != nil {
			log.Logf("Tray error: %v", err)
			<-ctx.Done()
		}
	} else {
		fmt.Println(`Open the site and switch "Real time" on — it connects by itself.`)
		fmt.Println("It reads the Roblox log on this PC, so play SCR on this PC too.")
		fmt.Println("Press Ctrl+C to stop.")
		<-ctx.Done()
	}

	log.Log("Shutting down")
	shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer shutdownCancel()
	_ = httpSrv.Shutdown(shutdownCtx)
	watcher.Stop()
}

func replaceExisting(addr string) {
	client := &http.Client{Timeout: 1500 * time.Millisecond}
	resp, err := client.Post("http://"+addr+"/api/rt/quit", "", nil)
	if err != nil {
		return
	}
	_ = resp.Body.Close()

	checkClient := &http.Client{Timeout: 300 * time.Millisecond}
	for i := 0; i < 20; i++ {
		time.Sleep(150 * time.Millisecond)
		r, err := checkClient.Get("http://" + addr + "/api/rt/status")
		if err != nil {
			return
		}
		_ = r.Body.Close()
	}
}
