package updates

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestCompareVersions(t *testing.T) {
	if got := CompareVersions("2.10.0", "2.9.1"); got != 1 {
		t.Fatalf("2.10.0 vs 2.9.1 = %d, want 1", got)
	}
	if got := CompareVersions("2.1", "2.1.0"); got != 0 {
		t.Fatalf("2.1 vs 2.1.0 = %d, want 0", got)
	}
	if got := CompareVersions("1.9.9", "2.0.0"); got != -1 {
		t.Fatalf("1.9.9 vs 2.0.0 = %d, want -1", got)
	}
}

func TestNewestAndChecker(t *testing.T) {
	releases := []Release{
		{TagName: "companion-v3.0.0", Draft: false, Prerelease: true, HTMLURL: "pre"},
		{TagName: "companion-v2.2.0", Draft: true, Prerelease: false, HTMLURL: "draft"},
		{TagName: "v9.0.0", Draft: false, Prerelease: false, HTMLURL: "site"},
		{TagName: "companion-v2.1.1", Draft: false, Prerelease: false, HTMLURL: "u211"},
		{TagName: "companion-v2.0.0", Draft: false, Prerelease: false, HTMLURL: "u200"},
	}

	best := NewestCompanionRelease(releases)
	if best == nil || best.Version != "2.1.1" || best.URL != "u211" {
		t.Fatalf("unexpected newest release: %+v", best)
	}

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(releases)
	}))
	defer srv.Close()

	newer := NewChecker("2.1.0", WithEndpoint(srv.URL)).Check(context.Background())
	if !newer.Available || newer.URL != "u211" {
		t.Fatalf("expected update available to u211, got %+v", newer)
	}

	same := NewChecker("2.1.1", WithEndpoint(srv.URL)).Check(context.Background())
	if same.Available {
		t.Fatalf("expected up to date, got %+v", same)
	}

	errSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusForbidden)
	}))
	defer errSrv.Close()

	failed := NewChecker("2.1.1", WithEndpoint(errSrv.URL)).Check(context.Background())
	if failed.Error == nil || *failed.Error != "GitHub answered 403" {
		t.Fatalf("expected 403 error, got %+v", failed)
	}
}
