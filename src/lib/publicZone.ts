import { useSyncExternalStore } from 'react';
import type { SectionId } from './router';

// Public zone: for a work laptop or a shared screen. Money and Health leave the menu and search on
// this device only, so the phone can stay as it is. Home is left as it is.

const KEY = 'publicZone';
const listeners = new Set<() => void>();

export const PUBLIC_HIDDEN: SectionId[] = ['money', 'health'];

export function getPublicZone(): boolean {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
}

export function setPublicZone(on: boolean) {
  try {
    if (on) localStorage.setItem(KEY, '1');
    else localStorage.removeItem(KEY);
  } catch { /* storage blocked: lasts until reload */ }
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => { if (e.key === KEY) l(); };
  window.addEventListener('storage', onStorage);
  return () => { listeners.delete(l); window.removeEventListener('storage', onStorage); };
}

export function usePublicZone() {
  return useSyncExternalStore(subscribe, getPublicZone, () => false);
}

export const hiddenInPublic = (section: string) => PUBLIC_HIDDEN.includes(section as SectionId);
