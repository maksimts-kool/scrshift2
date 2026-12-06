package roblox

import (
	"os"
	"path/filepath"
	"reflect"
	"testing"
	"time"
)

const (
	testPrefix  = "2026-12-03T"
	testMe      = "718996f4-31cf-4859-88fe-1215607f2549"
	testOther   = "21c4c15f-5e72-495a-aa89-a3bc0c3501cf"
	testFar     = "0580656c-707c-49f7-9b4f-f24bdef4c5e2"
)

func outLine(t, msg string) string {
	return testPrefix + t + "Z,52.036461,d13176c0,6,Info [FLog::CreatorOutput] " + msg
}

func onboardLine(t, id, a string) string {
	return outLine(t, "Playing onboard announcement on {"+id+"}: "+a)
}

func stationLine(t, st, a string) string {
	return outLine(t, "Playing station announcement on "+st+": "+a)
}

var testSessionLog = []string{
	testPrefix + "21:08:48.392Z,2.392131,d13176c0,6 [FLog::Output] ! Joining game 'c41e2f7a-8c1d-450a-8bf2-32133610731b' place 696347899 at 10.34.1.142",
	outLine("21:08:52.440", "[SCR_SETUP]: Initialisation Started"),
	onboardLine("21:09:28.046", testFar, "Approaching/Coxly/./MindTheGap"),
	stationLine("21:09:38.036", "Beechley", "Platform3/ForThe/Number21/Number10/MetroTo/Stepford Bay/./CallingAt/,/Cadoxton/,/And/Stepford Bay/./3Car"),
	onboardLine("21:10:22.520", testMe, "ThisIs/Beechley/./TrainFor/Stepford Bay/./NextStation/Cadoxton"),
	stationLine("21:10:30.000", "Beechley", "AttentionPleaseOn/Platform2/./The/Number21/Number08/MetroTo/Stepford Bay/HasBeenCancelled/./ThisIsDueTo/TraincrewUnavailable"),
	onboardLine("21:11:04.850", testMe, "TrainToM/Stepford Bay/./CallingAt/Cadoxton/,/And/Stepford Bay/./NextStation/Cadoxton"),
	onboardLine("21:11:08.809", testOther, "Approaching/Beechley/./ChangeHereForServicesTo/Stepford Bay/./MindTheGap"),
	stationLine("21:11:17.174", "Beechley", "PlatformAlteration/./The/Number21/Number12/ConnectTo/Llyn-by-the-Sea/NowDepartFrom/Platform2"),
	onboardLine("21:11:25.440", testFar, "Approaching/Bodin/./MindTheGap"),
	onboardLine("21:11:53.271", testOther, "ThisIs/Beechley/./TrainFor/Llyn-by-the-Sea/./NextStation/Stepford Central"),
	stationLine("21:12:12.679", "Beechley", "AttentionPleaseOn/Platform2/./The/Number21/Number16/MetroTo/Stepford Victoria/HasBeenCancelled/./ThisIsDueTo/TraincrewUnavailable"),
	onboardLine("21:12:34.231", testOther, "TrainToC/Llyn-by-the-Sea/./NextStation/Stepford Central"),
	stationLine("21:12:58.257", "City Hospital", "Approaching/Platform1/DoesNotStop"),
	onboardLine("21:13:35.942", testMe, "Approaching/Cadoxton/./MindTheGap"),
	stationLine("21:13:55.680", "Cadoxton", "Platform1/ForThe/Number21/Number12/MetroTo/Stepford Bay/./CallingAt/,/Stepford Bay/Only/./3Car"),
	onboardLine("21:14:23.054", testMe, "ThisIs/Cadoxton/./TrainFor/Stepford Bay/./NextStation/Stepford Bay"),
	onboardLine("21:14:44.522", testMe, "Approaching/Stepford Bay/./MindTheGap/./Terminates"),
	onboardLine("21:14:59.596", testMe, "TrainToM/Stepford Bay/./"),
	stationLine("21:15:14.397", "Stepford Bay", "Approaching/Platform2/TerminatesHere/Beechley"),
	onboardLine("21:15:36.535", testMe, "ThisIs/Stepford Bay/./TerminatesThankyou"),
	stationLine("21:15:53.002", "Stepford Bay", "TrainAt/Platform2/IsThe/Number21/Number16/MetroTo/Beechley/./CallingAt/,/Cadoxton/,/And/Beechley/./3Car"),
	onboardLine("21:16:31.589", testMe, "Approaching/Cadoxton/./MindTheGap"),
	onboardLine("21:16:40.000", testMe, "TrainToM/Beechley/./CallingAt/Cadoxton/,/And/Beechley/./NextStation/Cadoxton"),
}

func derefStr(p *string) string {
	if p == nil {
		return ""
	}
	return *p
}

