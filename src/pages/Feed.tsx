import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, setMeta, uid, useMeta, useTable } from '../lib/db';
import { hostOf, normalizeUrl, shortDate, timeOfDate, todayISO } from '../lib/format';
import {
  DEFAULT_FEED_SETTINGS, STALE_AFTER_MS, addPasted, discoverFeed, feedDb, hideStory, liveKeywords, markRead, orderedTopics, rankFeed,
  readFeedLocal, refreshFeed, saveToDump, setKeywords, subscribeFeedLocal, timeAgo, topicLabel, topicTagClass, writeFeedLocal
} from '../lib/feed';
import { MAX_KEYWORDS, parseKeywordInput } from '../../scraper/lib/keywords.js';
import { IconClose } from '../components/Icons';
import { LENSES, TOPICS } from '../../scraper/lib/topics.js';
import { GROUP_LABELS, SOURCES, type SourceGroup } from '../../scraper/lib/sources.js';
import type { CustomFeedSource, DumpItem, DumpType, FeedItem, FeedSettings, FeedSourceStatus } from '../lib/types';
import { Chips, Sheet, Stars, useToast } from '../components/ui';
import { useFocusItem } from '../components/Search';
import { LinkMedia } from '../components/LinkMedia';
import { linkKind } from '../lib/links';
import { DUMP_LABEL, DUMP_PLURAL, DUMP_TAG, DUMP_TYPES, addDumpItem, fillFromLink, typeForLink } from './Dump';
import { fillBlurb, fillStoryBlurb, findBlurb } from '../lib/blurb';
import { interleave, useAwardRecs } from '../lib/awards';

// One feed: the stories pulled for you and everything you saved, rated and wrote about, in one scroll.
// Rating a story or writing a thought saves it to your Dump.

type Lens = 'all' | 'saved' | 'watch' | 'keywords' | 'health' | 'fashion' | 'film' | 'tech' | 'ai' | 'consumer' | 'linkedin';
interface Entry { item: FeedItem; saved?: DumpItem; story: boolean; pick?: boolean }
const FILM_TOPICS = new Set(TOPICS.filter((t) => t.group === 'film').map((t) => t.id));
const PAGE = 24;

const savedAt = (d: DumpItem) => d.added ?? `${d.date}T00:00:00`;
const isScreen = (d?: DumpItem) => !!d && (d.type === 'Film' || d.type === 'TV show');
const isLinkedIn = (url: string) => /(^|\.)linkedin\.com$/.test(hostOf(url)) || hostOf(url) === 'lnkd.in';

// Something you saved yourself, shaped like a story so it can sit in the same feed.
const fromDump = (d: DumpItem): FeedItem => ({
  id: `d-${d.id}`, url: d.url, title: d.title, summary: '', source: d.source, site: '', sourceId: 'dump',
  date: `${d.date}T12:00:00`, topics: [], rel: 1.2, kind: isLinkedIn(d.url) ? 'linkedin' : 'article', firstSeen: '', manual: true
});

