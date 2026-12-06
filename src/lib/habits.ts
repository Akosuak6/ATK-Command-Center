import type { Habit } from './types';

// How a habit counts. Most are one tap a day; some take a few taps, like 3 bottles of water.
// When what one tap counts starts with an amount, like "5k steps", progress reads in that amount:
// "5k of 10k", with a "+5k" button.
export interface HabitCount {
  target: number;
  progress: (count: number) => string; // "1 of 3 bottles", "5k of 10k"
  plus: string; // "+1", "+5k"
  one: string; // "1 bottle", "5k steps"
}

export function habitCount(x: Pick<Habit, 'target' | 'unit'>): HabitCount {
  const target = Math.max(1, x.target ?? 1);
  const unit = (x.unit || 'time').trim();
  const m = unit.match(/^(\d+(?:\.\d+)?)\s*(k)?\s+(.+)$/i);
  if (m) {
    const per = Number(m[1]);
    const k = m[2] ? 'k' : '';
    const amount = (n: number) => (n === 0 ? '0' : `${Math.round(n * per * 10) / 10}${k}`);
    return {
      target,
      progress: (c) => `${amount(Math.min(c, target))} of ${amount(target)}`,
      plus: `+${amount(1)}`,
      one: `${amount(1)} ${m[3]}`
    };
  }
  const plural = (n: number) => (n === 1 ? unit : `${unit}s`);
  return {
    target,
    progress: (c) => `${Math.min(c, target)} of ${target} ${plural(target)}`,
    plus: '+1',
    one: `1 ${unit}`
  };
}

// A day's progress on a habit: its count when it takes a few taps, else 1 when done.
export const habitCountOn = (x: Habit, d: string) => {
  const target = Math.max(1, x.target ?? 1);
  return target > 1 ? x.counts?.[d] ?? (x.done.includes(d) ? target : 0) : x.done.includes(d) ? 1 : 0;
};
