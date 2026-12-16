import {analyzePullback, isNearPeriodLow, NEAR_PERIOD_LOW, PULLBACK_DROP, PULLBACK_SESSIONS, supportsPullbacks} from '../lib/watchlist-pullbacks.mjs';
import {dateKey} from '../lib/market-time.mjs';
import {profileFor} from '../lib/security-profiles.mjs';
import {MOAT_REVIEW, normalizePullbackReview, sourceLink} from './terminal-settings.mjs';
import {esc} from './terminal.mjs';

const $ = id => document.getElementById(id);
const priceFormatter = new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:4});
const amount = (price,currency) => priceFormatter.format(price)+' '+currency;
const percent = value => Number.isFinite(value) ? (value>0?'+':'')+value.toFixed(2)+'%' : 'N/A';
const tone = value => value>0?'up':value<0?'down':'muted';
const pause = () => new Promise(resolve=>setTimeout(resolve,350));
const records = ['drop52','yearLow','yearHigh'];
const RETRY_MS = 15*60_000;

function match(result, filter) {
  switch (filter) {
    case 'all': return true;
    case 'rebound': return result.rebounds;
    case 'drop': return Boolean(result.anchor);
    case 'drop52': return isNearPeriodLow(result.pullback52);
    case 'yearLow': return result.yearLow.hit===true;
    case 'yearHigh': return result.yearHigh.hit===true;
    case 'records': return records.some(signal=>match(result,signal));
    case 'low180': return isNearPeriodLow(result.low180);
    case 'low52': return isNearPeriodLow(result.low52);
    default: return Boolean(result.anchor) || isNearPeriodLow(result.low180) || isNearPeriodLow(result.low52);
  }
}

function recordMarkup(label,record,side,currency) {
  if (!record.hit) return '';
  return '<div><dt>'+label+'</dt><dd><strong class="'+(side==='high'?'up':'down')+'">'+
    esc(amount(record.observed,currency))+'</strong><small>'+esc(record.basis+' · 先前'+(side==='high'?'高':'低')+
    '點 '+amount(record.price,currency))+'</small></dd></div>';
}

function lowMarkup(label, low, currency) {
  const near = isNearPeriodLow(low);
  return '<div><dt>'+label+'</dt><dd><strong class="'+(near?'warn':'')+'">'+percent(low.value)+'</strong><small>'+
    esc(low.value===null ? low.reason : '低點 '+amount(low.price,currency))+'</small></dd></div>';
}

