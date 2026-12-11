import {addDays, dateKey} from './market-time.mjs';

const DIRECTORY = 'https://www.sec.gov/files/company_tickers.json';
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const REQUEST_CAP = 6;
const CACHE_CAP = 250;
const FORM_ITEMS = new Map([
  ['1.01','重大協議簽訂'], ['1.02','重大協議終止'], ['1.03','破產或接管'],
  ['2.01','併購或資產處置完成'], ['2.02','財報與財務狀況'], ['2.04','債務或義務觸發事件'],
  ['2.05','退出或處置相關成本'], ['2.06','重大減值'],
  ['3.01','上市資格或退市通知'], ['3.02','未註冊股權發行'],
  ['4.01','會計師異動'], ['4.02','先前財報資料不再可靠'], ['5.01','公司控制權變更']
]);
const PERIODIC_FORMS = new Set(['10-K','10-Q','20-F','40-F']);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TICKER = /^[A-Z][A-Z0-9.-]{0,19}$/;
const WATCHLIST_SYMBOL = /^[A-Z0-9^=.-]{1,20}$/;
const CONTACT = /^[\x20-\x7E]{8,160}$/;
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)+/i;

class FeedError extends Error {
  constructor(state, retryMs) {
    super(state);
    this.state = state;
    this.retryMs = retryMs;
  }
}

function retryAfter(response, now) {
  const header = response.headers?.get('retry-after');
  const seconds = /^\d+$/.test(header ?? '') ? Number(header) * SECOND : Date.parse(header ?? '') - now;
  return Math.max(MINUTE * 15, Number.isFinite(seconds) ? seconds : 0);
}

function readDirectory(payload) {
  const directory = new Map();
  for (const entry of Object.values(payload ?? {})) {
    if (!entry || typeof entry.ticker !== 'string' || !TICKER.test(entry.ticker)) continue;
    if (Number.isSafeInteger(entry.cik_str) && entry.cik_str > 0 && entry.cik_str < 1e10) {
      directory.set(entry.ticker, String(entry.cik_str));
    }
  }
  if (!directory.size) throw new FeedError('unavailable', 5 * MINUTE);
  return directory;
}

function readFilings(payload, cik, today) {
  const filing = payload?.filings?.recent;
  if (!Array.isArray(filing?.form) || !Array.isArray(filing.filingDate) ||
      !Array.isArray(filing.accessionNumber) || filing.form.length !== filing.filingDate.length ||
      filing.form.length !== filing.accessionNumber.length) {
    throw new FeedError('unavailable', 5 * MINUTE);
  }
  const earliest = addDays(today, -14);
  const accessionKeys = new Set();
  const events = [];
  for (let i = 0; i < Math.min(filing.form.length, 250); i++) {
    const date = filing.filingDate[i];
    const accession = filing.accessionNumber[i];
    if (typeof date !== 'string' || !DATE.test(date) || date < earliest || date > today ||
        typeof accession !== 'string' || !/^\d{10}-\d{2}-\d{6}$/.test(accession) ||
        accessionKeys.has(accession)) continue;
    const form = filing.form[i];
    const codes = String(filing.items?.[i] ?? '').split(/[,\s;]+/);
    const items = [...new Set(codes)].filter(code=>FORM_ITEMS.has(code));
    if (form === '8-K' ? !items.length : !PERIODIC_FORMS.has(form)) continue;
    accessionKeys.add(accession);
    const title = form === '8-K' ? 'SEC 8-K · '+items.slice(0, 3).map(code=>FORM_ITEMS.get(code)).join('、') : 'SEC '+form+' 定期財報';
    events.push({
      date,
      kind:'filing',
      phase:'recent',
      title,
      summary: form === '8-K'
        ? '申報項目 '+items.join('、')+'。查看申報原文了解金額、條款及生效狀態。'
        : '可在申報原文查看財務結果、管理層說明及風險因素。',
      status:'confirmed',
      sourceName:'SEC EDGAR',
      sourceUrl:'https://www.sec.gov/Archives/edgar/data/'+cik+'/'+accession.replaceAll('-', '')+'/'+accession+'-index.htm',
      material:form === '8-K'
    });
    if (events.length === 8) break;
  }
  return events;
}

