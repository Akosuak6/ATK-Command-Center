// GET /api/awards -> { at, items }
// Films, shows and documentaries nominated at American award shows in the last 15 months, from Wikidata,
// with a poster and the opening of each one's Wikipedia article. Everything here is real data: the
// nominations come from Wikidata and the blurbs and posters from Wikipedia, nothing is written up.
import { fetchWithTimeout } from './_safe.js';

const UA = 'command-center-feed/1.0 (personal dashboard)';

// Each show and the feed topic it tags.
const SHOWS = {
  Q19020: 'oscars', Q1011547: 'golden-globes', Q268200: 'sag-awards', Q1044427: 'emmys',
  Q7585305: 'critics-choice', Q2465314: 'critics-choice', Q311836: 'spirit-awards', Q1538791: 'gotham-awards',
  Q3406648: 'guild-awards', Q1111310: 'guild-awards', Q1415017: 'guild-awards'
};
const SHOW_LABEL = {
  oscars: 'Oscars', 'golden-globes': 'Golden Globes', 'sag-awards': 'SAG Awards', emmys: 'Emmys', 'critics-choice': "Critics' Choice",
  'spirit-awards': 'Spirit Awards', 'gotham-awards': 'Gotham Awards', 'guild-awards': 'Guild awards'
};
// The headline prizes count for more when ranking.
const TOP = /best (picture|motion picture|film|feature|television series|drama series|comedy series|limited series|documentary feature|animated feature|international feature)|outstanding (drama|comedy|limited|anthology) series|outstanding performance by a cast|outstanding performance by an ensemble/i;

// The order shows are listed on a card, best known first.
const RANK = ['oscars', 'golden-globes', 'emmys', 'sag-awards', 'critics-choice', 'spirit-awards', 'gotham-awards', 'guild-awards'];

let memo = null; // { at, items } kept while this server instance is warm

async function sparql(query) {
  const r = await fetchWithTimeout(`https://query.wikidata.org/sparql?query=${encodeURIComponent(query)}`, {
    headers: { 'user-agent': UA, accept: 'application/sparql-results+json' }
  }, 40000);
  if (!r.ok) throw new Error(`wikidata ${r.status}`);
  return (await r.json()).results.bindings;
}

const qid = (uri) => uri.split('/').pop();

// "Academy Award for Best Picture" -> "Best Picture"; "Best Motion Picture – Drama" -> "Best Motion Picture, Drama".
const category = (label) => label.replace(/^.*?\bAwards? for /, '').replace(/^Outstanding Performance by an? /, '').replace(/\s*[–—-]\s+/g, ', ').trim();
// "Sinners (2025 film)" -> "Sinners"
const plainTitle = (t) => t.replace(/\s*\((?:\d{4} )?(?:American |British )?(?:film|TV series|miniseries|documentary|television series)\)\s*$/i, '');

function shortBlurb(raw = '') {
  const s = String(raw)
    .replace(/([a-z])\.([A-Z])/g, '$1. $2') // paragraphs joined without a space
    .replace(/\s*[—–]\s*/g, ', ') // no dashes in the app's copy
    .replace(/\s*\([^)]*:[^)]*\)/g, '') // "(Portuguese: O Agente Secreto)"
    .replace(/\s*\([^)]{40,}\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const sentences = s.match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g) || [s];
  let out = '';
  for (const x of sentences) {
    const next = out ? `${out} ${x.trim()}` : x.trim();
    if (out && next.length > 220) break;
    out = next;
    if (out.length >= 90) break;
  }
  return out.length > 220 ? `${out.slice(0, 220).replace(/\s+\S*$/, '')}…` : out;
}

