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
  HELPER_API_VERSION,
  HelperError,
  helperInfo,
  helperLines,
  helperStatus,
  probeHelper,
  subscribeHelper,
  type HelperHealth,
  type HelperInfo,
} from "../services/companion-api";

/** how often the watcher status is polled (Roblox started/quit, the log going stale) */
const POLL_MS = 5000;
/** new log lines are folded in at most this often */
const DEBOUNCE_MS = 300;
/** how soon to look for the helper again: after losing it, and while it's missing */
const RECONNECT_MS = 1000;
const PROBE_MS = 3000;

/**
 * Where the link to the SCR Shift Helper stands:
 * checking = looking for it, offline = not running (or not installed),
 * unpaired = running but this site has no valid token, outdated = it speaks
 * another API version, connected = following the log.
 */
export type HelperConnection = "checking" | "offline" | "unpaired" | "outdated" | "connected";

export interface RealtimeState {
  connection: HelperConnection;
  /** what /api/health said, once the helper answered */
  health: HelperHealth | null;
  /** version, settings and update state, once connected */
  helper: HelperInfo | null;
  status: RtStatus | null;
  error: string | null;
  /** the shift's real-time progress; null when real time is off or there's no shift */
  live: LiveShift | null;
  /** what the log last said the player was doing */
  lastAct: Activity | null;
  /** estimated/actual departure of every leg, minutes since UK midnight */
  starts: number[] | null;
  /** connect again after an error */
  retry: () => void;
  /** re-read the helper's version, settings and update state */
  refreshHelper: () => void;
}

/** real-time progress for a shift: what was saved for it, else a fresh start */
function liveFor(shift: Shift): LiveShift {
  return loadProgress(shiftId(shift), shift.legs.length) ?? initialLiveShift(shift);
}

const errorText = (e: unknown) => String((e as Error)?.message ?? e);

/**
 * Real-time mode: while `enabled`, finds the SCR Shift Helper on this PC,
 * follows its Roblox log events, folds the lines into a log state
 * (core/realtime/parser.ts), picks the player's train for `shift` and
 * advances the shift's progress, which is saved per shift id so reopening
 * the shift picks it up again. Losing the helper isn't an error: it keeps
 * looking until the helper is back.
 */
export function useRealtime(enabled: boolean, shift: Shift | null): RealtimeState {
  const [connection, setConnection] = useState<HelperConnection>("checking");
  const [health, setHealth] = useState<HelperHealth | null>(null);
  const [helper, setHelper] = useState<HelperInfo | null>(null);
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

  const refreshHelper = useCallback(() => {
    helperInfo().then(setHelper, () => {});
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const log = { state: createLogState(), generation: -1, seen: 0 };
    let watcher: WatcherStatus | null = null;
    let debounce: ReturnType<typeof setTimeout> | null = null;
    let probeTimer: ReturnType<typeof setTimeout> | null = null;
    let endSession: (() => void) | null = null;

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

    const probeLater = (ms: number) => {
      if (cancelled || probeTimer) return;
      probeTimer = setTimeout(() => {
        probeTimer = null;
        void probe();
      }, ms);
    };

    /** a call failed: losing the helper means looking for it again, anything else is shown */
    const fail = (e: unknown) => {
      if (cancelled) return;
      endSession?.();
      endSession = null;
      if (e instanceof HelperError && e.kind !== "http") probeLater(RECONNECT_MS);
      else setError(errorText(e));
    };

    // everything read from the current log so far, from scratch
    const resync = async () => {
      const snap = await helperLines();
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
        if (batch.from !== 0) return void resync().catch(fail);
        log.state = createLogState();
        log.generation = batch.generation;
        log.seen = 0;
      }
      // missed some lines: catch up from the helper's copy
      if (batch.from > log.seen) return void resync().catch(fail);
      const skip = log.seen - batch.from;
      if (skip < batch.lines.length) {
        applyLines(log.state, batch.lines.slice(skip));
        log.seen = batch.from + batch.lines.length;
      }
      schedule();
    };

    const startSession = () => {
      // subscribe first, so nothing falls between the catch-up and the events
      const unsubscribe = subscribeHelper({
        onStatus: (st) => {
          watcher = st;
          schedule();
        },
        onLines: onBatch,
        onLagged: () => void resync().catch(fail),
        onClose: fail,
      });
      const poll = setInterval(() => {
        helperStatus().then((st) => {
          if (cancelled) return;
          watcher = st;
          update();
        }, fail);
      }, POLL_MS);
      endSession = () => {
        unsubscribe();
        clearInterval(poll);
      };
      void (async () => {
        try {
          const [st, info] = await Promise.all([helperStatus(), helperInfo()]);
          if (cancelled) return;
          watcher = st;
          setHelper(info);
          await resync();
          update();
        } catch (e) {
          fail(e);
        }
      })();
    };

    const probe = async () => {
      let h: HelperHealth | null;
      try {
        h = await probeHelper();
      } catch (e) {
        return fail(e);
      }
      if (cancelled) return;
      setHealth(h);
      if (!h) {
        setConnection("offline");
        return probeLater(PROBE_MS);
      }
      if (h.api !== HELPER_API_VERSION) {
        setConnection("outdated");
        return probeLater(10 * PROBE_MS);
      }
      if (!h.authorized) {
        // pairing happens in another tab, which shares the token through localStorage
        setConnection("unpaired");
        return probeLater(PROBE_MS);
      }
      setConnection("connected");
      setError(null);
      startSession();
    };

    setConnection("checking");
    void probe();
    // keep estimates fresh even without new activity
    const clock = setInterval(() => setNowUk(ukNow()), 30_000);

    return () => {
      cancelled = true;
      updateRef.current = null;
      endSession?.();
      if (probeTimer) clearTimeout(probeTimer);
      if (debounce) clearTimeout(debounce);
      clearInterval(clock);
      setStatus(null);
    };
  }, [enabled, attempt]);

  const starts = useMemo(
    () => (enabled && shift && live ? estimateLegStarts(shift, live, nowUk) : null),
    [enabled, shift, live, nowUk],
  );

  const retry = useCallback(() => {
    setError(null);
    setAttempt((a) => a + 1);
  }, []);

  return {
    connection,
    health,
    helper,
    status,
    error,
    live,
    lastAct,
    starts,
    retry,
    refreshHelper,
  };
}
