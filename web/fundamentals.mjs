import {valuationScenario} from '../lib/fundamentals.mjs';

const fmt=(v,suffix='')=>Number.isFinite(v)?v.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})+suffix:'N/A';
const money=(n,code)=>{
  if(!Number.isFinite(n) || !code)return 'N/A';
  const [unit,label]=[[1e12,'T'],[1e9,'B'],[1e6,'M'],[1,'']].find(([unit])=>Math.abs(n)>=unit)||[1,''];
  return fmt(n/unit,label)+' '+code;
};
const reportTime=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});

export function createFundamentalPanel({esc,load}){
  let symbol, data, waiting, reason, token=0, assumption='';
  function reset(key){
    token++;
    symbol=key;data=null;waiting=false;reason='';assumption='';
  }
  const tiles=(title,values)=>'<h4>'+title+'</h4><dl>'+values.map(([label,value])=>
    '<div><dt>'+label+'</dt><dd>'+esc(value)+'</dd></div>').join('')+'</dl>';
  function markup(){
    const f=data;
    const head='<div class="fund-head"><h3>基本面與估值</h3><button id="loadFunds" class="tiny" '+(waiting?'disabled':'')+'>'+
      (waiting?'讀取中…':f?'重新讀取':reason?'重試':'載入分析')+'</button></div>';
    if(!f)return head+'<p class="micro" role="status">'+esc(reason?'N/A · '+reason:waiting?'正在讀取 '+symbol+'…':'查看本益比、營收成長、獲利能力及估值試算。')+'</p>';
    const at=Date.parse(f.fetchedAt);
    const hint=f.scenarioReason||(!valuationScenario(f,1)?'缺少可比每股盈餘':'');
    const source='<a target="_blank" rel="noopener noreferrer" href="https://finance.yahoo.com/quote/'+encodeURIComponent(symbol)+'/key-statistics/">Yahoo Finance ↗</a>';
    const gap=f.multipleChange;
    const note=Number.isFinite(gap)?'<p class="multiple-gap">預估本益比'+(Math.abs(gap)<.005?'與近 12 月相同':
      '較近 12 月'+(gap<0?'低 ':'高 ')+fmt(Math.abs(gap),'%'))+'。差距取決於預估盈餘。</p>':'';
    return head+'<p class="micro">'+source+' · 最近季度 '+esc(f.quarter||'N/A')+' · 讀取 '+(Number.isFinite(at)?reportTime.format(at)+' ET':'N/A')+'</p>'+
      tiles('估值倍數 · '+esc(f.currency||'N/A'),[['本益比 TTM',fmt(f.pe,'×')],['預估本益比',fmt(f.forward,'×')],['股價營收比',fmt(f.ps,'×')],
        ['股價淨值比',fmt(f.pb,'×')],['EV / EBITDA',fmt(f.evEbitda,'×')],['盈餘殖利率',fmt(f.earningsYield,'%')]])+note+
      tiles('營運與成長',[['營收成長',fmt(f.revenueGrowth,'%')],['季度盈利增長',fmt(f.growth,'%')],['股東權益報酬率',fmt(f.roe,'%')],
        ['營業利潤率',fmt(f.operating,'%')],['淨利率',fmt(f.margin,'%')],['每股盈餘 TTM',fmt(f.eps,f.reporting?' '+f.reporting:'')]])+
      '<div class="fund-amounts">'+[['市值',f.marketCap,f.currency],['現金',f.cash,f.reporting],
        ['總借款',f.debt,f.reporting],['自由現金流',f.fcf,f.reporting]].map(([label,n,c])=>'<div>'+label+' <b>'+esc(money(n,c))+'</b></div>').join('')+'</div>'+
      '<div class="scenario"><h4>估值試算</h4>'+(hint?'<p class="micro">N/A · '+esc(hint)+'</p>':
        '<label>假設本益比 <input id="assumedPE" type="number" inputmode="decimal" min="0.01" step="any" value="'+esc(assumption)+'" placeholder="輸入倍數"> ×</label>'+
        '<output for="assumedPE" id="scenarioPrice">'+esc(scenario())+'</output><small>近 12 月每股盈餘 × 假設倍數。僅供情境試算。</small>')+'</div>'+
      '<p class="micro">成長率及財務欄位依供應商口徑，期間可能不同。盈餘殖利率為本益比的倒數，非股息率。缺值、不適用或非正估值倍數顯示 N/A。資料快取 30 分鐘。</p>';
  }
  function scenario(){
    const price=valuationScenario(data,Number(assumption));
    return price===null?'請輸入正值':fmt(price,' '+data.currency);
  }
  function render(){
    const panel=document.getElementById('fundPanel');
    if(!panel)return;
    panel.innerHTML=markup();
    const input=panel.querySelector('#assumedPE');
    if(input)input.oninput=()=>{
      assumption=input.value;
      panel.querySelector('#scenarioPrice').textContent=scenario();
    };
    panel.querySelector('#loadFunds').onclick=async()=>{
      const id=++token;
      waiting=true;reason='';render();
      try{
        const result=await load(symbol);
        if(token!==id)return;
        data=result.data?.symbol===symbol?result.data:null;
        if(!data)reason=result.reason||'未取得相符的基本面';
        else if(!assumption && data.pe>0)assumption=data.pe.toFixed(2);
      }catch{
        if(token!==id)return;
        data=null;reason='無法取得基本面，請稍後再試';
      }
      if(token===id){waiting=false;render();}
    };
  }
  return {reset,render};
}
