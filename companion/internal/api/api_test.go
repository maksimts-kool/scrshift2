package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/maksimts-kool/scrshift2/companion/internal/roblox"
)

func TestAPIOriginsAndEndpoints(t *testing.T) {
	quitCalled := make(chan struct{}, 1)
	w := roblox.NewWatcher(roblox.WatcherOptions{Dirs: []string{t.TempDir()}})
	defer w.Stop()

	srv := New(Options{
		Watcher: w,
		Version: "3.0",
		OnQuit:  func() { quitCalled <- struct{}{} },
	})

	// Disallowed origin -> 403
	req := httptest.NewRequest(http.MethodGet, "/api/rt/status", nil)
	req.Header.Set("Origin", "https://evil.example.com")
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for disallowed origin, got %d", rec.Code)
	}

	// Allowed Vercel origin + Private Network Access preflight
	optReq := httptest.NewRequest(http.MethodOptions, "/api/rt/status", nil)
	optReq.Header.Set("Origin", "https://scrshift2.vercel.app")
	optReq.Header.Set("Access-Control-Request-Private-Network", "true")
	optRec := httptest.NewRecorder()
	srv.ServeHTTP(optRec, optReq)
	if optRec.Code != http.StatusNoContent {
		t.Fatalf("expected 204 for preflight, got %d", optRec.Code)
	}
	if optRec.Header().Get("Access-Control-Allow-Private-Network") != "true" {
		t.Fatalf("expected Access-Control-Allow-Private-Network header")
	}

	// Status returns version and summary
	stReq := httptest.NewRequest(http.MethodGet, "/api/rt/status", nil)
	stReq.Header.Set("Origin", "http://localhost:5173")
	stRec := httptest.NewRecorder()
	srv.ServeHTTP(stRec, stReq)
	if stRec.Code != http.StatusOK {
		t.Fatalf("expected 200 for status, got %d", stRec.Code)
	}
	var st StatusResponse
	if err := json.Unmarshal(stRec.Body.Bytes(), &st); err != nil {
		t.Fatal(err)
	}
	if st.Version != "3.0" || st.Summary != "Not started" {
		t.Fatalf("unexpected status: %+v", st)
	}

	// /quit rejected when Origin header is present (browser)
	qBrowser := httptest.NewRequest(http.MethodPost, "/api/rt/quit", nil)
	qBrowser.Header.Set("Origin", "http://localhost:5173")
	qBrowserRec := httptest.NewRecorder()
	srv.ServeHTTP(qBrowserRec, qBrowser)
	if qBrowserRec.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for browser /quit, got %d", qBrowserRec.Code)
	}

	// /quit accepted without Origin header
	qLocal := httptest.NewRequest(http.MethodPost, "/api/rt/quit", nil)
	qLocalRec := httptest.NewRecorder()
	srv.ServeHTTP(qLocalRec, qLocal)
	if qLocalRec.Code != http.StatusOK {
		t.Fatalf("expected 200 for local /quit, got %d", qLocalRec.Code)
	}
	<-quitCalled
}
