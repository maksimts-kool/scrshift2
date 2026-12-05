import { useEffect, useRef } from "react";
import type { Shift } from "../core/generator/types";
import { shiftId } from "../core/shifts/shiftId";
import type { Tracking } from "../features/planner";

/**
 * The address mirrors the mode: /planner, /realtime, and once a shift is
 * generated in real time, /realtime/<shift id> (see core/shifts/shiftId.ts),
 * so a reload picks the same shift — and its progress — back up. `?train=`
 * keeps the roster pick when it isn't the shift's default. In the desktop app
 * there's no address bar, but reloads and back/forward work the same way.
 */
export interface UrlState {
  tracking: Tracking;
  id: string | null;
  train: string | null;
}

export function readUrl(): UrlState {
  const [page, id] = window.location.pathname.split("/").filter(Boolean);
  if (page !== "realtime") return { tracking: "off", id: null, train: null };
  return {
    tracking: "rt",
    id: id ? decodeURIComponent(id) : null,
    train: new URLSearchParams(window.location.search).get("train"),
  };
}

export function urlFor(tracking: Tracking, shift: Shift | null, train: string | null): string {
  if (tracking === "off") return "/planner";
  if (!shift) return "/realtime";
  const q = train && train !== shift.trainRoster[0] ? `?train=${encodeURIComponent(train)}` : "";
  return `/realtime/${shiftId(shift)}${q}`;
}

/**
 * Keeps the address in step with the state: a mode switch or a new shift is
 * a history entry, a roster pick (or the first visit's "/" → "/planner")
 * replaces one.
 */
export function useUrlSync(tracking: Tracking, shift: Shift | null, train: string | null): void {
  const synced = useRef(false);
  useEffect(() => {
    const target = urlFor(tracking, shift, train);
    const { pathname, search } = window.location;
    if (target !== pathname + search) {
      const samePage = target.split("?")[0] === pathname;
      if (!synced.current || samePage) window.history.replaceState(null, "", target);
      else window.history.pushState(null, "", target);
    }
    synced.current = true;
  }, [tracking, shift, train]);
}

/** back/forward: hands over the state the address now describes */
export function usePopState(onPop: (url: UrlState) => void): void {
  const handler = useRef(onPop);
  useEffect(() => {
    handler.current = onPop;
  });
  useEffect(() => {
    const listener = () => handler.current(readUrl());
    window.addEventListener("popstate", listener);
    return () => window.removeEventListener("popstate", listener);
  }, []);
}
