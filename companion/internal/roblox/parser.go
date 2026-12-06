package roblox

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"time"
)

const (
	// SCRPlaceID is Stepford County Railway's main Roblox place ID.
	SCRPlaceID int64 = 696347899

	keepWindow    = 4 * time.Hour
	journeyGap    = 30 * time.Minute
	staleWindow   = 3 * time.Minute
	freshWindow   = 1 * time.Minute
	maxEvents     = 300
	maxBoards     = 500
)

var (
	lineRe        = regexp.MustCompile(`^(?:info: Roblox: )?(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z),[^[]*\[FLog::(\w+)\]\s?(.*)$`)
	onboardRe     = regexp.MustCompile(`(?i)^Playing onboard announcement on \{([0-9a-f-]+)\}: (.*)$`)
	stationRe     = regexp.MustCompile(`^Playing station announcement on (.+?): (.*)$`)
	joinRe        = regexp.MustCompile(`! Joining game '[^']*' place (\d+)`)
	userRe        = regexp.MustCompile(`(?i)\bplaceid:(\d+), userid:(\d+)`)
	scrRe         = regexp.MustCompile(`^(\[SCR_SETUP\]|SCR Version)`)
	disconnectRe  = regexp.MustCompile(`(?i)Client:Disconnect|Disconnection Notification`)
	trainToRe     = regexp.MustCompile(`^TrainTo([A-Z])?$`)
	numRe         = regexp.MustCompile(`^Number(\d+)$`)
	cancelRe      = regexp.MustCompile(`(?i)Cancel`)
	delayRe       = regexp.MustCompile(`(?i)Delay|Late`)
	platformRe    = regexp.MustCompile(`^Platform[0-9A-Z]+$`)
	operatorToRe  = regexp.MustCompile(`^[A-Z][A-Za-z]*To$`)
	carsRe        = regexp.MustCompile(`^(\d+)Car$`)
	nonAlnumRe    = regexp.MustCompile(`[^a-z0-9]`)
)

func tokens(s string) []string {
	parts := strings.Split(s, "/")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		p = strings.TrimSpace(p)
		if p != "" {
			out = append(out, p)
		}
	}
	return out
}

func isSep(t string) bool {
	return t == "." || t == ","
}

func indexOf(toks []string, key string) int {
	for i, t := range toks {
		if t == key {
			return i
		}
	}
	return -1
}

func listAfter(toks []string, key string) []string {
	i := indexOf(toks, key)
	if i < 0 {
		return nil
	}
	out := make([]string, 0)
	for j := i + 1; j < len(toks); j++ {
		t := toks[j]
		if t == "." {
			break
		}
		if t == "," || t == "And" || t == "Only" {
			continue
		}
		out = append(out, t)
	}
	return out
}

func after(toks []string, key string) *string {
	i := indexOf(toks, key)
	if i < 0 {
		return nil
	}
	for j := i + 1; j < len(toks); j++ {
		if !isSep(toks[j]) {
			return strPtr(toks[j])
		}
	}
	return nil
}

// ParseOnboard parses an onboard announcement payload into structured fields.
func ParseOnboard(text string) ParsedOnboard {
	t := tokens(text)
	out := ParsedOnboard{
		Kind:        "other",
		NextStation: after(t, "NextStation"),
		CallingAt:   listAfter(t, "CallingAt"),
	}
	for _, x := range t {
		if x == "FinishesJourney" || strings.HasPrefix(x, "Terminat") {
			out.Terminates = true
			break
		}
	}
	if len(t) > 0 {
		switch t[0] {
		case "Approaching":
			out.Kind = "approaching"
			if len(t) > 1 {
				out.Station = strPtr(t[1])
			}
		case "ThisIs":
			out.Kind = "at"
			if len(t) > 1 {
				out.Station = strPtr(t[1])
			}
		}
	}

	destIdx := -1
	for i, x := range t {
		if x == "TrainFor" || trainToRe.MatchString(x) {
			destIdx = i
			break
		}
	}
	if destIdx >= 0 {
		if destIdx+1 < len(t) {
			out.Destination = strPtr(t[destIdx+1])
		}
		if m := trainToRe.FindStringSubmatch(t[destIdx]); m != nil && m[1] != "" {
			out.Operator = strPtr(m[1])
		}
		if out.Kind == "other" && destIdx == 0 {
			out.Kind = "departed"
		}
	}
	return out
}

