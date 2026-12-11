import {finite} from './market-intelligence.mjs';

const alert = (rule,symbol,message,severity = 'watch',key = '') =>
  ({id:[rule,symbol,key].filter(Boolean).join(':'),rule,symbol,message,severity});

export function collectAlerts(model, {warning = '', readiness = null, provider = null} = {}) {
  const {risk, live, items, thresholds:t, indices, currentWindow} = model;
  const active = [];
  if (risk.alert) active.push(alert('vix','^VIX','VIX '+risk.value.toFixed(2)+' exceeds '+risk.threshold,'high'));
  if (!currentWindow.historical) {
    if (live.coverage !== null && live.coverage * 100 < t.coverage) active.push(alert('coverage',null,'Comparable coverage below '+t.coverage+'%','data'));
    if (live.valid >= 3 && live.coverage * 100 >= t.coverage && (live.declining-live.advancing)/live.valid*100 >= t.breadth) {
      active.push(alert('breadth',null,'Decliners outnumber advancers by at least '+t.breadth+' pp','watch'));
    }
    const falling = items.filter(x => x.core && finite(x.move) && x.move <= -t.down);
    if (falling.length >= 2) active.push(alert('core-decline',null,falling.map(x=>x.symbol).join(', ')+' below −'+t.down+'%','high'));
    indices.forEach((value,i) => {
      if (finite(value) && Math.abs(value) >= t.index) active.push(alert('index',['^GSPC','^IXIC','VOO'][i],'Index/benchmark move '+value.toFixed(2)+'%','watch',currentWindow.session));
    });
  }
  for (const item of items) {
    const {symbol,move,distance} = item;
    if (finite(move)) {
      const extended = currentWindow.session !== 'REGULAR';
      const limit = extended ? t.extended : move < 0 ? t.down : t.up;
      if (Math.abs(move) >= limit) active.push(alert(move < 0 ? 'move-down' : 'move-up',symbol,
        currentWindow.session.replaceAll('_',' ')+' '+move.toFixed(2)+'%',Math.abs(move) >= 8?'high':'watch',currentWindow.session));
    }
    if (distance?.high <= t.high) active.push(alert('high',symbol,'Within '+t.high+'% of verified 52-week high'));
    if (distance?.low <= t.low) active.push(alert('low',symbol,'Within '+t.low+'% of verified 52-week low'));
    for (const event of item.events) {
      if (event.kind === 'earnings' ? event.days > t.earnings : event.days > t.dividends || event.confidence !== 'Confirmed') continue;
      active.push(alert(event.kind,symbol,event.kind+' '+event.date+(event.end ? '–'+event.end : '')+' · '+event.confidence,'watch',event.date));
    }
    for (const [reason] of item.reasons) active.push(alert(reason,symbol,reason,'data'));
  }
  if (warning || provider && ['DEGRADED','CIRCUIT_OPEN'].includes(provider.status)) active.push(alert('provider',null,warning || 'Provider connection degraded','data'));
  if (/429|rate limit|paused/i.test(warning) || provider?.status === 'RATE_LIMITED' || provider?.paused) active.push(alert('rate-limit',null,'Provider rate limit or backoff','data'));
  if (provider?.chartPaused) active.push(alert('chart-rate-limit',null,'Yahoo Chart requests paused','data'));
  if (readiness?.status === 'INCOMPLETE') active.push(alert('export',null,'Export has missing latest prices','data'));
  return active;
}

export function reconcileAlerts(previous, active, now) {
  const keys = new Set(active.map(x=>x.id));
  const result = {};
  for (const [id,record] of Object.entries(previous)) {
    if (keys.has(id)) continue;
    const resolved = record.resolved ?? now;
    if (now - resolved < 14 * 86400000) result[id] = {...record,resolved};
  }
  for (const condition of active) {
    const existing = previous[condition.id];
    const continuing = existing && (existing.resolved == null || now-existing.resolved < 15*60000);
    result[condition.id] = {...condition,first:continuing ? existing.first : now, resolved:null,
      action:continuing ? existing.action : 'unread',snoozeUntil:continuing ? existing.snoozeUntil : null};
  }
  const sorted = Object.entries(result).sort(([,a],[,b])=>Number(a.resolved != null)-Number(b.resolved != null) || (b.resolved ?? b.first)-(a.resolved ?? a.first));
  return Object.fromEntries(sorted.slice(0,1000));
}

export function exportReadiness(snapshot, core = []) {
  const rows = snapshot.quotes;
  const latest = rows.filter(x=>x.latest).length;
  const regularRows = rows.filter(x=>x.regular || ['EQUITY','ETF','INDEX'].includes(x.asset_type));
  const regular = regularRows.filter(x=>x.regular).length;
  const missingCore = core.filter(symbol=>!rows.find(x=>x.symbol===symbol)?.latest);
  const fresh = rows.filter(x=>x.latest?.current_session_match && ['RECENT','REALTIME','DELAYED'].includes(x.latest.freshness)).length;
  const fx = (snapshot.fx_usd_cad || []).filter(x=>finite(x.usd_cad) && x.usd_cad > 0);
  const usableFx = fx.some(x=>!['STALE','UNVERIFIED','NO_QUOTE'].includes(x.freshness));
  const missing = rows.length-latest;
  const status = missing || !rows.length ? 'INCOMPLETE'
    : regular < regularRows.length || !usableFx || fresh < rows.length || snapshot.provider_warning ? 'READY WITH WARNINGS' : 'READY';
  return {status,requested:rows.length,latest,missing,regular,regularRequested:regularRows.length,missingCore,usableFx,fresh,warning:snapshot.provider_warning || null};
}
