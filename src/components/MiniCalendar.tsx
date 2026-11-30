import { addDays, daysBetween, longDate, parseISO, toISO, todayISO } from '../lib/format';
import type { Period, Milestone } from '../lib/plan';
import type { Horizon } from '../lib/types';
import { areaClass } from './ui';

// A calendar you can read at a glance: the week as seven days with what is on each, the month as
// a grid of dots, and the quarter or year as small months. Tap a day to see everything on it.

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DOT: Record<string, string> = { Work: 'd-work', Health: 'd-health', Money: 'd-money', Social: 'd-social', Experiences: 'd-social', Learning: 'd-learn', Other: 'd-plain' };

const mondayIndex = (iso: string) => (parseISO(iso).getDay() + 6) % 7;

function Dots({ items, max = 3 }: { items: Milestone[]; max?: number }) {
  if (!items.length) return null;
  return (
    <span className="cal-dots" aria-hidden="true">
      {items.slice(0, max).map((m) => <i key={m.id} className={`cdot ${DOT[m.area] ?? 'd-plain'}`} />)}
    </span>
  );
}

function MonthGrid({ year, month, map, today, selected, onPick, small, from, to }: {
  year: number; month: number; map: Map<string, Milestone[]>; today: string; selected: string; onPick: (d: string) => void; small?: boolean; from: string; to: string;
}) {
  const first = toISO(new Date(year, month, 1));
  const days = new Date(year, month + 1, 0).getDate();
  const lead = mondayIndex(first);
  return (
    <div className={`cal-month${small ? ' small' : ''}`}>
      {small && <span className="cal-mname">{MONTHS[month].slice(0, 3)}</span>}
      <div className="cal-grid" role="grid" aria-label={`${MONTHS[month]} ${year}`}>
        {!small && WEEKDAYS.map((w) => <span key={w} className="cal-wd" aria-hidden="true">{w[0]}</span>)}
        {Array.from({ length: lead }, (_, i) => <span key={`b${i}`} aria-hidden="true" />)}
        {Array.from({ length: days }, (_, i) => {
          const d = addDays(first, i);
          const items = map.get(d) ?? [];
          return (
            <button key={d} type="button" role="gridcell" disabled={d < from || d > to} className={`cal-day${d === today ? ' today' : ''}${d === selected ? ' picked' : ''}${items.length ? ' busy' : ''}${d < from || d > to ? ' out' : ''}`}
              aria-label={`${longDate(d)}${items.length ? `, ${items.length} thing${items.length === 1 ? '' : 's'}` : ''}`} onClick={() => onPick(d)}>
              <span className="cal-num">{i + 1}</span>
              <Dots items={items} max={small ? 1 : 3} />
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function MiniCalendar({ h, p, map, selected, onPick }: { h: Horizon; p: Period; map: Map<string, Milestone[]>; selected: string; onPick: (d: string) => void }) {
  const today = todayISO();
  const picked = map.get(selected) ?? [];

  let body;
  if (h === 'week') {
    const days = Array.from({ length: daysBetween(p.start, p.end) + 1 }, (_, i) => addDays(p.start, i));
    body = (
      <div className="cal-week">
        {days.map((d, i) => {
          const items = map.get(d) ?? [];
          return (
            <button key={d} type="button" className={`cal-wday${d === today ? ' today' : ''}${d === selected ? ' picked' : ''}`} onClick={() => onPick(d)}
              aria-label={`${longDate(d)}${items.length ? `, ${items.map((m) => m.title).join(', ')}` : ', nothing planned'}`}>
              <span className="cal-wd">{WEEKDAYS[i]}</span>
              <span className="cal-num">{parseISO(d).getDate()}</span>
              <span className="cal-chips">
                {items.slice(0, 2).map((m) => <span key={m.id} className={`cal-chip ${DOT[m.area] ?? 'd-plain'}`}>{m.title}</span>)}
                {items.length > 2 && <span className="cal-more">+{items.length - 2}</span>}
              </span>
              <Dots items={items} />
            </button>
          );
        })}
      </div>
    );
  } else {
    const startM = parseISO(p.start);
    const endM = parseISO(p.end);
    // Every month the period touches: one for a month, three or four for 90 days, twelve for a year.
    const count = (endM.getFullYear() - startM.getFullYear()) * 12 + endM.getMonth() - startM.getMonth() + 1;
    body = (
      <div className={`cal-months n${count}`}>
        {Array.from({ length: count }, (_, i) => {
          const dt = new Date(startM.getFullYear(), startM.getMonth() + i, 1);
          return <MonthGrid key={i} year={dt.getFullYear()} month={dt.getMonth()} map={map} today={today} selected={selected} onPick={onPick} small={count > 1} from={p.start} to={p.end} />;
        })}
      </div>
    );
  }

  return (
    <div className="cal">
      {body}
      <div className="cal-detail" aria-live="polite">
        <span className="lbl">{selected === today ? 'Today' : longDate(selected)}</span>
        {picked.length === 0 && <span className="empty">Nothing planned.</span>}
        {picked.map((m) => {
          const inner = (
            <>
              <span className="mile-body"><strong>{m.title}</strong>{m.detail && <span className="sub">{m.detail}</span>}</span>
              <span className={areaClass(m.area)}>{m.area}</span>
            </>
          );
          return m.href ? <a key={m.id} className="mile" href={m.href}>{inner}</a> : <div key={m.id} className="mile">{inner}</div>;
        })}
      </div>
    </div>
  );
}