func TestParseAnnouncements(t *testing.T) {
	a := ParseOnboard("ThisIs/Beechley/./TrainFor/Stepford Bay/./NextStation/Cadoxton")
	if a.Kind != "at" || derefStr(a.Station) != "Beechley" || derefStr(a.Destination) != "Stepford Bay" || derefStr(a.NextStation) != "Cadoxton" {
		t.Fatalf("unexpected ThisIs parse: %+v", a)
	}

	d := ParseOnboard("TrainToM/Stepford Bay/./CallingAt/Cadoxton/,/And/Stepford Bay/./NextStation/Cadoxton")
	if d.Kind != "departed" || derefStr(d.Destination) != "Stepford Bay" || derefStr(d.Operator) != "M" ||
		!reflect.DeepEqual(d.CallingAt, []string{"Cadoxton", "Stepford Bay"}) {
		t.Fatalf("unexpected TrainToM parse: %+v", d)
	}

	term := ParseOnboard("Approaching/Leighton City/FinishesJourney/./ChangeHereForServicesTo/Edgemead/./MindTheGap")
	if term.Kind != "approaching" || derefStr(term.Station) != "Leighton City" || !term.Terminates {
		t.Fatalf("unexpected FinishesJourney parse: %+v", term)
	}

	b := ParseStation("Beechley", "Platform3/ForThe/Number21/Number10/MetroTo/Stepford Bay/./CallingAt/,/Cadoxton/,/And/Stepford Bay/./3Car")
	if b.Kind != "departure" || derefStr(b.Platform) != "3" || derefStr(b.Time) != "21:10" ||
		derefStr(b.Operator) != "Metro" || derefStr(b.Destination) != "Stepford Bay" || b.Cars == nil || *b.Cars != 3 {
		t.Fatalf("unexpected departure board parse: %+v", b)
	}

	alt := ParseStation("Beechley", "PlatformAlteration/./The/Number21/Number12/ConnectTo/Llyn-by-the-Sea/NowDepartFrom/Platform2")
	if alt.Kind != "alteration" || derefStr(alt.Platform) != "2" || derefStr(alt.Time) != "21:12" || derefStr(alt.Destination) != "Llyn-by-the-Sea" {
		t.Fatalf("unexpected alteration parse: %+v", alt)
	}

	c := ParseStation("Beechley", "AttentionPleaseOn/Platform2/./The/Number21/Number16/MetroTo/Stepford Victoria/HasBeenCancelled/./ThisIsDueTo/TraincrewUnavailable")
	if c.Kind != "cancelled" || derefStr(c.Time) != "21:16" || derefStr(c.Reason) != "TraincrewUnavailable" {
		t.Fatalf("unexpected cancellation parse: %+v", c)
	}

	isThe := ParseStation("X", "TrainAt/Platform2/IsThe/Number21/Number16/MetroTo/Beechley/./3Car")
	if derefStr(isThe.Time) != "21:16" {
		t.Fatalf("expected 21:16 for IsThe, got %v", isThe.Time)
	}

	pass := ParseStation("X", "Approaching/Platform1/DoesNotStop")
	if pass.Kind != "passing" {
		t.Fatalf("expected passing, got %s", pass.Kind)
	}

	sober := ParseLogLine("info: Roblox: " + onboardLine("21:09:28.046", testFar, "Approaching/Coxly/./MindTheGap"))
	if sober == nil || sober.Type != "onboard" {
		t.Fatalf("expected Sober-prefixed onboard event, got %+v", sober)
	}

	win := ParseLogLine(testPrefix + "21:09:28.046Z,42.0,1a2b,6 [FLog::Output] Playing onboard announcement on {" + testFar + "}: Approaching/Coxly/./MindTheGap")
	if win == nil || win.Type != "onboard" {
		t.Fatalf("expected FLog::Output onboard event, got %+v", win)
	}

	if junk := ParseLogLine("garbage"); junk != nil {
		t.Fatalf("expected nil for junk line, got %+v", junk)
	}
}

