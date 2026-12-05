import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Shift } from "../../../core/generator/types";
import { ukNow } from "../../../core/realtime/clock";
import { estimateLegStarts } from "../../../core/realtime/estimation";
import { activityFromFeed, advanceLiveShift, initialLiveShift } from "../../../core/realtime/matching";
import { applyLines, createLogState, rtStatusFrom, snapshot } from "../../../core/realtime/parser";
import type {
  Activity,
  LiveShift,
  LogLines,
  RtStatus,
  WatcherStatus,
} from "../../../core/realtime/types";
import { shiftId } from "../../../core/shifts/shiftId";
import { loadProgress, saveProgress } from "../services/progress";
import {
  onLogLines,
  onWatcherStatus,
  realtimeAvailable,
  rtLines,
  rtStart,
  rtStatus,
  rtStop,
} from "../services/tauri";

/** how often the watcher status is polled (Roblox started/quit, the log going stale) */
const POLL_MS = 5000;
/** new log lines are folded in at most this often */
const DEBOUNCE_MS = 300;

export interface RealtimeState {
  /** a log watcher exists (desktop app); false in a plain browser */
  available: boolean;
  status: RtStatus | null;
  error: string | null;
  /** the shift's real-time progress; null when real time is off or there's no shift */
  live: LiveShift | null;
  /** what the log last said the player was doing */
  lastAct: Activity | null;
  /** estimated/actual departure of every leg, minutes since UK midnight */
  starts: number[] | null;
  /** start the watcher again after an error */
  retry: () => void;
}

/** real-time progress for a shift: what was saved for it, else a fresh start */
function liveFor(shift: Shift): LiveShift {
  return loadProgress(shiftId(shift), shift.legs.length) ?? initialLiveShift(shift);
}

const errorText = (e: unknown) => String((e as Error)?.message ?? e);

/**
 * Real-time mode: runs the native Roblox log watcher while `enabled`, folds
 * its lines into a log state (core/realtime/parser.ts), picks the player's
 * train for `shift` and advances the shift's progress, which is saved per
 * shift id so reopening the shift picks it up again.
 */
export function useRealtime(enabled: boolean, shift: Shift | null): RealtimeState {
  const available = realtimeAvailable();
  const [status, setStatus] = useState<RtStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastAct, setLastAct] = useState<Activity | null>(null);
  const [nowUk, setNowUk] = useState(() => ukNow());
  const [attempt, setAttempt] = useState(0);

  // progress follows the shift: a different shift (or real time switched on)
  // loads what was saved for it
  const [live, setLive] = useState<LiveShift | null>(() =>
    enabled && shift ? liveFor(shift) : null,
  );
  const [tracked, setTracked] = useState({ enabled, shift });
  if (tracked.enabled !== enabled || tracked.shift !== shift) {
    setTracked({ enabled, shift });
    setLive(enabled && shift ? liveFor(shift) : null);
    setLastAct(null);
  }

  const shiftRef = useRef(shift);
  const liveRef = useRef(live);
  const updateRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    shiftRef.current = shift;
    liveRef.current = live;
  });

  // keep the progress so a restart doesn't lose the legs already driven
  useEffect(() => {
    if (enabled && shift && live) saveProgress(shiftId(shift), live);
  }, [enabled, shift, live]);

  // a new shift: match it against the log straight away
  useEffect(() => {
    updateRef.current?.();
  }, [shift]);

  useEffect(() => {
    if (!enabled || !available) return;
    let cancelled = false;
    const log = { state: createLogState(), generation: -1, seen: 0 };
    let watcher: WatcherStatus | null = null;
    let debounce: ReturnType<typeof setTimeout> | null = null;
    const unlisten: (() => void)[] = [];

    const update = () => {
      if (cancelled || !watcher) return;
      const nowMs = Date.now();
      const st = rtStatusFrom(watcher, log.state, nowMs);
      setStatus(st);
      setNowUk(ukNow());
      if (st.phase !== "ready" && st.phase !== "waiting") return;
      const cur = shiftRef.current;
      const prev = liveRef.current;
      if (!cur || !prev) return;
      const feed = snapshot(log.state, {
        logFile: watcher.logFile,
        mtimeMs: watcher.mtimeMs,
        roblox: watcher.roblox,
        nowMs,
      });
      const act = activityFromFeed(feed, cur, prev);
      setLastAct(act);
      const next = advanceLiveShift(prev, cur, act);
      if (JSON.stringify(next) !== JSON.stringify(prev)) {
        liveRef.current = next;
        setLive(next);
      }
    };
    updateRef.current = update;
    const schedule = () => {
      debounce ??= setTimeout(() => {
        debounce = null;
        update();
      }, DEBOUNCE_MS);
    };

    // everything read from the current log so far, from scratch
    const resync = async () => {
      const snap = await rtLines();
      if (cancelled || snap.generation < log.generation) return;
      log.state = createLogState();
      log.generation = snap.generation;
      applyLines(log.state, snap.lines);
      log.seen = snap.from + snap.lines.length;
      schedule();
    };

    const onBatch = (batch: LogLines) => {
      if (cancelled || batch.generation < log.generation) return;
      if (batch.generation > log.generation) {
        // a newer log (or the same one rewritten): start over
        if (batch.from !== 0) return void resync().catch((e) => setError(errorText(e)));
        log.state = createLogState();
        log.generation = batch.generation;
        log.seen = 0;
      }
      // missed some lines: catch up from the watcher's copy
      if (batch.from > log.seen) return void resync().catch((e) => setError(errorText(e)));
      const skip = log.seen - batch.from;
      if (skip < batch.lines.length) {
        applyLines(log.state, batch.lines.slice(skip));
        log.seen = batch.from + batch.lines.length;
      }
      schedule();
    };

    const poll = async () => {
      try {
        const st = await rtStatus();
        if (cancelled) return;
        watcher = st;
        setError(null);
        update();
      } catch (e) {
        if (!cancelled) setError(errorText(e));
      }
    };

    void (async () => {
      try {
        // listen first, so nothing falls between the catch-up and the events
        for (const subscribe of [
          () => onLogLines(onBatch),
          () =>
            onWatcherStatus((st) => {
              watcher = st;
              schedule();
            }),
        ]) {
          const un = await subscribe();
          if (cancelled) return un();
          unlisten.push(un);
        }
        watcher = await rtStart();
        if (cancelled) return;
        setError(null);
        await resync();
        update();
      } catch (e) {
        if (!cancelled) setError(errorText(e));
      }
    })();
    const iv = setInterval(() => void poll(), POLL_MS);
    // keep estimates fresh even without new activity
    const clock = setInterval(() => setNowUk(ukNow()), 30_000);

    return () => {
      cancelled = true;
      updateRef.current = null;
      clearInterval(iv);
      clearInterval(clock);
      if (debounce) clearTimeout(debounce);
      for (const un of unlisten) un();
      void rtStop().catch(() => {});
      setStatus(null);
    };
  }, [enabled, available, attempt]);

  const starts = useMemo(
    () => (enabled && shift && live ? estimateLegStarts(shift, live, nowUk) : null),
    [enabled, shift, live, nowUk],
  );

  const retry = useCallback(() => {
    setError(null);
    setAttempt((a) => a + 1);
  }, []);

  return { available, status, error, live, lastAct, starts, retry };
}
