package updates

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/maksimts-kool/scrshift2/companion/internal/version"
)

// State matches RtUpdate in src/lib/realtime.ts.
type State struct {
	Current   string  `json:"current"`
	Latest    *string `json:"latest"`
	Available bool    `json:"available"`
	URL       string  `json:"url"`
	CheckedAt *string `json:"checkedAt"`
	Checking  bool    `json:"checking"`
	Error     *string `json:"error"`
}

type Release struct {
	TagName    string `json:"tag_name"`
	Draft      bool   `json:"draft"`
	Prerelease bool   `json:"prerelease"`
	HTMLURL    string `json:"html_url"`
}

type Newest struct {
	Version string
	URL     string
}

var tagRe = regexp.MustCompile(`^companion-v(\d+(?:\.\d+)*)$`)

// CompareVersions compares dotted numeric versions ("2.10.0" > "2.9.1").
func CompareVersions(a, b string) int {
	pa := strings.Split(a, ".")
	pb := strings.Split(b, ".")
	n := len(pa)
	if len(pb) > n {
		n = len(pb)
	}
	for i := 0; i < n; i++ {
		var va, vb int
		if i < len(pa) {
			va, _ = strconv.Atoi(pa[i])
		}
		if i < len(pb) {
			vb, _ = strconv.Atoi(pb[i])
		}
		if va < vb {
			return -1
		}
		if va > vb {
			return 1
		}
	}
	return 0
}

// NewestCompanionRelease picks the newest non-draft, non-prerelease companion-v* tag.
func NewestCompanionRelease(releases []Release) *Newest {
	var best *Newest
	for _, r := range releases {
		m := tagRe.FindStringSubmatch(r.TagName)
		if m == nil || r.Draft || r.Prerelease {
			continue
		}
		if best == nil || CompareVersions(m[1], best.Version) > 0 {
			u := r.HTMLURL
			if u == "" {
				u = version.ReleasesPage + "/tag/" + r.TagName
			}
			best = &Newest{Version: m[1], URL: u}
		}
	}
	return best
}

type Checker struct {
	mu       sync.Mutex
	repo     string
	client   *http.Client
	endpoint string
	logFn    func(string)
	state    State
	inflight chan struct{}
}

type Option func(*Checker)

func WithRepo(repo string) Option {
	return func(c *Checker) { c.repo = repo }
}

func WithHTTPClient(client *http.Client) Option {
	return func(c *Checker) { c.client = client }
}

func WithEndpoint(endpoint string) Option {
	return func(c *Checker) { c.endpoint = endpoint }
}

func WithLogger(fn func(string)) Option {
	return func(c *Checker) {
		if fn != nil {
			c.logFn = fn
		}
	}
}

func NewChecker(current string, opts ...Option) *Checker {
	c := &Checker{
		repo:   version.ReleasesRepo,
		client: &http.Client{Timeout: 10 * time.Second},
		logFn:  func(string) {},
		state: State{
			Current: current,
			URL:     version.ReleasesPage,
		},
	}
	for _, o := range opts {
		o(c)
	}
	if c.endpoint == "" {
		c.endpoint = fmt.Sprintf("https://api.github.com/repos/%s/releases?per_page=30", c.repo)
	}
	return c
}

func (c *Checker) Get() State {
	c.mu.Lock()
	defer c.mu.Unlock()
	return cloneState(c.state)
}

func cloneState(s State) State {
	out := s
	if s.Latest != nil {
		v := *s.Latest
		out.Latest = &v
	}
	if s.CheckedAt != nil {
		v := *s.CheckedAt
		out.CheckedAt = &v
	}
	if s.Error != nil {
		v := *s.Error
		out.Error = &v
	}
	return out
}

// Check runs an update check (joining an in-flight one if already running).
func (c *Checker) Check(ctx context.Context) State {
	c.mu.Lock()
	if c.inflight != nil {
		ch := c.inflight
		c.mu.Unlock()
		select {
		case <-ch:
		case <-ctx.Done():
		}
		return c.Get()
	}
	ch := make(chan struct{})
	c.inflight = ch
	c.state.Checking = true
	current := c.state.Current
	c.mu.Unlock()

	defer func() {
		c.mu.Lock()
		c.state.Checking = false
		now := time.Now().UTC().Format("2006-01-02T15:04:05.000Z")
		c.state.CheckedAt = &now
		c.inflight = nil
		close(ch)
		c.mu.Unlock()
	}()

	reqCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, c.endpoint, nil)
	if err != nil {
		c.setError(err.Error())
		return c.Get()
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("User-Agent", "scr-companion/"+current)

	resp, err := c.client.Do(req)
	if err != nil {
		msg := err.Error()
		if errors.Is(err, context.DeadlineExceeded) {
			msg = "GitHub didn't answer"
		}
		c.setError(msg)
		return c.Get()
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		c.setError(fmt.Sprintf("GitHub answered %d", resp.StatusCode))
		return c.Get()
	}

	var releases []Release
	if err := json.NewDecoder(resp.Body).Decode(&releases); err != nil {
		c.setError(err.Error())
		return c.Get()
	}

	newest := NewestCompanionRelease(releases)
	c.mu.Lock()
	if newest != nil {
		v := newest.Version
		c.state.Latest = &v
		c.state.Available = CompareVersions(newest.Version, current) > 0
		c.state.URL = newest.URL
	} else {
		c.state.Latest = nil
		c.state.Available = false
		c.state.URL = version.ReleasesPage
	}
	c.state.Error = nil
	avail := c.state.Available
	latestStr := ""
	if c.state.Latest != nil {
		latestStr = *c.state.Latest
	}
	urlStr := c.state.URL
	c.mu.Unlock()

	if avail {
		c.logFn(fmt.Sprintf("Update available: v%s (this is v%s) - %s", latestStr, current, urlStr))
	} else if latestStr != "" {
		c.logFn(fmt.Sprintf("Up to date (v%s, newest release v%s)", current, latestStr))
	} else {
		c.logFn(fmt.Sprintf("Up to date (v%s)", current))
	}
	return c.Get()
}

func (c *Checker) setError(msg string) {
	c.mu.Lock()
	e := msg
	c.state.Error = &e
	c.mu.Unlock()
	c.logFn("Update check failed: " + msg)
}