export class SecCatalystFeed {
  constructor({userAgent, fetch = globalThis.fetch, now = Date.now,
    sleep = ms => new Promise(resolve => setTimeout(resolve, ms))} = {}) {
    const agent = typeof userAgent === 'string' ? userAgent.trim() : '';
    this.enabled = CONTACT.test(agent) && EMAIL.test(agent) && /[A-Z]/i.test(agent.split(/\s+/)[0]) && !agent.split(/\s+/)[0].includes('@');
    this.userAgent = this.enabled ? agent : null;
    this.fetch = fetch;
    this.now = now;
    this.sleep = sleep;
    this.directory = new Map();
    this.directoryAt = null;
    this.filings = new Map();
    this.nextBatch = 0;
    this.nextRequest = 0;
    this.resumeAt = 0;
    this.feedError = null;
    this.checkedAt = null;
    this.inFlight = null;
  }

  async request(url, {allowMissing=false} = {}) {
    const wait = this.nextRequest - this.now();
    if (wait > 0) await this.sleep(wait);
    this.nextRequest = this.now() + 250;
    const response = await this.fetch(url,{
      headers:{'User-Agent':this.userAgent,'Accept':'application/json'},
      redirect:'error',
      signal:AbortSignal.timeout(2500)
    });
    if (response.status === 403 || response.status === 429) {
      throw new FeedError('backoff', retryAfter(response,this.now()));
    }
    if (allowMissing && response.status === 404) return null;
    if (!response.ok) throw new FeedError('unavailable',5 * MINUTE);
    return response.json();
  }

  async refresh(symbols) {
    this.nextBatch = this.now() + 30 * SECOND;
    try {
      if (this.directoryAt === null || this.now() - this.directoryAt >= DAY) {
        this.directory = readDirectory(await this.request(DIRECTORY));
        this.directoryAt = this.now();
      }
      const ciks = [...new Set(symbols.map(symbol=>this.directory.get(symbol)).filter(Boolean))];
      const due = ciks.filter(cik=>!this.filings.has(cik) || this.now()-this.filings.get(cik).at>=30*MINUTE);
      for (const cik of due.slice(0, REQUEST_CAP)) {
        const url = 'https://data.sec.gov/submissions/CIK'+cik.padStart(10,'0')+'.json';
        const filing = await this.request(url,{allowMissing:true});
        const value = filing===null ? null : readFilings(filing,cik,dateKey(this.now()));
        const at = this.now();
        this.filings.delete(cik);
        this.filings.set(cik,{at,value});
        while(this.filings.size>CACHE_CAP) this.filings.delete(this.filings.keys().next().value);
        if (value!==null) this.checkedAt = at;
      }
      this.feedError = null;
    } catch(error) {
      this.feedError = error instanceof FeedError ? error.state : 'unavailable';
      this.resumeAt = this.now() + (error instanceof FeedError ? error.retryMs : 5*MINUTE);
    }
  }

  snapshot(symbols) {
    const today = dateKey(this.now());
    const earliest = addDays(today,-14);
    let matched = 0, checked = 0;
    const events = [];
    for (const symbol of symbols) {
      const cik = this.directory.get(symbol);
      if (!cik) continue;
      matched++;
      const entry = this.filings.get(cik);
      if (!entry?.value) continue;
      if (this.now()-entry.at<30*MINUTE) checked++;
      if (this.now()-entry.at>=48*HOUR) continue;
      for (const event of entry.value) if(event.date>=earliest && event.date<=today) events.push({...event,symbol});
    }
    return {
      status:!this.enabled?'disabled':this.feedError ?? (checked<matched?'partial':'ready'),
      checkedAt:this.checkedAt===null?null:new Date(this.checkedAt).toISOString(),
      events,
      coverage:{requested:symbols.length,matched,checked}
    };
  }

  async read(symbols = []) {
    const requested = [...new Set(symbols.filter(symbol=>typeof symbol==='string' && WATCHLIST_SYMBOL.test(symbol)))].slice(0,100);
    if (this.enabled && requested.length) {
      if (!this.inFlight && this.now()>=this.resumeAt && this.now()>=this.nextBatch) {
        this.inFlight = this.refresh(requested).finally(()=>{this.inFlight=null});
      }
      if (this.inFlight) await this.inFlight;
    }
    return this.snapshot(requested);
  }
}
