import {esc} from './terminal.mjs';
import {comparisonSymbol as security} from './terminal-settings.mjs';
import {scanAnomaly,SIGNALS} from '../lib/anomaly-radar.mjs';
import {BENCHMARK,compareStocks,PERIODS} from '../lib/stock-comparison.mjs';
import {percentLabel,radarReference,referenceLeaders} from './dashboard-view.mjs';

const $=id=>document.getElementById(id);
const palette=['#f6d575','#73dca5','#87c7fe','#ff9989','#dcb6ff','#c0c8c5'];
const color=i=>'var(--series-'+i+','+palette[i]+')';
const name=s=>s===BENCHMARK?'S&P 500':s;
const clock=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const tone=v=>v>0?'up':v<0?'down':'muted';
const metric=(v,suffix)=>Number.isFinite(v)?v.toFixed(2)+suffix:'N/A';
const categories={surge:'move',drop:'move',volume:'volume',high:'year',pullback:'year',reversal:'reversal'};
const missing={
  move:'尚未累積足夠的同時段觀察，請保持行情自動更新。',
  year:'尚無即時報價可配對完整的 52 週日線。',
  volume:'尚無足夠的同時段成交量。正常盤期間可按「補掃量能」。',
  reversal:'尚無可比的正常盤日內高低價。'
};
const memberButton=(s,checked)=>'<button class="study-pick" data-peer="'+esc(s)+'" aria-pressed="'+checked+
  '" aria-label="比較 '+esc(s)+'" title="加入或移出比較">'+(checked?'✓':'+')+'</button>';