function materialMarkup(event) {
  const url = sourceLink(event.sourceUrl);
  const title = esc(event.date+' '+event.title);
  return '<small class="warn">'+(url?'<a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+title+'</a>':title)+
    ' · 待覆核</small>';
}

function reviewMarkup(symbol, review, result, event) {
  if (!review) {
    const profile = profileFor(symbol);
    return '<p>護城河 · 待覆核<br>估值 · 待評估</p>'+
      (profile.hasProfile && profile.leadership!=='ASSET'?'<small>原有護城河 · '+esc(profile.moat)+'</small>':'')+
      (event?materialMarkup(event):'');
  }
  const {regular,anchor} = result;
  const newerEvent = event && event.date>review.date;
  const newerDrop = anchor && anchor.troughDate>review.date;
  const needsReview = newerEvent || newerDrop;
  const range = review.range;
  let valuation = '待評估';
  if (range) {
    if (needsReview) valuation = '待重估';
    else if (!regular) valuation = '正常盤價格待核對';
    else if (regular.currency!==range.currency) valuation = '幣別待核對';
    else if (regular.price<range.low) valuation = '低於覆核區間';
    else if (regular.price>range.high) valuation = '高於覆核區間';
    else valuation = '覆核區間內';
    valuation += ' · '+priceFormatter.format(range.low)+'–'+amount(range.high,range.currency);
  }
  const reason = newerEvent ? materialMarkup(event) :
    newerDrop ? '<small class="warn">急跌發生於上次覆核後</small>' : '';
  return '<p>護城河 · '+esc(MOAT_REVIEW[review.moat])+(needsReview?'（前次覆核）':'')+
    '<br>估值 · '+esc(valuation)+'</p>'+reason+'<small>'+esc(review.note)+'</small><small>'+
    esc(review.date)+' · <a href="'+esc(review.source)+'" target="_blank" rel="noopener noreferrer">覆核來源</a></small>';
}

function rowMarkup(symbol,result,core,review,event) {
  const {regular,anchor} = result;
  const currency = regular?.currency;
  const status = result.rebounds?'急跌後反彈':anchor?'近期急跌':'';
  const at = regular ? regular.date+(regular.status==='HISTORICAL'?' · 最近正常盤':' · 正常盤 '+regular.status) :
    '正常盤行情待核對';
  const dayLabel = regular?.status==='HISTORICAL'?'最近正常盤漲跌':'今日漲跌';
  const gap = anchor ? esc(anchor.date+' · 跌前收盤 '+amount(anchor.price,currency)) : esc(result.reason || '近期未達急跌門檻');
  const recovery = anchor ? (anchor.recovered/10).toFixed(1)+' 成' : 'N/A';
  const pullback = isNearPeriodLow(result.pullback52)
    ? '<div><dt>急跌時距 52 週低點</dt><dd><strong class="warn">'+percent(result.pullback52.value)+'</strong><small>'+
      esc(result.pullback52.date+' · '+amount(result.pullback52.observed,currency)+'／低點 '+amount(result.pullback52.price,currency))+
      '</small></dd></div>' : '';
  return '<article class="pullback-row"><div class="pullback-symbol"><button type="button" class="symbol-button" data-symbol="'+esc(symbol)+'">'+
    esc(symbol)+(core?' ★':'')+'</button>'+(status?'<span class="tag '+(result.rebounds?'up':'warn')+'">'+status+'</span>':'')+
    (pullback?'<span class="tag warn">急跌至 52 週低點</span>':'')+
    (result.yearLow.hit?'<span class="tag down">今年創新低</span>':'')+
    (result.yearHigh.hit?'<span class="tag up">今年創新高</span>':'')+
    (anchor?'<small>跌至 '+esc(amount(anchor.trough,currency))+' · '+percent(anchor.drop)+'</small>':'')+'</div>'+
    '<dl class="pullback-metrics"><div><dt>'+dayLabel+'</dt><dd><strong class="'+tone(result.today)+'">'+percent(result.today)+'</strong>'+
    '<small>'+esc(at)+'</small></dd></div><div><dt>距跌前收盤</dt><dd><strong class="'+tone(anchor?.gap)+'">'+percent(anchor?.gap)+'</strong><small>'+
    gap+'</small></dd></div><div><dt>收復跌幅</dt><dd><strong>'+recovery+'</strong>'+
    (anchor?'<small>低點至今 · '+anchor.recovered.toFixed(1)+'%</small>':'')+'</dd></div>'+
    lowMarkup('距 180 日低點',result.low180,currency)+lowMarkup('距 52 週低點',result.low52,currency)+pullback+
    recordMarkup('今年新低',result.yearLow,'low',currency)+recordMarkup('今年新高',result.yearHigh,'high',currency)+'</dl>'+
    '<div class="pullback-review">'+reviewMarkup(symbol,review,result,event)+
    '<button type="button" class="tiny" data-review="'+esc(symbol)+'">編輯 '+esc(symbol)+' 覆核</button></div></article>';
}

export function createPullbackPanel(bridge) {
  const panel = $('pullbackPanel'), button = $('scanPullbacks'), rows = $('pullbackRows');
  const filter = $('pullbackFilter'), dialog = $('pullbackReview'), form = $('pullbackReviewForm');
  const auto = $('autoPullbacks'), signals = $('pullbackSignals');
  const scans = new Map(), assessments = new Map();
  let running = false, automaticRun = false, stopped = false, notice = '', selected = null, markup = '';
  let historyEpoch=0, quoted=false, provider=null, pauseUntil=0;
  const cacheReady=bridge.readHistory().then(entries=>{
    if (!historyEpoch && Array.isArray(entries)) for (const [symbol,entry] of entries.slice(-120)) scans.set(symbol,entry);
    render();
  }).catch(()=>{});
  const scopedSymbols = () => bridge.symbols().filter(symbol=>supportsPullbacks(bridge.quote(symbol)));
  $('pullbackCriteria').textContent='美加股票與 ETF。最近 '+PULLBACK_SESSIONS+' 個交易日，單日或相鄰兩日累計下跌至少 '+
    PULLBACK_DROP+'% 納入急跌，急跌當時距之前 52 週低點 '+NEAR_PERIOD_LOW+'% 內或跌破即列入。'+
    '年度新高低用正常盤已觀察價格或日內高低價，與今年較早交易日的日線相比。';

  function assessment(symbol,now) {
    const quote = bridge.quote(symbol), scan = scans.get(symbol), cached = assessments.get(symbol);
    const minute = Math.floor(now/60_000);
    if (cached && cached.quote===quote && cached.scan===scan && cached.minute===minute) return cached.result;
    const result = analyzePullback(quote,scan?.chart,now);
    if (scan?.reason && result.reason==='等待日線歷史') {
      result.reason=scan.reason;
      for (const key of ['high52','low180','low52','pullback52','yearLow','yearHigh']) result[key].reason=scan.reason;
    }
    assessments.set(symbol,{quote,scan,minute,result});
    if (assessments.size>120) assessments.delete(assessments.keys().next().value);
    return result;
  }

  function render() {
    auto.checked=bridge.autoEnabled();
    const symbols = scopedSymbols(), now = Date.now();
    const items = symbols.map(symbol=>({symbol,result:assessment(symbol,now),core:bridge.core(symbol)}));
    const comparable = items.filter(item=>item.result.comparable).length;
    const attempted = symbols.filter(symbol=>scans.has(symbol)).length;
    const hits = items.filter(item=>match(item.result,'records')).length;
    bridge.onRadar?.();
    $('pullbackSummary').textContent = attempted ? '· '+hits+' 檔符合' : '';
    if (!panel.open) return;
    for (const chip of signals.querySelectorAll('[data-signal]')) {
      chip.querySelector('strong').textContent = attempted ? items.filter(item=>match(item.result,chip.dataset.signal)).length : '—';
      chip.setAttribute('aria-pressed',String(filter.value===chip.dataset.signal));
    }
    const annual = items.filter(({result})=>result.yearLow.hit!==null && result.yearHigh.hit!==null).length;
    const status = symbols.length ? '目前 '+symbols.length+' 檔 · 已嘗試 '+attempted+' 檔 · 日線可比 '+comparable+' 檔' :
      '目前搜尋與板塊範圍內沒有已識別的美加股票或 ETF。';
    const autoState = !bridge.autoEnabled()?'自動掃描已關閉':bridge.lowPower()?'省電模式，僅手動掃描':'';
    const message = [status,symbols.length?'年度高低皆可比 '+annual+' 檔':'',autoState,notice].filter(Boolean).join(' · ');
    if ($('pullbackStatus').textContent!==message) $('pullbackStatus').textContent=message;
    const list = items.filter(item=>match(item.result,filter.value));
    list.sort((a,b)=>{
      const core=Number(b.core)-Number(a.core);
      if (core) return core;
      if (filter.value==='yearLow') return a.result.yearLow.value-b.result.yearLow.value;
      if (filter.value==='yearHigh') return b.result.yearHigh.value-a.result.yearHigh.value;
      if (filter.value==='drop52') return a.result.pullback52.value-b.result.pullback52.value;
      return (a.result.anchor?.gap ?? Infinity)-(b.result.anchor?.gap ?? Infinity) ||
        Math.min(a.result.low180.value ?? Infinity,a.result.low52.value ?? Infinity)-
        Math.min(b.result.low180.value ?? Infinity,b.result.low52.value ?? Infinity);
    });
    const next = list.length ? list.map(({symbol,result,core})=>rowMarkup(symbol,result,core,bridge.review(symbol),bridge.materialUpdate(symbol))).join('') :
      '<p class="empty">'+(attempted?'目前沒有符合此篩選的已驗證結果。':'掃描後會在這裡顯示結果。')+'</p>';
    if (next===markup) return;
    const focus = rows.contains(document.activeElement) ? document.activeElement : null;
    const key = focus?.dataset.review?'review':'symbol', focused = focus?.dataset[key];
    rows.innerHTML=markup=next;
    if (focused) [...rows.querySelectorAll('button')].find(button=>button.dataset[key]===focused)?.focus({preventScroll:true});
  }

  async function scan(symbols,{automatic=false}={}) {
    await cacheReady;
    if (running) return;
    if (!symbols.length) return render();
    const epoch=historyEpoch, day=dateKey(Date.now());
    symbols.sort((a,b)=>Number(bridge.core(b))-Number(bridge.core(a)));
    running=true;
    automaticRun=automatic;
    stopped=false;
    notice=automatic?'自動掃描中':'掃描中';
    button.textContent=automatic?'停止自動掃描':'停止掃描';
    render();
    let failures=0;
    const available=()=>!stopped && epoch===historyEpoch && (!automatic ||
      (bridge.autoEnabled() && !bridge.lowPower() && !document.hidden));
    for (const symbol of symbols) {
      if (!available()) break;
      try {
        const chart=await bridge.chart(symbol,'1Y',available);
        if (!available()) break;
        const valid=Array.isArray(chart?.daily) && chart.daily.length>0;
        scans.delete(symbol);
        scans.set(symbol,{day,chart:valid?{daily:chart.daily,splits:chart.splits,currency:chart.currency}:null,
          reason:valid?null:'可用日線資料不足'});
      } catch (error) {
        if (!available()) break;
        failures++;
        const chart=scans.get(symbol)?.chart ?? null;
        scans.set(symbol,{day,chart,retryAt:Date.now()+RETRY_MS,reason:'歷史行情暫時無法取得'});
        if (/paused|429|too many requests|連線|Failed to fetch|Charts require/i.test(error.message)) {
          pauseUntil=Date.now()+RETRY_MS;
          notice='行情服務暫停或離線，已保留可用結果';
          break;
        }
      }
      if (scans.size>120) scans.delete(scans.keys().next().value);
      render();
      if (!stopped && symbol!==symbols.at(-1)) await pause();
    }
    if (!available()) notice=stopped?'掃描已停止':'自動掃描暫停';
    else if (notice.endsWith('掃描中')) notice=failures?'掃描結束 · '+failures+' 檔歷史請求失敗':'掃描結束';
    running=false;
    automaticRun=false;
    button.disabled=false;
    button.textContent='掃描目前搜尋／板塊';
    render();
    if (epoch===historyEpoch) await bridge.saveHistory([...scans].slice(-120)).catch(()=>{});
  }

  async function autoScan() {
    await cacheReady;
    if (!quoted || running || !bridge.autoEnabled() || bridge.lowPower() || document.hidden) return;
    const now=Date.now(), day=dateKey(now);
    if (now<pauseUntil || provider?.paused || provider?.chartPaused) {
      notice='歷史行情服務暫停，會在恢復後自動補掃';
      render();
      return;
    }
    const needed=bridge.watchlist().filter(symbol=>{
      if (!supportsPullbacks(bridge.quote(symbol))) return false;
      const entry=scans.get(symbol);
      return entry?.day!==day || (entry.retryAt && entry.retryAt<=now);
    });
    if (needed.length) await scan(needed,{automatic:true});
  }

  function edit(symbol) {
    const review = bridge.review(symbol), range = review?.range;
    const fields = form.elements, today = dateKey(Date.now());
    selected=symbol;
    $('pullbackReviewTitle').textContent=symbol+' · 護城河與估值覆核';
    fields.date.value=review?.date || today;
    fields.date.max=today;
    fields.moat.value=review?.moat || 'pending';
    fields.low.value=range?.low ?? '';
    fields.high.value=range?.high ?? '';
    fields.currency.value=range?.currency || bridge.quote(symbol)?.regular?.currency || '';
    fields.source.value=review?.source || '';
    fields.note.value=review?.note || '';
    $('pullbackReviewStatus').textContent='';
    dialog.showModal();
  }

  form.onsubmit = event => {
    event.preventDefault();
    if (!selected) return;
    const fields = form.elements;
    const range = fields.low.value || fields.high.value
      ? {low:fields.low.valueAsNumber,high:fields.high.valueAsNumber,currency:fields.currency.value.toUpperCase()} : null;
    const review = normalizePullbackReview({date:fields.date.value,moat:fields.moat.value,
      note:fields.note.value,source:fields.source.value,range});
    if (!review) {
      $('pullbackReviewStatus').textContent='請填寫覆核依據和 HTTPS 來源。估值區間需有有效的上下限及幣別。';
      return;
    }
    if (bridge.saveReview(selected,review)) dialog.close();
    else $('pullbackReviewStatus').textContent='瀏覽器儲存失敗，覆核暫留在此分頁。';
  };
  $('closePullbackReview').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>{
    [...rows.querySelectorAll('[data-review]')].find(button=>button.dataset.review===selected)?.focus({preventScroll:true});
    selected=null;
  });
  panel.addEventListener('toggle',render);
  button.onclick=()=>{
    if (!running) return scan(scopedSymbols());
    stopped=true;
    button.disabled=true;
    notice='正在停止掃描';
    if (automaticRun) bridge.saveAuto(false);
    render();
  };
  auto.onchange=()=>{
    bridge.saveAuto(auto.checked);
    if (auto.checked) autoScan();
  };
  signals.onclick=event=>{
    const chip=event.target.closest('[data-signal]');
    if (!chip) return;
    filter.value=filter.value===chip.dataset.signal?'records':chip.dataset.signal;
    render();
  };
  filter.onchange=render;
  rows.onclick=event=>{
    const control=event.target.closest('[data-review]');
    if (control) edit(control.dataset.review);
  };
  return {render,assessment,onQuotes:status=>{quoted=true;provider=status;autoScan();},clearHistory:()=>{
    historyEpoch++;
    stopped=true;
    scans.clear();
    assessments.clear();
    render();
  }};
}