async function build() {
  const cutoff = new Date(Date.now() - 15 * 30 * 86400000).toISOString().slice(0, 10);
  const rows = await sparql(`
SELECT ?work ?show ?awardLabel ?won ?time WHERE {
  VALUES ?show { ${Object.keys(SHOWS).map((q) => `wd:${q}`).join(' ')} }
  ?award wdt:P361 ?show .
  { ?work p:P1411 ?st . ?st ps:P1411 ?award . BIND(false AS ?won) }
  UNION { ?work p:P166 ?st . ?st ps:P166 ?award . BIND(true AS ?won) }
  UNION { ?person p:P1411 ?st . ?st ps:P1411 ?award ; pq:P1686 ?work . BIND(false AS ?won) }
  UNION { ?person p:P166 ?st . ?st ps:P166 ?award ; pq:P1686 ?work . BIND(true AS ?won) }
  OPTIONAL { ?st pq:P585 ?t1 }
  OPTIONAL { ?st pq:P805 ?cer . ?cer wdt:P585 ?t2 }
  BIND(COALESCE(?t1, ?t2) AS ?time)
  FILTER(BOUND(?time) && ?time >= "${cutoff}T00:00:00Z"^^xsd:dateTime)
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". }
} LIMIT 5000`);
  const ids = [...new Set(rows.map((b) => qid(b.work.value)))];
  if (!ids.length) return [];

  // Which of those are films or shows (not people, songs or single episodes), with their English Wikipedia page.
  const kinds = await sparql(`
SELECT ?work ?title ?film ?tv ?doc ?episode WHERE {
  VALUES ?work { ${ids.map((q) => `wd:${q}`).join(' ')} }
  ?article schema:about ?work ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?title .
  BIND(EXISTS { ?work wdt:P31/wdt:P279* wd:Q11424 } AS ?film)
  BIND(EXISTS { ?work wdt:P31/wdt:P279* wd:Q15416 } AS ?tv)
  BIND(EXISTS { ?work wdt:P31/wdt:P279* wd:Q93204 } || EXISTS { ?work wdt:P136 wd:Q93204 } AS ?doc)
  BIND(EXISTS { ?work wdt:P31/wdt:P279* wd:Q21191270 } || EXISTS { ?work wdt:P31/wdt:P279* wd:Q3464665 } AS ?episode)
}`);
  const yes = (b, k) => b[k]?.value === 'true';
  const info = new Map();
  for (const k of kinds) {
    if ((!yes(k, 'film') && !yes(k, 'tv')) || yes(k, 'episode')) continue;
    info.set(qid(k.work.value), { page: k.title.value, tv: yes(k, 'tv') && !yes(k, 'film'), doc: yes(k, 'doc') });
  }

  const works = new Map();
  for (const b of rows) {
    const id = qid(b.work.value);
    const meta = info.get(id);
    if (!meta) continue;
    const w = works.get(id) || { id, ...meta, awards: new Map(), latest: '' };
    const show = SHOWS[qid(b.show.value)];
    const cat = category(b.awardLabel?.value || '');
    const key = `${show}|${cat}`;
    const won = b.won.value === 'true';
    const time = (b.time?.value || '').slice(0, 10);
    const prev = w.awards.get(key);
    w.awards.set(key, { show, cat, won: Boolean(prev?.won) || won, time: prev && prev.time > time ? prev.time : time });
    if (time > w.latest) w.latest = time;
    works.set(id, w);
  }

  // One entry per title, so a show listed twice under two pages counts once.
  const seen = new Set();
  const list = [...works.values()]
    .map((w) => {
      const aw = [...w.awards.values()];
      const score = aw.reduce((s, a) => s + (a.won ? 3 : 1) + (TOP.test(a.cat) ? 3 : 0), 0) + (/short/i.test(aw.map((a) => a.cat).join(' ')) && aw.length === 1 ? -1 : 0);
      return { ...w, aw, score };
    })
    .sort((a, b) => b.score - a.score || b.latest.localeCompare(a.latest))
    .filter((w) => {
      const t = plainTitle(w.page).toLowerCase().replace(/^welcome to /, '');
      if (seen.has(t)) return false;
      seen.add(t);
      return true;
    })
    .slice(0, 60);

  // Blurbs and posters from Wikipedia, twenty pages at a time.
  const pages = new Map();
  for (let i = 0; i < list.length; i += 20) {
    const titles = list.slice(i, i + 20).map((w) => w.page).join('|');
    const url = `https://en.wikipedia.org/w/api.php?action=query&format=json&redirects=1&prop=extracts|pageimages&exintro=1&explaintext=1&exsentences=3&exlimit=20&piprop=thumbnail&pithumbsize=600&pilimit=20&pilicense=any&titles=${encodeURIComponent(titles)}`;
    const r = await fetchWithTimeout(url, { headers: { 'user-agent': UA } }, 15000).catch(() => null);
    const j = r?.ok ? await r.json() : null;
    const redirects = new Map([...(j?.query?.normalized ?? []), ...(j?.query?.redirects ?? [])].map((x) => [x.to, x.from]));
    for (const p of Object.values(j?.query?.pages ?? {})) {
      let from = p.title;
      while (redirects.has(from)) from = redirects.get(from);
      pages.set(from, { extract: p.extract || '', image: p.thumbnail?.source || '' });
      pages.set(p.title, pages.get(from));
    }
  }

  return list.map((w) => {
    const p = pages.get(w.page) || { extract: '', image: '' };
    // One line per show, wins first: "Oscars: won Best Picture and 5 more".
    const byShow = new Map();
    for (const a of w.aw) {
      const s = byShow.get(a.show) || { won: [], nom: [], time: '' };
      (a.won ? s.won : s.nom).push(a.cat);
      if (a.time > s.time) s.time = a.time;
      byShow.set(a.show, s);
    }
    const shows = [...byShow].sort((a, b) => RANK.indexOf(a[0]) - RANK.indexOf(b[0]));
    const line = (cats, verb) => `${verb} ${cats[0]}${cats.length > 1 ? ` and ${cats.length - 1} more` : ''}`;
    const lines = shows.slice(0, 3).map(([show, s]) => `${SHOW_LABEL[show]}: ${s.won.length ? line(s.won, 'won') : line(s.nom, 'nominated for')}`);
    const lead = shows[0];
    return {
      id: `aw-${w.id}`,
      url: `https://en.wikipedia.org/wiki/${encodeURIComponent(w.page.replace(/ /g, '_'))}`,
      title: plainTitle(w.page),
      summary: shortBlurb(p.extract),
      image: p.image || undefined,
      source: `${SHOW_LABEL[lead[0]]} ${lead[1].time.slice(0, 4)}`,
      date: `${w.latest}T12:00:00Z`,
      topics: [...new Set([...byShow.keys(), ...(w.doc ? ['documentaries'] : [])])],
      awards: lines,
      work: w.tv ? 'TV show' : 'Film',
      doc: w.doc,
      score: w.score
    };
  });
}

export default async function handler(req, res) {
  if (memo && Date.now() - memo.at < 12 * 3600 * 1000) return res.status(200).json(memo);
  try {
    const items = await build();
    memo = { at: Date.now(), items };
    res.setHeader('Cache-Control', 'public, max-age=43200');
    return res.status(200).json(memo);
  } catch (e) {
    if (memo) return res.status(200).json(memo);
    return res.status(502).json({ error: 'Could not reach Wikidata', detail: String(e?.message || e) });
  }
}