export function Feed({ focus }: { focus?: string }) {
  const pulled = useLiveQuery(() => feedDb.items.toArray(), []);
  const posts = useTable(db.feedPosts);
  const dump = useTable(db.dump, 'date', true);
  const picks = useAwardRecs();
  const settings = useMeta<FeedSettings>('feedSettings', DEFAULT_FEED_SETTINGS);
  const hiddenIds = useMeta<string[]>('feedHidden', []);
  const [local, setLocal] = useState(readFeedLocal);
  useEffect(() => subscribeFeedLocal(() => setLocal(readFeedLocal())), []);
  const { refreshedAt, status } = local;
  const toast = useToast();
  const [lens, setLens] = useState<Lens>('all');
  const [topic, setTopic] = useState('');
  const [sort, setSort] = useState<'top' | 'new'>('top');
  const [count, setCount] = useState(focus ? 1000 : PAGE);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [kwInput, setKwInput] = useState('');
  const [sheet, setSheet] = useState(false);
  const [brokenImages, setBrokenImages] = useState<Set<string>>(new Set());
  const [seenAt, setSeenAt] = useState<string | null>(null);

  // Stories that arrived since you last left this page get a New tag.
  useEffect(() => {
    setSeenAt(readFeedLocal().seenAt ?? '');
    return () => writeFeedLocal({ seenAt: new Date().toISOString() });
  }, []);

  const refresh = async (fresh: boolean) => {
    setBusy(true);
    const r = await refreshFeed(fresh);
    setBusy(false);
    if (!r.ok) {
      setError(r.message ?? 'Could not refresh');
      if (fresh) toast(r.message ?? 'Could not refresh');
      return;
    }
    setError('');
    if (fresh) toast(r.added ? `${r.added} new ${r.added === 1 ? 'story' : 'stories'}` : 'You are up to date');
  };

  // Open the page, get a fresh feed when the last one is a couple of hours old.
  useEffect(() => {
    const at = readFeedLocal().refreshedAt;
    if (!at || Date.now() - Date.parse(at) > STALE_AFTER_MS) void refresh(false);
  }, []);

  const muted = useMemo(() => new Set(settings.mutedTopics), [settings.mutedTopics]);
  const keywords = useMemo(() => settings.keywords ?? [], [settings.keywords]);
  const lensDef = LENSES.find((l) => l.id === lens);
  const lensTopics = lensDef ? lensDef.topics : TOPICS.map((t) => t.id);
  const kwOf = (i: FeedItem) => liveKeywords(i, keywords);

  // Every story on your topics, with what you saved from it, then what you saved from anywhere else.
  const entries = useMemo(() => {
    const hidden = new Set(hiddenIds);
    const savedByUrl = new Map(dump.filter((d) => d.url).map((d) => [d.url, d]));
    const seen = new Set<string>();
    const out: Entry[] = [];
    for (const i of [...posts, ...(pulled ?? []), ...picks]) {
      if (hidden.has(i.id) || seen.has(i.url)) continue;
      const saved = savedByUrl.get(i.url);
      if (!(i.manual || saved || liveKeywords(i, keywords).length > 0 || i.topics.some((t) => !muted.has(t)))) continue;
      seen.add(i.url);
      out.push({ item: i, saved, story: true, pick: i.sourceId === 'awards' });
    }
    for (const d of dump) if (!d.url || !seen.has(d.url)) out.push({ item: fromDump(d), saved: d, story: false });
    return out;
  }, [posts, pulled, picks, dump, hiddenIds, keywords, muted]);
  useFocusItem(focus, entries.length > 0);

  const savedView = lens === 'saved' || lens === 'watch';
  const inLens = entries.filter(({ item: i, saved, story }) => {
    if (lens === 'saved') return !!saved;
    if (lens === 'watch') return isScreen(saved) && !saved!.watched;
    if (lens === 'linkedin') return i.kind === 'linkedin';
    if (lens === 'keywords') return kwOf(i).length > 0;
    if (lens === 'all') return true;
    return story && i.topics.some((t) => lensTopics.includes(t));
  });
  // The second row filters by a topic id, one of your keywords as kw:<keyword>, or what you saved as type:<type>.
  const shownAll = !topic ? inLens
    : topic.startsWith('type:') ? inLens.filter((e) => e.saved?.type === topic.slice(5))
    : topic.startsWith('kw:') ? inLens.filter((e) => kwOf(e.item).includes(topic.slice(3)))
    : inLens.filter((e) => e.item.topics.includes(topic));
  const byId = new Map(shownAll.map((e) => [e.item.id, e]));
  const news = shownAll.filter((e) => !e.pick);
  const pickList = shownAll.filter((e) => e.pick).sort((a, b) => b.item.rel - a.item.rel);
  const ordered: Entry[] = savedView
    ? [...shownAll].sort((a, b) => savedAt(b.saved!).localeCompare(savedAt(a.saved!)))
    : interleave(
      sort === 'top' ? rankFeed(news.map((e) => e.item)).map((i) => byId.get(i.id)!) : [...news].sort((a, b) => b.item.date.localeCompare(a.item.date)),
      pickList,
      lens === 'film' || FILM_TOPICS.has(topic) ? 2 : 4
    );
  const shown = ordered.slice(0, count);

  const rowCounts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const e of inLens) {
      for (const t of e.item.topics) c[t] = (c[t] ?? 0) + 1;
      for (const k of liveKeywords(e.item, keywords)) c[`kw:${k}`] = (c[`kw:${k}`] ?? 0) + 1;
      if (e.saved) c[`type:${e.saved.type}`] = (c[`type:${e.saved.type}`] ?? 0) + 1;
    }
    return c;
  }, [inLens, keywords]);
  const keywordCounts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const e of entries) for (const k of liveKeywords(e.item, keywords)) c[k] = (c[k] ?? 0) + 1;
    return c;
  }, [entries, keywords]);
  const savedCount = entries.filter((e) => e.saved).length;
  const toWatch = entries.filter((e) => isScreen(e.saved) && !e.saved!.watched).length;
  const rowOptions = savedView
    ? DUMP_TYPES.map((t) => `type:${t}`).filter((t) => rowCounts[t])
    : lens === 'keywords'
      ? keywords.map((k) => `kw:${k}`).filter((t) => rowCounts[t])
      : (lens === 'all' || lens === 'linkedin' ? TOPICS.map((t) => t.id) : lensTopics).filter((t) => !muted.has(t) && rowCounts[t]);
  const optionLabel = (t: string) => (t.startsWith('kw:') ? t.slice(3) : t.startsWith('type:') ? DUMP_PLURAL[t.slice(5)] ?? t.slice(5) : topicLabel(t));
  const pick = (l: Lens, t = '') => { setLens(l); setTopic(t); setCount(PAGE); };

  const addKeywords = async () => {
    const parsed = parseKeywordInput(kwInput);
    if (!parsed.length) { toast('Type a keyword or phrase first'); return; }
    const fresh = parsed.filter((k) => !keywords.some((x) => x.toLowerCase() === k.toLowerCase()));
    setKwInput('');
    if (!fresh.length) { toast(parsed.length === 1 ? 'You already follow that keyword' : 'You already follow those keywords'); return; }
    if (keywords.length + fresh.length > MAX_KEYWORDS) toast(`You can follow up to ${MAX_KEYWORDS} keywords`);
    await setKeywords([...keywords, ...fresh]);
    pick('keywords', fresh.length === 1 ? `kw:${fresh[0]}` : '');
    toast(`Looking for ${fresh.length === 1 ? `"${fresh[0]}"` : `${fresh.length} keywords`} everywhere`);
    void refresh(true);
  };

  const removeKeyword = async (k: string) => {
    const next = await setKeywords(keywords.filter((x) => x !== k));
    if (topic === `kw:${k}`) setTopic('');
    if (!next.length && lens === 'keywords') setLens('all');
  };

  const answered = status.filter((s) => s.ok).length;
  const statusLine = refreshedAt
    ? `Updated ${refreshedAt.slice(0, 10) === todayISO() ? timeOfDate(refreshedAt) : timeAgo(refreshedAt).toLowerCase()} from ${answered} of ${status.length} sources`
    : busy ? 'Pulling the first stories' : 'Not refreshed yet';

  const lenses: { value: Lens; label: string }[] = [
    { value: 'all', label: 'For you' },
    { value: 'saved', label: `Saved (${savedCount})` },
    ...(toWatch ? [{ value: 'watch' as Lens, label: `To watch (${toWatch})` }] : []),
    ...(keywords.length ? [{ value: 'keywords' as Lens, label: 'Your keywords' }] : []),
    ...LENSES.filter((l) => l.id !== 'all').map((l) => ({ value: l.id as Lens, label: l.label })),
    { value: 'linkedin', label: 'LinkedIn' }
  ];
  const countLabel = lens === 'saved' ? `${ordered.length} saved` : lens === 'watch' ? `${ordered.length} to watch` : `${ordered.length} in your feed`;

  return (
    <div className="stack">
      <PasteMedia onSaved={() => pick('saved')} />

      <section className="card" aria-labelledby="feed-h">
        <div className="trend-head">
          <div className="stack-s" style={{ gap: 4 }}>
            <h2 className="h2" id="feed-h">Your feed</h2>
            <span className="sub" aria-live="polite">{statusLine}</span>
          </div>
          <div className="feed-head-btns">
            <button type="button" className="btn2" onClick={() => setSheet(true)}>Sources and topics</button>
            <button type="button" className="btn" onClick={() => void refresh(true)} disabled={busy}>{busy ? 'Refreshing' : 'Refresh'}</button>
          </div>
        </div>
        <form className="stack-s" noValidate onSubmit={(e) => { e.preventDefault(); void addKeywords(); }}>
          <label htmlFor="fkw" className="lbl">Your keywords</label>
          <div className="inline-add">
            <input id="fkw" type="text" autoCapitalize="off" className="field" value={kwInput} onChange={(e) => setKwInput(e.target.value)} placeholder="Type a keyword or phrase, like quiet luxury" enterKeyHint="done" />
            <button type="submit" className="btn2">Add</button>
          </div>
        </form>
        {keywords.length > 0 && (
          <ul className="kw-list" aria-label="Keywords you follow">
            {keywords.map((k) => (
              <li className="kw-chip" key={k}>
                <button type="button" className="kw-name" onClick={() => pick('keywords', `kw:${k}`)} aria-label={`Show stories for ${k}`}>
                  {k} <span className="chip-count">{keywordCounts[k] ?? 0}</span>
                </button>
                <button type="button" className="kw-remove" onClick={() => void removeKeyword(k)} aria-label={`Stop following ${k}`}><IconClose /></button>
              </li>
            ))}
          </ul>
        )}
        {error && <p className="feed-error" role="status">{error}</p>}
      </section>

      <div className="chips chips-scroll" role="group" aria-label="Show">
        {lenses.map((o) => (
          <button key={o.value} type="button" className="chip" aria-pressed={lens === o.value} onClick={() => pick(o.value)}>{o.label}</button>
        ))}
      </div>
      {rowOptions.length > 1 && (
        <div className="chips chips-scroll" role="group" aria-label={savedView ? 'Kind' : 'Topic'}>
          <button type="button" className="chip" aria-pressed={!topic} onClick={() => { setTopic(''); setCount(PAGE); }}>{savedView ? 'Everything' : lens === 'keywords' ? 'All keywords' : 'All topics'}</button>
          {rowOptions.map((t) => (
            <button key={t} type="button" className="chip" aria-pressed={topic === t} onClick={() => { setTopic(topic === t ? '' : t); setCount(PAGE); }}>
              {optionLabel(t)} <span className="chip-count">{rowCounts[t]}</span>
            </button>
          ))}
        </div>
      )}
      <div className="row" style={{ alignItems: 'center' }}>
        <span className="sub">{countLabel}</span>
        {!savedView && <Chips<'top' | 'new'> label="Sort" value={sort} onChange={setSort} options={[{ value: 'top', label: 'Top' }, { value: 'new', label: 'Newest' }]} />}
      </div>

      {entries.length === 0 && !busy && (
        <section className="card" style={{ alignItems: 'flex-start' }}>
          <h2 className="h2">Nothing here yet</h2>
          <p className="body" style={{ fontSize: 14, lineHeight: 1.6, maxWidth: 560 }}>
            Paste a link above, type your keywords, or tap Refresh to pull this week's stories on digital health, femtech, women's health, mental health, Medicaid, Medicare and health services, plus trend forecasting and fashion with technology, AI and consumers.
          </p>
        </section>
      )}
      {entries.length > 0 && ordered.length === 0 && (
        <p className="empty">
          {lens === 'saved' ? 'Nothing saved yet. Rate a story or add a thought to keep it.'
            : lens === 'watch' ? 'Your watchlist is clear.'
            : lens === 'keywords' || topic.startsWith('kw:') ? (busy ? 'Looking for your keywords' : 'Nothing for this keyword yet. New stories come in on each refresh.')
            : 'No stories here yet. Try another topic or tap Refresh.'}
        </p>
      )}

      <div className="masonry">
        {shown.map((e) => (
          <FeedCard
            key={e.item.id}
            entry={e}
            keywords={kwOf(e.item)}
            isNew={e.story && Boolean(seenAt) && e.item.firstSeen > seenAt! && !e.item.manual}
            imageBroken={brokenImages.has(e.item.id)}
            onBrokenImage={() => setBrokenImages((s) => new Set(s).add(e.item.id))}
            onTopic={(t) => { if (t.startsWith('kw:')) setLens('keywords'); setTopic(t); setCount(PAGE); }}
          />
        ))}
      </div>
      {ordered.length > count && (
        <button type="button" className="btn2" style={{ alignSelf: 'center' }} onClick={() => setCount(count + PAGE)}>
          Show more ({ordered.length - count} left)
        </button>
      )}

      <FeedSettingsSheet open={sheet} onClose={() => setSheet(false)} settings={settings} status={status} onChanged={() => void refresh(true)} />
    </div>
  );
}

