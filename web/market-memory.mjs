import {validPoint} from '../lib/market-intelligence.mjs';

const MAX_OBSERVATIONS = 50000, MAX_STATES = 200, DAY = 86400000;
const request = job => new Promise((resolve,reject) => {
  job.onsuccess = () => resolve(job.result);
  job.onerror = () => reject(job.error);
});

export function openMarketMemory(indexedDB) {
  if (!indexedDB) return Promise.reject(Error('IndexedDB unavailable'));
  const job = indexedDB.open('apex-market-memory',1);
  job.onupgradeneeded = () => {
    const db = job.result;
    db.createObjectStore('observations',{keyPath:['symbol','time']}).createIndex('observedAt','observedAt');
    db.createObjectStore('state');
  };
  return request(job);
}

function finished(tx) {
  return new Promise((resolve,reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error || Error('Storage transaction cancelled'));
  });
}

export async function recordObservations(db, quotes, symbols, now, retention) {
  const tx = db.transaction('observations','readwrite'), complete = finished(tx);
  const store = tx.objectStore('observations'), byTime = store.index('observedAt');
  for (const symbol of symbols) {
    const p = quotes[symbol]?.latest;
    if (!validPoint(p,now)) continue;
    const job = store.add({symbol, time:Date.parse(p.quoteTimestamp), observedAt:now, price:p.price, session:p.session,
      validated:p.validationStatus==='VALID' && !(p.delaySeconds>0) && ['REALTIME','RECENT'].includes(p.freshnessStatus),
      date:p.tradingDate, currency:p.currency, source:p.source, meaning:p.timestampMeaning, reference:p.referencePrice});
    job.onerror = event => {
      if (job.error.name === 'ConstraintError') {
        event.preventDefault();
        event.stopPropagation();
      }
    };
  }
  const count = store.count();
  count.onsuccess = () => {
    let excess = Math.max(0,count.result-MAX_OBSERVATIONS);
    const oldest = byTime.openCursor();
    oldest.onsuccess = () => {
      const cursor = oldest.result;
      if (!cursor || cursor.key >= now-retention*DAY && !excess) return;
      cursor.delete();
      excess = Math.max(0,excess-1);
      cursor.continue();
    };
  };
  await complete;
}

export async function readSamples(db, quotes, symbols) {
  const store = db.transaction('observations').objectStore('observations');
  const results = await Promise.all(symbols.map(async symbol => {
    const time = Date.parse(quotes[symbol]?.latest?.quoteTimestamp);
    if (!Number.isFinite(time)) return [symbol,[]];
    return [symbol,await request(store.getAll(IDBKeyRange.bound([symbol,time-65*60000],[symbol,time],false,true)))];
  }));
  return Object.fromEntries(results);
}

export function readState(db,key) {
  return request(db.transaction('state').objectStore('state').get(key));
}

export async function writeState(db,key,value) {
  const tx = db.transaction('state','readwrite'), complete = finished(tx);
  tx.objectStore('state').put(value,key);
  await complete;
}

export async function recordState(db,key,value,retention) {
  const tx = db.transaction('state','readwrite'), complete = finished(tx), store = tx.objectStore('state');
  const job = store.get(key);
  job.onsuccess = () => {
    const rows = (job.result || []).filter(x=>x.time >= value.time-retention*DAY);
    if (rows.at(-1)?.time === value.time) rows.pop();
    store.put([...rows,value].slice(-MAX_STATES),key);
  };
  await complete;
}

export async function exportMemory(db) {
  const tx = db.transaction(['observations','state']);
  const state = tx.objectStore('state');
  const [observations,alerts,snapshots,exports] = await Promise.all([
    request(tx.objectStore('observations').getAll()), request(state.get('alerts')),
    request(state.get('snapshots')), request(state.get('exports'))
  ]);
  return {version:1,observations,alerts:alerts ?? {},snapshots:snapshots ?? [],exports:exports ?? []};
}

export async function clearMemory(db) {
  const tx = db.transaction(['observations','state'],'readwrite'), complete = finished(tx);
  tx.objectStore('observations').clear();
  tx.objectStore('state').clear();
  await complete;
}
