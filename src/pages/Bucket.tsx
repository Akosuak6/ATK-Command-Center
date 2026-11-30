import { useState } from 'react';
import { db, uid, useTable } from '../lib/db';
import { hrefFor, navigate } from '../lib/router';
import { longDate, monthYear, shortDate, todayISO } from '../lib/format';
import type { BucketCategory, BucketItem } from '../lib/types';
import { Chips, Sheet, useToast } from '../components/ui';
import { CheckRows } from '../components/CheckRows';
import { ImagePicker } from '../components/ImagePicker';
import { useFocusItem } from '../components/Search';
import { addFoundBooks } from '../lib/booklist';

export const BUCKET_CATEGORIES: BucketCategory[] = ['Travel', 'Food', 'Experiences', 'Books', 'Fitness', 'Money', 'Learning', 'Other'];

const openQuip = (n: number) => (n === 0 ? 'Dream big, add the first one' : n < 5 ? 'A short list of big dreams' : n < 15 ? 'Plenty to look forward to' : 'A life full of plans');
const doneQuip = (n: number) => (n === 0 ? 'This could be the year' : n === 1 ? 'One down, more to go' : `${n} memories made`);

// Dated items first, soonest first, then the rest by when you added them.
const byWhen = (a: BucketItem, b: BucketItem) => (a.by && b.by ? a.by.localeCompare(b.by) : a.by ? -1 : b.by ? 1 : a.date.localeCompare(b.date));

const MAKE_LABEL: Partial<Record<BucketCategory, string>> = { Travel: 'Plan this trip', Books: 'Add to bookshelf', Food: 'Add to restaurants' };

