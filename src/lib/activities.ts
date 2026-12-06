import type { ClassType, FitnessClass } from './types';

// Walks and runs: workouts that are not a class or a gym visit. They are kept with your classes so a
// day with one counts as a workout, but the Classes page and its costs leave them out.

export const ACTIVITY_TYPES: ClassType[] = ['Walk', 'Run'];

export const isActivity = (c: Pick<FitnessClass, 'type'>) => c.type === 'Walk' || c.type === 'Run';

// "Walk, 45 min, 2.1 mi"
export const activityText = (c: Pick<FitnessClass, 'type' | 'minutes' | 'miles'>) =>
  [c.type, c.minutes ? `${c.minutes} min` : '', c.miles ? `${c.miles} mi` : ''].filter(Boolean).join(', ');
