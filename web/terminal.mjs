import {buildIntelligence, COMPONENTS, EVENT_KINDS, freshness, quoteChange, validPoint} from '../lib/market-intelligence.mjs';
import {collectAlerts, exportReadiness, reconcileAlerts} from '../lib/terminal-alerts.mjs';
import {marketClock, TERMINAL_REFERENCES, terminalSymbols} from '../lib/terminal-session.mjs';
import {buildMarketSnapshot} from '../lib/market-snapshot.mjs';
import {EXTRA_COLUMNS, LAYOUTS, MAX_IMPORT_BYTES, MODES, PRESETS, SESSIONS, SYMBOL, THEMES, WIDGETS,
  importSettings, loadSettings, normalizeEvents, normalizeSettings, saveSettings, sourceLink} from './terminal-settings.mjs';
import {clearMemory, exportMemory, openMarketMemory, readSamples, readState, recordObservations,
  recordState, writeState} from './market-memory.mjs';

export {EXTRA_COLUMNS, MAX_IMPORT_BYTES, terminalSymbols};
const $ = id => document.getElementById(id);
export const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const number = x => typeof x === 'number' && Number.isFinite(x);
const decimal = (x,digits=2) => number(x) ? x.toFixed(digits) : '—';
const percent = x => number(x) ? (x > 0 ? '+' : '')+x.toFixed(2)+'%' : '—';
const price = (x,currency) => number(x) ? x.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:currency==='FX'?5:2}) : '—';
const color = x => x>0?'up':x<0?'down':'muted';
const FRESH = ['REALTIME','RECENT','DELAYED'];
const timeFormat = new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit'});
const clockFormat = new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
const time = x => Number.isFinite(Date.parse(x)) ? timeFormat.format(new Date(x))+' ET' : '—';
const options = (entries,value) => entries.map(([key,label])=>'<option value="'+esc(key)+'"'+(String(key)===String(value)?' selected':'')+'>'+esc(label)+'</option>').join('');
const empty = label => '<p class="empty">'+esc(label)+'</p>';
const symbolButton = (symbol,label=symbol) => '<button class="symbol-button" data-symbol="'+esc(symbol)+'">'+esc(label)+'</button>';
const formatMove = n => '<span class="number '+color(n)+'">'+percent(n)+'</span>';
const CARD_NAMES = {'^GSPC':'S&P 500','^IXIC':'Nasdaq Composite','^VIX':'VIX','^VXN':'VXN','VOO':'VOO','NVDA':'NVDA','USDCAD=X':'USD/CAD','BTC-USD':'Bitcoin'};
const LABELS = {up:'Large gain %',down:'Large loss %',extended:'Extended move %',high:'Near 52W high %',low:'Near 52W low %',
  earnings:'Earnings lead days',dividends:'Dividend lead days',index:'Index move %',breadth:'Breadth spread pp',coverage:'Minimum coverage %',vix:'VIX warning threshold'};

export function saveDownload(value, filename) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json;charset=utf-8'}));
  const anchor = document.createElement('a');
  anchor.href=url;
  anchor.download=filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}

function timingLabel(window) {
  return window.session.replaceAll('_',' ')+' · '+(window.date || '—')+(window.historical?' · historical':'');
}

function matches(item,quick,model) {
  const window = model.breadth.observations[item.symbol];
  switch (quick) {
    case 'priority': return item.score.score > 0;
    case 'core': return item.core;
    case 'gainers': return window?.change > 0;
    case 'losers': return window?.change < 0;
    case 'overnight': return Boolean(model.overnight.observations[item.symbol]);
    case 'earnings': return item.events.some(x=>x.kind==='earnings');
    case 'dividends': return item.events.some(x=>x.kind!=='earnings');
    case 'high': return item.distance?.high <= model.thresholds.high;
    case 'low': return item.distance?.low <= model.thresholds.low;
    case 'issues': return item.dataScore > 0;
    default: return true;
  }
}

function alignClock(now, next) {
  const sec = Math.max(0,Math.ceil((Date.parse(next)-now)/1000));
  return next ? [Math.floor(sec/3600),Math.floor(sec/60)%60,sec%60].map(x=>String(x).padStart(2,'0')).join(':') : '—';
}

function quoteFields(p, currency) {
  const shown = p ? price(p.price,currency)+' · '+percent(quoteChange(p))+' · '+time(p.quoteTimestamp)+' · '+(p.freshnessStatus || 'UNVERIFIED') : '—';
  return esc(shown);
}

function chartMarkup(chart) {
  const points = chart?.points;
  if (!Array.isArray(points) || points.length<2 || !points.every(x=>number(x) && x>0)) return empty('Chart unavailable for this range.');
  const min=Math.min(...points),max=Math.max(...points);
  const line=points.map((p,i)=>(8+344*i/(points.length-1)).toFixed(2)+','+(max===min?72:132-116*(p-min)/(max-min)).toFixed(2)).join(' ');
  return '<svg class="drawer-chart '+color(chart.trend)+'" viewBox="0 0 360 148" preserveAspectRatio="none" role="img" aria-label="Observed provider chart closes"><path d="M8 16H352 M8 74H352 M8 132H352" stroke="var(--line)" stroke-dasharray="4 4"/><polyline fill="none" stroke="currentColor" stroke-width="1.8" points="'+line+'"/></svg>'+
    '<p class="micro">'+esc(time(chart.start))+' → '+esc(time(chart.end))+' · Provider bar closes · '+percent(chart.trend)+'</p>';
}

function eventMarkup(event) {
  const source=sourceLink(event.source);
  return esc(EVENT_KINDS[event.kind]+' · '+event.date+(event.end?' to '+event.end:'')+' · '+event.confidence+
    (event.timing?' · '+event.timing:'')+(number(event.amount)?' · '+event.amount+' '+(event.currency || ''):''))
    +' · '+(source?'<a href="'+esc(source)+'" target="_blank" rel="noopener noreferrer">Source ↗</a>':esc(event.source));
}

