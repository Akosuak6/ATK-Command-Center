import { addDays, daysBetween, money, parseISO, todayISO } from './format';
import { labelFor, SPECIAL } from './money';
import type { Period } from './plan';
import type { Book, BudgetCategory, FitnessClass, Habit, Horizon, PayeeRule, PeriodGoal, Transaction } from './types';

// The Home summary: one tile per part of your life, with a square for every day of the week,
// month, quarter or year. A square fills as far as you did the thing that day. Days before you started logging something show as empty outlines, and
// days still ahead show faint, so a new habit never looks like a run of misses.

export type CellState = 'done' | 'part' | 'miss' | 'open' | 'ahead' | 'none';
export interface Cell { key: string; label: string; level: number; state: CellState; note: string }
export interface SummaryRow {
  id: 'fitness' | 'skincare' | 'supplements' | 'habits' | 'reading' | 'goals' | 'spending';
  title: string;
  value: string; // the big number on a tile, like 3/4 or $812
  sub: string; // the short line under it
  count: string;
  cells: Cell[];
  href: string;
  pace?: { spent: number; cap: number; expected: number }; // spending shows a pace bar instead of squares
  money?: boolean; // hidden in work mode
  health?: boolean; // hidden in work mode
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DOW = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

interface Unit { key: string; label: string; start: string; end: string }

// The pieces of a period that each get a square.
export function unitsOf(h: Horizon, p: Period): Unit[] {
  const n = daysBetween(p.start, p.end) + 1;
  return Array.from({ length: n }, (_, i) => {
    const d = addDays(p.start, i);
    const dt = parseISO(d);
    return { key: d, label: h === 'week' ? DOW[dt.getDay()] : h === 'month' ? String(dt.getDate()) : `${MONTHS[dt.getMonth()]} ${dt.getDate()}`, start: d, end: d };
  });
}

// How far a unit got, from a value per day (0 to 1): the average over the days that have passed.
function cellFor(u: Unit, dayLevel: (d: string) => number, since: string, today: string, note: (done: number, days: number) => string): Cell {
  if (u.start > today) return { key: u.key, label: u.label, level: 0, state: 'ahead', note: 'Still ahead' };
  if (!since || u.end < since) return { key: u.key, label: u.label, level: 0, state: 'none', note: 'Before you started logging this' };
  const from = u.start < since ? since : u.start;
  const to = u.end > today ? today : u.end;
  const days = daysBetween(from, to) + 1;
  let sum = 0;
  for (let i = 0; i < days; i++) sum += dayLevel(addDays(from, i));
  const level = days ? Math.min(1, sum / days) : 0;
  const isNow = u.start <= today && today <= u.end;
  const state: CellState = level >= 0.999 ? 'done' : level > 0 ? 'part' : isNow ? 'open' : 'miss';
  return { key: u.key, label: u.label, level, state, note: note(Math.round(sum * 10) / 10, days) };
}

const firstOf = (dates: string[]) => dates.filter(Boolean).sort()[0] ?? '';

export interface SummarySources {
  classes: FitnessClass[];
  hevyDates: string[];
  gymName?: string;
  perWeek: number;
  skin: { am: string[]; pm: string[] };
  supplements: string[];
  habits: Habit[];
  books: Book[];
  readingGoal: number;
  periodGoals: PeriodGoal[];
  txns: Transaction[];
  budget: BudgetCategory[];
  map: Record<string, string>;
  rules: PayeeRule[];
}

function workoutDays(src: SummarySources) {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const isGym = (c: FitnessClass) => c.type === 'Gym' || (!!src.gymName && norm(c.studio) === norm(src.gymName));
  const perDay = new Map<string, number>();
  const gymDays = new Set([...src.classes.filter(isGym).map((c) => c.date), ...src.hevyDates]);
  for (const c of src.classes) if (!isGym(c)) perDay.set(c.date, (perDay.get(c.date) ?? 0) + 1);
  for (const d of gymDays) perDay.set(d, (perDay.get(d) ?? 0) + 1);
  return perDay;
}

function spendBetween(src: SummarySources, start: string, end: string) {
  const labels = new Set(src.budget.filter((c) => c.source === 'export').map((c) => c.label));
  let spent = 0;
  for (const t of src.txns) {
    if (t.date < start || t.date > end || t.kind !== 'spend') continue;
    const label = labelFor(t, src.map, src.rules);
    if (label === SPECIAL.MOVED || label === SPECIAL.IGNORE || label === SPECIAL.INVEST || label === 'Ignore') continue;
    if (labels.has(label)) spent += t.amount;
  }
  const classes = src.budget.some((c) => c.source === 'classes');
  if (classes) spent += src.classes.filter((c) => c.date >= start && c.date <= end).reduce((a, c) => a + (Number(c.price) || 0), 0);
  return spent;
}

export function summaryRows(h: Horizon, p: Period, src: SummarySources, today = todayISO()): SummaryRow[] {
  const units = unitsOf(h, p);
  const inP = (d: string) => d >= p.start && d <= (p.end < today ? p.end : today);
  const span = h === 'week' ? 'this week' : h === 'month' ? 'this month' : h === 'quarter' ? 'this quarter' : 'this year';
  const total = units.length; // days in the period: 7, 28 to 31, 90 to 92, or 365 or 366

  // Fitness: a day counts when you worked out. A week, month or year fills by workouts against your weekly goal.
  const wd = workoutDays(src);
  const fitSince = firstOf([...wd.keys()]);
  const target = Math.max(1, src.perWeek);
  // A day is done when you worked out.
  const fitDay = (d: string) => ((wd.get(d) ?? 0) > 0 ? 1 : 0);
  const workouts = [...wd.entries()].filter(([d]) => inP(d)).reduce((a, [, n]) => a + n, 0);
  // The weekly average counts from your first logged workout, not from weeks before you started.
  const avgFrom = fitSince > p.start ? fitSince : p.start;
  const weeksSoFar = Math.max(1, (daysBetween(avgFrom, p.end < today ? p.end : today) + 1) / 7);
  const fitness: SummaryRow = {
    id: 'fitness', health: true, href: '#/health/classes',
    title: 'Fitness',
    value: `${daysIn(p, today).filter((d) => (wd.get(d) ?? 0) > 0).length}/${total}`,
    sub: h === 'week' ? `days you worked out, goal ${target} a week` : `days you worked out, ${Math.round((workouts / weeksSoFar) * 10) / 10} a week, goal ${target}`,
    count: h === 'week' ? `${workouts} of ${target} workouts` : `${plural(workouts, 'workout')}, ${Math.round((workouts / weeksSoFar) * 10) / 10} a week`,
    cells: units.map((u) => cellFor(u, fitDay, fitSince, today, () => {
      const n = [...wd.entries()].filter(([d]) => d >= u.start && d <= u.end).reduce((a, [, k]) => a + k, 0);
      return plural(n, 'workout');
    }))
  };

  // Skincare: both routines make a full day, one makes half.
  const am = new Set(src.skin.am);
  const pm = new Set(src.skin.pm);
  const skinDay = (d: string) => ((am.has(d) ? 0.5 : 0) + (pm.has(d) ? 0.5 : 0));
  const skinSince = firstOf([...src.skin.am, ...src.skin.pm]);
  const skinDays = units.length && skinSince ? daysIn(p, today).filter((d) => am.has(d) && pm.has(d)).length : 0;
  const skincare: SummaryRow = {
    id: 'skincare', health: true, href: '#/health/routines', title: 'Skincare',
    value: `${skinDays}/${total}`, sub: 'days with both routines',
    count: `Both routines ${skinDays} of ${total} days`,
    cells: units.map((u) => cellFor(u, skinDay, skinSince, today, (done, days) => (days === 1 ? (done >= 1 ? 'Morning and night' : done > 0 ? 'One routine' : 'Not logged') : `${done} of ${plural(days, 'day')}`)))
  };

  // Supplements: taken or not.
  const sup = new Set(src.supplements);
  const supSince = firstOf(src.supplements);
  const supDays = daysIn(p, today).filter((d) => sup.has(d)).length;
  const supplements: SummaryRow = {
    id: 'supplements', health: true, href: '#/health/routines', title: 'Supplements',
    value: `${supDays}/${total}`, sub: 'days taken',
    count: `Taken ${supDays} of ${total} days`,
    cells: units.map((u) => cellFor(u, (d) => (sup.has(d) ? 1 : 0), supSince, today, (done, days) => (days === 1 ? (done ? 'Taken' : 'Not taken') : `${done} of ${plural(days, 'day')}`)))
  };

  // Habits (other than reading, which has its own row): the share of habits fully done each day.
  const reading = src.habits.find((x) => /\bread/i.test(x.name));
  const others = src.habits.filter((x) => x !== reading);
  const habitDay = (d: string) => (others.length ? others.filter((x) => x.done.includes(d)).length / others.length : 0);
  const habitSince = firstOf(others.flatMap((x) => x.done));
  const allDone = daysIn(p, today).filter((d) => others.length && others.every((x) => x.done.includes(d))).length;
  const habits: SummaryRow = {
    id: 'habits', health: true, href: '#/health/routines', title: 'Habits',
    value: others.length ? `${allDone}/${total}` : '0', sub: others.length ? 'days with every habit done' : 'Add habits in Health',
    count: others.length ? `All done ${allDone} of ${total} days` : 'Add habits in Health',
    cells: units.map((u) => cellFor(u, habitDay, habitSince, today, (done, days) => (days === 1 ? `${Math.round(done * others.length)} of ${others.length} done` : `${Math.round((done / days) * 100)}% of habits`)))
  };

  // Reading: the days you read, and books against your pace for the year.
  const readSet = new Set(reading?.done ?? []);
  const readSince = firstOf(reading?.done ?? []);
  const started = firstOf(src.books.map((b) => b.date));
  const year = today.slice(0, 4);
  const read = src.books.filter((b) => b.status === 'Read' && b.date.slice(0, 4) === year).length;
  const from = started > `${year}-01-01` ? started : `${year}-01-01`;
  const expected = started ? (src.readingGoal * Math.max(0, daysBetween(from, today) + 1)) / 365 : 0;
  const readingRow: SummaryRow = {
    id: 'reading', href: '#/dump/books', title: 'Reading',
    value: `${daysIn(p, today).filter((d) => readSet.has(d)).length}/${total}`,
    sub: `days you read, ${read} of ${src.readingGoal} books ${read + 0.5 >= expected ? 'on pace' : `(${Math.ceil(expected - read)} behind)`}`,
    count: `${read} of ${src.readingGoal} books, ${read + 0.5 >= expected ? 'on pace' : `${Math.ceil(expected - read)} behind`}`,
    cells: units.map((u) => cellFor(u, (d) => (readSet.has(d) ? 1 : 0), readSince, today, (done, days) => (days === 1 ? (done ? 'Read' : 'Not yet') : `Read ${done} of ${plural(days, 'day')}`)))
  };

  // Goals: one square per goal you set for this period.
  const mine = src.periodGoals.filter((g) => g.period === p.key).sort((a, b) => a.order - b.order);
  const goals: SummaryRow = {
    id: 'goals', href: '#/home/today', title: 'Goals',
    value: mine.length ? `${mine.filter((g) => g.done).length}/${mine.length}` : '0', sub: mine.length ? `done ${span}` : `set ${span}`,
    count: mine.length ? `${mine.filter((g) => g.done).length} of ${mine.length} done ${span}` : `None set ${span}`,
    cells: mine.map((g, i) => ({ key: g.id, label: String(i + 1).padStart(2, '0'), level: g.done ? 1 : 0, state: g.done ? 'done' : 'open', note: g.text }))
  };

  // Spending: a pace bar, since spending comes in lumps (rent day, a trip) and daily squares would mislead.
  const monthly = src.budget.filter((c) => c.source !== 'fixed').reduce((a, c) => a + c.budget, 0);
  const cap = h === 'week' ? (monthly * 12) / 52 : monthly * (h === 'month' ? 1 : h === 'quarter' ? 3 : 12);
  const spent = spendBetween(src, p.start, p.end);
  const elapsed = Math.min(1, Math.max(0, (daysBetween(p.start, today) + 1) / (daysBetween(p.start, p.end) + 1)));
  const exp = p.end < today ? cap : cap * elapsed;
  const hasTxns = src.txns.length > 0;
  const spending: SummaryRow = {
    id: 'spending', money: true, href: '#/money/budget', title: 'Spending',
    value: hasTxns ? money(spent) : '$0', sub: hasTxns ? `of ${money(cap)}, ${spent <= exp ? 'on pace' : `${money(spent - exp)} over`}` : 'Import a Rocket Money export',
    count: !hasTxns ? 'Import a Rocket Money export' : `${money(spent)} of ${money(cap)}, ${spent <= exp ? 'on pace' : `${money(spent - exp)} over pace`}`,
    cells: [],
    pace: { spent, cap, expected: exp }
  };

  return [fitness, skincare, supplements, habits, readingRow, goals, spending];
}

// The days of a period up to today.
function daysIn(p: Period, today: string) {
  const end = p.end < today ? p.end : today;
  if (end < p.start) return [];
  return Array.from({ length: daysBetween(p.start, end) + 1 }, (_, i) => addDays(p.start, i));
}
