import {BAR,benchmarks,compareWindow,CSV_HEADER,names,readTapeCSV,summarize,THRESHOLDS,windows} from '../lib/move-context.mjs';
import {percentLabel} from './dashboard-view.mjs';
import {freshness} from '../lib/market-intelligence.mjs';

const $=id=>document.getElementById(id);
const stamp=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const interval=t=>stamp.format(t)+'–'+stamp.format(t+BAR);
const amount=v=>(v/10000).toLocaleString('zh-TW',{maximumFractionDigits:1})+' 萬';
const sideLabel={buy:'偏主動買入',sell:'偏主動賣出',mixed:'買賣混合',unknown:'方向不明',none:'未見達門檻成交'};
const tone=n=>n>0?'up':n<0?'down':'muted';
const steepest=bars=>bars.reduce((best,b)=>!best||Math.abs(b.move)>=Math.abs(best.move)?b:best,null);
const periodOptions=(bars,peak)=>[...bars].reverse().map(b=>'<option value="'+b.start+'">'+interval(b.start)+' '+percentLabel(b.move)+
  (b===peak?' · 最大':'')+'</option>').join('');
const difference=({main,gap,peers},jobs)=>main?'相對 '+names[main.symbol]+' '+(gap>0?'+':'')+gap.toFixed(2)+' 個百分點':
  peers.some(p=>jobs.has(p.symbol))?'比對指數中…':'指數缺少相同時段的完整行情';

