"use client";

import { useSyncExternalStore } from "react";
import { formatDateTime, formatIsoDate, formatRelativeTime } from "@/lib/format";

/* One shared 30-second clock for every timestamp on the page. */
const TICK_MS = 30_000;
let now = 0; // set on first client read; never read during server rendering
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;

/** Stable between consecutive calls; refreshed when idle so a late mount is not stale. */
function getSnapshot() {
  if (!timer && Date.now() - now > TICK_MS) now = Date.now();
  return now;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!timer) {
    now = Date.now();
    timer = setInterval(() => {
      now = Date.now();
      listeners.forEach((notify) => notify());
    }, TICK_MS);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer) {
      clearInterval(timer);
      timer = undefined;
    }
  };
}

/**
 * "5 minutes ago". The server snapshot is `null`, so server HTML shows a stable ISO
 * date and the relative label appears after hydration without a mismatch.
 */
export function RelativeTime({ iso, className }: { iso: string; className?: string }) {
  const current = useSyncExternalStore(subscribe, getSnapshot, () => null);
  return (
    <time
      dateTime={iso}
      title={current === null ? undefined : formatDateTime(iso)}
      className={className}
    >
      {current === null ? formatIsoDate(iso) : formatRelativeTime(iso, current)}
    </time>
  );
}
