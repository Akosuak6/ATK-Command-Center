import { useEffect, useState } from 'react';
import type { FeedItem } from './types';

// Award season picks: films, shows and documentaries nominated at American award shows, from /api/awards.
// Kept on this device for a day, so the feed opens with them at once and checks again tomorrow.

const KEY = 'awardRecs';
const DAY = 24 * 3600 * 1000;

interface AwardRec {
  id: string; url: string; title: string; summary: string; image?: string; source: string; date: string;
  topics: string[]; awards: string[]; work: 'Film' | 'TV show'; doc: boolean; score: number;
}
interface Stored { at: number; items: FeedItem[] }

const read = (): Stored | null => {
  try { return JSON.parse(localStorage.getItem(KEY) || 'null') as Stored | null; } catch { return null; }
};

const toItem = (x: AwardRec): FeedItem => ({
  id: x.id, url: x.url, title: x.title, summary: x.summary, source: x.source, site: 'en.wikipedia.org', sourceId: 'awards',
  date: x.date, image: x.image, topics: x.topics, rel: 1 + x.score / 20, kind: 'article', firstSeen: x.date,
  awards: x.awards, work: x.work, doc: x.doc
});

export function useAwardRecs(): FeedItem[] {
  const [items, setItems] = useState<FeedItem[]>(() => read()?.items ?? []);
  useEffect(() => {
    const s = read();
    if ((s && Date.now() - s.at < DAY) || !navigator.onLine) return;
    let live = true;
    fetch('/api/awards')
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { items?: AwardRec[] } | null) => {
        if (!live || !j?.items?.length) return;
        const next = j.items.map(toItem);
        try { localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), items: next })); } catch { /* full or blocked */ }
        setItems(next);
      })
      .catch(() => {});
    return () => { live = false; };
  }, []);
  return items;
}

// One pick after every few stories, so they run through the feed instead of piling up at the end.
export function interleave<T>(stories: T[], picks: T[], every: number): T[] {
  const out: T[] = [];
  let j = 0;
  stories.forEach((x, n) => {
    out.push(x);
    if ((n + 1) % every === 0 && j < picks.length) out.push(picks[j++]);
  });
  return out.concat(picks.slice(j));
}