export function createMovePanel({quote,chart,indices,tape,esc,enabled}){
  const extra=new Map(), jobs=new Map();
  let pausedUntil=0;
  let symbol=null, selection=null, threshold=THRESHOLDS[0], current=null, request=null, frame=0;
  function series(s){
    const a=chart(s), cached=extra.get(s);
    return cached && Date.now()-cached.at<300000 && (!a?.sessions || cached.chart.end>a.end)?cached.chart:a;
  }
  function reset(s){
    // One active view. Carry the chosen window and its evidence from preview to detail.
    if(s===symbol)return;
    symbol=s;selection=null;current=null;request=null;
  }
  function preview(s){
    if(!$('movePreview'))return;
    reset(s);
    fillIndices(true);
    render();
  }
  function queue(){
    if(frame)return;
    frame=requestAnimationFrame(()=>{
      frame=0;
      for(const el of document.querySelectorAll('[data-move-label]')){
        const s=el.dataset.moveLabel,q=quote(s),bar=steepest(windows(q,series(s),Date.now()));
        const cmp=bar&&compareWindow(q,bar,series);
        const label=cmp?.main?interval(bar.start)+' '+cmp.label:'';
        if(el.textContent!==label)el.textContent=label;
        el.title=label?'正常盤 '+q.regular.tradingDate+' · 最大 5 分鐘漲跌 '+percentLabel(bar.move)+' · 美東時間 · 點代號查看大單':'';
      }
      render();
    });
  }
  function fillIndices(includeStock=false){
    const q=quote(symbol);
    if(!enabled() || !q?.regular || Date.now()<pausedUntil)return;
    const wanted=benchmarks(q);
    if(includeStock && wanted.length)wanted.unshift(symbol);
    const missing=wanted.filter(s=>series(s)?.sessions?.day!==q.regular.tradingDate && !jobs.has(s));
    if(!missing.length)return;
    const job=indices(missing).then(result=>{
      if(result.paused)pausedUntil=Date.now()+300000;
      for(const s of missing)if(result.charts?.[s]?.sessions){
        extra.delete(s);
        extra.set(s,{at:Date.now(),chart:result.charts[s]});
      }
      while(extra.size>105)extra.delete(extra.keys().next().value);
    }).catch(()=>{pausedUntil=Date.now()+60000;}).finally(()=>{
      for(const s of missing)jobs.delete(s);
      queue();
    });
    for(const s of missing)jobs.set(s,job);
  }
  function compact(el,q,bars,peak,bar,comparison,connected,result){
    // Keep controls mounted when the benchmark or tape arrives under the pointer.
    const select=el.querySelector('select');
    const options=periodOptions(bars,peak);
    if(select._options!==options){select.innerHTML=options;select._options=options;}
    select.value=String(bar.start);
    select.hidden=false;
    select.onchange=()=>{selection=+select.value;current=null;request=null;render();};
    const summary=el.querySelector('.move-summary');
    const metric=(name,v)=>'<span>'+esc(name)+' <b class="'+tone(v)+'">'+percentLabel(v)+'</b></span>';
    summary.innerHTML='<strong>'+comparison.label+'</strong>'+metric(symbol,bar.move)+
      comparison.peers.map(p=>metric(names[p.symbol],p.move)).join('')+
      '<small>'+difference(comparison,jobs)+'</small>';
    el.querySelector('.move-asof').textContent='Yahoo · '+q.regular.tradingDate+' 正常盤 ET · '+freshness(q,q.regular,Date.now());
    const read=el.querySelector('[data-preview-tape]');
    read.hidden=!connected;
    // Native disabled blurs the button, which would dismiss the hover dialog.
    read.setAttribute('aria-disabled',String(Boolean(request)));
    read.onclick=()=>{if(!request)load();};
    const info=el.querySelector('.move-tape-info');
    info.textContent=result?sideLabel[result.side]+(result.consecutive?' · 連續多分鐘':'')+
      ' · 主買 '+amount(result.totals.buy)+' / 主賣 '+amount(result.totals.sell)+' / 不明 '+amount(result.totals.unknown)+
      ' · ≥ '+amount(threshold)+' '+q.regular.currency+' · '+current.source:
      current?.reason || (request?'讀取中…':connected?'尚未查詢 · SIP 延遲 16 分鐘':
      q.profile.kind==='US_EQUITY'?'未設定 Alpaca · 可在完整分析匯入 CSV':'加股可在完整分析匯入 CSV');
  }
  function render(){
    const hover=!$('drawer').open;
    const el=hover?$('movePreview'):$('movePanel'),q=quote(symbol);
    if(!symbol || !el || (hover && ($('securityPopover').hidden || el.dataset.previewSymbol!==symbol)))return;
    const bars=windows(q,series(symbol),Date.now());
    if(!bars.length){
      if(hover){
        el.querySelector('select').hidden=true;
        el.querySelector('[data-preview-tape]').hidden=true;
        el.querySelector('.move-summary').textContent=jobs.has(symbol)?'讀取五分鐘行情…':
          !enabled()?'自動載入已暫停，可到完整分析查看。':'N/A · 暫無完整的正常盤五分鐘行情。';
        el.querySelector('.move-asof').textContent='';
        el.querySelector('.move-tape-info').textContent='待取得可比時段';
        return;
      }
      el._lastMarkup=null;
      el.innerHTML='<h3>波動分析</h3><p class="micro">N/A · 缺少同一正常盤的完整五分鐘行情。請檢查報價或載入日內圖。</p>';
      return;
    }
    const peak=steepest(bars), bar=bars.find(b=>b.start===selection)||peak;
    if(selection!==bar.start){selection=bar.start;current=null;request=null;}
    const comparison=compareWindow(q,bar,series),{peers,label}=comparison;
    const metric=(name,v)=>'<div><small>'+esc(name)+'</small><b class="'+tone(v)+'">'+percentLabel(v)+'</b></div>';
    const currency=q.regular.currency, us=q.profile.kind==='US_EQUITY' && currency==='USD';
    const result=current?.levels?.[threshold];
    const connected=us && series(symbol)?.tapeConfigured!==false;
    if(hover)return compact(el,q,bars,peak,bar,comparison,connected,result);
    const waiting=connected?'大單方向待查 · 需逐筆成交及當時買賣報價':
      us?'N/A · 本機尚未設定 Alpaca 行情，可匯入逐筆 CSV。':'N/A · 加股請匯入逐筆 CSV。';
    let report='<p class="micro">'+esc(current?.reason || (request?'讀取中…':waiting))+'</p>';
    if(result){
      const {side,count,consecutive,totals,largest}=result;
      const aligned=side==='buy'?bar.move>0:side==='sell'?bar.move<0:null;
      report='<p><strong class="'+(side==='buy'?'up':side==='sell'?'down':'')+'">'+sideLabel[side]+'</strong>'+
        (consecutive?' · 連續多分鐘出現':'')+(aligned===null?'':bar.move===0?' · 股價持平':aligned?' · 與股價同向':' · 與股價反向')+'</p>'+
        '<div class="move-metrics">'+['推估主買','推估主賣','方向不明'].map((n,i)=>'<div><small>'+n+'</small><b>'+
          amount(totals[['buy','sell','unknown'][i]])+'</b></div>').join('')+'</div>'+
        '<small>'+esc(current.source)+' · '+currency+' · '+count+' 筆達門檻</small>'+
        (count?'<details><summary>最大成交及前後 30 秒漲跌</summary>'+largest.map(p=>'<p class="micro">'+
          stamp.format(p.time)+':'+String(Math.floor(p.time/1000)%60).padStart(2,'0')+' ET · '+p.size.toLocaleString()+
          ' 股 × '+p.price+' · '+amount(p.amount)+' · '+({buy:'推估主買',sell:'推估主賣',unknown:'不明'})[p.side]+
          '<br>成交前 30 秒 '+percentLabel(p.before)+' · 成交後 30 秒 '+percentLabel(p.after)+'</p>').join('')+
          '<small>使用區間內目標時刻前 5 秒內的最近成交價。缺少樣本或跨出區間顯示 N/A。</small></details>':'');
    }
    const html='<div class="move-head"><h3>波動分析</h3><small>Yahoo · '+esc(q.regular.tradingDate)+' 正常盤 ET · '+esc(freshness(q,q.regular,Date.now()))+'</small></div>'+
      '<div class="move-head"><b>'+label+'</b><select id="moveWindow" aria-label="比較五分鐘時段">'+
      periodOptions(bars,peak)+'</select></div>'+
      '<div class="move-metrics">'+metric(symbol,bar.move)+peers.map(p=>metric(names[p.symbol],p.move)).join('')+'</div>'+
      '<p class="micro">'+difference(comparison,jobs)+'</p>'+
      '<div class="move-head"><b>大額成交</b><select id="moveMinimum" aria-label="單筆成交金額下限">'+
      THRESHOLDS.map(v=>'<option value="'+v+'"'+(threshold===v?' selected':'')+'>≥ '+amount(v)+' '+esc(currency)+'</option>').join('')+
      '</select></div><div aria-live="polite">'+report+'</div><div class="move-actions">'+
      (connected?'<button id="readTape" class="tiny"'+(request?' disabled':'')+'>查大單 · SIP 延遲 16 分鐘</button>':'')+
      '<button id="importTape" class="tiny">匯入逐筆 CSV</button><input hidden id="tapeFile" type="file" accept=".csv"></div>'+
      '<p class="micro">同時出現只能作為線索，無法確認機構身分或證明波動原因。</p>'+
      '<details><summary>判讀方法與資料格式</summary><p>預設選擇已取得的完整五分鐘區間中，開盤至收盤漲跌幅絕對值最大的一段。'+
      '小於 0.05% 視為持平，個股同向且比各指數多動至少 0.5 個百分點時標為波動較大。指數代表市場走勢，無法證實資金流向。</p>'+
      '<p>只比對成交前兩秒內的報價。成交在賣一推估為主買，買一推估為主賣。單一方向達大額成交總金額 60% 才判為偏買或偏賣。相鄰兩分鐘都出現該方向才標示連續。大額成交未必來自單一大單。</p>'+
      (us?'<p>查詢使用本機 Alpaca 行情設定，只傳送所選美股及時間。可查區間結束至少 16 分鐘的 SIP 歷史資料。</p>':'')+
      '<p>可匯入單一股票的市場逐筆資料，限 10 MB、十萬筆，僅分析所選區間，結果只代表檔案樣本。請勿選擇個人帳戶交易紀錄。</p>'+
      '<code>'+CSV_HEADER+'</code><p>使用唯一成交編號，成交和報價時間為含時區的 ISO 8601，精度至毫秒。bid、ask 為成交前買一、賣一。空白報價列為方向不明。</p></details>';
    if(el._lastMarkup===html && $('moveWindow')?.value===String(bar.start))return;
    const focused=el.contains(document.activeElement)?document.activeElement.id:null;
    const open=[...el.querySelectorAll('details[open]')].map(e=>e.querySelector('summary').textContent);
    el.innerHTML=html;
    $('moveWindow').value=String(bar.start);
    el._lastMarkup=html;
    for(const d of el.querySelectorAll('details'))d.open=open.includes(d.querySelector('summary').textContent);
    if(focused)$(focused)?.focus({preventScroll:true});
    $('moveWindow').onchange=e=>{selection=+e.target.value;current=null;request=null;render();};
    $('moveMinimum').onchange=e=>{threshold=+e.target.value;render();};
    if(connected)$('readTape').onclick=()=>load();
    $('importTape').onclick=()=>$('tapeFile').click();
    $('tapeFile').onchange=e=>{const file=e.target.files?.[0];if(file)load(file);};
  }
  async function load(file){
    const q=quote(symbol), start=selection, id=Symbol();
    request=id;current=null;render();
    let next;
    try{
      if(file){
        if(file.size>10*1024*1024)throw Error('檔案超過 10 MB');
        const prints=readTapeCSV(await file.text(),q.symbol,q.regular.currency,start);
        next={source:'本機 CSV 樣本',levels:Object.fromEntries(THRESHOLDS.map(n=>[n,summarize(prints,start,n)]))};
      }else{
        const {data,reason}=await tape(q.symbol,start);
        next=data?.symbol===q.symbol && data.start===start && data.currency===q.currency?
          {source:'Alpaca SIP · 延遲',levels:data.levels}:{reason:reason||'無法核對逐筆行情'};
      }
    }catch(e){next={reason:file?e.message:'無法讀取逐筆行情，請稍後重試'};}
    if(request!==id)return;
    current=next;request=null;render();
  }
  return {reset,preview,queue,render,fillIndices};
}