func TestJourneyFolding(t *testing.T) {
	st := NewLogState()
	for _, line := range testSessionLog {
		st.ApplyEvent(ParseLogLine(line))
	}
	lastAt := parseISO(testSessionLog[len(testSessionLog)-1][:24])
	feed := st.Snapshot(SnapshotOptions{Mtime: &lastAt, Now: lastAt.Add(time.Second)})

	if !feed.InGame {
		t.Fatalf("expected feed.InGame = true")
	}

	var mine []Journey
	for _, j := range feed.Trains {
		if j.TrainID == testMe {
			mine = append(mine, j)
		}
	}
	if len(mine) != 2 {
		t.Fatalf("expected 2 journeys for ME (reversal), got %d", len(mine))
	}
	if derefStr(mine[0].Destination) != "Stepford Bay" {
		t.Fatalf("expected first journey destination Stepford Bay, got %q", derefStr(mine[0].Destination))
	}

	var gotEvents []string
	for _, ev := range mine[0].Events {
		gotEvents = append(gotEvents, ev.Kind+":"+derefStr(ev.Station))
	}
	wantEvents := []string{
		"at:Beechley",
		"departed:Beechley",
		"approaching:Cadoxton",
		"at:Cadoxton",
		"approaching:Stepford Bay",
		"departed:Cadoxton",
		"at:Stepford Bay",
	}
	if !reflect.DeepEqual(gotEvents, wantEvents) {
		t.Fatalf("first journey events mismatch:\n got: %v\nwant: %v", gotEvents, wantEvents)
	}

	if derefStr(mine[1].Destination) != "Beechley" {
		t.Fatalf("expected second journey destination Beechley, got %q", derefStr(mine[1].Destination))
	}
	lastEv := mine[1].Events[len(mine[1].Events)-1]
	if derefStr(lastEv.Station) != "Stepford Bay" {
		t.Fatalf("expected second journey departure from Stepford Bay, got %q", derefStr(lastEv.Station))
	}

	zero := time.Unix(0, 0).UTC()
	stale := NewLogState().Snapshot(SnapshotOptions{Mtime: &zero, Now: zero.Add(10 * time.Minute)})
	if stale.InGame {
		t.Fatalf("expected stale log to have InGame=false")
	}
}

func TestStatusSummaryAndProcessFlag(t *testing.T) {
	bTrue := true
	bFalse := false

	cases := []struct {
		st   WatcherStatus
		want string
	}{
		{WatcherStatus{Phase: "ready", Stale: false}, "In SCR - live"},
		{WatcherStatus{Phase: "waiting", Stale: true}, "Roblox closed"},
		{WatcherStatus{Phase: "waiting", Stale: false, Roblox: &bFalse}, "Roblox closed"},
		{WatcherStatus{Phase: "waiting", Stale: true, Roblox: &bTrue}, "Roblox open, not in SCR"},
		{WatcherStatus{Phase: "waiting", Stale: true, Roblox: &bTrue, InScr: true}, "In SCR, log idle"},
		{WatcherStatus{Phase: "no-log"}, "No Roblox log found"},
		{WatcherStatus{Phase: "error", Error: strPtr("disk")}, "Log error: disk"},
		{WatcherStatus{Phase: "stopped"}, "Not started"},
	}
	for _, tc := range cases {
		if got := StatusSummary(tc.st); got != tc.want {
			t.Errorf("StatusSummary(%+v) = %q, want %q", tc.st, got, tc.want)
		}
	}

	st := NewLogState()
	st.InGame = true
	st.Scr = true
	now := time.Unix(1000, 0).UTC()
	mtime := now.Add(-time.Second)
	if !st.Snapshot(SnapshotOptions{Mtime: &mtime, Now: now}).InGame {
		t.Fatalf("expected InGame=true for fresh log")
	}
	if st.Snapshot(SnapshotOptions{Mtime: &mtime, Now: now, Roblox: &bFalse}).InGame {
		t.Fatalf("expected InGame=false when Roblox process is gone")
	}
}

func TestWatcherTailing(t *testing.T) {
	dir := t.TempDir()
	logPath := filepath.Join(dir, "0.650_20261206T120000Z_Player_123.log")
	ts := func(offset time.Duration) string {
		return time.Now().UTC().Add(offset).Format("2006-01-02T15:04:05.000Z")
	}
	initLines := ts(-2*time.Second) + ",2.392131,d13176c0,6 [FLog::Output] ! Joining game 'c41e2f7a-8c1d-450a-8bf2-32133610731b' place 696347899 at 10.34.1.142\n" +
		ts(-time.Second) + ",52.036461,d13176c0,6,Info [FLog::CreatorOutput] [SCR_SETUP]: Initialisation Started\n"
	if err := os.WriteFile(logPath, []byte(initLines), 0o644); err != nil {
		t.Fatal(err)
	}

	bTrue := true
	w := NewWatcher(WatcherOptions{
		Dirs:          []string{dir},
		RobloxRunning: func() *bool { return &bTrue },
	})
	w.Start()
	defer w.Stop()

	st := w.GetStatus()
	if st.Phase != "ready" || st.LogFile == nil || *st.LogFile != logPath {
		t.Fatalf("expected ready status with %s, got %+v", logPath, st)
	}

	// Append a train announcement and verify tick picks it up incrementally.
	f, err := os.OpenFile(logPath, os.O_APPEND|os.O_WRONLY, 0o644)
	if err != nil {
		t.Fatal(err)
	}
	_, _ = f.WriteString(ts(0) + ",52.036461,d13176c0,6,Info [FLog::CreatorOutput] Playing onboard announcement on {" + testMe + "}: ThisIs/Beechley/./TrainFor/Stepford Bay/./NextStation/Cadoxton\n")
	_ = f.Close()

	w.tick()
	feed := w.GetFeed()
	if len(feed.Trains) != 1 || feed.Trains[0].TrainID != testMe {
		t.Fatalf("expected 1 train for ME after append, got %+v", feed.Trains)
	}
}
