import { useEffect, useState, type ReactNode } from 'react';
import { db, setMeta, uid, useMeta, useTable } from '../lib/db';
import { hrefFor } from '../lib/router';
import { addDays, bannerDate, clock12, longDate, sameMonth, shortDate, titleCase, todayISO } from '../lib/format';
import { goalProgress, learningScore, moneyScore, recovery, socialScore } from '../lib/calc';
import type { ClassType, Facial, Goal, Habit, HealthDay, Horizon, MoneySnapshot, PayeeRule, SkincareStep } from '../lib/types';
import { addFoundBooks } from '../lib/booklist';
import { Bar, Chips, EditButton, Sheet, areaClass, useNow, useToast } from '../components/ui';
import { IconChevronLeft, IconChevronRight } from '../components/Icons';
import { dayMap, periodFor, type Period } from '../lib/plan';
import { TableEditor, type FieldDef } from '../components/ListEditor';
import { DUMP_LABEL, DUMP_TAG } from './Dump';
import { useCategoryMap, useExportSpend } from '../lib/money';
import type { Workout } from '../lib/hevy';
import { summaryRows, type SummaryRow } from '../lib/summary';
import { CheckRow, CheckRows } from '../components/CheckRows';
import { MiniCalendar } from '../components/MiniCalendar';
import { CLASS_TYPES, nightName } from './Health';
import { habitCount, habitCountOn } from '../lib/habits';
import { activityText, isActivity } from '../lib/activities';

const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const DOW3 = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const HORIZONS: { value: Horizon; label: string }[] = [
  { value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }, { value: 'quarter', label: 'Quarter' }, { value: 'year', label: 'Year' }
];
const SPAN: Record<Horizon, string> = { week: 'week', month: 'month', quarter: 'quarter', year: 'year' };

const savedHorizon = (): Horizon => {
  try {
    const v = localStorage.getItem('planHorizon');
    return v === 'month' || v === 'quarter' || v === 'year' ? v : 'week';
  } catch { return 'week'; }
};

const toggleIn = (list: string[], d: string) => (list.includes(d) ? list.filter((x) => x !== d) : [...list, d]);

// Home: how each part of your life is going over the week, month, quarter or year you pick,
// today's quick log, your to-dos for the period, and a calendar of what is coming.
export function HomeToday() {
  const today = todayISO();
  const [h, setH] = useState<Horizon>(savedHorizon);
  const [offset, setOffset] = useState(0);
  const p = periodFor(h, offset);
  const pick = (v: Horizon) => {
    setH(v);
    setOffset(0);
    try { localStorage.setItem('planHorizon', v); } catch { /* the view just resets next time */ }
  };

  return (
    <div className="stack">
      <HomeHeader h={h} p={p} offset={offset} onPick={pick} onOffset={setOffset} />
      <Summary h={h} p={p} />
      <div className="grid2">
        <DailyLog today={today} />
        <PeriodTodos h={h} p={p} />
      </div>
      <HomeCalendar h={h} p={p} />
      <RecentlyDumped />
    </div>
  );
}

