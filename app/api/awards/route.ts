import { route } from '../../../src/server/adapter';
import handler from '../../../src/server/handlers/awards.js';

// Wikidata can take several seconds to answer.
export const maxDuration = 60;
export const GET = route(handler);
