// Unofficial Yahoo pricing stream; disabled by default in v2.0.  A generic
// extended-hours flag is not proof of BOATS, so only an explicit venue is accepted.
const STREAM_URL='wss://streamer.finance.yahoo.com/?version=2';
export function decodePricing(bytes){
 const b=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);
 if(!b.length||b.length>65536)throw Error('Invalid frame length');
 const view=new DataView(b.buffer,b.byteOffset,b.byteLength),out={};let i=0;
 function vint(){let n=0n;for(let j=0;j<10;j++){if(i>=b.length)throw Error('Truncated varint');const x=b[i++];n|=BigInt(x&127)<<BigInt(7*j);if(!(x&128))return n;}throw Error('Invalid varint')}
 function take(n){if(!Number.isSafeInteger(n)||n<0||i+n>b.length)throw Error('Truncated field');const start=i;i+=n;return start}
 while(i<b.length){const k=Number(vint()),f=k>>>3,w=k&7;if(!f)throw Error('Invalid field');
  if(w===0){const n=vint();if(f===3)out.time=Number((n>>1n)^(-(n&1n)));if(f===7)out.marketHours=Number(n);}
  else if(w===2){const n=Number(vint()),start=take(n);if([1,4,5,31].includes(f)){out[{1:'symbol',4:'currency',5:'exchange',31:'lastMarket'}[f]]=new TextDecoder().decode(b.subarray(start,start+n));}}
  else if(w===5){const start=take(4);if(f===2)out.price=view.getFloat32(start,true);if(f===8)out.pct=view.getFloat32(start,true);}
  else if(w===1)take(8);else throw Error('Unsupported wire type');
 }return out;
}
export function selectNightTick(t,eligible,isNight,now=Date.now()){
 if(!eligible.has(t.symbol)||typeof t.price!=='number'||!Number.isFinite(t.price)||t.price<=0||!Number.isSafeInteger(t.time)||t.time>now+60000||t.time<now-8*3600000||t.currency&&t.currency!=='USD'||!isNight(t.time,now))return null;
 const venue=[t.exchange,t.lastMarket].some(v=>typeof v==='string'&&/^(BOATS|BLUE|BLUE OCEAN ATS)$/i.test(v));
 if(!venue)return null;
 return {price:t.price,time:new Date(t.time).toISOString(),quoteTimestamp:new Date(t.time).toISOString(),session:'OVERNIGHT',source:'Yahoo stream · BOATS venue field',sourceField:'stream.price',venue:'BOATS',delaySeconds:null,realtimeEvidence:false,sourceEvidence:'Unofficial transport; venue asserted by message'};
}
export function createNightStream(isNight,{enabled=false}={}){
 let socket=null,desired=new Set(),subscribed=new Set(),points=new Map(),state='idle',lastActivity=0,nextAttempt=0,lastMessage=null,frames=0,accepted=0,errors=0;
 const stop=()=>{const old=socket;socket=null;subscribed.clear();if(old)try{old.close()}catch{}};
 function updateSubscriptions(){if(!socket||socket.readyState!==1)return;const add=[...desired].filter(s=>!subscribed.has(s)),remove=[...subscribed].filter(s=>!desired.has(s));try{if(remove.length)socket.send(JSON.stringify({unsubscribe:remove}));if(add.length)socket.send(JSON.stringify({subscribe:add}));subscribed=new Set(desired);}catch{state='send failed';nextAttempt=Date.now()+300000;stop();}}
 function watch(symbols){
  if(!enabled){desired.clear();stop();state='disabled';return}
  lastActivity=Date.now();desired=new Set(symbols.slice(0,100));
  if(!desired.size){stop();state='idle';return}
  if(socket){updateSubscriptions();return}
  if(Date.now()<nextAttempt)return;
  if(typeof globalThis.WebSocket!=='function'){state='Node WebSocket unavailable';return}
  state='connecting';
  try{const ws=new WebSocket(STREAM_URL);socket=ws;ws.binaryType='arraybuffer';
   const deadline=setTimeout(()=>{if(socket===ws&&ws.readyState!==1){state='connection timeout';nextAttempt=Date.now()+300000;stop();}},15000);deadline.unref?.();
   ws.addEventListener('open',()=>{if(socket!==ws)return;clearTimeout(deadline);state='connected';updateSubscriptions()});
   ws.addEventListener('message',e=>{if(socket!==ws)return;try{frames++;lastMessage=new Date().toISOString();const raw=typeof e.data==='string'?Buffer.from(e.data,'base64'):new Uint8Array(e.data);const t=decodePricing(raw),p=selectNightTick(t,desired,isNight);if(!p)return;const old=points.get(t.symbol);if(!old||Date.parse(p.time)>=Date.parse(old.time)){points.set(t.symbol,p);accepted++;}}catch{errors++;}});
   ws.addEventListener('error',()=>{if(socket!==ws)return;clearTimeout(deadline);state='connection error';nextAttempt=Date.now()+300000;stop()});
   ws.addEventListener('close',()=>{if(socket!==ws)return;clearTimeout(deadline);socket=null;subscribed.clear();state='disconnected';nextAttempt=Date.now()+300000;});
  }catch{state='connection error';nextAttempt=Date.now()+300000;stop()}
 }
 const timer=setInterval(()=>{if(socket&&(Date.now()-lastActivity>180000||!isNight(Date.now(),Date.now()))){stop();state='idle';}for(const [s,p] of points)if(Date.now()-Date.parse(p.time)>86400000)points.delete(s);},30000);timer.unref?.();
 return {watch,point:s=>points.get(s),status:()=>({enabled,state,subscribed:subscribed.size,frames,accepted,errors,lastMessage,nextAttempt:nextAttempt>Date.now()?new Date(nextAttempt).toISOString():null})};
}