func timeAfter(toks []string, keys []string) *string {
	i := -1
	for idx, x := range toks {
		for _, k := range keys {
			if x == k {
				i = idx
				break
			}
		}
		if i >= 0 {
			break
		}
	}
	if i < 0 {
		return nil
	}
	var nums []int
	for j := i + 1; j < len(toks); j++ {
		if m := numRe.FindStringSubmatch(toks[j]); m != nil {
			n, _ := strconv.Atoi(m[1])
			nums = append(nums, n)
		} else if toks[j] == "Hundred" || toks[j] == "OClock" {
			nums = append(nums, 0)
		} else if len(nums) > 0 {
			break
		}
	}
	if len(nums) == 0 || nums[0] > 23 {
		return nil
	}
	min := 0
	for _, n := range nums[1:] {
		min += n
	}
	if min > 59 {
		return nil
	}
	return strPtr(fmt.Sprintf("%02d:%02d", nums[0], min))
}

// ParseStation parses a station/platform announcement into a board fact.
func ParseStation(station, text string) ParsedStation {
	t := tokens(text)
	kind := "other"
	has := func(val string) bool { return indexOf(t, val) >= 0 }
	anyMatch := func(fn func(string) bool) bool {
		for _, x := range t {
			if fn(x) {
				return true
			}
		}
		return false
	}

	switch {
	case has("PlatformAlteration"):
		kind = "alteration"
	case anyMatch(cancelRe.MatchString):
		kind = "cancelled"
	case anyMatch(delayRe.MatchString):
		kind = "delayed"
	case has("DoesNotStop"):
		kind = "passing"
	case anyMatch(func(x string) bool { return strings.HasPrefix(x, "TerminatesHere") }):
		kind = "terminating"
	case has("CallingAt") || has("ForThe"):
		kind = "departure"
	}

	var platform *string
	var platTok string
	if now := after(t, "NowDepartFrom"); now != nil && strings.HasPrefix(*now, "Platform") {
		platTok = *now
	} else {
		for _, x := range t {
			if platformRe.MatchString(x) && x != "PlatformAlteration" {
				platTok = x
				break
			}
		}
	}
	if platTok != "" {
		platform = strPtr(strings.TrimPrefix(platTok, "Platform"))
	}

	var operator, destination *string
	for i, x := range t {
		if operatorToRe.MatchString(x) && x != "ChangeHereForServicesTo" && !strings.HasPrefix(x, "Train") {
			operator = strPtr(x[:len(x)-2])
			if i+1 < len(t) {
				destination = strPtr(t[i+1])
			}
			break
		}
	}

	var cars *int
	for _, x := range t {
		if m := carsRe.FindStringSubmatch(x); m != nil {
			n, _ := strconv.Atoi(m[1])
			cars = &n
			break
		}
	}

	var reason *string
	if rIdx := indexOf(t, "ThisIsDueTo"); rIdx >= 0 && rIdx+1 < len(t) {
		reason = strPtr(t[rIdx+1])
	}

	calling := listAfter(t, "CallingAt")
	if calling == nil {
		calling = []string{}
	}

	return ParsedStation{
		Station:     station,
		Kind:        kind,
		Platform:    platform,
		Time:        timeAfter(t, []string{"ForThe", "The", "IsThe"}),
		Operator:    operator,
		Destination: destination,
		Via:         after(t, "Via"),
		CallingAt:   calling,
		Cars:        cars,
		Reason:      reason,
		Raw:         text,
	}
}

