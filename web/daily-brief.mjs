import {dailyBrief} from '../lib/daily-brief.mjs';
import {dateKey} from '../lib/market-time.mjs';
import {SIGNALS} from '../lib/anomaly-radar.mjs';
import {percentLabel} from './dashboard-view.mjs';
import {sourceLink} from './terminal-settings.mjs';
import {esc} from './terminal.mjs';

const $=id=>document.getElementById(id);
const tones={'Insufficient Data':'資料不足','Elevated Risk':'風險偏高',Positive:'偏強',Negative:'偏弱',Mixed:'走勢分歧'};
const clock=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const stamp=t=>Number.isFinite(Date.parse(t))?clock.format(Date.parse(t))+' ET':'N/A';
const move=v=>'<b class="'+(v>0?'up':v<0?'down':'')+'">'+percentLabel(v)+'</b>';
const symbol=s=>'<button type="button" class="symbol-button" data-brief-symbol="'+esc(s)+'">'+esc(s)+'</button>';
const empty=text=>'<p class="micro">'+esc(text)+'</p>';
function link(url,label){
  const href=sourceLink(url);
  return href?'<a target="_blank" rel="noreferrer noopener" href="'+esc(href)+'">'+esc(label)+' ↗</a>':esc(label);
}
function signalValue(row){
  return row.type==='volume'?'<b class="warn">'+row.value.toFixed(2)+'×</b>':move(row.value);
}

