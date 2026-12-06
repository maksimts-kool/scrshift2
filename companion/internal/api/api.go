package api

import (
	"context"
	"encoding/json"
	"net/http"
	"regexp"
	"strings"
	"sync"

	"github.com/maksimts-kool/scrshift2/companion/internal/roblox"
	"github.com/maksimts-kool/scrshift2/companion/internal/updates"
)

var (
	localOrigins = []*regexp.Regexp{
		regexp.MustCompile(`(?i)^https?://localhost(:\d+)?$`),
		regexp.MustCompile(`(?i)^https?://127\.0\.0\.1(:\d+)?$`),
	}
	vercelOrigin = regexp.MustCompile(`(?i)^https://[a-z0-9-]+(\.[a-z0-9-]+)*\.vercel\.app$`)
)

// StatusResponse matches RtStatus in src/lib/realtime.ts.
type StatusResponse struct {
	roblox.WatcherStatus
	Summary string         `json:"summary"`
	Version string         `json:"version,omitempty"`
	AppLog  *string        `json:"appLog"`
	Update  *updates.State `json:"update,omitempty"`
}

type FeedResponse struct {
	Status StatusResponse `json:"status"`
	Feed   roblox.Feed    `json:"feed"`
}

type Options struct {
	Watcher      *roblox.Watcher
	AllowOrigins []string
	Version      string
	AppLog       func() string
	UpdateState  func() updates.State
	CheckUpdate  func(context.Context) updates.State
	OnQuit       func()
	Log          func(string)
}

type Server struct {
	opts        Options
	mu          sync.Mutex
	seenOrigins map[string]bool
}

func New(opts Options) *Server {
	if opts.Log == nil {
		opts.Log = func(string) {}
	}
	return &Server{
		opts:        opts,
		seenOrigins: make(map[string]bool),
	}
}

func (s *Server) originAllowed(origin string) bool {
	for _, re := range localOrigins {
		if re.MatchString(origin) {
			return true
		}
	}
	if len(s.opts.AllowOrigins) > 0 {
		for _, a := range s.opts.AllowOrigins {
			if a == origin {
				return true
			}
		}
		return false
	}
	return vercelOrigin.MatchString(origin)
}

func (s *Server) Status() StatusResponse {
	st := s.opts.Watcher.GetStatus()
	resp := StatusResponse{
		WatcherStatus: st,
		Summary:       roblox.StatusSummary(st),
		Version:       s.opts.Version,
	}
	if s.opts.AppLog != nil {
		if f := s.opts.AppLog(); f != "" {
			resp.AppLog = &f
		}
	}
	if s.opts.UpdateState != nil {
		u := s.opts.UpdateState()
		resp.Update = &u
	}
	return resp
}

func writeJSON(w http.ResponseWriter, code int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(body)
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if !strings.HasPrefix(r.URL.Path, "/api/rt/") {
		w.Header().Set("Content-Type", "text/plain")
		w.WriteHeader(http.StatusNotFound)
		_, _ = w.Write([]byte("scrshift2 real-time companion — endpoints live under /api/rt/"))
		return
	}

	origin := r.Header.Get("Origin")
	if origin != "" {
		if !s.originAllowed(origin) {
			s.opts.Log("Refused a request from " + origin + " (not an allowed site)")
			writeJSON(w, http.StatusForbidden, map[string]string{"error": "origin " + origin + " not allowed"})
			return
		}
		w.Header().Set("Access-Control-Allow-Origin", origin)
		w.Header().Set("Vary", "Origin")
		s.mu.Lock()
		if !s.seenOrigins[origin] {
			s.seenOrigins[origin] = true
			s.mu.Unlock()
			s.opts.Log("Site connected from " + origin)
		} else {
			s.mu.Unlock()
		}
	}

	if r.Method == http.MethodOptions {
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
		reqHeaders := r.Header.Get("Access-Control-Request-Headers")
		if reqHeaders == "" {
			reqHeaders = "Content-Type"
		}
		w.Header().Set("Access-Control-Allow-Headers", reqHeaders)
		if r.Header.Get("Access-Control-Request-Private-Network") == "true" {
			w.Header().Set("Access-Control-Allow-Private-Network", "true")
		}
		w.Header().Set("Access-Control-Max-Age", "600")
		w.WriteHeader(http.StatusNoContent)
		return
	}

	switch {
	case r.URL.Path == "/api/rt/status" && r.Method == http.MethodGet:
		writeJSON(w, http.StatusOK, s.Status())
	case r.URL.Path == "/api/rt/start" && r.Method == http.MethodPost:
		s.opts.Watcher.Start()
		writeJSON(w, http.StatusOK, s.Status())
	case r.URL.Path == "/api/rt/stop" && r.Method == http.MethodPost:
		s.opts.Watcher.Stop()
		writeJSON(w, http.StatusOK, s.Status())
	case r.URL.Path == "/api/rt/feed" && r.Method == http.MethodGet:
		writeJSON(w, http.StatusOK, FeedResponse{
			Status: s.Status(),
			Feed:   s.opts.Watcher.GetFeed(),
		})
	case r.URL.Path == "/api/rt/update-check" && r.Method == http.MethodPost && s.opts.CheckUpdate != nil:
		s.opts.CheckUpdate(r.Context())
		writeJSON(w, http.StatusOK, s.Status())
	case r.URL.Path == "/api/rt/quit" && r.Method == http.MethodPost && s.opts.OnQuit != nil && origin == "":
		writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
		go s.opts.OnQuit()
	default:
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "unknown /api/rt endpoint"})
	}
}
