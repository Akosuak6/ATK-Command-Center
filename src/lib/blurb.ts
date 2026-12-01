import { db } from './db';
import { fetchPreview } from './preview';
import type { DumpItem } from './types';

// A short blurb for something you saved, taken from a real source, never written up from nothing:
// the page's own description for a link, or the opening of its Wikipedia article for a film or show
// you typed by title. An empty blurb means none was found, so it is not looked up again.

const MAX = 220;

// The first sentence or two, without links or hashtags, cut at a word near MAX characters.
export function shortBlurb(raw = ''): string {
  const s = raw
    .replace(/https?:\/\/\S+/g, '')
    .replace(/([a-z])\.([A-Z])/g, '$1. $2')
    .replace(/\s*[—–]\s*/g, ', ') // no dashes in the app's copy
    .replace(/\s*\([^)]*:[^)]*\)/g, '')
    .replace(/(^|\s)#\w+/g, ' ')
    .replace(/\s*\([^)]*\)/g, (m) => (m.length > 40 ? '' : m)) // long asides like pronunciations
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return '';
  const sentences = s.match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g) ?? [s];
  let out = '';
  for (const x of sentences) {
    const next = out ? `${out} ${x.trim()}` : x.trim();
    if (out && next.length > MAX) break;
    out = next;
    if (out.length >= 90) break;
  }
  if (out.length > MAX) out = `${out.slice(0, MAX).replace(/\s+\S*$/, '')}…`;
  return out;
}

const words = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);

// The opening of the Wikipedia article for a film or show, only when the article is plainly that title.
async function wikiBlurb(title: string, kind: 'film' | 'TV series'): Promise<string> {
  const q = encodeURIComponent(`${title} ${kind}`);
  const search = await fetch(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${q}&srlimit=3&format=json&origin=*`).then((r) => r.json()).catch(() => null);
  const hits: { title: string }[] = search?.query?.search ?? [];
  const want = words(title).join(' ');
  const hit = hits.find((h) => words(h.title.replace(/\s*\([^)]*\)\s*$/, '')).join(' ') === want);
  if (!hit) return '';
  const page = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(hit.title.replace(/ /g, '_'))}`).then((r) => r.json()).catch(() => null);
  const text: string = page?.type === 'standard' ? page.extract ?? '' : '';
  // A film or show article says so in its opening; anything else is a different thing with the same name.
  return /\b(film|movie|series|show|sitcom|drama|documentary|miniseries|anime)\b/i.test(text) ? shortBlurb(text) : '';
}

export async function findBlurb(d: Pick<DumpItem, 'url' | 'title' | 'type'>): Promise<string> {
  if (d.url) {
    const p = await fetchPreview(d.url);
    // No answer at all (offline, a paused tab, a page that would not load): try again another time
    // rather than remembering that there is no blurb.
    if (!p && d.type !== 'Film' && d.type !== 'TV show') throw new Error('preview unavailable');
    const found = shortBlurb(p?.description);
    // A description that only repeats the title says nothing new.
    if (found && found.slice(0, 50).toLowerCase() !== d.title.slice(0, 50).toLowerCase()) return found;
  }
  if (d.type === 'Film' || d.type === 'TV show') return wikiBlurb(d.title, d.type === 'Film' ? 'film' : 'TV series');
  return '';
}

// Look up blurbs a few at a time, once per item, while you are online.
const tried = new Set<string>();
const queue: { key: string; find: () => Promise<string>; keep: (blurb: string) => unknown }[] = [];
let running = 0;

function enqueue(key: string, find: () => Promise<string>, keep: (blurb: string) => unknown) {
  if (tried.has(key) || typeof navigator === 'undefined' || !navigator.onLine) return;
  tried.add(key);
  queue.push({ key, find, keep });
  pump();
}

function pump() {
  while (running < 3 && queue.length) {
    const job = queue.shift()!;
    running++;
    job.find()
      .then((b) => job.keep(b))
      .catch(() => { tried.delete(job.key); })
      .finally(() => { running--; pump(); });
  }
}

export function fillBlurb(d: DumpItem) {
  if (d.blurb !== undefined) return;
  enqueue(`d:${d.id}`, () => findBlurb(d), (blurb) => db.dump.update(d.id, { blurb }));
}

// A story that came without a summary, like a Hacker News headline: its page's own description.
export function fillStoryBlurb(id: string, url: string, title: string, keep: (summary: string) => unknown) {
  enqueue(`s:${id}`, () => findBlurb({ url, title, type: 'Article' }), keep);
}
