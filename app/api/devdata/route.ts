import { readFile } from 'node:fs/promises';

// GET /api/devdata  (local previews only): the private import file, so `npm run dev` can show the
// app with your real data. It answers only in development with DEV_DATA=1 set in
// .env.development.local (never committed), and never on a deployed site.
export async function GET() {
  if (process.env.NODE_ENV !== 'development' || process.env.VERCEL || process.env.DEV_DATA !== '1') {
    return new Response('Not found', { status: 404 });
  }
  try {
    const text = await readFile('../ATK-Command-Center/private/import-backup.json', 'utf8');
    return new Response(text, { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
  } catch {
    return new Response('No import file', { status: 404 });
  }
}
