package roblox

// TrainEvent matches LogTrainEvent in src/lib/realtime.ts.
type TrainEvent struct {
	At      string  `json:"at"`
	Kind    string  `json:"kind"`
	Station *string `json:"station"`
}

// Journey matches LogJourney in src/lib/realtime.ts.
type Journey struct {
	ID          string       `json:"id"`
	TrainID     string       `json:"trainId"`
	Destination *string      `json:"destination"`
	Operator    *string      `json:"operator"`
	CallingAt   []string     `json:"callingAt"` // nil serializes as null, matching JS
	NextStation *string      `json:"nextStation"`
	Terminus    *string      `json:"terminus"`
	Events      []TrainEvent `json:"events"`
	FirstAt     string       `json:"firstAt"`
	LastAt      string       `json:"lastAt"`
}

// Board matches LogBoard in src/lib/realtime.ts.
type Board struct {
	At          string   `json:"at"`
	Station     string   `json:"station"`
	Kind        string   `json:"kind"`
	Platform    *string  `json:"platform"`
	Time        *string  `json:"time"`
	Operator    *string  `json:"operator"`
	Destination *string  `json:"destination"`
	Via         *string  `json:"via"`
	CallingAt   []string `json:"callingAt"`
	Cars        *int     `json:"cars"`
	Reason      *string  `json:"reason"`
	Raw         string   `json:"raw"`
}

// Feed matches LogFeed in src/lib/realtime.ts.
type Feed struct {
	LogFile    *string   `json:"logFile"`
	InGame     bool      `json:"inGame"`
	Stale      bool      `json:"stale"`
	PlaceID    *int64    `json:"placeId"`
	UserID     *int64    `json:"userId"`
	LastLineAt *string   `json:"lastLineAt"`
	CapturedAt string    `json:"capturedAt"`
	Trains     []Journey `json:"trains"`
	Boards     []Board   `json:"boards"`
}

// WatcherStatus holds the core watcher status fields (extended by the API layer).
type WatcherStatus struct {
	Phase      string   `json:"phase"`
	LogFile    *string  `json:"logFile"`
	LogDirs    []string `json:"logDirs"`
	UserID     *int64   `json:"userId"`
	InGame     bool     `json:"inGame"`
	Stale      bool     `json:"stale"`
	LastLineAt *string  `json:"lastLineAt"`
	Error      *string  `json:"error"`
	Roblox     *bool    `json:"roblox"`
	InScr      bool     `json:"inScr"`
}

type ParsedOnboard struct {
	Kind        string
	Station     *string
	Destination *string
	NextStation *string
	CallingAt   []string
	Operator    *string
	Terminates  bool
}

type ParsedStation struct {
	Station     string
	Kind        string
	Platform    *string
	Time        *string
	Operator    *string
	Destination *string
	Via         *string
	CallingAt   []string
	Cars        *int
	Reason      *string
	Raw         string
}

type LogEvent struct {
	Type    string // "onboard", "station", "join", "user", "scr", "leave"
	At      string
	TrainID string
	PlaceID int64
	UserID  int64
	Onboard *ParsedOnboard
	Station *ParsedStation
}

func strPtr(s string) *string {
	return &s
}

func cloneStrPtr(p *string) *string {
	if p == nil {
		return nil
	}
	v := *p
	return &v
}

func cloneInt64Ptr(p *int64) *int64 {
	if p == nil {
		return nil
	}
	v := *p
	return &v
}

func cloneIntPtr(p *int) *int {
	if p == nil {
		return nil
	}
	v := *p
	return &v
}

func cloneBoolPtr(p *bool) *bool {
	if p == nil {
		return nil
	}
	v := *p
	return &v
}