export function createTerminal(bridge) {
  let settings = loadSettings(localStorage);
  let quotes={}, symbols=[], metadata={}, model, items={}, samples={}, observed=false;
  let alertRecords={}, readiness=null, provider=null, previousState=null, previousExport=null, memoryStatus='';
  let drawerSymbol=null, chartRange='1D', drawerChart=null, chartError='', chartLoading=false, chartToken=0, showExplanation=false;
  let drag=null, audio=null, cachedClock=null, clockMinute=-1, lastRefreshModel=0, settingsSection='all';
  let persistQueue=Promise.resolve(), memoryEpoch=0;
  const memory = openMarketMemory(globalThis.indexedDB).catch(error=>{memoryStatus=error.message;return null});
  const visible = key => !$(key).hidden && !settings.collapsed.includes(key);
  const layout = () => settings.focus ? ['watchlist'] : settings.layouts[settings.mode];
  const activeCore = () => settings.core.filter(symbol=>symbols.includes(symbol));
  const selectedSession = () => settings.sessions[settings.mode];

  function updateClock() {
    const now=Date.now(), minute=Math.floor(now/60000);
    if (clockMinute!==minute) {
      cachedClock=marketClock(now);
      clockMinute=minute;
      $('session').textContent=cachedClock.session.replaceAll('_',' ')+' · Toronto / New York';
    }
    const clock=cachedClock;
    $('clock').textContent=clockFormat.format(now)+' ET';
    const signature=[clock.session,clock.day,clock.next?.session].join(':');
    const status=$('marketClock');
    if (status.dataset.now!==signature) {
      status.dataset.now=signature;
      status.innerHTML='<b class="session-chip">'+esc(clock.session.replaceAll('_',' '))+'</b><span>US equity calendar · '+esc(clock.day)+'</span>'+
        '<span>'+(clock.tradingDay?(clock.earlyClose?'Early close':'Trading day'):'Market holiday / weekend')+'</span>'+
        '<span>Next <b>'+esc(clock.next?.session.replaceAll('_',' ') || '—')+'</b> in <b id="countdown" class="number"></b></span>'+
        '<span id="quickExport" class="version" title="V10.1 export readiness">Export · awaiting refresh</span><a href="#watchlist">Jump to watchlist ↓</a>';
    }
    $('countdown').textContent=alignClock(now,clock.next?.time);
    if (model && now-lastRefreshModel>60000 && !document.hidden) updateModel(observed);
  }

  function applyAppearance() {
    const root=document.documentElement;
    root.dataset.theme=settings.theme;
    root.dataset.font=settings.font;
    root.dataset.density=settings.density;
    root.classList.toggle('reduce-motion',settings.motion);
    root.classList.toggle('low-power',settings.power);
  }

  function applyLayout() {
    const keys=layout();
    for (const key of Object.keys(WIDGETS)) {
      const el=$(key);
      el.hidden=!keys.includes(key);
      const control=el.querySelector('[data-collapse]');
      if (!control) continue;
      const open=!settings.collapsed.includes(key);
      control.setAttribute('aria-expanded',String(open));
      control.textContent=open?'−':'+';
      for (const body of el.querySelectorAll('.module-body')) body.hidden=!open;
    }
    for (const key of keys) $('dashboard').append($(key));
    $('dashboardMode').value=settings.mode;
    $('comparisonSession').value=selectedSession();
    $('focusMode').setAttribute('aria-pressed',String(settings.focus));
    $('focusMode').textContent=settings.focus?'Exit Focus':'Focus';
  }

  function save(patch,{derive=false,table=true,layout:changeLayout=false}={}) {
    settings=normalizeSettings({...settings,...patch});
    const written=saveSettings(localStorage,settings);
    if (changeLayout) applyLayout();
    applyAppearance();
    if (derive) updateModel(observed);
    else if (table) bridge.render();
    if (!written) $('settingsStatus').textContent='Browser storage unavailable. Settings apply to this tab.';
  }

  function syncControls() {
    $('dashboardMode').innerHTML=options(Object.entries(MODES),settings.mode);
    $('comparisonSession').innerHTML=options(Object.entries(SESSIONS),selectedSession());
    $('search').value=settings.search;
    $('interval').value=String(settings.interval);
    $('quickFilter').value=settings.quick;
    const groupOptions=[['all','All groups'],...settings.groups.map(g=>[g.id,g.name])];
    const heat=$('heatGroup').value || 'all';
    $('groupFilter').innerHTML=options(groupOptions,settings.group);
    $('heatGroup').innerHTML=options(groupOptions,groupOptions.some(([key])=>key===heat)?heat:'all');
  }

  function updateModel(evaluateAlerts) {
    const now=Date.now();
    lastRefreshModel=now;
    model=buildIntelligence({quotes,symbols,settings,session:selectedSession(),samples,now});
    items=Object.fromEntries(model.items.map(item=>[item.symbol,item]));
    const requested=terminalSymbols(symbols);
    readiness=metadata.quotes ? exportReadiness(buildMarketSnapshot(requested,{...metadata,quotes},{now}),activeCore()) : null;
    $('quickExport').textContent=readiness?'Export · '+readiness.status+' · '+readiness.latest+'/'+readiness.requested:'Export · awaiting refresh';
    if (evaluateAlerts && metadata.quotes) {
      const next=reconcileAlerts(alertRecords,collectAlerts(model,{warning:metadata.warning,readiness,provider}),now);
      if (JSON.stringify(next)!==JSON.stringify(alertRecords)) {
        const newly=Object.values(next).filter(x=>x.action==='unread' && x.severity==='high' && x.first===now);
        alertRecords=next;
        persistAlerts();
        if (newly.length) announce(newly[0],newly.length);
      }
    }
    renderWidgets();
    bridge.render();
  }

  async function persistAlerts() {
    const value=alertRecords, epoch=memoryEpoch, db=await memory;
    if (db && epoch===memoryEpoch) writeState(db,'alerts',value).catch(error=>{memoryStatus=error.message});
  }

  function announce(alert,count) {
    if (settings.notifications && globalThis.Notification?.permission==='granted') {
      try { new Notification('AUREUS APEX · '+(alert.symbol || 'Market'),{body:alert.message+(count>1?' · '+count+' high alerts':''),tag:alert.id}); }
      catch { /* In-app alerts remain available. */ }
    }
    if (settings.sound && audio?.state==='running') {
      const tone=audio.createOscillator(), volume=audio.createGain();
      tone.frequency.value=520;
      volume.gain.setValueAtTime(.045,audio.currentTime);
      volume.gain.exponentialRampToValueAtTime(.001,audio.currentTime+.25);
      tone.connect(volume).connect(audio.destination);
      tone.start();
      tone.stop(audio.currentTime+.25);
    }
  }

  function updateMarket(data, list, body, {record=false}={}) {
    quotes=data;
    symbols=list.slice();
    if (body) metadata=body;
    else if (metadata.quotes && !record) metadata={};
    provider=metadata.provider ?? null;
    const wasObserved=observed;
    observed=observed || record;
    updateModel(record && wasObserved);
    if (!record) return;
    const epoch=memoryEpoch, now=Date.now(), savedSymbols=symbols, savedQuotes=quotes;
    persistQueue=persistQueue.catch(()=>{}).then(async()=>{
      const db=await memory;
      if (epoch!==memoryEpoch) return;
      if (db) {
        // Load alert state before the first live evaluation so a reload retains acknowledgements.
        if (!wasObserved) alertRecords=(await readState(db,'alerts')) || alertRecords;
        await recordObservations(db,savedQuotes,savedSymbols,now,settings.retention);
        if (!previousState) previousState=(await readState(db,'snapshots'))?.at(-1) || null;
        if (!previousExport) previousExport=(await readState(db,'exports'))?.at(-1) || null;
        const current={time:now,tone:model.tone,session:model.currentWindow.session,valid:model.live.valid,latest:model.quality.latest};
        if (epoch!==memoryEpoch) return;
        const previous=(await readState(db,'snapshots'))?.at(-1);
        previousState=previous || previousState;
        await recordState(db,'snapshots',current,settings.retention);
        samples=await readSamples(db,quotes,symbols);
      }
      if (epoch===memoryEpoch) updateModel(true);
    }).catch(error=>{memoryStatus=error.message;updateModel(true)});
  }

  function renderCards() {
    const cards=$('cards'), scroll=cards.scrollLeft;
    cards.innerHTML=TERMINAL_REFERENCES.map(symbol=>{
      const now=Date.now(), direct=quotes[symbol], reciprocal=symbol==='USDCAD=X' && !validPoint(direct?.latest,now)
        && validPoint(quotes['CADUSD=X']?.latest,now), actual=reciprocal?'CADUSD=X':symbol,
        q=quotes[actual], p=q?.latest, r=model.risk;
      const last=validPoint(p,now)?p:null;
      const status=freshness(q,last,now), rawChange=quoteChange(last);
      const shown=reciprocal?1/last.price:last?.price;
      const change=reciprocal?(rawChange===null||rawChange<=-100?null:(1/(1+rawChange/100)-1)*100):rawChange;
      return '<button class="card" data-symbol="'+esc(actual)+'"><span>'+esc(CARD_NAMES[symbol])+'</span><strong>'+
        price(shown,q?.currency)+'</strong>'+formatMove(change)+
        '<small>'+esc(last?status+' · '+last.session.replaceAll('_',' '):status)+'</small><small>'+esc(time(last?.quoteTimestamp))+'</small>'+
        (reciprocal?'<small>Reciprocal of CAD/USD</small>':'')+
        (symbol==='^VIX'?'<span class="risk" title="VIX '+esc(r.label)+'"><meter min="0" max="45" low="15" high="25" optimum="10" value="'+(r.value ?? 0)+'" aria-label="VIX risk gauge"'+(r.value===null?' hidden':'')+'></meter><span class="'+(r.alert?'warn':'muted')+'">'+esc(r.label)+'</span></span>':'')+'</button>';
    }).join('');
    cards.scrollLeft=scroll;
  }

  function renderBreadth() {
    const x=model.breadth, n=x.valid || 1;
    $('breadthBody').innerHTML='<p class="micro">'+esc(timingLabel(x.window))+' · '+x.valid+'/'+x.requested+' comparable</p>'+
      '<div class="coverage-track" aria-hidden="true"><span class="coverage-up" style="width:'+100*x.advancing/n+'%"></span><span class="coverage-down" style="width:'+100*x.declining/n+'%"></span><span class="coverage-flat" style="width:'+100*x.unchanged/n+'%"></span></div>'+
      '<div class="breadth-labels"><span class="up">↑ '+x.advancing+' up</span><span class="down">↓ '+x.declining+' down</span><span>→ '+x.unchanged+' flat</span><span>'+x.missing+' missing · '+x.stale+' stale</span></div>'+
      '<p class="micro">Avg '+percent(x.average)+' · Median '+percent(x.median)+' · A/D '+decimal(x.ratio)+' · Base '+esc(x.referenceDay || '—')+'</p>';
  }

  function renderPriority() {
    const kind=$('priorityFilter').value;
    const rows=model.items.filter(item=>({top:item.score.score>0,up:item.move>0,down:item.move<0,
      events:item.events.length>0,core:item.core,data:item.dataScore>0})[kind])
      .sort((a,b)=>kind==='data'?b.dataScore-a.dataScore:b.score.score-a.score.score || Math.abs(b.move ?? 0)-Math.abs(a.move ?? 0)).slice(0,5);
    $('priorityBody').innerHTML=rows.length ? '<div class="compact-list">'+rows.map(item=>{
      const reason=kind==='data'?item.reasons.map(([label])=>label).join(' · '):
        item.score.parts.filter(p=>p.value>0).map(p=>p.label).join(' · ') || 'Comparable session move';
      const context=(item.tags[0]?.name || 'Ungrouped')+' · '+item.status+' · '+time(item.p?.quoteTimestamp);
      return '<div class="list-line priority-line"><div>'+symbolButton(item.symbol)+' <small title="'+esc(context+' · '+reason)+'">'+esc(reason+' · '+context)+'</small></div>'+
        '<div class="number">'+price(item.p?.price,item.q?.currency)+' '+formatMove(quoteChange(item.p))+
        '<small><button class="tiny" data-symbol="'+esc(item.symbol)+'" data-explain="1" title="Why am I seeing this?">'+
        (kind==='data'?item.dataScore:item.score.score)+'/100 · Why?</button></small></div></div>';
    }).join('')+'</div>' : empty(kind==='data'?'No data issues to display.':'No items meet this filter.');
  }

  function renderMovers() {
    const x=model.breadth, o=model.overnight, count=Number($('moverCount').value);
    const row=item=>'<div class="list-line">'+symbolButton(item.symbol)+formatMove(item.change)+'</div>';
    const missing=activeCore().filter(symbol=>quotes[symbol]?.usOvernightEligible && !o.observations[symbol]);
    const delayed=Object.values(o.observations).filter(x=>x.status==='DELAYED').length;
    const realtime=Object.values(o.observations).filter(x=>x.status==='REALTIME').length;
    const wasOpen=$('overnightList')?.open;
    $('moversBody').innerHTML='<p class="block-note">'+esc(timingLabel(x.window))+' · '+x.valid+'/'+x.requested+' comparable</p>'+
      '<div class="mover-grid"><div><h3 class="up">↑ Gainers</h3>'+(x.gainers.slice(0,count).map(row).join('') || empty('—'))+
      '</div><div><h3 class="down">↓ Losers</h3>'+(x.losers.slice(0,count).map(row).join('') || empty('—'))+'</div></div>'+
      '<p class="block-note">Overnight '+o.valid+'/'+o.requested+' '+(o.window.historical?'historical':'· '+realtime+' realtime · '+delayed+' delayed')+
      (o.referenceDay?' · vs '+esc(o.referenceDay)+' regular close':'')+(missing.length?' · Core missing '+esc(missing.join(', ')):'')+'</p>'+
      (x.window.session!=='OVERNIGHT' && o.valid?'<details id="overnightList"'+(wasOpen?' open':'')+'><summary>Overnight leaders</summary><div class="mover-grid"><div>'+
        (o.gainers.slice(0,count).map(row).join('')||empty('No gainers'))+'</div><div>'+
        (o.losers.slice(0,count).map(row).join('')||empty('No losers'))+'</div></div></details>':'');
  }

  function renderHeatmap() {
    if (settings.power) {
      $('heatmapBody').innerHTML=empty('Heatmap paused in Low Power Mode.');
      return;
    }
    const group=$('heatGroup').value, mode=$('heatMode').value, observation=model.breadth.observations;
    const scroll=$('heatmapBody').querySelector('.tiles')?.scrollTop || 0;
    let rows=model.items.filter(x=>(group==='all'||x.tags.some(g=>g.id===group))&&(mode!=='core'||x.core));
    if (mode==='size') rows=rows.filter(x=>observation[x.symbol]).sort((a,b)=>Math.abs(observation[b.symbol].change)-Math.abs(observation[a.symbol].change));
    const tiles=rows.map(item=>{
      const match=observation[item.symbol], p=match?.p, q=item.q;
      const direction=match ? color(match.change) : 'na';
      const title=[item.symbol,'Latest '+price(item.p?.price,q?.currency),'Regular '+price(q?.regular?.price,q?.currency),
        p?.source || item.p?.source,time(p?.quoteTimestamp || item.p?.quoteTimestamp),p?.session || item.p?.session,
        match?.status || item.status,item.tags.map(x=>x.name).join(', ')].filter(Boolean).join(' · ');
      return '<button class="tile '+direction+'" data-symbol="'+esc(item.symbol)+'" title="'+esc(title)+'" aria-label="'+esc(title+' · '+percent(match?.change))+
        '"><span>'+esc(item.symbol)+'</span><span>'+(match?percent(match.change):'N/A')+'</span></button>';
    }).join('');
    $('heatmapBody').innerHTML='<p class="block-note">'+esc(timingLabel(model.breadth.window))+'</p>'+
      '<div class="heat-groups">'+model.groups.filter(g=>g.count>0).slice(0,5).map(g=>'<button class="inline-button" data-heat="'+esc(g.id)+'">'+esc(g.name)+' '+percent(g.average)+'</button>').join('')+'</div>'+
      (tiles?'<div class="tiles" tabindex="0" aria-label="Scrollable watchlist heatmap">'+tiles+'</div>':empty('No symbols in this scope.'));
    if (tiles) $('heatmapBody').querySelector('.tiles').scrollTop=scroll;
  }

  function renderEvents() {
    const horizon=Number($('eventHorizon').value), type=$('eventType').value;
    const events=model.events.filter(x=>x.days<=horizon && (type==='all'||(type==='earnings')===(x.kind==='earnings')));
    $('eventsBody').innerHTML=events.length?'<div class="event-scroll">'+events.map(x=>{
      const item=items[x.symbol];
      return '<div class="event-card">'+symbolButton(x.symbol)+(item?.core?' ★':'')+' · '+(x.days?x.days+'d':'Today')+' · '+
        price(item?.p?.price,item?.q?.currency)+' '+formatMove(quoteChange(item?.p))+'<p class="micro">'+eventMarkup(x)+'</p></div>';
    }).join('')+'</div>':empty('No sourced future events match this window.');
  }

  function renderAlerts() {
    const now=Date.now(), filter=$('alertView').value, severity=$('alertSeverity').value, term=$('alertSymbol').value.toUpperCase().trim();
    const all=Object.values(alertRecords);
    const unread=x=>x.resolved==null && (x.action==='unread' || (x.action==='snoozed' && x.snoozeUntil<=now));
    $('alertCount').textContent=all.filter(unread).length+' unread';
    const rows=all.filter(x=>(filter==='history'||(filter==='unread'?unread(x):x.resolved==null && x.action!=='dismissed' && !(x.snoozeUntil>now))) &&
      (severity==='all'||x.severity===severity)&&(!term||x.symbol?.includes(term)))
      .sort((a,b)=>Number(b.severity==='high')-Number(a.severity==='high') || b.first-a.first);
    const actions=(record)=>['acknowledge','snooze','dismiss'].map(action=>
      '<button class="tiny" data-alert-action="'+action+'" data-alert-id="'+esc(record.id)+'">'+
      ({acknowledge:'Acknowledge',snooze:'Snooze 1h',dismiss:'Dismiss'})[action]+'</button>').join('');
    $('alertsBody').innerHTML=rows.length?'<div class="alert-scroll">'+rows.map(x=>'<div class="alert-card">'+
      (x.symbol?symbolButton(x.symbol):'<b>Market</b>')+' <span class="tag '+(x.severity==='high'?'warn':'')+'">'+esc(x.severity)+'</span> '+
      '<small>'+esc(x.resolved==null?x.action:'Resolved')+' · '+esc(time(new Date(x.resolved ?? x.first).toISOString()))+'</small>'+
      '<p>'+esc(x.message)+'</p>'+(x.resolved==null && x.action!=='dismissed'?'<div class="alert-actions">'+actions(x)+'</div>':'')+'</div>').join('')+'</div>':
      empty(observed?'No alerts match this view.':'Waiting for the first service snapshot.');
  }

  function renderQuality() {
    const q=model.quality, r=readiness;
    const metrics=[['Requested (watchlist)',q.requested],['Rows returned',q.returned],['Latest prices',q.latest],['Regular prices',q.regular],
      ['Current session',q.current],['Reference issues',q.referenceIssues],['Realtime',q.REALTIME],['Recent',q.RECENT],['Delayed',q.DELAYED],
      ['Historical',q.HISTORICAL],['Stale',q.STALE],['Missing',q.NO_QUOTE],['Unverified',q.UNVERIFIED],['Unsupported session',q.SESSION_NOT_SUPPORTED],
      ['Provider unavailable',q.PROVIDER_UNAVAILABLE],['API time',number(metadata.responseMs)?Math.round(metadata.responseMs)+' ms':'—'],
      ['Yahoo avg. request',number(provider?.averageResponseTimeMs)?provider.averageResponseTimeMs+' ms':'—'],
      ['Yahoo provider',provider?.status || '—'],['Rate limit',provider?.paused?'PAUSED':provider?.status?'Normal':'—'],
      ['Chart backoff',provider?.chartPaused?'PAUSED':provider?.status?'Normal':'—']];
    $('qualityBody').innerHTML='<div class="quality-grid">'+metrics.map(([label,value])=>'<div><small>'+esc(label)+'</small><strong>'+esc(value)+'</strong></div>').join('')+'</div>'+
      (r?'<p class="block-note">'+esc(readinessText(r))+'</p>':'')+
      (previousState?'<p class="micro">Previous refresh · '+esc(time(new Date(previousState.time).toISOString())+' · '+previousState.tone+' · '+previousState.latest+' valid prices')+'</p>':'')+
      (previousExport?'<p class="micro">Previous export · '+esc(time(new Date(previousExport.time).toISOString())+' · '+previousExport.latest+'/'+previousExport.requested+' valid prices')+'</p>':'')+
      (memoryStatus?'<p class="warn">'+esc(memoryStatus)+'</p>':'');
  }

  function renderWidgets() {
    if (visible('overview')) renderCards();
    if (visible('summary')) {
      $('tone').textContent=model.tone;
      $('tone').className='tag '+(model.risk.alert?'warn':model.tone==='Positive'?'up':model.tone==='Negative'?'down':'');
      $('summaryBody').textContent=model.summary;
    }
    if (visible('breadth')) renderBreadth();
    if (visible('priority')) renderPriority();
    if (visible('movers')) renderMovers();
    if (visible('heatmap')) renderHeatmap();
    if (visible('events')) renderEvents();
    if (visible('alerts')) renderAlerts();
    if (visible('quality')) renderQuality();
  }

  function readinessText(r) {
    return r.status+' · '+r.latest+'/'+r.requested+' latest · '+r.missing+' missing · '+r.regular+'/'+r.regularRequested+
      ' regular · '+r.fresh+' current · FX '+(r.usableFx?'available':'unverified')+
      (r.missingCore.length?' · core missing '+r.missingCore.join(', '):'')+(r.warning?' · provider warning':'');
  }

  function extendExport(snapshot) {
    // Derive exported intelligence from the exact response backing the downloaded file.
    const r=exportReadiness(snapshot,activeCore());
    const q=Object.fromEntries(snapshot.quotes.map(x=>[x.symbol,quotes[x.symbol]]));
    const same=Boolean(metadata.quotes) && snapshot.request_completed_at===metadata.fetchedAt &&
      snapshot.quotes.every(row=>(row.latest?.quote_timestamp ?? null)===(q[row.symbol]?.latest?.quoteTimestamp ?? null)
        && (row.latest?.price ?? null)===(q[row.symbol]?.latest?.price ?? null));
    const intel={version:'3.0',kind:'rule_derived',readiness:r};
    if (same && model) {
      const {window,valid,requested,advancing,declining,unchanged,missing,stale,coverage,referenceDay}=model.breadth;
      Object.assign(intel,{market_summary:model.summary,market_tone:model.tone,watchlist_breadth:{window,valid,requested,
        advancing,declining,unchanged,missing,stale,coverage,referenceDay},
        priority_symbols:model.items.filter(x=>x.score.score>0).sort((a,b)=>b.score.score-a.score.score).slice(0,8)
          .map(x=>({symbol:x.symbol,attention_score:x.score.score,components_available:x.score.completeness})),
        active_alerts:Object.values(alertRecords).filter(x=>x.resolved==null).map(x=>({rule:x.rule,symbol:x.symbol,severity:x.severity})),
        upcoming_events:model.events.map(x=>({symbol:x.symbol,kind:x.kind,date:x.date,end:x.end,confidence:x.confidence})),
        data_quality_summary:model.quality});
    }
    return {snapshot:{...snapshot,intelligence:intel},readiness:r,message:readinessText(r)};
  }

  async function rememberExport(r) {
    const value={time:Date.now(),latest:r.latest,requested:r.requested,status:r.status};
    const previous=previousExport;
    previousExport=value;
    const db=await memory;
    if (db) {
      try { await recordState(db,'exports',value,settings.retention); } catch(error) { memoryStatus=error.message; }
    }
    return previous ? ' · previous '+previous.latest+'/'+previous.requested+' latest' : '';
  }

  function renderDrawer() {
    const symbol=drawerSymbol, item=items[symbol], q=quotes[symbol], p=q?.latest, d=bridge.details(symbol);
    const core=settings.core.includes(symbol);
    const parts=item?.score.parts.map(x=>'<div class="list-line"><div>'+esc(x.label)+'<small>'+esc(x.rule)+'</small></div><span class="number">'+
      (x.value===null?'N/A':x.value)+'/'+x.limit+'</span></div>').join('') || '';
    const sessionRows=[['Regular',q?.regular],['Pre-market',q?.pre],['After-hours',q?.post],['Overnight',q?.overnight]];
    const range=(low,high)=>number(low)&&number(high)?price(low,q?.currency)+' – '+price(high,q?.currency):'—';
    const bounds=(low,high)=>number(low)&&number(high)&&number(p?.price)&&high>=low?
      '<div class="track" aria-hidden="true"><i style="left:'+Math.max(0,Math.min(100,high===low?50:100*(p.price-low)/(high-low)))+'%"></i></div>':'';
    const active=Object.values(alertRecords).filter(x=>x.symbol===symbol && x.resolved==null);
    $('drawerTitle').textContent=symbol;
    $('drawerBody').innerHTML='<section class="drawer-sect"><div class="drawer-grid"><div><small>Latest '+esc(q?.currency || '')+'</small><b>'+price(p?.price,q?.currency)+' '+formatMove(quoteChange(p))+'</b></div>'+
      '<div><small>Regular</small><b>'+price(q?.regular?.price,q?.currency)+' '+formatMove(quoteChange(q?.regular))+'</b></div></div>'+
      '<p>'+esc([time(p?.quoteTimestamp),p?.source,p?.session,item?.status || p?.freshnessStatus].filter(Boolean).join(' · '))+'</p>'+
      '<button class="tiny" id="toggleCore" aria-pressed="'+core+'"'+(symbols.includes(symbol)?'':' disabled')+'>'+(core?'★ Core Watch':'☆ Mark Core Watch')+'</button></section>'+
      '<section class="drawer-sect"><h3>Session breakdown</h3>'+sessionRows.map(([label,point])=>'<div class="list-line"><span>'+label+'</span><small>'+quoteFields(point,q?.currency)+'</small></div>').join('')+'</section>'+
      '<section class="drawer-sect" id="drawerExplain"><h3>Attention score '+(item?item.score.score+'/100 · '+item.score.completeness+'/8 inputs':'—')+'</h3>'+
      '<p class="micro">Information priority. Relative '+(item?.relative?decimal(item.relative.value)+' pp vs '+esc(item.benchmark)+' · '+esc(item.relative.basis.replaceAll('_',' ')):'N/A')+'</p>'+
      (parts?'<details id="drawerParts"'+(showExplanation?' open':'')+'><summary>Scoring details</summary>'+parts+'</details>':'')+
      '<p class="micro">5m '+percent(item?.moves[5])+' · 15m '+percent(item?.moves[15])+' · 60m '+percent(item?.moves[60])+
      (item?.moves[5]==null?' · Collecting Data':'')+'</p>'+
      (active.length?'<p class="warn">'+esc(active.map(x=>x.message).join(' · '))+'</p>':'')+
      (item?.reasons.length?'<p class="warn">Data attention '+item.dataScore+'/100 · '+esc(item.reasons.map(([label])=>label).join(' · '))+'</p>':'')+
      '</section><section class="drawer-sect"><h3>Price range</h3><p>Day '+range(q?.dayLow,q?.dayHigh)+'</p>'+bounds(q?.dayLow,q?.dayHigh)+
      '<p>52 weeks '+range(q?.weekLow,q?.weekHigh)+' · Verified distance high '+percent(item?.distance?.high)+' / low '+percent(item?.distance?.low)+'</p>'+
      bounds(q?.weekLow,q?.weekHigh)+'</section><section class="drawer-sect"><h3>History</h3><div class="module-controls">'+
      ['1D','5D','1M','3M','6M','1Y'].map(r=>'<button class="tiny" data-chart="'+r+'" aria-pressed="'+(r===chartRange)+'">'+r+'</button>').join('')+'</div><div id="drawerChart">'+
      (chartLoading?empty('Loading chart…'):chartError?empty(chartError):chartMarkup(drawerChart))+'</div></section>'+
      '<section class="drawer-sect"><h3>Events &amp; data</h3>'+(item?.events.map(x=>'<p>'+eventMarkup(x)+'</p>').join('') || '<p>Upcoming events N/A</p>')+
      '<p id="drawerDistribution">Last historical distribution '+price(d?.divShare,q?.currency)+' · Ex-date '+esc(time(d?.divExDate))+'</p>'+
      '<p>Annual dividend rate '+(number(q?.annualDividendRate)?price(q.annualDividendRate,q.currency):'N/A')+'</p>'+
      '<p>Reference '+price(p?.referencePrice,q?.currency)+' · '+esc([p?.referenceType,time(p?.referenceTimestamp),p?.referenceTimestampStatus].filter(Boolean).join(' · '))+'</p>'+
      '<p>'+esc([p?.sourceField,p?.quoteType,p?.timestampMeaning,p?.validationStatus,metadata.warning].filter(Boolean).join(' · '))+'</p>'+
      (q?.manualOvernight?'<p>Manually imported reference '+price(q.manualOvernight.price,q?.currency)+' · '+esc(time(q.manualOvernight.time))+'</p>':'')+
      '<button class="tiny" id="drawerDiagnostic">Quote diagnostics</button> <a href="https://finance.yahoo.com/quote/'+encodeURIComponent(symbol)+'/" target="_blank" rel="noopener noreferrer">Yahoo Finance ↗</a></section>';
    $('drawerParts')?.addEventListener('toggle',event=>{showExplanation=event.target.open});
  }

  async function fetchChart(range) {
    const symbol=drawerSymbol, token=++chartToken;
    chartRange=range;
    chartError='';
    chartLoading=true;
    renderDrawer();
    try {
      drawerChart=null;
      const chart=await bridge.chart(symbol,range);
      if (token===chartToken) drawerChart=chart;
    } catch(error) {
      if (token===chartToken) chartError=error.message;
    } finally {
      if (token===chartToken && $('drawer').open) {
        chartLoading=false;
        const target=$('drawerChart');
        target.innerHTML=chartError?empty(chartError):chartMarkup(drawerChart);
        if (range==='1D' && drawerSymbol) {
          const current=bridge.details(drawerSymbol);
          const historic=$('drawerDistribution');
          if (historic && current?.divShare!=null) historic.textContent='Last historical distribution '+price(current.divShare,quotes[drawerSymbol]?.currency)+' · Ex-date '+time(current.divExDate);
        }
      }
    }
  }

  function openDrawer(symbol, explain) {
    if (!terminalSymbols(symbols).includes(symbol)) return;
    drawerSymbol=symbol;
    chartRange='1D';
    drawerChart=null;
    chartError='';
    chartLoading=false;
    showExplanation=Boolean(explain);
    if (!$('drawer').open) $('drawer').showModal();
    const scroll=$('drawerBody');
    scroll.scrollTop=0;
    if (!settings.power) fetchChart('1D');
    else renderDrawer();
    if (explain) $('drawerExplain').scrollIntoView({block:'start'});
  }

  function setCore(symbol) {
    if (!symbols.includes(symbol)) return;
    save({core:settings.core.includes(symbol)?settings.core.filter(s=>s!==symbol):[...settings.core,symbol]},{derive:true});
  }

  function orderedMove(list,key,newKey) {
    if (!list.includes(key) || !list.includes(newKey) || key===newKey) return list;
    const out=list.filter(x=>x!==key);
    out.splice(list.indexOf(newKey),0,key);
    return out;
  }

  function moveSetting(type,key,target) {
    if (type==='column') save({columns:orderedMove(settings.columns,key,target)});
    if (type==='widget') save({layouts:{...settings.layouts,[settings.mode]:orderedMove(settings.layouts[settings.mode],key,target)}},{layout:true});
    if (type==='group') {
      const order=orderedMove(settings.groups.map(g=>g.id),key,target);
      save({groups:order.map(id=>settings.groups.find(g=>g.id===id))},{derive:true});
    }
    renderSettings();
  }

  const selectField=(name,label,entries)=>'<label>'+esc(label)+'<select data-setting="'+name+'">'+options(entries,settings[name])+'</select></label>';
  const checkField=(name,label)=>'<label class="checkline"><input type="checkbox" data-setting="'+name+'"'+(settings[name]?' checked':'')+'> '+esc(label)+'</label>';
  const arrows=(type,id)=>'<button data-shift="'+type+'" data-key="'+esc(id)+'" data-step="-1" aria-label="Move up">↑</button>'+
    '<button data-shift="'+type+'" data-key="'+esc(id)+'" data-step="1" aria-label="Move down">↓</button>';
  const orderFeature=(type,key)=>' data-order-type="'+type+'" data-key="'+esc(key)+'" draggable="true"';

  function renderSettings() {
    const columns=bridge.columns(), mode=settings.mode;
    const columnKeys=[...settings.columns,...columns.map(([key])=>key).filter(key=>!settings.columns.includes(key))];
    const widgetKeys=[...settings.layouts[mode],...Object.keys(WIDGETS).filter(k=>!settings.layouts[mode].includes(k))];
    const toolbox=$('settingsBody');
    const offset=toolbox.scrollTop;
    const appearance='<fieldset><legend>Appearance &amp; refresh</legend><div class="settings-grid">'+
      selectField('theme','Theme',Object.entries(THEMES))+selectField('language','Summary language',[['zh-Hant','繁體中文'],['en','English']])+
      selectField('font','Font size',[['small','Small'],['standard','Standard'],['large','Large']])+
      selectField('density','Table density',[['compact','Compact'],['comfortable','Comfortable']])+
      selectField('mode','Dashboard mode',Object.entries(MODES))+selectField('interval','Auto refresh',[[0,'Off'],[30,'30 seconds'],[60,'60 seconds'],[120,'120 seconds']])+
      checkField('power','Low Power Mode')+checkField('motion','Reduce motion')+'</div></fieldset>';
    const dashboard='<fieldset><legend>'+esc(MODES[mode])+' layout</legend>'+
      widgetKeys.map(key=>'<div class="settings-row"'+orderFeature('widget',key)+'><label class="checkline"><input type="checkbox" data-widget-toggle="'+key+'"'+
        (settings.layouts[mode].includes(key)?' checked':'')+(key==='watchlist'?' disabled':'')+'> '+esc(WIDGETS[key])+'</label>'+arrows('widget',key)+'</div>').join('')+
      '<button class="tiny" data-cmd="reset-layout">Reset dashboard</button></fieldset>';
    const columnPanel='<fieldset><legend>Column manager</legend><div class="module-controls">'+
      [['scan','Quick Scan'],['overnight','Extended Hours'],['full','Professional Full'],['default','Restore default columns']].map(([k,l])=>'<button class="tiny" data-preset="'+k+'">'+l+'</button>').join('')+'</div>'+
      columnKeys.map(key=>{
        const label=columns.find(([k])=>key===k)?.[1] || key;
        return '<div class="settings-row"'+orderFeature('column',key)+'><label class="checkline"><input type="checkbox" data-column-toggle="'+key+'"'+
          (settings.columns.includes(key)?' checked':'')+(key==='symbol'?' disabled':'')+'> '+esc(label)+'</label>'+
          (key!=='symbol' && settings.columns.includes(key)?'<button data-pin="'+key+'" aria-pressed="'+settings.pinned.includes(key)+'">'+(settings.pinned.includes(key)?'Unpin':'Pin')+'</button>':'')+
          arrows('column',key)+'</div>';
      }).join('')+'</fieldset>';
    const groups='<fieldset><legend>Watchlist groups &amp; Core Watch</legend><p class="block-note">A symbol can appear in several groups. Edit the group’s ticker list to move or tag symbols.</p>'+
      settings.groups.map(g=>'<div'+orderFeature('group',g.id)+'><details><summary>'+esc(g.name)+' · '+g.symbols.filter(s=>symbols.includes(s)).length+'</summary>'+
        '<div class="settings-row"><input aria-label="Group name" value="'+esc(g.name)+'" maxlength="50" data-group-name="'+g.id+'">'+arrows('group',g.id)+
        '<button class="tiny" data-remove-group="'+g.id+'">Delete group</button></div><textarea rows="2" maxlength="2100" aria-label="Group symbols" data-group-members="'+g.id+'">'+
        esc(g.symbols.filter(s=>symbols.includes(s)).join(' '))+'</textarea></details></div>').join('')+
      '<div class="settings-row"><input id="newGroup" aria-label="New group name" placeholder="New group name" maxlength="50"><button data-cmd="add-group">Add group</button></div>'+
      '<label for="coreSymbols">Core Watch symbols</label><textarea id="coreSymbols" maxlength="2100" rows="2">'+esc(activeCore().join(' '))+'</textarea></fieldset>';
    const scoring='<fieldset><legend>Alert thresholds &amp; priority weights</legend><div class="settings-grid">'+
      Object.entries(settings.thresholds).map(([key,value])=>'<label>'+LABELS[key]+'<input type="number" min="0" max="100" step=".1" data-threshold="'+key+'" value="'+value+'"></label>').join('')+
      COMPONENTS.map(([key,label,,rule])=>'<label title="'+esc(rule)+'">'+esc(label)+' weight<input type="number" min="0" max="100" step="1" data-weight="'+key+'" value="'+settings.weights[key]+'"></label>').join('')+
      '</div><p class="micro">Total weight limit: 100. Default VIX warning: strictly greater than 25.</p><div class="settings-row">'+
      checkField('sound','High-alert sound')+checkField('notifications','Browser notifications')+'</div></fieldset>';
    const events='<fieldset><legend>Sourced events &amp; verified ranges</legend>'+
      '<p class="block-note">Add issuer-sourced dates or same-currency, split-adjusted 52-week ranges using the JSON template. Provider ranges remain visible in the watchlist.</p>'+
      '<div class="settings-row"><button class="tiny" data-cmd="event-template">Download template</button><label class="tiny">Import evidence JSON <input type="file" id="eventImport" accept=".json,application/json"></label></div>'+
      '<p class="micro">'+settings.events.length+' locally supplied event(s) · '+Object.keys(settings.ranges).length+' verified range(s)</p></fieldset>';
    const storage='<fieldset><legend>Local storage</legend><div class="settings-grid">'+selectField('retention','Market history retention',[[1,'1 day'],[3,'3 days'],[7,'7 days'],[14,'14 days']])+
      '</div><div class="settings-row"><button class="tiny" data-cmd="export-memory">Export market history</button><button class="tiny" data-cmd="clear-memory">Clear market history</button></div>'+
      '<p class="micro">Up to 50,000 timestamped observations and 200 entries per snapshot history. Alert history retains up to 1,000 entries.</p>'+
      '<div class="settings-row"><button class="tiny" data-cmd="export-settings">Export settings</button><label class="tiny">Import settings <input type="file" id="settingImport" accept=".json,application/json"></label>'+
      '<button class="tiny" data-cmd="restore-settings">Restore defaults</button></div></fieldset>';
    toolbox.innerHTML=settingsSection==='columns'?columnPanel:appearance+dashboard+columnPanel+groups+scoring+events+storage;
    toolbox.scrollTop=offset;
  }

  function showSettings(section='all') {
    settingsSection=section;
    $('settingsTitle').textContent=section==='columns'?'Column manager':'Terminal settings';
    $('settingsStatus').textContent='';
    renderSettings();
    $('settingsBody').scrollTop=0;
    $('settingsDialog').showModal();
  }

  function parseSymbols(text) {
    return [...new Set(text.toUpperCase().split(/[\s,;]+/).filter(s=>SYMBOL.test(s) && symbols.includes(s)))];
  }

  async function chooseSettings(event) {
    const control=event.target;
    const {setting,threshold,weight,widgetToggle,columnToggle,groupName,groupMembers}=control.dataset;
    const status=$('settingsStatus');
    try {
      if (setting) {
        let value=control.type==='checkbox'?control.checked:control.value;
        if (['interval','retention'].includes(setting)) value=Number(value);
        if (setting==='notifications' && value) {
          value=Boolean(globalThis.Notification) && await Notification.requestPermission()==='granted';
          if (!value) status.textContent='Browser notifications were not granted.';
        }
        if (setting==='sound' && value && globalThis.AudioContext) {
          audio ??= new AudioContext();
          await audio.resume();
        }
        save({[setting]:value},{derive:['language','mode'].includes(setting),table:!['theme','font','motion'].includes(setting),layout:setting==='mode'});
        if (setting==='interval') { $('interval').value=String(settings.interval); bridge.schedule(); }
        if (setting==='power') renderWidgets();
        if (setting==='mode' || setting==='notifications') renderSettings();
      } else if (threshold || weight) {
        const key=threshold || weight, field=threshold?'thresholds':'weights', n=control.valueAsNumber;
        const values={...settings[field],[key]:n};
        if (!number(n) || n<0 || n>100 || weight && Object.values(values).reduce((sum,x)=>sum+x,0)>100) {
          control.value=settings[field][key];
          throw Error('Enter a valid value. Priority weights must total 100 or less.');
        }
        save({[field]:values},{derive:true});
        if (settings[field][key]!==n) control.value=settings[field][key];
      } else if (widgetToggle) {
        const keys=settings.layouts[settings.mode];
        save({layouts:{...settings.layouts,[settings.mode]:control.checked?[...keys,widgetToggle]:keys.filter(k=>k!==widgetToggle)}},{layout:true});
        renderWidgets(); renderSettings();
      } else if (columnToggle) {
        save({columns:control.checked?[...settings.columns,columnToggle]:settings.columns.filter(k=>k!==columnToggle)});
        renderSettings();
      } else if (groupName || groupMembers) {
        if (groupName && !control.value.trim()) throw Error('Group name is required.');
        save({groups:settings.groups.map(g=>g.id===(groupName||groupMembers)?
          {...g,...(groupName?{name:control.value}:{symbols:parseSymbols(control.value)})}:g)},{derive:true});
        syncControls();
        if (groupMembers) control.value=parseSymbols(control.value).join(' ');
      } else if (control.id==='coreSymbols') {
        save({core:parseSymbols(control.value)},{derive:true});
        control.value=activeCore().join(' ');
      } else if (['settingImport','eventImport'].includes(control.id)) {
        const [file]=control.files;
        if (!file) return;
        if (file.size>MAX_IMPORT_BYTES) throw Error('Maximum import size is 256 KB.');
        const content=await file.text();
        if (control.id==='settingImport') save(importSettings(content),{derive:true,layout:true});
        else {
          const found=JSON.parse(content);
          if (found?.version!==1 || !Array.isArray(found.events) || !found.ranges || typeof found.ranges!=='object' || Array.isArray(found.ranges)) throw Error('Use the version 1 evidence template.');
          const events=normalizeEvents(found.events);
          const ranges=normalizeSettings({ranges:found.ranges}).ranges;
          if (events.length!==found.events.length || Object.keys(ranges).length!==Object.keys(found.ranges).length) throw Error('Some events or ranges are invalid. Check symbols, dates, scope and HTTPS sources.');
          save({events,ranges},{derive:true});
        }
        syncControls(); bridge.schedule(); renderSettings();
        status.textContent='Import saved.';
      }
    } catch(error) { status.textContent=error.message; }
  }

  async function settingsClick(event) {
    const button=event.target.closest('button');
    if (!button) return;
    const {cmd,preset,pin,shift,key,step,removeGroup}=button.dataset;
    try {
      if (preset) {
        const columns=preset==='default'?normalizeSettings().columns:PRESETS[preset];
        save({columns,pinned:[]});
      } else if (pin) save({pinned:settings.pinned.includes(pin)?settings.pinned.filter(x=>x!==pin):[...settings.pinned,pin].slice(-2)});
      else if (shift) {
        const list=shift==='column'?settings.columns:shift==='widget'?settings.layouts[settings.mode]:settings.groups.map(g=>g.id);
        const index=list.indexOf(key), target=list[index+Number(step)];
        if (index>=0 && target) moveSetting(shift,key,target);
        return;
      } else if (removeGroup) {
        save({groups:settings.groups.filter(g=>g.id!==removeGroup)},{derive:true});
        syncControls();
      } else if (cmd==='add-group') {
        const name=$('newGroup').value.trim();
        if (!name || settings.groups.length>=30) throw Error('Enter a group name. The limit is 30 groups.');
        save({groups:[...settings.groups,{id:'group-'+Date.now(),name,symbols:[]}]},{derive:true});
        syncControls();
      } else if (cmd==='reset-layout') {
        save({layouts:{...settings.layouts,[settings.mode]:LAYOUTS[settings.mode]},collapsed:[],focus:false},{layout:true});
        renderWidgets();
      } else if (cmd==='restore-settings') {
        save({...normalizeSettings(),events:settings.events,ranges:settings.ranges},{derive:true,layout:true});
        syncControls(); bridge.schedule();
      } else if (cmd==='export-settings') return saveDownload(settings,'AUREUS_APEX_Settings.json');
      else if (cmd==='event-template') {
        return saveDownload({version:1,events:settings.events,ranges:settings.ranges},'AUREUS_APEX_Event_Evidence.json');
      } else if (cmd==='export-memory' || cmd==='clear-memory') {
        const db=await memory;
        if (!db) throw Error('Market history storage is unavailable.');
        if (cmd==='export-memory') return saveDownload(await exportMemory(db),'AUREUS_APEX_Market_History.json');
        if (!confirm('Clear local observations, alerts and export history?')) return;
        memoryEpoch++;
        await persistQueue;
        await clearMemory(db);
        samples={}; alertRecords={}; previousExport=null; previousState=null;
        updateModel(false);
        $('settingsStatus').textContent='Market history cleared.';
        return;
      }
      renderSettings();
    } catch(error) { $('settingsStatus').textContent=error.message; }
  }

  document.addEventListener('click',event=>{
    const control=event.target.closest('button, a[data-nav-widget]');
    if (!control) return;
    const {collapse,symbol,chart,heat,alertAction,alertId,navWidget}=control.dataset;
    if (collapse) {
      save({collapsed:settings.collapsed.includes(collapse)?settings.collapsed.filter(x=>x!==collapse):[...settings.collapsed,collapse]},{layout:true,table:false});
      renderWidgets();
      $(collapse).querySelector('[data-collapse]').focus({preventScroll:true});
    } else if (symbol) openDrawer(symbol,control.dataset.explain);
    else if (chart) {
      fetchChart(chart);
      $('drawerBody').querySelector('[data-chart="'+chart+'"]')?.focus({preventScroll:true});
    } else if (heat) { $('heatGroup').value=heat; renderHeatmap(); }
    else if (navWidget && !visible(navWidget)) {
      save({focus:false,layouts:{...settings.layouts,[settings.mode]:[...new Set([...settings.layouts[settings.mode],navWidget])]},
        collapsed:settings.collapsed.filter(key=>key!==navWidget)},{layout:true,table:false});
      renderWidgets();
    } else if (alertAction && alertRecords[alertId]) {
      const action={acknowledge:'acknowledged',snooze:'snoozed',dismiss:'dismissed'}[alertAction];
      alertRecords[alertId]={...alertRecords[alertId],action,snoozeUntil:action==='snoozed'?Date.now()+3600000:null};
      persistAlerts(); renderAlerts();
    }
    if (control.id==='toggleCore') { setCore(drawerSymbol); renderDrawer(); $('toggleCore').focus(); }
    if (control.id==='drawerDiagnostic') { $('drawer').close(); bridge.diagnostics([drawerSymbol]); }
  });
  $('closeDrawer').onclick=()=>$('drawer').close();
  $('drawer').addEventListener('close',()=>{chartToken++;});
  $('settingsOpen').onclick=()=>showSettings();
  $('railSettings').onclick=()=>showSettings();
  $('columnsOpen').onclick=()=>showSettings('columns');
  $('closeSettings').onclick=$('doneSettings').onclick=()=>$('settingsDialog').close();
  $('settingsBody').onchange=chooseSettings;
  $('settingsBody').onclick=settingsClick;
  $('settingsBody').ondragstart=event=>{
    const el=event.target.closest('[data-order-type]');
    if (!el) return;
    drag={type:el.dataset.orderType,key:el.dataset.key};
    event.dataTransfer.setData('text/plain',drag.key);
  };
  $('settingsBody').ondragover=event=>{
    if (event.target.closest('[data-order-type]')?.dataset.orderType===drag?.type) event.preventDefault();
  };
  $('settingsBody').ondrop=event=>{
    const el=event.target.closest('[data-order-type]');
    if (el && drag?.type===el.dataset.orderType) { event.preventDefault(); moveSetting(drag.type,drag.key,el.dataset.key); }
    drag=null;
  };
  $('settingsBody').ondragend=()=>{drag=null;};
  $('dashboardMode').onchange=()=>save({mode:$('dashboardMode').value},{derive:true,layout:true});
  $('focusMode').onclick=()=>{save({focus:!settings.focus},{layout:true,table:false});renderWidgets();};
  $('quickFilter').onchange=()=>save({quick:$('quickFilter').value});
  $('groupFilter').onchange=()=>save({group:$('groupFilter').value});
  $('search').oninput=()=>save({search:$('search').value});
  $('comparisonSession').onchange=()=>save({sessions:{...settings.sessions,[settings.mode]:$('comparisonSession').value}},{derive:true});
  for (const [id,render] of [['priorityFilter',renderPriority],['moverCount',renderMovers],['heatGroup',renderHeatmap],['heatMode',renderHeatmap],
    ['eventType',renderEvents],['eventHorizon',renderEvents],['alertView',renderAlerts],['alertSeverity',renderAlerts]]) $(id).onchange=render;
  $('alertSymbol').oninput=renderAlerts;
  $('clearResolved').onclick=()=>{alertRecords=Object.fromEntries(Object.entries(alertRecords).filter(([,x])=>x.resolved==null));persistAlerts();renderAlerts();};
  applyAppearance(); syncControls(); applyLayout(); updateClock();
  setInterval(()=>{if (!document.hidden) updateClock();},1000);
  return {updateMarket, extendExport, rememberExport, syncControls, settings:()=>settings, item:s=>items[s], readiness:()=>readiness,
    filter:s=>s.includes(settings.search.toUpperCase()) && (settings.group==='all' || items[s]?.tags.some(g=>g.id===settings.group))
      && (!model || matches(items[s] || {},settings.quick,model)),
    saveInterval:value=>save({interval:value},{table:false}), openDrawer, renderWidgets};
}