function HomeHeader({ h, p, offset, onPick, onOffset }: { h: Horizon; p: Period; offset: number; onPick: (v: Horizon) => void; onOffset: (n: number) => void }) {
  const now = useNow(10000);
  const hr = now.getHours();
  const nowHM = `${String(hr).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  return (
    <section className="card home-head" aria-labelledby="period-h">
      <div className="home-clock" aria-label={`${clock12(nowHM)} ${hr < 12 ? 'AM' : 'PM'}`}>
        <div className="flip chrome" aria-hidden="true">
          <span className="flip-num">{String(hr % 12 || 12).padStart(2, '0')}</span>
          <span className="flip-tag" style={{ left: 8 }}>{hr < 12 ? 'AM' : 'PM'}</span>
        </div>
        <div className="flip chrome" aria-hidden="true">
          <span className="flip-num">{String(now.getMinutes()).padStart(2, '0')}</span>
          <span className="flip-tag" style={{ right: 8 }}>{DAYS[now.getDay()]}</span>
        </div>
      </div>
      {/* On a phone the time is a line of type; the status bar already has a clock. */}
      <span className="home-now" aria-hidden="true">
        <span className="lbl">{bannerDate(now)}</span>
        <span className="home-time"><span className="chrome-text">{clock12(nowHM)}</span><small>{hr < 12 ? 'AM' : 'PM'}</small></span>
      </span>
      <div className="home-period">
        <div className="plan-title">
          <button type="button" className="icon-btn" aria-label={`Previous ${SPAN[h]}`} onClick={() => onOffset(offset - 1)}><IconChevronLeft /></button>
          <div className="stack-s" style={{ gap: 2, minWidth: 0 }}>
            <h2 className="h2" id="period-h">{p.title}</h2>
            <span className="sub">{p.range}</span>
          </div>
          <button type="button" className="icon-btn" aria-label={`Next ${SPAN[h]}`} onClick={() => onOffset(offset + 1)}><IconChevronRight /></button>
          {offset !== 0 && <button type="button" className="btn-text" onClick={() => onOffset(0)}>Now</button>}
        </div>
        <div className="seg"><Chips label="View" value={h} onChange={onPick} options={HORIZONS} /></div>
      </div>
    </section>
  );
}

// The squares on a tile, one per day: a week in a row, a month like a small calendar, and a
// quarter or year as a grid with a column per week and Monday to Sunday down the side.
function TileGrid({ h, p, row, onPick }: { h: Horizon; p: Period; row: SummaryRow; onPick: (key: string) => void }) {
  if (!row.cells.length) return null;
  const lead = (new Date(`${p.start}T12:00:00`).getDay() + 6) % 7;
  const label = `${row.title}: ${row.cells.filter((c) => c.state !== 'ahead').length} days so far`;
  if (row.id === 'goals') {
    return (
      <span className="tile-grid" style={{ gridTemplateColumns: `repeat(${Math.min(7, row.cells.length)}, minmax(0, 1fr))` }} role="group" aria-label={label}>
        {row.cells.map((c) => <button key={c.key} type="button" className={`scell s-${c.state}`} title={c.note} aria-label={`${c.state === 'done' ? 'Undo' : 'Check off'} ${c.note}`} onClick={() => onPick(c.key)} />)}
      </span>
    );
  }
  const heat = h === 'quarter' || h === 'year';
  return (
    <span className={`tile-grid${heat ? ' heat' : ''}`} style={heat ? undefined : { gridTemplateColumns: 'repeat(7, minmax(0, 1fr))' }} role="group" aria-label={label}>
      {Array.from({ length: h === 'week' ? 0 : lead }, (_, i) => <span key={`b${i}`} className="scell s-blank" />)}
      {row.cells.map((c) => (
        <button key={c.key} type="button" className={`scell s-${c.state}`} style={{ ['--lvl' as string]: c.level }} title={`${c.label}: ${c.note}`}
          disabled={c.state === 'ahead'} aria-label={`Log ${row.title} for ${c.label}, ${c.note}`} onClick={() => onPick(c.key)} />
      ))}
    </span>
  );
}

function Summary({ h, p }: { h: Horizon; p: Period }) {
  const classes = useTable(db.classes);
  const books = useTable(db.books);
  const budget = useTable(db.budget, 'order');
  const txns = useTable(db.transactions);
  const habits = useTable(db.habits, 'order');
  const periodGoals = useTable(db.periodGoals);
  const map = useCategoryMap();
  const rules = useMeta<PayeeRule[]>('payeeRules', []);
  const hevy = useMeta<Workout[]>('hevyWorkouts', []);
  const gym = useMeta<{ name?: string } | null>('gym', null);
  const perWeek = useMeta<number>('fitnessPerWeek', 4);
  const readingGoal = useMeta<number>('readingGoal', 20);
  const skin = useMeta<{ am: string[]; pm: string[] }>('skincareLog', { am: [], pm: [] });
  const supplements = useMeta<string[]>('supplementLog', []);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ perWeek: '', reading: '' });
  const [pick, setPick] = useState<{ id: SummaryRow['id']; date: string; title: string } | null>(null);

  const rows: SummaryRow[] = summaryRows(h, p, {
    classes, hevyDates: hevy.map((w) => w.date).filter(Boolean), gymName: gym?.name, perWeek,
    skin, supplements, habits, books, readingGoal, periodGoals, txns, budget, map, rules
  });

  const save = async () => {
    const w = Math.round(Number(draft.perWeek));
    const r = Math.round(Number(draft.reading));
    if (w > 0) await setMeta('fitnessPerWeek', w);
    if (r > 0) await setMeta('readingGoal', r);
    setEditing(false);
  };

  return (
    <section aria-labelledby="sum-h" className="stack" style={{ gap: 10 }}>
      <div className="row summary-head" style={{ alignItems: 'center' }}>
        <h2 className="h2" id="sum-h">Summary</h2>
        <EditButton label="Edit targets" onClick={() => { setDraft({ perWeek: String(perWeek), reading: String(readingGoal) }); setEditing(true); }} />
      </div>
      <div className={`tiles h-${h}`}>
        {rows.map((r) => (
          <div key={r.id} className={`tile tile-${r.id}`}>
            <a className="tile-link" href={r.href} aria-label={`${r.title}: ${r.count}`}>
              <span className="lbl">{r.title}</span>
              <span className="tile-val">{r.value}</span>
              <span className="tile-sub">{r.sub}</span>
            </a>
            {r.pace ? (
              <span className="pace" aria-hidden="true">
                <span className="pace-fill" style={{ width: `${Math.min(100, (r.pace.spent / Math.max(1, r.pace.cap)) * 100)}%` }} />
                <span className="pace-mark" style={{ left: `${Math.min(100, (r.pace.expected / Math.max(1, r.pace.cap)) * 100)}%` }} />
              </span>
            ) : <TileGrid h={h} p={p} row={r} onPick={(key) => {
              if (r.id === 'goals') { const g = periodGoals.find((x) => x.id === key); if (g) void db.periodGoals.update(key, { done: !g.done }); return; }
              setPick({ id: r.id, date: key, title: r.title });
            }} />}
          </div>
        ))}
        <button type="button" className="tile tile-edit" onClick={() => { setDraft({ perWeek: String(perWeek), reading: String(readingGoal) }); setEditing(true); }}>
          <span className="lbl">Targets</span>
          <span className="tile-sub">{perWeek} workouts a week, {readingGoal} books a year</span>
          <span className="btn-text" style={{ padding: 0, marginTop: 'auto' }}>Edit</span>
        </button>
      </div>
      <DayLog pick={pick} onClose={() => setPick(null)} />
      <Sheet title="Targets" open={editing} onClose={() => setEditing(false)}>
        <form className="stack-s" style={{ gap: 12 }} onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <label className="lbl" htmlFor="t-week">Workouts a week</label>
          <input id="t-week" type="number" inputMode="numeric" min={1} className="field" value={draft.perWeek} onChange={(e) => setDraft({ ...draft, perWeek: e.target.value })} />
          <label className="lbl" htmlFor="t-read">Books a year</label>
          <input id="t-read" type="number" inputMode="numeric" min={1} className="field" value={draft.reading} onChange={(e) => setDraft({ ...draft, reading: e.target.value })} />
          <p className="sub">Spending is measured against your monthly budget outside rent. Change it in Money, Monthly budget.</p>
          <button type="submit" className="btn">Save</button>
        </form>
      </Sheet>
    </section>
  );
}

type RowGroup = 'skincare' | 'supplements' | 'habits' | 'reading' | 'fitness';
// toggle is the box; open, when set, is what tapping the words does (log another workout, pick a book).
interface DayRow { key: string; group: RowGroup; text: string; sub?: string; done: boolean; toggle: () => void; open?: () => void; extra?: ReactNode }

// Skincare is one check a day. Days logged before it was one check count when either routine was done.
const skinDone = (skin: { am: string[]; pm: string[] }, d: string) => skin.am.includes(d) || skin.pm.includes(d);

// The daily routines for any day, so today's log and a tapped square in the summary log the same way.
function useDayRows(date: string, open: { workout: () => void; reading: () => void }) {
  const skincare = useTable(db.skincare, 'order');
  const supplements = useTable(db.supplements, 'order');
  const habits = useTable(db.habits, 'order');
  const classes = useTable(db.classes);
  const hevy = useMeta<Workout[]>('hevyWorkouts', []);
  const skin = useMeta<{ am: string[]; pm: string[] }>('skincareLog', { am: [], pm: [] });
  const supLog = useMeta<string[]>('supplementLog', []);
  const toast = useToast();
  const readingHabit = habits.find((x) => /\bread/i.test(x.name));

  const dow = DOW3[new Date(`${date}T12:00:00`).getDay()];
  const runsOnDay = (x: SkincareStep) => !x.days.trim() || x.days.split(/[\s,]+/).includes(dow);
  const skinSteps = skincare.filter(runsOnDay).length;
  const night = nightName(skincare.filter((x) => x.time === 'PM'), dow);
  const dayClasses = classes.filter((c) => c.date === date);
  const hevyDay = hevy.some((w) => w.date === date);
  const workedOut = dayClasses.length > 0 || hevyDay;

  // Unchecking a workout removes what was logged that day, with a moment to undo it.
  const removeWorkout = async () => {
    if (!dayClasses.length) { toast('This workout came from Hevy'); return; }
    const gone = [...dayClasses];
    await db.classes.bulkDelete(gone.map((c) => c.id));
    toast(gone.length === 1 ? 'Workout removed' : `${gone.length} workouts removed`, { label: 'Undo', run: () => void db.classes.bulkPut(gone) });
  };

  const rows: DayRow[] = [];
  if (skinSteps) {
    const on = skinDone(skin, date);
    rows.push({
      key: 'skin', group: 'skincare', text: 'Skincare', sub: night === 'Night routine' ? undefined : night, done: on,
      toggle: () => void setMeta('skincareLog', on
        ? { am: skin.am.filter((d) => d !== date), pm: skin.pm.filter((d) => d !== date) }
        : { am: [...new Set([...skin.am, date])], pm: [...new Set([...skin.pm, date])] })
    });
  }
  if (supplements.length) rows.push({ key: 'sup', group: 'supplements', text: 'Supplements', sub: supplements.map((s) => s.name).join(', '), done: supLog.includes(date), toggle: () => void setMeta('supplementLog', toggleIn(supLog, date)) });
  for (const x of habits) {
    const hc = habitCount(x);
    const { target } = hc;
    const count = habitCountOn(x, date);
    const setCount = (c: number) => {
      const done = c >= target ? [...new Set([...x.done, date])] : x.done.filter((d) => d !== date);
      void db.habits.update(x.id, { done, counts: { ...(x.counts ?? {}), [date]: Math.max(0, c) } });
    };
    const isReading = x === readingHabit;
    const done = count >= target;
    rows.push({
      key: x.id, group: isReading ? 'reading' : 'habits', text: x.name, done,
      sub: target > 1 ? hc.progress(count) : undefined,
      toggle: () => (isReading && !done ? open.reading() : target > 1 ? setCount(done ? 0 : count + 1) : void db.habits.update(x.id, { done: toggleIn(x.done, date) })),
      open: isReading ? open.reading : undefined,
      extra: target > 1 ? (
        <span className="crow-steps">
          {count > 0 && <button type="button" className="btn2 crow-plus" onClick={() => setCount(count - 1)} aria-label={`Take back ${hc.one}`}>&minus;</button>}
          <button type="button" className="btn2 crow-plus" onClick={() => setCount(count + 1)} aria-label={`Add ${hc.one}`}>{hc.plus}</button>
        </span>
      ) : undefined
    });
  }
  rows.push({
    key: 'workout', group: 'fitness', text: 'Workout', done: workedOut,
    sub: workedOut ? [...dayClasses.map((c) => (isActivity(c) ? activityText(c) : c.studio ? `${c.type} at ${c.studio}` : c.type)), ...(hevyDay ? ['Hevy workout'] : [])].join(', ') : undefined,
    toggle: workedOut ? () => void removeWorkout() : open.workout,
    open: open.workout
  });

  const dayComplete = (d: string) => (!skinSteps || skinDone(skin, d))
    && (!supplements.length || supLog.includes(d)) && habits.every((x) => x.done.includes(d))
    && (skinSteps > 0 || supplements.length > 0 || habits.length > 0);
  return { rows, readingHabit, dayComplete };
}

// Today's quick log: one tap for each routine, and the day's to-dos underneath. The arrows step back
// to a day you forgot to log, with its routines and to-dos.
function DailyLog({ today }: { today: string }) {
  const periodGoals = useTable(db.periodGoals, 'order');
  const [logging, setLogging] = useState(false);
  const [readingOpen, setReadingOpen] = useState(false);
  const [back, setBack] = useState(0);
  const date = addDays(today, -back);
  const isToday = back === 0;
  const dayTitle = isToday ? 'Today' : back === 1 ? 'Yesterday' : `${DOW3[new Date(`${date}T12:00:00`).getDay()]}, ${shortDate(date)}`;
  const { rows, readingHabit, dayComplete } = useDayRows(date, { workout: () => setLogging(true), reading: () => setReadingOpen(true) });

  const done = rows.filter((r) => r.done).length;
  let streak = 0;
  for (let d = dayComplete(today) ? today : addDays(today, -1), i = 0; i < 400 && dayComplete(d); i++, d = addDays(d, -1)) streak++;
  const quip = done === 0 ? 'Small wins add up, start with one'
    : done === rows.length ? 'Everything logged, that is a full day'
    : rows.length - done === 1 ? 'One more for a full day'
    : done * 2 >= rows.length ? `${rows.length - done} to go, you are on a roll`
    : 'Good start, keep it rolling';
  const key = `D:${date}`;
  const todos = periodGoals.filter((g) => g.period === key);

  return (
    <section className="card" aria-labelledby="today-h">
      <div className="today-head">
        <h2 className="h2" id="today-h" aria-live="polite">{dayTitle}</h2>
        <span className="today-nav">
          {!isToday && <button type="button" className="btn-text" onClick={() => setBack(0)}>Today</button>}
          <button type="button" className="icon-btn" aria-label="Previous day" onClick={() => setBack(back + 1)}><IconChevronLeft /></button>
          <button type="button" className="icon-btn" aria-label="Next day" disabled={isToday} onClick={() => setBack(Math.max(0, back - 1))}><IconChevronRight /></button>
        </span>
      </div>
      <div className="today-hero">
        <span className="today-big" aria-label={`${done} of ${rows.length} done ${isToday ? 'today' : dayTitle}`}><span className="chrome-text">{done}</span><small>of {rows.length}</small></span>
        <span className="today-side">
          <span className="today-cap">{isToday ? 'done today' : 'done'}</span>
          <span className="today-bar" aria-hidden="true"><i style={{ width: `${rows.length ? (done / rows.length) * 100 : 0}%` }} /></span>
          {isToday && <>
            <span className="today-meta">
              <span className={`streak${streak >= 2 ? ' hot' : ''}`}>{streak >= 1 ? `${streak} day${streak === 1 ? '' : 's'} in a row` : 'Start a streak today'}</span>
            </span>
            <span className="quip">{quip}</span>
          </>}
        </span>
      </div>
      <div className="crows">
        {rows.map((r, i) => (
          <CheckRow key={r.key} num={String(i + 1).padStart(2, '0')} text={r.text} sub={r.sub} done={r.done} onToggle={r.toggle} onOpen={r.open} extra={r.extra} />
        ))}
      </div>
      <span className="lbl" style={{ marginTop: 4 }}>{isToday ? 'To-dos for today' : 'To-dos'}</span>
      <CheckRows
        items={todos.map((g) => ({ id: g.id, text: g.text, done: g.done }))}
        onToggle={(id) => { const g = todos.find((x) => x.id === id); if (g) void db.periodGoals.update(id, { done: !g.done }); }}
        onEdit={(id, text) => void db.periodGoals.update(id, { text })}
        onDelete={(id) => void db.periodGoals.delete(id)}
        onAdd={(text) => void db.periodGoals.add({ id: uid(), period: key, text, done: false, order: Date.now() })}
        addLabel={isToday ? 'Add a to-do for today' : `Add a to-do for ${dayTitle}`}
        keepDone
      />
      <QuickWorkout open={logging} onClose={() => setLogging(false)} today={date} />
      <ReadingLog open={readingOpen} onClose={() => setReadingOpen(false)} today={date} habit={readingHabit} />
    </section>
  );
}

// A tapped square: log that part of your day, for that day. Workouts and reading open their own logs.
const GROUP_OF: Partial<Record<SummaryRow['id'], RowGroup>> = { fitness: 'fitness', skincare: 'skincare', supplements: 'supplements', habits: 'habits', reading: 'reading' };

function DayLog({ pick, onClose }: { pick: { id: SummaryRow['id']; date: string; title: string } | null; onClose: () => void }) {
  const date = pick?.date ?? todayISO();
  const group = pick ? GROUP_OF[pick.id] : undefined;
  const { rows, readingHabit } = useDayRows(date, { workout: () => undefined, reading: () => undefined });
  const mine = rows.filter((r) => r.group === group);
  const title = pick ? `${pick.title}, ${date === todayISO() ? 'today' : longDate(date)}` : '';
  return (
    <>
      <QuickWorkout open={group === 'fitness'} onClose={onClose} today={date} />
      <ReadingLog open={group === 'reading'} onClose={onClose} today={date} habit={readingHabit} />
      <Sheet title={title} open={group === 'skincare' || group === 'supplements' || group === 'habits'} onClose={onClose}>
        <div className="crows">
          {mine.map((r, i) => <CheckRow key={r.key} num={String(i + 1).padStart(2, '0')} text={r.text} sub={r.sub} done={r.done} onToggle={r.toggle} onOpen={r.open} extra={r.extra} />)}
          {mine.length === 0 && <p className="empty">Nothing to log here yet.</p>}
        </div>
        <button type="button" className="btn" onClick={onClose}>Done</button>
      </Sheet>
    </>
  );
}

// Log a workout in a few taps: a class at a studio you know or a new one, the gym, or a walk or run.
// Scores, notes and photos for a class can be added later on the Classes page.
const NEW_PLACE = '__new__';

function QuickWorkout({ open, onClose, today }: { open: boolean; onClose: () => void; today: string }) {
  const studios = useTable(db.studios, 'order');
  const gym = useMeta<{ name?: string } | null>('gym', null);
  const toast = useToast();
  const places = [...(gym?.name ? [gym.name] : []), ...studios.map((s) => s.name).filter((n) => n !== gym?.name)];
  const [place, setPlace] = useState('');
  const [type, setType] = useState<ClassType>('Pilates');
  const [credits, setCredits] = useState('');
  const [className, setClassName] = useState('');
  const [newName, setNewName] = useState('');
  const [newHood, setNewHood] = useState('');
  const [kind, setKind] = useState<'class' | 'Walk' | 'Run'>('class');
  const [minutes, setMinutes] = useState('');
  const [miles, setMiles] = useState('');
  useEffect(() => {
    if (!open) return;
    setKind('class');
    setMinutes('');
    setMiles('');
    const first = places[0] ?? NEW_PLACE;
    setPlace(first);
    setType(first === gym?.name ? 'Gym' : (studios.find((s) => s.name === first)?.type ?? 'Pilates'));
    setCredits('');
    setClassName('');
    setNewName('');
    setNewHood('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const choosePlace = (name: string) => {
    setPlace(name);
    if (name === gym?.name) setType('Gym');
    else { const st = studios.find((s) => s.name === name); if (st?.type) setType(st.type); }
  };
  const saveActivity = async (t: 'Walk' | 'Run') => {
    const min = Math.round(Number(minutes));
    const mi = Math.round(Number(miles) * 100) / 100;
    const extra = { ...(min > 0 ? { minutes: min } : {}), ...(mi > 0 ? { miles: mi } : {}) };
    await db.classes.add({ id: uid(), date: today, type: t, name: t, studio: '', instructor: '', price: 0, rating: 0, notes: '', ...extra });
    toast(`Logged ${activityText({ type: t, ...extra }).toLowerCase()}${today === todayISO() ? '' : `, ${longDate(today)}`}`);
    onClose();
  };
  const save = async () => {
    if (kind !== 'class') { await saveActivity(kind); return; }
    let studio = place;
    let location: string | undefined;
    if (place === NEW_PLACE) {
      studio = titleCase(newName.trim());
      if (!studio) { toast('Add the studio name'); return; }
      location = newHood.trim() ? titleCase(newHood.trim()) : undefined;
      // A new studio is saved too, so it is one tap next time.
      if (!studios.some((s) => s.name.toLowerCase() === studio.toLowerCase())) {
        await db.studios.add({ id: uid(), order: studios.length + 1, name: studio, type, pastVisits: 0, price: 0, ...(location ? { location } : {}) });
      }
    }
    const c = Math.round(Number(credits));
    await db.classes.add({
      id: uid(), date: today, type, name: className.trim() ? titleCase(className.trim()) : type, studio, instructor: '', price: 0, rating: 0, notes: '',
      ...(c > 0 ? { credits: c } : {}), ...(location ? { location } : {})
    });
    toast(`Logged ${type} at ${studio}${today === todayISO() ? '' : `, ${longDate(today)}`}`);
    onClose();
  };
  return (
    <Sheet title={today === todayISO() ? 'Log a workout' : `Log a workout, ${longDate(today)}`} open={open} onClose={onClose}>
      <form className="stack-s" style={{ gap: 12 }} onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <Chips label="Kind of workout" value={kind} onChange={setKind} options={[{ value: 'class' as const, label: 'Class or gym' }, { value: 'Walk' as const, label: 'Walk' }, { value: 'Run' as const, label: 'Run' }]} />
        {kind !== 'class' ? (
          <div className="form-2">
            <div className="form-col"><label className="lbl" htmlFor="qw-min">Minutes (optional)</label><input id="qw-min" type="number" inputMode="numeric" min={0} className="field" value={minutes} onChange={(e) => setMinutes(e.target.value)} placeholder="e.g. 45" /></div>
            <div className="form-col"><label className="lbl" htmlFor="qw-mi">Miles (optional)</label><input id="qw-mi" type="number" inputMode="decimal" min={0} step="0.1" className="field" value={miles} onChange={(e) => setMiles(e.target.value)} placeholder="e.g. 2.5" /></div>
          </div>
        ) : <>
        <span className="lbl">Where</span>
        <Chips label="Where" value={place} onChange={choosePlace} options={[...places.map((n) => ({ value: n, label: n })), { value: NEW_PLACE, label: '+ New studio' }]} />
        {place === NEW_PLACE && (
          <div className="form-2">
            <div className="form-col"><label className="lbl" htmlFor="qw-name">Studio</label><input id="qw-name" className="field" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Solidcore" autoComplete="off" /></div>
            <div className="form-col"><label className="lbl" htmlFor="qw-hood">Neighborhood (optional)</label><input id="qw-hood" className="field" value={newHood} onChange={(e) => setNewHood(e.target.value)} placeholder="e.g. Chelsea" autoComplete="off" /></div>
          </div>
        )}
        <span className="lbl">What</span>
        <Chips label="Class type" value={type} onChange={(v) => setType(v as ClassType)} options={CLASS_TYPES.map((t) => ({ value: t, label: t }))} />
        {type !== 'Gym' && (
          <div className="form-2">
            <div className="form-col"><label className="lbl" htmlFor="qw-class">Class name (optional)</label><input id="qw-class" className="field" value={className} onChange={(e) => setClassName(e.target.value)} placeholder="e.g. Reformer Flow" autoComplete="off" /></div>
            <div className="form-col"><label className="lbl" htmlFor="qw-credits">ClassPass credits (optional)</label><input id="qw-credits" type="number" inputMode="numeric" min={0} className="field" value={credits} onChange={(e) => setCredits(e.target.value)} placeholder="e.g. 12" /></div>
          </div>
        )}
        </>}
        <button type="submit" className="btn">{kind === 'class' ? 'Log workout' : `Log ${kind.toLowerCase()}`}</button>
        {kind === 'class' && <a className="btn-text" href={hrefFor('health', 'classes')}>Rate it or add notes on the Classes page</a>}
      </form>
    </Sheet>
  );
}

// Reading: the book you are on, finishing it, or starting the next one, all from today's log.
function ReadingLog({ open, onClose, today, habit }: { open: boolean; onClose: () => void; today: string; habit: Habit | undefined }) {
  const books = useTable(db.books, 'date', true);
  const log = useMeta<Record<string, string>>('readingLog', {});
  const toast = useToast();
  const [title, setTitle] = useState('');
  const reading = books.filter((b) => b.status === 'Reading');
  const next = books.filter((b) => b.status === 'Want to read');
  const doneToday = !!habit?.done.includes(today);
  const todaysBook = books.find((b) => b.id === log[today]);

  const markRead = async (bookId?: string) => {
    if (habit && !habit.done.includes(today)) await db.habits.update(habit.id, { done: [...habit.done, today] });
    if (bookId) await setMeta('readingLog', { ...log, [today]: bookId });
  };
  const readToday = async (bookId: string, name: string) => { await markRead(bookId); toast(`Read ${name} today`); onClose(); };
  const finish = async (bookId: string, name: string) => {
    await db.books.update(bookId, { status: 'Read', date: today });
    await markRead(bookId);
    toast(`Finished ${name}. One more toward your goal`);
    onClose();
  };
  const start = async (bookId: string, name: string) => {
    await db.books.update(bookId, { status: 'Reading' });
    await markRead(bookId);
    toast(`Started ${name}`);
    onClose();
  };
  const startNew = async () => {
    const t = title.trim();
    if (!t) return;
    const [id] = await addFoundBooks([{ title: titleCase(t), author: '' }], 'Reading');
    await markRead(id);
    toast(`Started ${titleCase(t)}`);
    setTitle('');
    onClose();
  };
  const undo = async () => {
    if (habit) await db.habits.update(habit.id, { done: habit.done.filter((d) => d !== today) });
    const rest = { ...log };
    delete rest[today];
    await setMeta('readingLog', rest);
    onClose();
  };

  return (
    <Sheet title={today === todayISO() ? 'Log reading' : `Log reading, ${longDate(today)}`} open={open} onClose={onClose}>
      <div className="stack-s" style={{ gap: 14 }}>
        {doneToday && (
          <div className="read-done">
            <span>Logged {today === todayISO() ? 'today' : 'this day'}{todaysBook ? `: ${todaysBook.title}` : ''}</span>
            <button type="button" className="btn-text" onClick={() => void undo()}>Undo</button>
          </div>
        )}
        {reading.length > 0 && <span className="lbl">Still reading</span>}
        {reading.map((b) => (
          <div key={b.id} className="read-book">
            {b.cover ? <img src={b.cover} alt="" /> : <span className="read-cover" aria-hidden="true" />}
            <span className="read-info"><strong>{b.title}</strong><span className="sub">{b.author}</span></span>
            <span className="read-actions">
              <button type="button" className="btn" onClick={() => void readToday(b.id, b.title)}>{today === todayISO() ? 'Read today' : 'Read this day'}</button>
              <button type="button" className="btn-text" onClick={() => void finish(b.id, b.title)}>Finished it</button>
            </span>
          </div>
        ))}
        {next.length > 0 && <span className="lbl">Start one from your list</span>}
        {next.length > 0 && (
          <div className="chips">
            {next.slice(0, 12).map((b) => <button key={b.id} type="button" className="chip" onClick={() => void start(b.id, b.title)}>{b.title}</button>)}
          </div>
        )}
        <span className="lbl">Or something new</span>
        <form className="inline-add" onSubmit={(e) => { e.preventDefault(); void startNew(); }}>
          <label htmlFor="read-new" className="sr">A book you started</label>
          <input id="read-new" className="field" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title of the book you started" autoComplete="off" />
          <button type="submit" className="btn2">Start</button>
        </form>
      </div>
    </Sheet>
  );
}

// Your to-dos for the week, month, quarter or year; the year also shows your annual goals with progress.
function PeriodTodos({ h, p }: { h: Horizon; p: Period }) {
  const periodGoals = useTable(db.periodGoals, 'order');
  const goals = useTable(db.goals, 'order');
  const trips = useTable(db.trips, 'date');
  const books = useTable(db.books);
  const classes = useTable(db.classes);
  const savings = useTable(db.savings, 'order');
  const accounts = useTable(db.accounts, 'order');
  const readingGoal = useMeta<number>('readingGoal', 20);
  const mine = periodGoals.filter((g) => g.period === p.key);
  const annual = goals.filter((g) => !g.achieved);
  const ctx = { trips, books, classes, savings, readingGoal, accounts };
  const label = h === 'week' ? 'this week' : h === 'month' ? 'this month' : h === 'quarter' ? 'this quarter' : 'this year';

  return (
    <section className="card" aria-labelledby="todo-h">
      <div className="row"><h2 className="h2" id="todo-h">To-dos</h2><span className="sub">{p.title}</span></div>
      <CheckRows
        items={mine.map((g) => ({ id: g.id, text: g.text, done: g.done }))}
        onToggle={(id) => { const g = mine.find((x) => x.id === id); if (g) void db.periodGoals.update(id, { done: !g.done }); }}
        onEdit={(id, text) => void db.periodGoals.update(id, { text })}
        onDelete={(id) => void db.periodGoals.delete(id)}
        onAdd={(text) => void db.periodGoals.add({ id: uid(), period: p.key, text, done: false, order: Date.now() })}
        addLabel={`Add a to-do for ${label}`}
      />
      {h === 'year' && annual.length > 0 && (
        <div className="toward">
          <span className="lbl">Annual goals</span>
          {annual.map((g) => {
            const pr = goalProgress(g, ctx);
            return (
              <a key={g.id} className="toward-row" href={hrefFor('home', 'goals')}>
                <span className="row"><span className="toward-title">{g.title}</span><span className="sub">{pr.pct}%</span></span>
                <Bar value={pr.pct} />
                {g.due && <span className="sub">By {longDate(g.due)}</span>}
              </a>
            );
          })}
        </div>
      )}
    </section>
  );
}

function HomeCalendar({ h, p }: { h: Horizon; p: Period }) {
  const today = todayISO();
  const calendar = useTable(db.calendar, 'date');
  const trips = useTable(db.trips, 'date');
  const savings = useTable(db.savings, 'order');
  const goals = useTable(db.goals, 'order');
  const shows = useTable(db.shows, 'date');
  const bucket = useTable(db.bucket, 'date');
  const care = useTable(db.care, 'order');
  const facial = useMeta<Facial | null>('facial', null);
  const map = dayMap({ calendar, trips, savings, goals, shows, bucket, facial, care }, p.start, p.end);
  const firstBusy = [...map.keys()].sort()[0];
  const fallback = p.start <= today && today <= p.end ? today : firstBusy ?? p.start;
  const [selected, setSelected] = useState(fallback);
  useEffect(() => { setSelected(fallback); /* a new period opens on today, or its first busy day */ // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.key]);
  const count = [...map.values()].reduce((a, l) => a + l.length, 0);
  return (
    <section className="card" aria-labelledby="calh-h">
      <div className="row"><h2 className="h2" id="calh-h">Calendar</h2><span className="sub">{count ? `${count} on ${p.title.toLowerCase()}` : p.range}</span></div>
      <MiniCalendar h={h} p={p} map={map} selected={selected} onPick={setSelected} />
    </section>
  );
}

function RecentlyDumped() {
  const dump = useTable(db.dump, 'date', true);
  return (
    <section className="card" aria-labelledby="recent-h">
      <div className="row"><h2 className="h2" id="recent-h">Recently dumped</h2><a className="btn-text" href={hrefFor('dump')}>Open Dump</a></div>
      {dump.length === 0 && <p className="empty">Nothing dumped yet.</p>}
      <div className="recent-grid">
        {dump.slice(0, 4).map((d) => (
          <a key={d.id} className="list-btn" href={hrefFor('dump', 'all', d.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            {d.photo && <img src={d.photo} alt="" className="recent-thumb" />}
            <span className="stack-s" style={{ gap: 4, flex: 1, minWidth: 0 }}>
              <span className={`tag ${DUMP_TAG[d.type] ?? 't-plain'}`} style={{ alignSelf: 'flex-start' }}>{DUMP_LABEL[d.type] ?? d.type}</span>
              <span style={{ fontSize: 14, fontWeight: 600 }}>{d.title}</span>
            </span>
          </a>
        ))}
      </div>
    </section>
  );
}

const AREAS = ['Money', 'Health', 'Social', 'Learning', 'Experiences', 'Work', 'Other'];

export function HomeGoals() {
  const goals = useTable(db.goals, 'order');
  const trips = useTable(db.trips, 'date');
  const books = useTable(db.books);
  const classes = useTable(db.classes);
  const savings = useTable(db.savings, 'order');
  const budget = useTable(db.budget, 'order');
  const people = useTable(db.people);
  const calendar = useTable(db.calendar);
  const dump = useTable(db.dump);
  const health = useTable(db.health, 'date', true);
  const habits = useTable(db.habits);
  const accounts = useTable(db.accounts, 'order');
  const readingGoal = useMeta<number>('readingGoal', 20);
  const snap = useMeta<MoneySnapshot | null>('moneySnapshot', null);
  const [editing, setEditing] = useState(false);
  const ctx = { trips, books, classes, savings, readingGoal, accounts };

  const active = goals.filter((g) => !g.achieved);
  const achieved = goals.filter((g) => g.achieved);

  const linkOptions = [
    { value: 'none', label: 'Manual percent' },
    { value: 'books', label: 'Bookshelf (reading goal)' },
    { value: 'classes', label: 'Classes this month' },
    { value: 'networth', label: 'Net worth (all accounts)' },
    ...trips.map((t) => ({ value: `trip:${t.id}`, label: `Trip: ${t.name}` })),
    ...savings.map((s) => ({ value: `savings:${s.id}`, label: `Savings: ${s.name}` }))
  ];
  const fields: FieldDef<Goal>[] = [
    { key: 'title', label: 'Goal', wide: true },
    { key: 'area', label: 'Area', type: 'select', options: AREAS.map((a) => ({ value: a, label: a })) },
    { key: 'horizon', label: 'Horizon', placeholder: 'Short term, Long term, Habit' },
    { key: 'due', label: 'Deadline', type: 'date' },
    { key: 'link', label: 'Progress comes from', type: 'select', options: linkOptions },
    { key: 'pct', label: 'Percent (manual only)', type: 'number' },
    { key: 'target', label: 'Target: sessions a month for classes, dollars for net worth', type: 'number' },
    { key: 'steps', label: 'Action steps or progress text', wide: true, placeholder: 'e.g. 14 of 22 action steps done' }
  ];

  const h = health[0] as HealthDay | undefined;
  const { spent: exportSpent } = useExportSpend();
  const ms = moneyScore(budget, classes, snap?.savingsRate ?? 0, snap?.savingsTarget ?? 0, exportSpent);
  const hr = h ? recovery(h) : null;
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
  const habitShare = habits.length ? habits.reduce((a, x) => a + x.done.filter((d) => d >= weekAgo).length, 0) / (habits.length * 7) : 0;
  const healthScore = Math.round((hr?.score ?? 60) * 0.7 + habitShare * 30);
  const ss = socialScore(people, calendar);
  const ls = learningScore(books, readingGoal, dump.filter((d) => sameMonth(d.date)).length);
  const areas = [
    { label: 'Money', score: ms.score, note: ms.note, href: hrefFor('money') },
    { label: 'Health', score: healthScore, note: hr ? `Recovery ${hr.score}, ${Math.round(habitShare * 100)}% of habits done this week` : 'Waiting for watch data', href: hrefFor('health') },
    { label: 'Social', score: ss.score, note: ss.note, href: hrefFor('social') },
    { label: 'Learning', score: ls.score, note: ls.note, href: hrefFor('dump') }
  ];

  const GoalCard = ({ g }: { g: Goal }) => {
    const p = goalProgress(g, ctx);
    const href = g.link === 'books' ? hrefFor('dump', 'books')
      : g.link === 'classes' ? hrefFor('health', 'classes')
      : g.link.startsWith('trip:') ? hrefFor('money', 'trips', g.link.slice(5))
      : g.link.startsWith('savings:') ? hrefFor('money', 'goals')
      : g.link === 'networth' ? hrefFor('money', 'overview') : null;
    return (
      <div className="card goal-card">
        <div className="goal-cap chrome"><span className="num">{p.pct}%</span>{g.achieved && <span className="tag t-health">Achieved</span>}</div>
        <div className="goal-body">
          <strong style={{ fontSize: 15 }}>{href ? <a href={href} style={{ color: 'inherit', textDecoration: 'none' }}>{g.title}</a> : g.title}</strong>
          <div className="chips"><span className={areaClass(g.area)}>{g.area}</span>{g.horizon && <span className="tag t-plain">{g.horizon}</span>}</div>
          {g.due && <span className="sub">Due {longDate(g.due)}</span>}
          <Bar value={p.pct} />
          {p.steps && <span className="sub">{p.steps}</span>}
          <div className="goal-actions">
            <button type="button" className="btn-text" onClick={() => db.goals.update(g.id, { achieved: !g.achieved })}>
              {g.achieved ? 'Move back to active' : 'Mark as achieved'}
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="stack">
      <div className="row row-wrap" style={{ alignItems: 'center' }}>
        <h2 className="h2">Goals</h2>
        <EditButton label="Edit goals" onClick={() => setEditing(true)} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))', gap: 16 }}>
        {active.map((g) => <GoalCard key={g.id} g={g} />)}
        {active.length === 0 && <p className="empty">No active goals. Tap Edit to add one.</p>}
      </div>
      {achieved.length > 0 && (
        <details className="card">
          <summary className="h2" style={{ cursor: 'pointer', minHeight: 44, display: 'flex', alignItems: 'center' }}>Achieved ({achieved.length})</summary>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))', gap: 16, marginTop: 14 }}>
            {achieved.map((g) => <GoalCard key={g.id} g={g} />)}
          </div>
        </details>
      )}
      <section className="card" aria-labelledby="areas-h">
        <div className="row"><h2 className="h2" id="areas-h">Life areas</h2><span className="sub">Tap to open</span></div>
        <div className="grid3">
          {areas.map((a) => (
            <a key={a.label} href={a.href} className="area-btn">
              <span style={{ display: 'flex', justifyContent: 'space-between', width: '100%', fontSize: 13 }}>
                <span style={{ fontWeight: 600 }}>{a.label}</span><span style={{ color: 'var(--muted)' }}>{a.score}/100</span>
              </span>
              <Bar value={a.score} />
              <span className="sub">{a.note}</span>
            </a>
          ))}
        </div>
      </section>
      <TableEditor<Goal>
        title="Edit goals"
        open={editing}
        onClose={() => setEditing(false)}
        table={db.goals}
        rows={goals}
        fields={fields}
        itemName={(g) => g.title || 'this goal'}
        addLabel="Add a goal"
        make={() => ({ order: goals.length + 1, title: '', area: 'Other', horizon: 'Short term', due: '', link: 'none', pct: 0, steps: '', target: 0, achieved: false })}
      />
    </div>
  );
}