export function HomeBucket({ focus }: { focus?: string }) {
  const items = useTable(db.bucket, 'date');
  const trips = useTable(db.trips);
  const books = useTable(db.books);
  const restaurants = useTable(db.restaurants);
  const toast = useToast();
  const [filter, setFilter] = useState<'All' | BucketCategory>('All');
  const [category, setCategory] = useState<BucketCategory>('Travel');
  const [openId, setOpenId] = useState<string | null>(null);
  useFocusItem(focus, items.length > 0);

  const year = todayISO().slice(0, 4);
  const open = items.filter((i) => !i.done).sort(byWhen);
  const done = items.filter((i) => i.done).sort((a, b) => (b.doneOn ?? '').localeCompare(a.doneOn ?? ''));
  const doneThisYear = done.filter((i) => (i.doneOn ?? '').startsWith(year)).length;
  const nextUp = open.find((i) => i.by);
  const cats = BUCKET_CATEGORIES.filter((c) => open.some((i) => i.category === c));
  const inFilter = (i: BucketItem) => filter === 'All' || i.category === filter;
  const current = items.find((i) => i.id === openId) ?? null;

  const crossOff = async (b: BucketItem) => {
    await db.bucket.update(b.id, b.done ? { done: false, doneOn: undefined } : { done: true, doneOn: todayISO() });
    if (!b.done) toast(`Crossed off: ${b.title}`);
  };

  // A bucket list item can become the real thing in another tab.
  const linked = (b: BucketItem) => {
    const [kind, id] = (b.link ?? '').split(':');
    if (kind === 'trip' && trips.some((t) => t.id === id)) return { label: 'Open the trip', href: hrefFor('money', 'trips', id) };
    if (kind === 'book' && books.some((x) => x.id === id)) return { label: 'On your shelf', href: hrefFor('dump', 'books', id) };
    if (kind === 'restaurant' && restaurants.some((r) => r.id === id)) return { label: 'In your restaurants', href: hrefFor('social', 'calendar', id) };
    return null;
  };
  const makeReal = async (b: BucketItem) => {
    if (b.category === 'Travel') {
      const id = uid();
      await db.trips.add({ id, name: b.title, cost: 0, saved: 0, status: 'Dreaming', date: b.by ?? '', ...(b.photo ? { photo: b.photo } : {}) });
      await db.bucket.update(b.id, { link: `trip:${id}` });
      setOpenId(null);
      navigate('money', 'trips', id);
    } else if (b.category === 'Books') {
      const [id] = await addFoundBooks([{ title: b.title, author: '' }], 'Want to read');
      await db.bucket.update(b.id, { link: `book:${id}` });
      toast('Added to Want to read');
    } else if (b.category === 'Food') {
      const id = uid();
      await db.restaurants.add({ id, name: b.title, cuisine: '', hood: '', list: 'Want to try', ...(b.photo ? { photo: b.photo } : {}) });
      await db.bucket.update(b.id, { link: `restaurant:${id}` });
      toast('Added to Want to try');
    }
  };

  const doneWhen = (b: BucketItem) => (b.doneOn ? `${shortDate(b.doneOn)}${b.doneOn.slice(0, 4) !== year ? `, ${b.doneOn.slice(0, 4)}` : ''}` : undefined);

  return (
    <div className="stack">
      <section aria-label="Bucket list" className="stats bucket-stats">
        <div className="stat"><span className="lbl">On your list</span><span className="num">{open.length}</span><span className="sub quip">{openQuip(open.length)}</span></div>
        <div className="stat"><span className="lbl">Crossed off in {year}</span><span className="num">{doneThisYear}</span><span className="sub quip">{doneQuip(doneThisYear)}</span></div>
        <div className="stat">
          <span className="lbl">Next up</span>
          <span className="num" style={{ fontSize: 26 }}>{nextUp ? nextUp.title : 'No dates yet'}</span>
          <span className="sub quip">{nextUp ? `By ${longDate(nextUp.by!)}` : 'Give one a date to aim for'}</span>
        </div>
      </section>

      <section className="card" aria-labelledby="bucket-h">
        <h2 className="h2" id="bucket-h">Bucket list</h2>
        {cats.length > 1 && (
          <Chips label="Filter by kind" value={filter} onChange={setFilter} options={[{ value: 'All' as const, label: `All (${open.length})` }, ...cats.map((c) => ({ value: c, label: c }))]} />
        )}
        <CheckRows
          items={[...open, ...done].filter(inFilter).map((b) => ({
            id: b.id,
            text: b.title,
            done: b.done,
            tag: b.category,
            sub: b.done ? doneWhen(b) : b.by ? `By ${monthYear(b.by)}` : undefined
          }))}
          onToggle={(id) => { const b = items.find((x) => x.id === id); if (b) void crossOff(b); }}
          onOpen={setOpenId}
          onAdd={(title) => void db.bucket.add({ id: uid(), title, category: filter === 'All' ? category : filter, done: false, date: todayISO() })}
          addLabel="Add to your bucket list"
          addExtra={filter === 'All' && (
            <select className="field crow-kind" aria-label="Kind" value={category} onChange={(e) => setCategory(e.target.value as BucketCategory)}>
              {BUCKET_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          )}
          empty={open.length === 0 ? 'Nothing on your bucket list yet.' : undefined}
          doneLabel="Crossed off"
        />
      </section>

      <BucketSheet item={current} link={current ? linked(current) : null} onClose={() => setOpenId(null)} onMakeReal={() => current && void makeReal(current)} onCrossOff={() => current && void crossOff(current)} />
    </div>
  );
}

// One bucket list item, opened from its row: change anything, make it real, cross it off.
function BucketSheet({ item, link, onClose, onMakeReal, onCrossOff }: {
  item: BucketItem | null; link: { label: string; href: string } | null; onClose: () => void; onMakeReal: () => void; onCrossOff: () => void;
}) {
  const set = (patch: Partial<BucketItem>) => { if (item) void db.bucket.update(item.id, patch); };
  const make = item ? MAKE_LABEL[item.category] : undefined;
  return (
    <Sheet title={item?.title ?? 'Bucket list'} open={!!item} onClose={onClose}>
      {item && (
        <div className="stack-s bucket-sheet" key={item.id}>
          <label htmlFor="bs-title" className="lbl">What</label>
          <input id="bs-title" className="field" defaultValue={item.title}
            onBlur={(e) => { const t = e.target.value.trim(); if (t && t !== item.title) set({ title: t }); }} />
          <div className="form-grid">
            <div className="form-col">
              <label htmlFor="bs-kind" className="lbl">Kind</label>
              <select id="bs-kind" className="field" value={item.category} onChange={(e) => set({ category: e.target.value as BucketCategory })}>
                {BUCKET_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div className="form-col">
              <label htmlFor="bs-by" className="lbl">Done by</label>
              <input id="bs-by" type="date" className="field" value={item.by ?? ''} onChange={(e) => set({ by: e.target.value || undefined })} />
            </div>
          </div>
          <label htmlFor="bs-note" className="lbl">Note</label>
          <textarea id="bs-note" rows={3} className="area" defaultValue={item.note ?? ''}
            onBlur={(e) => { const n = e.target.value.trim(); if (n !== (item.note ?? '')) set({ note: n || undefined }); }} />
          <ImagePicker id="bs-photo" label="Photo" value={item.photo} onChange={(photo) => set({ photo })} />
          {link
            ? <a className="btn2" href={link.href} onClick={onClose}>{link.label}</a>
            : make && !item.done && <button type="button" className="btn2" onClick={onMakeReal}>{make}</button>}
          <button type="button" className="btn" onClick={() => { onCrossOff(); onClose(); }}>{item.done ? 'Put it back' : 'Cross it off'}</button>
          <button type="button" className="btn-text btn-danger" style={{ alignSelf: 'center' }}
            onClick={() => { if (confirm(`Delete "${item.title}"?`)) { void db.bucket.delete(item.id); onClose(); } }}>Delete</button>
        </div>
      )}
    </Sheet>
  );
}
