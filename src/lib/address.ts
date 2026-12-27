"use client";

/**
 * What a page shows, kept in its address after the "#".
 *
 * Unlike the part after a "?", browsers never send that anywhere, so whoever
 * hosts these pages can't see what people search for or watch.
 */

import { useMemo, useSyncExternalStore } from "react";

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("hashchange", listener);
  window.addEventListener("popstate", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("hashchange", listener);
    window.removeEventListener("popstate", listener);
  };
}

export function useAddress(): URLSearchParams {
  const hash = useSyncExternalStore(
    subscribe,
    () => window.location.hash,
    () => "",
  );
  return useMemo(() => new URLSearchParams(hash.slice(1)), [hash]);
}

/** Change it without adding a step to go back to. */
export function setAddress(values: Record<string, string>) {
  const { pathname } = window.location;
  const params = new URLSearchParams(values);
  window.history.replaceState(
    null,
    "",
    params.size > 0 ? `${pathname}#${params}` : pathname,
  );
  listeners.forEach((tell) => tell());
}

export const link = (path: string, values: Record<string, string>) =>
  `${path}#${new URLSearchParams(values)}`;
