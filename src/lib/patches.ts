import { db, getMeta, setMeta } from './db';

// One-time changes to your saved data that come with an update. Each runs after a download from Neon,
// so it sees what your other devices saved, and is recorded in meta (which syncs) so it runs only once.
// Anything it adds has a fixed id, so two devices running it at the same time end up with one copy.

const PROTEIN = 'Had 50 grams of protein';

const PATCHES: { id: string; run: () => Promise<void> }[] = [
  {
    id: 'habits-2026-12-steps-protein-2',
    run: async () => {
      const habits = await db.habits.toArray();
      // A 10k steps habit counts in two taps of 5k, like bottles of water.
      const steps = habits.find((h) => /\b10\s?k\b|10,?000/i.test(h.name) && /\bsteps?\b/i.test(h.name) && (h.target ?? 1) <= 1);
      if (steps) await db.habits.update(steps.id, { target: 2, unit: '5k steps' });
      // Protein joins the daily routine as one check. A protein habit you already have becomes it,
      // keeping the days you logged.
      const protein = habits.find((h) => /protein/i.test(h.name));
      if (protein) {
        if (protein.name !== PROTEIN || (protein.target ?? 1) !== 1) await db.habits.update(protein.id, { name: PROTEIN, target: 1, unit: undefined });
      } else {
        const order = Math.max(0, ...habits.map((h) => h.order)) + 1;
        await db.habits.put({ id: 'habit-protein', order, name: PROTEIN, done: [], target: 1 });
      }
    }
  }
];

let running = false;

export async function runPatches() {
  if (running) return;
  running = true;
  try {
    const applied = await getMeta<string[]>('patchesApplied', []);
    for (const p of PATCHES) {
      if (applied.includes(p.id)) continue;
      await p.run();
      applied.push(p.id);
      await setMeta('patchesApplied', [...applied]);
    }
  } finally {
    running = false;
  }
}
