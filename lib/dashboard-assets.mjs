import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const paths = new Set([
  '/web/emerald-cut.svg', '/web/emerald-light.svg',
  '/lib/move-context.mjs', '/web/move-context.mjs',
  '/web/daily-brief.mjs', '/web/fundamentals.mjs', '/lib/daily-brief.mjs', '/lib/fundamentals.mjs',
  '/web/dashboard-view.mjs', '/web/market-tools.mjs', '/lib/anomaly-radar.mjs', '/lib/stock-comparison.mjs',
  '/index.html', '/web/terminal.css', '/web/apex.svg', '/web/terminal.mjs', '/web/terminal-settings.mjs',
  '/web/market-memory.mjs', '/lib/market-time.mjs', '/lib/market-snapshot.mjs', '/lib/market-intelligence.mjs',
  '/lib/terminal-session.mjs', '/lib/terminal-alerts.mjs', '/lib/security-profiles.mjs', '/lib/market-catalysts.mjs',
  '/lib/catalyst-bulletin.mjs', '/lib/watchlist-pullbacks.mjs', '/web/watchlist-pullbacks.mjs'
]);
const types = {html:'text/html', css:'text/css', svg:'image/svg+xml', mjs:'text/javascript'};

// The launcher reuses the server across dashboard edits. Only cache the allowlist.
export async function readDashboardAsset(pathname, base = root) {
  const path = pathname === '/' ? '/index.html' : pathname;
  if (!paths.has(path)) return null;
  const body = await readFile(new URL('.'+path, base));
  const headers = {'Content-Type':types[path.split('.').at(-1)]+'; charset=utf-8'};
  if (path === '/index.html') {
    // Hash the script from these exact response bytes, with browser newline normalization.
    const script = body.toString().replace(/\r\n?/g,'\n').match(/<script type="module">([\s\S]*?)<\/script>/)?.[1];
    if (!script) throw Error('Dashboard module missing');
    const hash = createHash('sha256').update(script).digest('base64');
    headers['Content-Security-Policy'] = `default-src 'self'; script-src 'self' 'sha256-${hash}'; style-src 'self' 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'`;
    headers['Referrer-Policy'] = 'no-referrer';
  }
  return {body, headers};
}
