'use client';

import { useCallback, useSyncExternalStore } from 'react';

/** Nicknames for addresses, kept on this device only (never on-chain). */
const KEY = 'yetisplit:names';
const EVENT = 'yetisplit:names';
const EMPTY: Record<string, string> = {};

let cachedRaw: string | null = null;
let cached: Record<string, string> = EMPTY;

function getSnapshot(): Record<string, string> {
  const raw = window.localStorage.getItem(KEY);
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    try {
      const parsed = JSON.parse(raw ?? '{}');
      cached = parsed && typeof parsed === 'object' ? parsed : EMPTY;
    } catch {
      cached = EMPTY;
    }
  }
  return cached;
}

function subscribe(onChange: () => void) {
  window.addEventListener('storage', onChange);
  window.addEventListener(EVENT, onChange);
  return () => {
    window.removeEventListener('storage', onChange);
    window.removeEventListener(EVENT, onChange);
  };
}

export function useNames() {
  const names = useSyncExternalStore(subscribe, getSnapshot, () => EMPTY);

  const setName = useCallback((address: string, name: string) => {
    const next = { ...getSnapshot() };
    const key = address.toLowerCase();
    if (name.trim()) next[key] = name.trim().slice(0, 24);
    else delete next[key];
    window.localStorage.setItem(KEY, JSON.stringify(next));
    window.dispatchEvent(new Event(EVENT));
  }, []);

  const nameOf = useCallback((address: string) => names[address.toLowerCase()], [names]);
  return { nameOf, setName };
}
