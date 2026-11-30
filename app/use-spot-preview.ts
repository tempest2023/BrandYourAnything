"use client";

import { useSyncExternalStore } from "react";

const selectionEvent = "brand-anything-spot-selection";

function subscribe(notify: () => void) {
  window.addEventListener("popstate", notify);
  window.addEventListener(selectionEvent, notify);
  return () => {
    window.removeEventListener("popstate", notify);
    window.removeEventListener(selectionEvent, notify);
  };
}

function readSpotId() {
  const values = new URLSearchParams(location.search).getAll("spot");
  return values.length === 1 && /^[1-9]\d?$/.test(values[0]) ? Number(values[0]) : null;
}

export function useSpotPreviewId() {
  return useSyncExternalStore(subscribe, readSpotId, () => null);
}

export function selectPreviewSpot(id: number | null) {
  const url = new URL(location.href);
  if (id === null) {
    url.searchParams.delete("spot");
    history.replaceState(null, "", url);
  } else {
    url.searchParams.set("spot", String(id));
    history.pushState(null, "", url);
  }
  window.dispatchEvent(new Event(selectionEvent));
}

export function recordSpotActivity(slug: string, spotId: number, kind: "open" | "try_on") {
  try {
    const key = "brand-anything-spot-session";
    const sessionId = sessionStorage.getItem(key) || crypto.randomUUID();
    sessionStorage.setItem(key, sessionId);
    void fetch(`/api/auctions/${encodeURIComponent(slug)}/spot-activity`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ spotId, kind, sessionId }), keepalive: true,
    }).catch(() => {});
  } catch { /* Private browsing can disable session storage. */ }
}
