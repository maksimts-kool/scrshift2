/** planner times are offsets from sign-on, not clock times: 72 -> "+1:12" */
export function fmtOffset(min: number): string {
  return `+${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}`;
}

export function fmtDuration(min: number): string {
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
}