// Paste anything worth keeping: a Substack, YouTube, LinkedIn post, TikTok, pin or article, or type a film or show.
function PasteMedia({ onSaved }: { onSaved: () => void }) {
  const toast = useToast();
  const [text, setText] = useState('');
  const [type, setType] = useState<DumpType | ''>('');
  const [busy, setBusy] = useState(false);
  const raw = text.trim();
  const isLink = !/\s/.test(raw) && /^(https?:\/\/)?[\w-]+(\.[\w-]+)+([/?#]\S*)?$/i.test(raw);
  const detected: DumpType = isLink ? typeForLink(raw, 'Article') : 'Film';
  const chosen = type || detected;

  const submit = async () => {
    if (!raw) { toast('Paste a link or type a title first'); return; }
    setBusy(true);
    try {
      if (isLink) {
        const url = normalizeUrl(raw);
        const had = await db.dump.filter((d) => d.url === url).first();
        if (had) { toast('Already saved'); setText(''); setType(''); onSaved(); return; }
        if (isLinkedIn(url)) {
          // LinkedIn posts go through the feed reader, which pulls out who posted it and what they said.
          const { item } = await addPasted(url);
          const id = await saveToDump(item);
          if (type) await db.dump.update(id, { type });
        } else {
          await addDumpItem({ url, type: chosen });
        }
      } else {
        await addDumpItem({ title: raw, type: chosen });
      }
      setText('');
      setType('');
      toast(`Saved ${DUMP_LABEL[chosen]?.toLowerCase() ?? 'it'}`);
      onSaved();
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="card paste-card" aria-labelledby="paste-h" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <h2 className="h2" id="paste-h">Paste additional media</h2>
      <div className="inline-add">
        <label htmlFor="pmedia" className="sr">Link or title</label>
        <input id="pmedia" type="text" inputMode="url" autoCapitalize="off" autoCorrect="off" className="field" value={text}
          onChange={(e) => { setText(e.target.value); setType(''); }} placeholder="Substack, YouTube, LinkedIn, TikTok, any link" enterKeyHint="done" />
        <button type="submit" className="btn2" disabled={busy}>{busy ? 'Saving' : 'Save'}</button>
      </div>
      {raw && (
        <div className="paste-kind">
          <label htmlFor="pkind" className="lbl">{isLink ? 'This is' : 'A title, saved as'}</label>
          <select id="pkind" className="field" value={chosen} onChange={(e) => setType(e.target.value as DumpType)}>
            {DUMP_TYPES.map((t) => <option key={t} value={t}>{DUMP_LABEL[t]}</option>)}
          </select>
        </div>
      )}
    </form>
  );
}

function FeedCard({ entry, keywords, isNew, imageBroken, onBrokenImage, onTopic }: {
  entry: Entry; keywords: string[]; isNew: boolean; imageBroken: boolean; onBrokenImage: () => void; onTopic: (t: string) => void;
}) {
  const { item: i, saved, story, pick } = entry;
  const toast = useToast();
  const title = story ? i.title : saved!.title;
  const read = () => { if (story && !pick) void markRead(i); };
  // Rating or writing about a story keeps it: it is saved to your Dump first.
  const ensureSaved = async () => {
    if (saved) return saved.id;
    const id = await saveToDump(i);
    toast('Saved to your Dump');
    return id;
  };

  const youtube = linkKind(i.url).kind === 'youtube';
  const feedImage = !saved?.photo && !youtube && i.image && !imageBroken ? i.image : undefined;
  // An award pick shows its poster beside the title, like a film listing, instead of a banner.
  const poster = pick && i.image && !imageBroken ? i.image : undefined;
  const hasMedia = !pick && (Boolean(saved?.photo) || youtube || Boolean(feedImage));
  const tags = story ? orderedTopics(i.topics).slice(0, Math.max(1, 3 - keywords.length)) : [];
  const blurb = i.summary || saved?.blurb || '';
  useEffect(() => { if (saved && saved.blurb === undefined && !i.summary) fillBlurb(saved); }, [saved, i.summary]);
  useEffect(() => {
    if (!story || pick || saved || i.summary || i.noBlurb || !i.url) return;
    fillStoryBlurb(i.id, i.url, i.title, (summary) => (i.manual
      ? db.feedPosts.update(i.id, { summary })
      : feedDb.items.update(i.id, summary ? { summary } : { noBlurb: true })));
  }, [story, pick, saved, i.id, i.url, i.title, i.summary, i.noBlurb, i.manual]);

  const menu: { label: string; danger?: boolean; run: () => void }[] = [];
  if (saved && !saved.photo && i.url) {
    menu.push({ label: 'Find a cover', run: async () => {
      toast('Looking for a cover');
      const found = await fillFromLink(saved.id, i.url, false, true);
      toast(found ? 'Cover added' : 'No cover found for this link');
    } });
  }
  if (saved && saved.blurb === '' && !i.summary) {
    menu.push({ label: 'Look for a blurb', run: async () => {
      toast('Looking for a blurb');
      const found = await findBlurb(saved);
      if (found) await db.dump.update(saved.id, { blurb: found });
      toast(found ? 'Blurb added' : 'No blurb found for this one');
    } });
  }
  if (story && saved && !i.manual) {
    menu.push({ label: 'Unsave', run: () => {
      if ((saved.rating || saved.note) && !confirm('Unsave this? Your rating and thought go with it.')) return;
      void db.dump.delete(saved.id);
    } });
  }
  if (story && !saved && !i.manual) menu.push({ label: pick ? 'Hide this pick' : 'Hide this story', run: () => { void hideStory(i.id); toast('Hidden'); } });
  if (story && i.manual) {
    menu.push({ label: 'Delete', danger: true, run: () => {
      if (!confirm(`Delete "${title}"?`)) return;
      void db.feedPosts.delete(i.id);
      if (saved) void db.dump.delete(saved.id);
    } });
  }
  if (!story) menu.push({ label: 'Delete', danger: true, run: () => { if (confirm(`Delete "${title}"?`)) void db.dump.delete(saved!.id); } });

  return (
    <article className={`card feed-card${hasMedia ? ' has-cover' : ''}${story && i.read && !saved ? ' read' : ''}`} id={`item-${saved?.id ?? i.id}`}>
      {story && saved && <span id={`item-${i.id}`} className="anchor" aria-hidden="true" />}
      {pick ? null : saved?.photo || youtube ? (
        <LinkMedia url={i.url} cover={saved?.photo ?? i.image} title={title} />
      ) : feedImage ? (
        <a href={i.url} target="_blank" rel="noopener noreferrer" className="dump-cover" tabIndex={-1} aria-hidden="true" onClick={read}>
          <img src={feedImage} alt="" loading="lazy" referrerPolicy="no-referrer" onError={onBrokenImage} />
        </a>
      ) : null}
      <div className="feed-meta">
        {saved ? <span className={`tag ${DUMP_TAG[saved.type] ?? 't-plain'}`}>{DUMP_LABEL[saved.type] ?? saved.type}</span>
          : pick ? <span className={`tag ${DUMP_TAG[i.work ?? 'Film']}`}>{i.doc ? 'Documentary' : DUMP_LABEL[i.work ?? 'Film']}</span> : null}
        {(story || saved!.source !== 'Note') && <span className="feed-source">{story ? i.source : saved!.source}</span>}
        {!pick && <span className="sub">{story ? timeAgo(i.date) : shortDate(saved!.date)}</span>}
        {isNew && <span className="tag t-work">New</span>}
        <MoreMenu label={`More for ${title}`} items={menu} />
      </div>
      <div className={poster ? 'pick-head' : 'feed-head'}>
        {poster && (
          <a href={i.url} target="_blank" rel="noopener noreferrer" className="pick-poster" tabIndex={-1} aria-hidden="true">
            <img src={poster} alt="" loading="lazy" referrerPolicy="no-referrer" onError={onBrokenImage} />
          </a>
        )}
        <div className="feed-head-text">
          {i.url ? (
            <a href={i.url} target="_blank" rel="noopener noreferrer" className="dump-title" onClick={read}>{title}</a>
          ) : (
            <span className="dump-title">{title}</span>
          )}
          {i.author && <span className="sub">{i.kind === 'linkedin' ? `Posted by ${i.author}` : `By ${i.author}`}</span>}
          {i.awards?.length ? <ul className="award-lines">{i.awards.slice(0, 3).map((l) => <li key={l}>{l}</li>)}</ul> : null}
        </div>
      </div>
      {blurb && <p className="feed-summary">{blurb}</p>}
      {(tags.length > 0 || keywords.length > 0 || (i.also?.length ?? 0) > 0) && (
        <div className="feed-tags">
          {keywords.map((k) => (
            <button key={`kw:${k}`} type="button" className="tag t-kw tag-btn" onClick={() => onTopic(`kw:${k}`)} aria-label={`Show only ${k}`}>{k}</button>
          ))}
          {tags.map((t) => (
            <button key={t} type="button" className={`${topicTagClass(t)} tag-btn`} onClick={() => onTopic(t)} aria-label={`Show only ${topicLabel(t)}`}>{topicLabel(t)}</button>
          ))}
          {i.also?.length ? <span className="sub">Also in {i.also.slice(0, 3).join(', ')}</span> : null}
        </div>
      )}
      {isScreen(saved) && (
        <div className="row" style={{ alignItems: 'center' }}>
          <span className={`tag ${saved!.watched ? 't-plain' : 't-work'}`}>{saved!.watched ? 'Watched' : 'To watch'}</span>
          <button type="button" className="btn-text" onClick={() => void db.dump.update(saved!.id, { watched: !saved!.watched })}>{saved!.watched ? 'Back to the watchlist' : 'Mark as watched'}</button>
        </div>
      )}
      <div className="feed-act">
        <Stars small label={`Rating for ${title}`} value={saved?.rating ?? 0} onPick={async (n) => { const id = await ensureSaved(); await db.dump.update(id, { rating: n }); }} />
        {saved
          ? <span className="saved-pill">Saved</span>
          : <button type="button" className="btn-text" onClick={() => void ensureSaved()}>Save</button>}
      </div>
      <ThoughtBox id={saved?.id ?? i.id} title={title} saved={saved} ensureSaved={ensureSaved} />
    </article>
  );
}

// Your one thought on something: tap to write or change it, it saves when you tap away.
function ThoughtBox({ id, title, saved, ensureSaved }: { id: string; title: string; saved?: DumpItem; ensureSaved: () => Promise<string> }) {
  // Thoughts posted before there was one box come in as its first lines.
  const stored = saved ? saved.note || (saved.comments ?? []).map((c) => c.text).join('\n') : '';
  const [text, setText] = useState(stored);
  const [editing, setEditing] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (document.activeElement !== ref.current) setText(stored); }, [stored]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [text]);
  const dirty = text.trim() !== stored.trim();
  const save = async () => {
    setEditing(false);
    if (!dirty) return;
    const sid = await ensureSaved();
    await db.dump.update(sid, { note: text.trim(), comments: [] });
  };
  return (
    <div className={`thought${editing ? ' on' : ''}`}>
      <label htmlFor={`th-${id}`} className="sr">Your thought on {title}</label>
      <textarea ref={ref} id={`th-${id}`} rows={1} className="thought-box" value={text} placeholder="Add a thought"
        onFocus={() => setEditing(true)} onChange={(e) => setText(e.target.value)} onBlur={() => void save()} />
      {editing && dirty && (
        <button type="button" className="btn2 thought-save" onMouseDown={(e) => e.preventDefault()} onClick={() => ref.current?.blur()}>Save</button>
      )}
    </div>
  );
}

// A small menu for the things you rarely need, like deleting.
function MoreMenu({ label, items }: { label: string; items: { label: string; danger?: boolean; run: () => void }[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  if (!items.length) return null;
  return (
    <div className="more" ref={ref}>
      <button type="button" className="more-btn" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.8" fill="currentColor" /><circle cx="12" cy="12" r="1.8" fill="currentColor" /><circle cx="19" cy="12" r="1.8" fill="currentColor" /></svg>
      </button>
      {open && (
        <div className="more-menu" role="menu">
          {items.map((it) => (
            <button key={it.label} type="button" role="menuitem" className={`more-item${it.danger ? ' danger' : ''}`} onClick={() => { setOpen(false); it.run(); }}>{it.label}</button>
          ))}
        </div>
      )}
    </div>
  );
}

const GROUP_ORDER: SourceGroup[] = ['health', 'fashion', 'film', 'tech', 'search', 'linkedin'];
const DOMAIN_OPTIONS = [{ value: 'health', label: 'Healthcare' }, { value: 'fashion', label: 'Fashion' }, { value: 'both', label: 'Both' }] as const;

function FeedSettingsSheet({ open, onClose, settings: stored, status, onChanged }: { open: boolean; onClose: () => void; settings: FeedSettings; status: FeedSourceStatus[]; onChanged: () => void }) {
  const toast = useToast();
  // A local copy, so switches and chips respond at once while the change is saved.
  const [settings, setSettings] = useState(stored);
  useEffect(() => { setSettings(stored); }, [stored]);
  const [dirty, setDirty] = useState(false);
  const [mode, setMode] = useState<'feed' | 'search'>('feed');
  const [form, setForm] = useState<{ url: string; query: string; name: string; domain: 'health' | 'fashion' | 'both'; keep: 'all' | 'match' }>({ url: '', query: '', name: '', domain: 'health', keep: 'all' });
  const [finding, setFinding] = useState(false);
  const byId = useMemo(() => Object.fromEntries(status.map((s) => [s.id, s])), [status]);
  const skip = new Set(settings.skip);
  const muted = new Set(settings.mutedTopics);

  const save = async (patch: Partial<FeedSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    setDirty(true);
    await setMeta('feedSettings', next);
  };
  const close = () => {
    onClose();
    if (dirty) { setDirty(false); onChanged(); }
  };

  const statusText = (id: string) => {
    const s = byId[id];
    if (!s) return { text: 'Not read yet', bad: false };
    if (!s.ok) return { text: `Did not answer (${s.error})`, bad: true };
    return { text: s.kept ? `${s.kept} ${s.kept === 1 ? 'story' : 'stories'}` : 'Nothing on your topics', bad: false };
  };

  const find = async () => {
    if (!form.url.trim()) { toast('Paste a site or feed address first'); return; }
    setFinding(true);
    const r = await discoverFeed(form.url);
    setFinding(false);
    if (r.error === 'linkedin') { toast('LinkedIn has no feeds. Paste single posts into the box on the feed instead.'); return; }
    if (!r.url) { toast(r.error === 'no feed found' ? 'No feed found on that site' : 'Could not open that site'); return; }
    setForm({ ...form, url: r.url, name: form.name || r.title || '' });
    toast(`Found a feed with ${r.items ?? 0} stories`);
  };

  const add = async () => {
    const name = form.name.trim();
    let source: CustomFeedSource;
    if (mode === 'search') {
      const query = form.query.trim();
      if (!query) { toast('Type what to search for first'); return; }
      source = { id: uid().slice(0, 12), name: name || `Search: ${query}`, query, domain: form.domain, keep: form.keep, topics: [] };
    } else {
      const url = normalizeUrl(form.url);
      try { new URL(url); } catch { toast('Paste a feed or site address first'); return; }
      if (/linkedin\.com/i.test(url)) { toast('LinkedIn has no feeds. Paste single posts into the box on the feed instead.'); return; }
      source = { id: uid().slice(0, 12), name: name || new URL(url).hostname.replace(/^www\./, ''), url, domain: form.domain, keep: form.keep, topics: [] };
    }
    await save({ custom: [...settings.custom, source] });
    setForm({ url: '', query: '', name: '', domain: form.domain, keep: 'all' });
    toast('Added. It is read on the next refresh.');
  };

  return (
    <Sheet title="Sources and topics" open={open} onClose={close}>
      <section className="stack-s" aria-labelledby="ft-h">
        <h3 className="lbl" id="ft-h">Topics you follow</h3>
        <span className="sub">Turn a topic off to hide its stories. Pasted and saved stories always stay.</span>
        {(['health', 'fashion', 'film', 'tech'] as const).map((g) => (
          <div className="chips" role="group" aria-label={g === 'health' ? 'Healthcare topics' : g === 'fashion' ? 'Fashion topics' : g === 'film' ? 'Film and TV topics' : 'Tech topics'} key={g}>
            {TOPICS.filter((t) => t.group === g).map((t) => (
              <button key={t.id} type="button" className="chip" aria-pressed={!muted.has(t.id)}
                onClick={() => void save({ mutedTopics: muted.has(t.id) ? settings.mutedTopics.filter((x) => x !== t.id) : [...settings.mutedTopics, t.id] })}>
                {t.label}
              </button>
            ))}
          </div>
        ))}
      </section>

      {GROUP_ORDER.map((g) => (
        <section className="stack-s" key={g} aria-label={GROUP_LABELS[g]} style={{ gap: 0 }}>
          <h3 className="lbl" style={{ marginBottom: 4 }}>{GROUP_LABELS[g]}</h3>
          {SOURCES.filter((s) => s.group === g).map((s) => {
            const st = statusText(s.id);
            return (
              <label className={`feed-src${st.bad && !skip.has(s.id) ? ' bad' : ''}`} key={s.id}>
                <input type="checkbox" checked={!skip.has(s.id)} onChange={(e) => void save({ skip: e.target.checked ? settings.skip.filter((x) => x !== s.id) : [...settings.skip, s.id] })} />
                <span className="feed-src-name">{s.name}</span>
                <span className="sub">{skip.has(s.id) ? 'Off' : st.text}</span>
              </label>
            );
          })}
        </section>
      ))}

      <section className="stack-s" aria-labelledby="fc-h" style={{ gap: 0 }}>
        <h3 className="lbl" id="fc-h" style={{ marginBottom: 4 }}>{GROUP_LABELS.custom}</h3>
        {settings.custom.length === 0 && <span className="sub" style={{ padding: '6px 0' }}>Add a Substack, a newsletter, any site with a feed, or a Google News search.</span>}
        {settings.custom.map((c) => {
          const st = statusText(`c-${c.id}`);
          return (
            <div className={`feed-src${st.bad ? ' bad' : ''}`} key={c.id}>
              <span className="feed-src-name">{c.name}<span className="sub" style={{ display: 'block' }}>{c.query ? `Google News: ${c.query}` : c.url}</span></span>
              <span className="sub">{st.text}</span>
              <button type="button" className="btn-text btn-danger" onClick={() => void save({ custom: settings.custom.filter((x) => x.id !== c.id) })} aria-label={`Remove ${c.name}`}>Remove</button>
            </div>
          );
        })}
      </section>

      <form className="stack-s card" style={{ gap: 10, padding: 16 }} noValidate onSubmit={(e) => { e.preventDefault(); void add(); }} aria-labelledby="fa-h">
        <h3 className="h2" id="fa-h" style={{ fontSize: 19 }}>Add a source</h3>
        <Chips<'feed' | 'search'> label="Kind of source" value={mode} onChange={setMode} options={[{ value: 'feed', label: 'A site or feed' }, { value: 'search', label: 'A Google News search' }]} />
        {mode === 'feed' ? (
          <>
            <label htmlFor="fa-url" className="lbl">Site or feed address</label>
            <div className="inline-add">
              <input id="fa-url" type="url" inputMode="url" autoCapitalize="off" autoCorrect="off" className="field" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="writer.substack.com or a feed link" />
              <button type="button" className="btn2" onClick={() => void find()} disabled={finding}>{finding ? 'Looking' : 'Find feed'}</button>
            </div>
          </>
        ) : (
          <>
            <label htmlFor="fa-q" className="lbl">Search for</label>
            <input id="fa-q" type="text" className="field" value={form.query} onChange={(e) => setForm({ ...form, query: e.target.value })} placeholder='For example "GLP-1" fashion, or Oura ring' />
          </>
        )}
        <label htmlFor="fa-name" className="lbl">Name (optional)</label>
        <input id="fa-name" type="text" className="field" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="How it shows in the feed" />
        <span className="lbl">It covers</span>
        <Chips label="It covers" value={form.domain} onChange={(v) => setForm({ ...form, domain: v })} options={[...DOMAIN_OPTIONS]} />
        <span className="lbl">Keep</span>
        <Chips<'all' | 'match'> label="Keep" value={form.keep} onChange={(v) => setForm({ ...form, keep: v })} options={[{ value: 'all', label: 'Every story' }, { value: 'match', label: 'Only stories on my topics' }]} />
        <button type="submit" className="btn">Add source</button>
      </form>
    </Sheet>
  );
}