export function createMarketTools(bridge){
  let filter='all', frame, previous='', members=[], generation=0, period='1Y', result=null;
  const modal=$('studyDialog'), input=$('studyInput'), status=$('studyStatus');
  const queue=()=>{if(!frame)frame=requestAnimationFrame(()=>{frame=null;renderRadar();});};

  function renderRadar(){
    const {observed,samples}=bridge.state(), now=Date.now();
    const counts={move:0,year:0,volume:0,regular:0,reversal:0};
    const signals=[], pending=[], references=[];
    const watch=bridge.symbols();
    if(observed)for(const s of watch){
      const q=bridge.quote(s);
      if(!['US_EQUITY','CA_EQUITY'].includes(q?.profile?.kind))continue;
      const flow=bridge.charts.chart(s)?.volumeWindow || bridge.details(s)?.chart?.volumeWindow;
      const analysis=bridge.assessment(s,now);
      const check=scanAnomaly(s,q,samples[s],analysis,flow,now);
      const ref=radarReference(s,q,analysis,now);
      if(ref)references.push(ref);
      signals.push(...check.signals);
      for(const key of Object.keys(counts))if(check.coverage[key])counts[key]++;
      if(check.coverage.regular && !check.coverage.volume)pending.push(s);
    }
    signals.sort((a,b)=>Date.parse(b.time)-Date.parse(a.time)||a.symbol.localeCompare(b.symbol));
    bridge.brief?.({signals,counts,observed,now});
    if($('anomalies').hidden)return;
    $('anomalyCount').textContent=signals.length+' 項即時訊號';
    const filters=$('signalFilters');
    if(!filters.childElementCount){
      filters.innerHTML=Object.entries({all:'全部',...SIGNALS}).map(([key,label])=>
        '<button data-signal-kind="'+key+'">'+label+' <b></b></button>').join('');
    }
    for(const button of filters.children){
      const key=button.dataset.signalKind;
      const category=categories[key];
      const value=key==='all'?signals.length:counts[category]?signals.filter(s=>s.type===key).length:'—';
      button.querySelector('b').textContent=value;
      button.setAttribute('aria-pressed',String(filter===key));
    }
    const rows=signals.filter(s=>filter==='all'||s.type===filter);
    const category=categories[filter];
    const empty=!observed?'等候行情更新。':category && !counts[category]?missing[category]:
      !counts.move && !counts.reversal && !counts.volume && !counts.year?'目前缺少可比的即時行情或短線樣本。':
      '目前可檢查的標的中沒有符合條件的訊號。';
    const leaders=rows.length?[]:referenceLeaders(references,filter);
    const title=({volume:'累計量 / 3 個月全日均量',pullback:'距 52 週高點最遠',high:'距 52 週高點最近',
      reversal:'日內高低價差 / 前收',surge:'正常盤漲幅',drop:'正常盤跌幅'})[filter]||'正常盤漲跌幅';
    const hint=observed && !counts.year && (category==='year'||filter==='all')?
      ' <button class="tiny" data-go-scan>前往日線掃描</button>':'';
    const reference=leaders.length?'<div class="reference-title"><b>'+title+
      '</b>正常盤參考 · 不計入即時訊號</div><div class="reference-grid">'+leaders.map(r=>{
        const label=category==='year'?(r.daily?'前 52 週日線':'供應商區間'):'';
        return '<article title="'+esc([r.source,r.date,'REGULAR',label].filter(Boolean).join(' · '))+'">'+
          '<button class="symbol-button" data-symbol="'+esc(r.symbol)+'">'+esc(r.symbol)+'</button>'+
          '<strong class="'+(filter==='volume'||filter==='reversal'?'warn':tone(r.value))+'">'+
          (filter==='volume'?metric(r.value,'×'):filter==='reversal'?metric(r.value,'%'):percentLabel(r.value))+'</strong>'+
          '<small>'+esc(r.status)+' · '+clock.format(Date.parse(r.time))+' ET</small>'+
          '<small>'+esc([r.date,label].filter(Boolean).join(' · '))+'</small></article>';
      }).join('')+'</div>':'';
    const html=rows.map(s=>{
      const vol=s.type==='volume';
      const time=(vol?clock.format(Date.parse(s.time)-300000)+'–':'')+clock.format(Date.parse(s.time))+' ET';
      return '<div class="signal-row"><div><button class="symbol-button" data-symbol="'+esc(s.symbol)+'">'+esc(s.symbol)+'</button> '+
        memberButton(s.symbol,members.includes(s.symbol))+'</div><b class="'+(vol?'warn':tone(s.value))+'">'+SIGNALS[s.type]+'</b>'+
        '<strong class="'+(vol?'warn':tone(s.value))+'">'+(vol?metric(s.value,'×'):percentLabel(s.value))+'</strong>'+
        '<span>'+esc(s.detail)+'</span><small>'+esc([s.session,s.source,s.status,time].join(' · '))+'</small></div>';
    }).join('') || '<p class="micro">'+empty+hint+'</p>'+reference;
    if(html!==previous){
      const list=$('signalList'), focused=list.contains(document.activeElement)?document.activeElement:null;
      const index=focused?[...list.querySelectorAll('button')].indexOf(focused):-1;
      list.innerHTML=html;
      previous=html;
      const button=list.querySelectorAll('button')[index];
      if(button && button.dataset.peer===focused.dataset.peer && button.dataset.symbol===focused.dataset.symbol)
        button.focus({preventScroll:true});
    }
    const remaining=bridge.charts.remaining(), button=$('scanVolume');
    const blocked=!bridge.enabled() || bridge.charts.paused();
    button.disabled=!remaining && (blocked || !pending.length);
    button.textContent=remaining?'停止補掃 · 餘 '+remaining:'補掃量能';
    button.onclick=()=>{bridge.charts.queueVolume(remaining?[]:pending);queue();};
    $('signalStatus').textContent='自選 '+watch.length+' 檔 · 延遲參考 '+references.filter(r=>r.status==='延遲').length+
      ' · 短線可比 '+counts.move+' · 即時正常盤 '+counts.regular+
      ' · 量能可比 '+counts.volume+' · 52 週可比 '+counts.year+(blocked && observed?' · 補掃暫停':'');
  }
  $('signalList').addEventListener('click',event=>{
    if(!event.target.closest('[data-go-scan]'))return;
    const panel=$('pullbackPanel');
    panel.open=true;
    panel.scrollIntoView({block:'center'});
    $('scanPullbacks').focus({preventScroll:true});
  });
  $('signalFilters').onclick=e=>{
    const key=e.target.closest('[data-signal-kind]')?.dataset.signalKind;
    if(key){filter=key;queue();}
  };

  function syncSelection(){
    generation++;
    result=null;
    $('studyResults').hidden=true;
    $('studyRun').disabled=false;
    for(const el of document.querySelectorAll('[data-peer]')){
      const active=members.includes(el.dataset.peer);
      el.setAttribute('aria-pressed',String(active));
      el.textContent=active?'✓':'+';
    }
    for(const el of document.querySelectorAll('[data-selection-count]'))el.textContent=members.length?'('+members.length+')':'';
    $('studyMembers').innerHTML=members.map((s,i)=>'<button class="tiny" style="--swatch:'+color(i)+'" data-remove-peer="'+esc(s)+'" aria-label="移除 '+esc(s)+'">'+
      esc(s)+' ×</button>').join('')+(members.length?'<button class="tiny" id="studyClear">清空</button>':'');
    status.textContent='選擇 2 至 5 檔美加股票或 ETF，可直接貼上多個代號。S&P 500 自動列為基準。';
    queue();
  }
  function addSymbols(list){
    const next=[...new Set([...members,...list])];
    if(next.some(s=>!security(s))){
      status.textContent='僅支援美加股票及 ETF 代號。S&P 500 已是基準，無需加入。';return false;
    }
    if(next.length>5){status.textContent='最多比較 5 檔，請先移除一檔。';return false;}
    members=next;syncSelection();return true;
  }
  function addInput(){
    const incoming=input.value.trim().toUpperCase().split(/[\s,，;]+/).filter(Boolean);
    if(!incoming.length)return true;
    if(!addSymbols(incoming))return false;
    input.value='';return true;
  }
  function openStudy(origin){
    bridge.hidePreview();
    if($('drawer').open)$('drawer').close();
    input.value='';
    $('studyOptions').innerHTML=bridge.symbols().filter(security)
      .map(s=>'<option value="'+esc(s)+'"></option>').join('');
    if(origin==='pins')members=[];
    const extra=origin==='pins'?bridge.state().pinned.filter(security):origin?[origin]:[];
    syncSelection();
    if(extra.length)addSymbols(extra);
    modal.showModal();
    input.focus();
  }
  document.addEventListener('click',e=>{
    const button=e.target.closest('[data-open-study],[data-peer],[data-remove-peer],#studyClear');
    if(!button)return;
    const {openStudy:origin,peer,removePeer}=button.dataset;
    if(origin!==undefined)return openStudy(origin);
    if(button.id==='studyClear'){members=[];syncSelection();return;}
    if(removePeer || members.includes(peer)){
      members=members.filter(s=>s!==(removePeer||peer));syncSelection();
    }else if(members.length===5){
      openStudy('');status.textContent='比較清單已滿，請先移除一檔。';
    }else addSymbols([peer]);
  });
  $('studyClose').onclick=()=>modal.close();
  modal.addEventListener('close',()=>{generation++;});
  $('studyForm').onsubmit=e=>{e.preventDefault();if(addInput())input.focus();};
  $('studyRun').onclick=async()=>{
    if(!addInput())return;
    if(members.length<2){status.textContent='至少需要兩個不同的代號。';return;}
    const token=++generation, active=()=>modal.open && token===generation;
    const histories=new Map(), list=[...members,BENCHMARK];
    $('studyResults').hidden=true;
    $('studyRun').disabled=true;
    for(const symbol of list){
      if(!active())return;
      status.textContent='讀取日線及基本面 · '+name(symbol)+' ('+(histories.size+1)+'/'+list.length+')';
      try{
        const chart=await bridge.history(symbol,'COMPARE',active);
        histories.set(symbol,chart);
      }catch(error){
        const paused=/429|paused|too many requests/i.test(error.message);
        if(paused){
          for(const s of list)if(!histories.has(s))histories.set(s,{reason:'行情服務暫停'});
          break;
        }
        histories.set(symbol,{reason:'歷史資料無法取得'});
      }
    }
    if(!active())return;
    $('studyRun').disabled=false;
    result={histories,now:Date.now()};
    renderStudy();
  };
  $('studyPeriods').onclick=e=>{
    const key=e.target.closest('[data-horizon]')?.dataset.horizon;
    if(key && result){period=key;renderStudy();$('studyPeriods').querySelector('[aria-pressed=true]').focus({preventScroll:true});}
  };

  function renderStudy(){
    const model=compareStocks(members,result.histories,period,result.now);
    const issues=model.assets.filter(a=>a.reason).map(a=>name(a.symbol)+' · '+a.reason);
    status.textContent=issues.length?'N/A　'+issues.join(' ／ '):'';
    $('studyResults').hidden=false;
    $('studyDates').textContent=model.start+' — '+model.end+'　·　起點 100';
    $('studyPeriods').innerHTML=PERIODS.map(key=>'<button class="tiny" data-horizon="'+key+'" aria-pressed="'+(period===key)+'">'+key+'</button>').join('');
    plotComparison(model);
    const columns=['代號','幣別',period+' 報酬','對 S&P 500','最大回撤','年化波動',...['YTD','1Y','3Y','5Y'].filter(key=>key!==period),'本益比 TTM','預估本益比','股價營收比','股價淨值比','營收成長','季度盈利增長','淨利率','ROE'];
    $('studyTable').innerHTML='<table><thead><tr>'+columns.map(label=>'<th scope="col">'+label+'</th>').join('')+'</tr></thead><tbody>'+
      model.assets.map((a,i)=>{
        const f=a.fundamentals, value=a.returns[period], relative=a.excess;
        return '<tr><td><i style="--swatch:'+color(i)+'"></i>'+esc(name(a.symbol))+'</td><td>'+esc(a.currency||'N/A')+'</td>'+
          '<td class="'+tone(value)+'">'+percentLabel(value)+'</td><td class="'+tone(relative)+'">'+metric(relative,' pp')+'</td>'+
          '<td class="down">'+percentLabel(a.drawdown)+'</td><td>'+metric(a.volatility,'%')+'</td>'+
          ['YTD','1Y','3Y','5Y'].filter(key=>key!==period).map(key=>'<td>'+percentLabel(a.returns[key])+'</td>').join('')+
          ['pe','forward','ps','pb'].map(k=>'<td>'+metric(f?.[k],'×')+'</td>').join('')+
          ['revenueGrowth','growth','margin','roe'].map(k=>'<td>'+percentLabel(f?.[k])+(k==='growth' && f?.quarter?'<small>'+esc(f.quarter)+'</small>':'')+'</td>').join('')+'</tr>';
      }).join('')+'</tbody></table>';
    $('studyNotes').textContent='Yahoo Finance · 採今日以前的共同交易日起訖。個股及 ETF 使用供應商調整收盤，可能包含配息。S&P 500 為價格指數。以原幣計，未換匯，僅美元標的列出與指數的報酬差（百分點）。回撤及波動按所選期間各自的日線計算，年化波動採至少 20 筆日報酬的樣本標準差 × √252。季度盈利增長採供應商季度數據。缺少歷史、基本面或不適用時顯示 N/A。';
  }
  return {queue,pick:s=>security(s)?memberButton(s,members.includes(s)):''};
}