// ParseLogLine parses one Roblox/Sober log line into a typed event, or nil.
func ParseLogLine(line string) *LogEvent {
	m := lineRe.FindStringSubmatch(line)
	if m == nil {
		return nil
	}
	at, channel, msg := m[1], m[2], m[3]
	if r := onboardRe.FindStringSubmatch(msg); r != nil {
		p := ParseOnboard(r[2])
		return &LogEvent{Type: "onboard", At: at, TrainID: r[1], Onboard: &p}
	}
	if r := stationRe.FindStringSubmatch(msg); r != nil {
		p := ParseStation(r[1], r[2])
		return &LogEvent{Type: "station", At: at, Station: &p}
	}
	if r := joinRe.FindStringSubmatch(msg); r != nil {
		id, _ := strconv.ParseInt(r[1], 10, 64)
		return &LogEvent{Type: "join", At: at, PlaceID: id}
	}
	if r := userRe.FindStringSubmatch(msg); r != nil {
		pid, _ := strconv.ParseInt(r[1], 10, 64)
		uid, _ := strconv.ParseInt(r[2], 10, 64)
		return &LogEvent{Type: "user", At: at, PlaceID: pid, UserID: uid}
	}
	if scrRe.MatchString(msg) {
		return &LogEvent{Type: "scr", At: at}
	}
	if channel == "Network" && disconnectRe.MatchString(msg) {
		return &LogEvent{Type: "leave", At: at}
	}
	return nil
}

// ---------- folding events into journeys ----------

func norm(s string) string {
	return nonAlnumRe.ReplaceAllString(strings.ToLower(s), "")
}

func normPtr(p *string) string {
	if p == nil {
		return ""
	}
	return norm(*p)
}

func parseISO(s string) time.Time {
	t, err := time.Parse(time.RFC3339Nano, s)
	if err != nil {
		return time.Time{}
	}
	return t
}

// LogState holds the accumulated state parsed from the active Roblox log.
type LogState struct {
	InGame     bool
	Scr        bool
	PlaceID    *int64
	UserID     *int64
	LastLineAt *string
	trainOrder []string
	trains     map[string][]*Journey
	boards     []Board
}

func NewLogState() *LogState {
	return &LogState{
		trains: make(map[string][]*Journey),
		boards: make([]Board, 0),
	}
}

func departedFrom(journeys []*Journey) *string {
	var ev []TrainEvent
	for _, j := range journeys {
		ev = append(ev, j.Events...)
	}
	lastDep := -1
	for k := len(ev) - 1; k >= 0; k-- {
		if ev[k].Kind == "departed" {
			lastDep = k
			break
		}
	}
	var seg []TrainEvent
	for _, e := range ev[lastDep+1:] {
		if e.Station != nil && *e.Station != "" {
			seg = append(seg, e)
		}
	}
	for k := len(seg) - 1; k >= 0; k-- {
		if seg[k].Kind == "at" {
			return cloneStrPtr(seg[k].Station)
		}
	}
	if len(seg) > 0 {
		return cloneStrPtr(seg[0].Station)
	}
	return nil
}