export function createBriefing({state,loadCalendar,openDrawer,hidePreview,queue}){
  const dialog=$('briefDialog');
  let calendar,expires=0,loading=false,previousBrief='',previousSummary='';
  async function updateCalendar(now){
    if(loading || calendar?.date===dateKey(now) && now<expires)return;
    loading=true;
    try{
      const next=await loadCalendar();
      if(next.date!==dateKey(now) || !Array.isArray(next.events))throw Error('Invalid calendar');
      calendar=next;
    }catch{
      calendar={date:dateKey(now),status:'unavailable',events:[]};
    }finally{
      loading=false;
      expires=now+(calendar.status==='ready'?3600000:900000);
      queue();
    }
  }
  function open(){
    hidePreview();
    dialog.showModal();
    $('briefBody').scrollTop=0;
    queue();
  }
  $('briefTop').onclick=$('briefOpen').onclick=open;
  $('briefClose').onclick=()=>dialog.close();
  dialog.onclick=e=>{
    const target=e.target.closest('[data-brief-symbol]');
    if(target){dialog.close();openDrawer(target.dataset.briefSymbol);}
  };
  function draw({signals,counts,observed,now}){
    const {model,radar,vix,fetchedAt,language,groupName,sourceStatus,eventStatus,power}=state();
    if(!model)return;
    if((dialog.open || observed && !power && !$('summary').hidden) && !document.hidden)void updateCalendar(now);
    const b=dailyBrief({model,observed,radar,signals,counts,vix,calendar,now});
    const {risk,live,leading,trailing}=b;
    const today=b.date;
    const riskLabel=risk?'VIX '+risk.value.toFixed(2)+' <b class="'+(risk.change>0?'warn':'')+'">'+percentLabel(risk.change)+'</b> · '+
      (risk.change>0?'波動預期升溫':risk.change<0?'波動預期回落':'波動預期持平')+(risk.status==='DELAYED'?'（延遲）':''):'VIX 方向 N/A';
    const groupRow=(g,tag)=>'<div><small>'+tag+'</small><strong>'+esc(groupName(g))+'</strong> '+move(g.average)+
      '<small>'+g.count+' / '+g.members+' 檔可比</small></div>';
    const windowLabel=esc([b.window.date,b.window.session,b.window.historical?'歷史':'目前'].join(' · '));
    const sector=leading?'領先 '+esc(groupName(leading))+' '+move(leading.average)+'　落後 '+esc(groupName(trailing))+' '+move(trailing.average):'可比板塊不足或均值相同';
    const signalSummary=b.signalCount===null?'樣本不足':b.signalCount+' 項異動';
    const eventCount=rows=>rows.filter(e=>e.date===today).length;
    const economicCount=b.calendarStatus==='ready'?eventCount(b.macro):'—';
    const overview=language==='en'?esc(observed?model.summary:'Waiting for a validated refresh.'):
      '<div class="brief-mini"><div><strong>'+esc(tones[b.tone])+'</strong>　'+riskLabel+'</div>'+
      '<div>'+sector+' <small>'+windowLabel+'</small></div>'+
      '<div class="micro">'+today+' ET　·　'+signalSummary+'　·　今日已收錄財報 '+eventCount(b.earnings)+'　·　經濟數據 '+economicCount+'</div></div>';
    if(previousSummary!==overview){$('summaryBody').innerHTML=overview;previousSummary=overview;}
    $('tone').textContent=b.tone;
    if(b.tone==='Insufficient Data')$('tone').className='tag';
    if(!dialog.open)return;
    $('briefDate').textContent=today+' ET　·　'+(observed?'行情更新 '+stamp(fetchedAt):'等候行情更新');
    const groupText=leading?'<div class="brief-pair">'+groupRow(leading,'領先')+groupRow(trailing,'落後')+'</div>':empty('N/A · 至少需要兩個可區分的板塊，每組至少兩檔可比。');
    const trading=live?[live.window.date,live.window.session,live.window.historical?'歷史':'目前'].join(' · '):'N/A';
    const liveBar=live?.valid?'<div class="brief-bar" aria-hidden="true"><i style="width:'+100*live.advancing/live.valid+'%"></i>'+
      '<i style="width:'+100*live.declining/live.valid+'%"></i></div><div class="brief-trend"><b class="up">上漲 '+live.advancing+
      '</b><span>持平 '+live.unchanged+'</span><b class="down">下跌 '+live.declining+'</b></div>':empty('N/A · 目前沒有可比較的自選股報價。');
    const coverage=live?live.valid+' / '+live.requested+' 檔可比':'尚無本次報價';
    const source=risk?[risk.source,risk.status,stamp(risk.time),'相對前收'].join(' · '):'無有效正常盤基準或報價已過期';
    const warning=live?.window.historical?'休市時僅顯示可比的歷史行情。':
      live?.requested && live.coverage<model.thresholds.coverage/100?'覆蓋未達 '+model.thresholds.coverage+'%，方向判讀受限。':'';
    const moves=b.highlights.slice(0,5).map(r=>'<div class="brief-line">'+symbol(r.symbol)+'<span>'+SIGNALS[r.type]+' · '+
      esc(r.detail)+'</span>'+signalValue(r)+'<small>'+esc(r.session)+' · '+stamp(r.time)+'</small></div>').join('');
    const eventDay=row=>row.date===today?'今日':row.date.slice(5);
    const earnings=b.earnings.map(row=>'<div class="brief-line"><time>'+eventDay(row)+(row.end?'–'+esc(row.end.slice(5)):'')+
      '</time>'+symbol(row.symbol)+'<span>'+esc(eventStatus(row.status))+'</span><small>'+link(row.sourceUrl,row.sourceName)+'</small></div>').join('');
    const economy=b.macro.map(row=>'<div class="brief-line"><time>'+eventDay(row)+' '+esc(row.time)+'</time><span>'+link(row.source,row.title)+'</span></div>').join('');
    const news=b.news.slice(0,5).map(row=>'<div class="brief-line"><time>'+eventDay(row)+'</time>'+symbol(row.symbol)+
      '<span>'+esc(row.title)+'</span><small>'+esc(eventStatus(row.status))+' · '+link(row.sourceUrl,row.sourceName)+'</small></div>').join('');
    const calNote={pending:'正在讀取日曆…',partial:'部分月份未取得',unavailable:'N/A · 日曆暫時無法取得',ready:'選列上午發布的重點數據'}[b.calendarStatus];
    const block=(title,info,body,wide=false)=>'<section'+(wide?' class="brief-wide"':'')+'><h3>'+title+'<small>'+info+'</small></h3>'+body+'</section>';
    const html='<div class="brief-lead"><div><small>市場方向 · '+esc(trading)+'</small><h3>'+esc(tones[b.tone])+'</h3>'+
      riskLabel+'<small>'+esc(source)+'</small></div><div><small>自選股廣度 · '+coverage+'</small>'+liveBar+(warning?empty(warning):'')+'</div></div>'+
      '<div class="brief-grid">'+block('板塊強弱',windowLabel,groupText+empty('按可比成員原幣漲跌幅等權平均，含符合時效要求的延遲報價。'))+
      block('自選股異動',signalSummary,moves||empty(b.signalCount===null?'N/A · 尚無足夠即時樣本。':'可比範圍內未觸發雷達條件。'))+
      block('財報日程','今日起至 '+b.end,'<div class="brief-scroll">'+(earnings||empty('此期間尚未收錄財報日期。'))+'</div>')+
      block('美國經濟日程','今起 7 日內 · ET','<div class="brief-scroll">'+(economy||(b.calendarStatus==='ready'?empty('此期間沒有已收錄的重點發布。'):''))+
        '</div><p class="micro">'+link('https://www.newyorkfed.org/research/calendars/nationalecon_cal','紐約聯儲')+' · '+esc(calNote)+'</p>')+
      block('近期公告與消息','近 7 日 · '+esc(sourceStatus),news||empty('尚無附來源的近期消息。'),true)+'</div>'+
      '<p class="micro">簡報按本機規則整理。異動依最新時間排列，每檔顯示一項，最多五檔。事件日程可能調整，請以來源公告為準。</p>';
    if(previousBrief!==html){
      previousBrief=html;
      const focused=document.activeElement?.dataset.briefSymbol;
      $('briefBody').innerHTML=html;
      if(focused)[...dialog.querySelectorAll('[data-brief-symbol]')].find(el=>el.dataset.briefSymbol===focused)?.focus({preventScroll:true});
    }
  }
  return draw;
}