function plotComparison(model){
  const plot=$('studyPlot'), readout=$('studyReadout');
  const {dates,assets}=model;
  if(dates.length<2 || !assets.some(a=>a.symbol!==BENCHMARK && a.points.length)){
    plot.textContent='這段期間沒有足夠日線，請切換較短期間或重新載入。';
    readout.textContent='';return;
  }
  const values=assets.flatMap(a=>a.points.map(p=>p[1]));
  const lo=Math.min(...values), hi=Math.max(...values), pad=Math.max(1,(hi-lo)*.08);
  const bottom=lo-pad, top=hi+pad;
  const small=plot.clientWidth<600, width=small?450:1030, height=small?245:262, left=53, right=width-14;
  const t0=Date.parse(dates[0]), span=Date.parse(dates.at(-1))-t0;
  const x=d=>left+(right-left)*(Date.parse(d)-t0)/span;
  const y=v=>14+(height-28)*(top-v)/(top-bottom);
  const grid=Array.from({length:5},(_,i)=>{
    const n=bottom+(top-bottom)*i/4;
    return '<path d="M'+left+' '+y(n)+'H'+right+'"/><text x="'+(left-7)+'" y="'+(y(n)+4)+'" text-anchor="end">'+n.toFixed(1)+'</text>';
  }).join('');
  const lines=assets.map((a,i)=>{
    if(!a.points.length)return '';
    const line=a.points.map(([d,v])=>x(d).toFixed(2)+','+y(v).toFixed(2)).join(' ');
    return '<polyline stroke="'+color(i)+'" points="'+line+'" '+(a.symbol===BENCHMARK?'stroke-dasharray="5 4"':'')+'/>'+
      '<circle fill="'+color(i)+'" cx="'+right+'" cy="'+y(a.points.at(-1)[1])+'" r="3.4"/>';
  }).join('');
  plot.innerHTML='<svg viewBox="0 0 '+width+' '+(height+22)+'" role="img" aria-label="調整收盤走勢，起點為 100">'+grid+
    '<path class="study-base" d="M'+left+' '+y(100)+'H'+right+'"/>'+lines+
    '<text x="'+left+'" y="'+(height+10)+'">'+dates[0]+'</text><text x="'+right+'" text-anchor="end" y="'+(height+10)+'">'+dates.at(-1)+'</text>'+
    '<path class="study-cursor" d="M0 9V'+height+'"/></svg>'+
    '<input type="range" min="0" max="'+(dates.length-1)+'" value="'+(dates.length-1)+'" aria-label="檢視交易日">';
  const cursor=plot.querySelector('.study-cursor'), slider=plot.querySelector('input');
  const points=assets.map(a=>new Map(a.points));
  function inspect(index){
    const day=dates[index];
    slider.value=index;
    slider.setAttribute('aria-valuetext',day);
    cursor.setAttribute('transform','translate('+x(day)+' 0)');
    readout.innerHTML='<b>'+day+'</b>'+assets.map((a,i)=>
      '<span><i style="--swatch:'+color(i)+'"></i>'+esc(name(a.symbol))+' <b>'+metric(points[i].get(day),'')+'</b></span>').join('');
  }
  slider.oninput=()=>inspect(slider.valueAsNumber);
  const svg=plot.querySelector('svg');
  function move(e){
    const rect=svg.getBoundingClientRect();
    const pixel=(e.clientX-rect.left)*width/rect.width;
    let a=0,b=dates.length-1;
    while(a<b){
      const m=Math.floor((a+b)/2);
      if(pixel<(x(dates[m])+x(dates[m+1]))/2)b=m;else a=m+1;
    }
    inspect(a);
  }
  svg.onpointermove=svg.onpointerdown=move;
  inspect(dates.length-1);
}