func (s *LogState) applyOnboard(at, trainID string, e *ParsedOnboard) {
	list, ok := s.trains[trainID]
	if !ok {
		s.trainOrder = append(s.trainOrder, trainID)
	}
	var cur *Journey
	if len(list) > 0 {
		cur = list[len(list)-1]
	}
	prevStation := departedFrom(list)

	reachedTerminus := false
	if cur != nil && cur.Terminus != nil {
		tn := norm(*cur.Terminus)
		for _, x := range cur.Events {
			if normPtr(x.Station) == tn {
				reachedTerminus = true
				break
			}
		}
	}

	fresh := cur == nil ||
		parseISO(at).Sub(parseISO(cur.LastAt)) > journeyGap ||
		(e.Destination != nil && cur.Destination != nil && norm(*e.Destination) != norm(*cur.Destination)) ||
		(reachedTerminus &&
			!(e.Station != nil && norm(*e.Station) == norm(*cur.Terminus)) &&
			!(e.Destination != nil && norm(*e.Destination) == norm(*cur.Terminus)))

	if fresh {
		cur = &Journey{
			ID:      trainID + "@" + at,
			TrainID: trainID,
			Events:  make([]TrainEvent, 0),
			FirstAt: at,
			LastAt:  at,
		}
		list = append(list, cur)
		s.trains[trainID] = list
	}

	if e.Destination != nil {
		cur.Destination = cloneStrPtr(e.Destination)
	}
	if e.Operator != nil {
		cur.Operator = cloneStrPtr(e.Operator)
	}
	if len(e.CallingAt) > 0 {
		cp := make([]string, len(e.CallingAt))
		copy(cp, e.CallingAt)
		cur.CallingAt = cp
	}
	if e.NextStation != nil {
		cur.NextStation = cloneStrPtr(e.NextStation)
	}
	if e.Terminates && e.Station != nil {
		cur.Terminus = cloneStrPtr(e.Station)
	}
	if e.Kind == "approaching" && e.Station != nil && cur.Destination != nil &&
		norm(*e.Station) == norm(*cur.Destination) {
		cur.Terminus = cloneStrPtr(e.Station)
	}
	if e.Kind != "other" {
		st := cloneStrPtr(e.Station)
		if e.Kind == "departed" {
			st = prevStation
		}
		cur.Events = append(cur.Events, TrainEvent{At: at, Kind: e.Kind, Station: st})
		if len(cur.Events) > maxEvents {
			cur.Events = cur.Events[len(cur.Events)-maxEvents:]
		}
	}
	cur.LastAt = at
}

// ApplyEvent folds one parsed log event into the state.
func (s *LogState) ApplyEvent(e *LogEvent) {
	if e == nil {
		return
	}
	s.LastLineAt = strPtr(e.At)
	enterScr := func() {
		s.InGame = true
		s.Scr = true
	}
	switch e.Type {
	case "join":
		s.InGame = true
		pid := e.PlaceID
		s.PlaceID = &pid
		s.Scr = pid == SCRPlaceID
		s.trains = make(map[string][]*Journey)
		s.trainOrder = nil
		s.boards = make([]Board, 0)
	case "user":
		uid := e.UserID
		s.UserID = &uid
	case "scr":
		enterScr()
	case "leave":
		s.InGame = false
	case "onboard":
		enterScr()
		if e.Onboard != nil {
			s.applyOnboard(e.At, e.TrainID, e.Onboard)
		}
	case "station":
		enterScr()
		if e.Station != nil {
			st := e.Station
			calling := make([]string, len(st.CallingAt))
			copy(calling, st.CallingAt)
			s.boards = append(s.boards, Board{
				At:          e.At,
				Station:     st.Station,
				Kind:        st.Kind,
				Platform:    cloneStrPtr(st.Platform),
				Time:        cloneStrPtr(st.Time),
				Operator:    cloneStrPtr(st.Operator),
				Destination: cloneStrPtr(st.Destination),
				Via:         cloneStrPtr(st.Via),
				CallingAt:   calling,
				Cars:        cloneIntPtr(st.Cars),
				Reason:      cloneStrPtr(st.Reason),
				Raw:         st.Raw,
			})
			if len(s.boards) > maxBoards {
				s.boards = s.boards[len(s.boards)-maxBoards:]
			}
		}
	}
}

func (s *LogState) prune(now time.Time) {
	cutoff := now.Add(-keepWindow)
	var nextOrder []string
	for _, id := range s.trainOrder {
		list := s.trains[id]
		var kept []*Journey
		for _, j := range list {
			if !parseISO(j.LastAt).Before(cutoff) {
				kept = append(kept, j)
			}
		}
		if len(kept) > 0 {
			s.trains[id] = kept
			nextOrder = append(nextOrder, id)
		} else {
			delete(s.trains, id)
		}
	}
	s.trainOrder = nextOrder

	keptBoards := s.boards[:0]
	for _, b := range s.boards {
		if !parseISO(b.At).Before(cutoff) {
			keptBoards = append(keptBoards, b)
		}
	}
	s.boards = keptBoards
}

