import {addDays, classifySession, dateKey, isEarlyClose, isTradingDay,
  marketProfile, previousTradingDay, regularCloseMinute, tradingDate, zonedDateTimeToUtc} from './market-time.mjs';

const us = marketProfile({symbol:'AAPL', quoteType:'EQUITY', currency:'USD'});
export const EQUITY_SESSIONS = ['REGULAR', 'PRE_MARKET', 'AFTER_HOURS', 'OVERNIGHT'];
export const TERMINAL_REFERENCES = ['^GSPC', '^IXIC', '^VIX', '^VXN', 'VOO', 'TEC.TO', 'NVDA', 'USDCAD=X', 'BTC-USD'];

export function terminalSymbols(watchlist) {
  return [...new Set([...watchlist, ...TERMINAL_REFERENCES, 'CADUSD=X'])];
}

export function marketClock(now = Date.now()) {
  const day = dateKey(now);
  const session = classifySession(now, us);
  let next = null;
  for (let offset = 0; offset < 10 && !next; offset++) {
    const key = addDays(day, offset);
    const minutes = [0, 240, 570, regularCloseMinute(key, us) + 1, 1200];
    for (const minute of minutes) {
      const time = zonedDateTimeToUtc(key, Math.floor(minute / 60), minute % 60);
      const ms = Date.parse(time);
      if (ms <= now) continue;
      const candidate = classifySession(ms, us);
      if (candidate !== classifySession(ms - 1, us)) {
        next = {session:candidate, time};
        break;
      }
    }
  }
  return {day, session, next, tradingDay:isTradingDay(day, us), earlyClose:isEarlyClose(day, us)};
}

export function comparisonWindow(requested, now) {
  const current = classifySession(now, us);
  const trade = tradingDate(now, us, current);
  const session = requested === 'LATEST' ? (current === 'CLOSED' ? 'REGULAR' : current) : requested;
  const day = dateKey(now);
  const prior = previousTradingDay(day, us);
  if (current === session) return {session, date:trade, historical:false};
  let date = prior;
  if (isTradingDay(day, us)) {
    const clock = new Date(now);
    const startMinutes = {OVERNIGHT:0, PRE_MARKET:240, REGULAR:570, AFTER_HOURS:regularCloseMinute(day, us) + 1};
    const start = startMinutes[session];
    if (Number.isFinite(start) && clock >= new Date(zonedDateTimeToUtc(day, Math.floor(start / 60), start % 60))) date = day;
  }
  const end = {OVERNIGHT:240, PRE_MARKET:570, REGULAR:regularCloseMinute(date,us), AFTER_HOURS:1200}[session];
  const endTime = Number.isFinite(end) ? zonedDateTimeToUtc(date,Math.floor(end/60),end%60) : null;
  return {session, date, historical:true, endTime};
}