type SnapshotOptions struct {
	LogFile *string
	Mtime   *time.Time
	Now     time.Time
	Roblox  *bool
}

// Snapshot prunes old entries and produces a deep-copied JSON-safe Feed.
func (s *LogState) Snapshot(opts SnapshotOptions) Feed {
	now := opts.Now
	if now.IsZero() {
		now = time.Now().UTC()
	}
	s.prune(now)

	stale := opts.Mtime == nil || now.Sub(*opts.Mtime) > staleWindow
	robloxStopped := opts.Roblox != nil && !*opts.Roblox

	trains := make([]Journey, 0)
	for _, id := range s.trainOrder {
		for _, j := range s.trains[id] {
			cp := Journey{
				ID:          j.ID,
				TrainID:     j.TrainID,
				Destination: cloneStrPtr(j.Destination),
				Operator:    cloneStrPtr(j.Operator),
				NextStation: cloneStrPtr(j.NextStation),
				Terminus:    cloneStrPtr(j.Terminus),
				Events:      make([]TrainEvent, len(j.Events)),
				FirstAt:     j.FirstAt,
				LastAt:      j.LastAt,
			}
			if j.CallingAt != nil {
				cp.CallingAt = make([]string, len(j.CallingAt))
				copy(cp.CallingAt, j.CallingAt)
			}
			for i, ev := range j.Events {
				cp.Events[i] = TrainEvent{
					At:      ev.At,
					Kind:    ev.Kind,
					Station: cloneStrPtr(ev.Station),
				}
			}
			trains = append(trains, cp)
		}
	}

	boards := make([]Board, len(s.boards))
	for i, b := range s.boards {
		calling := make([]string, len(b.CallingAt))
		copy(calling, b.CallingAt)
		boards[i] = Board{
			At:          b.At,
			Station:     b.Station,
			Kind:        b.Kind,
			Platform:    cloneStrPtr(b.Platform),
			Time:        cloneStrPtr(b.Time),
			Operator:    cloneStrPtr(b.Operator),
			Destination: cloneStrPtr(b.Destination),
			Via:         cloneStrPtr(b.Via),
			CallingAt:   calling,
			Cars:        cloneIntPtr(b.Cars),
			Reason:      cloneStrPtr(b.Reason),
			Raw:         b.Raw,
		}
	}

	return Feed{
		LogFile:    cloneStrPtr(opts.LogFile),
		InGame:     s.InGame && s.Scr && !stale && !robloxStopped,
		Stale:      stale,
		PlaceID:    cloneInt64Ptr(s.PlaceID),
		UserID:     cloneInt64Ptr(s.UserID),
		LastLineAt: cloneStrPtr(s.LastLineAt),
		CapturedAt: now.UTC().Format("2006-01-02T15:04:05.000Z"),
		Trains:     trains,
		Boards:     boards,
	}
}

// WaitingReason explains why the companion is waiting rather than live.
func WaitingReason(st WatcherStatus) string {
	if (st.Roblox != nil && !*st.Roblox) || (st.Roblox == nil && st.Stale) {
		return "Roblox closed"
	}
	if st.InScr {
		return "In SCR, log idle"
	}
	return "Roblox open, not in SCR"
}

// StatusSummary returns a one-line human-readable status (tray menu, app log).
func StatusSummary(st WatcherStatus) string {
	switch st.Phase {
	case "ready":
		return "In SCR - live"
	case "waiting":
		return WaitingReason(st)
	case "no-log":
		return "No Roblox log found"
	case "error":
		msg := "unknown"
		if st.Error != nil && *st.Error != "" {
			msg = *st.Error
		}
		return "Log error: " + msg
	default:
		return "Not started"
	}
}
