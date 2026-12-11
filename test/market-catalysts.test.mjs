import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCatalystRadar, normalizeCatalyst, selectCatalystCard} from '../lib/market-catalysts.mjs';
import {normalizeYahooQuote} from '../lib/unified-price-engine.mjs';
import {CATALYST_BULLETIN} from '../lib/catalyst-bulletin.mjs';

const now = Date.parse('2026-12-03T19:30:00Z');
const evidence = (symbol, date, extra={}) => ({
  symbol,date,kind:'acquisition',phase:'recent',title:'Research fixture',summary:'Test only',
  status:'reported',sourceName:'Publisher',sourceUrl:'https://www.example.com/item',...extra
});
const marketQuote = (symbol,price,{at=now,stamp='2026-12-03T19:29:30Z',raw={}}={}) => normalizeYahooQuote({
  symbol, quoteType:'EQUITY', exchange:'NMS', currency:'USD',
  regularMarketTime:stamp, regularMarketPrice:price, regularMarketPreviousClose:100, ...raw
},{now:at});

test('user evidence keeps the reported status and requires a date, symbol and sanitized HTTPS URL',()=>{
  const news = evidence('MOD','2026-12-03',{sourceUrl:'https://www.example.com/a?query=track#fragment'});
  assert.deepEqual(normalizeCatalyst(news),{...news,end:null,material:true,sourceUrl:'https://www.example.com/a'});
  for (const sourceUrl of ['javascript:alert(1)','http://example.com','https://user@example.com/a','']) {
    assert.equal(normalizeCatalyst({...news,sourceUrl}),null);
  }
  assert.equal(normalizeCatalyst({...news,date:'2026-02-30'}),null);
  assert.equal(normalizeCatalyst({...news,symbol:'MOD X'}),null);
  assert.equal(normalizeCatalyst({...news,kind:{toString:'acquisition'}}),null);
  assert.equal(normalizeCatalyst({...news,status:'confirmed',end:'2026-12-04'}),null);
  assert.equal(normalizeCatalyst({...news,end:''}),null);
  assert.equal(normalizeCatalyst({...news,material:false}).material,false);
});

test('recent and upcoming windows include today, preserve phase, and prune expired or out-of-watchlist news',()=>{
  const symbols = ['TODAY','OLD','EARLIEST','FUTURE','FAR','NEXT','TOO_FAR'];
  const localEvents = [
    evidence('TODAY','2026-12-03'),
    evidence('FUTURE','2026-12-04'),
    evidence('OLD','2026-11-19'),
    evidence('EARLIEST','2026-11-20'),
    evidence('EXTRA','2026-12-03'),
    evidence('NEXT','2026-12-03',{phase:'upcoming',kind:'product',status:'confirmed'}),
    evidence('FAR','2026-12-16',{phase:'upcoming',status:'confirmed'}),
    evidence('TOO_FAR','2026-12-17',{phase:'upcoming',status:'confirmed'})
  ];
  const radar = buildCatalystRadar({symbols,localEvents,now});
  assert.deepEqual(radar.recent.map(row=>row.symbol),['TODAY','EARLIEST']);
  assert.deepEqual(radar.upcoming.map(row=>row.symbol),['NEXT','FAR']);
  assert.equal(radar.bySymbol.FAR.signal,null);
  assert.equal(radar.bySymbol.NEXT.signal,null);
  assert.equal(radar.bySymbol.TODAY.signal.direction,'two-sided');
  assert.equal(radar.bySymbol.TODAY.signal.catalyst.status,'reported');
});

test('calendar earnings and sourced events merge predictably with firm dates taking priority',()=>{
  const events = [
    {symbol:'MOD',kind:'earnings',date:'2026-12-04',end:'2026-12-06',confidence:'Estimated',source:'Yahoo Finance quote calendar'},
    {symbol:'NEXT',kind:'earnings',date:'2026-12-04',confidence:'Estimated',source:'Yahoo Finance quote calendar'},
    {symbol:'EPS',kind:'earnings',date:'2026-12-04',confidence:'Unverified',source:'Yahoo Finance quote calendar'}
  ];
  const localEvents = [evidence('MOD','2026-12-05',{kind:'earnings',phase:'upcoming',status:'confirmed'})];
  const radar = buildCatalystRadar({symbols:['MOD','NEXT','EPS'],events,localEvents,now});
  assert.equal(radar.bySymbol.MOD.upcoming.length,1);
  assert.equal(radar.bySymbol.MOD.upcoming[0].date,'2026-12-05');
  assert.equal(radar.bySymbol.MOD.upcoming[0].status,'confirmed');
  assert.equal(radar.bySymbol.NEXT.signal.direction,'two-sided');
  assert.equal(radar.bySymbol.NEXT.upcoming[0].sourceUrl,null);
  assert.equal(radar.bySymbol.EPS.signal,null);
});

test('directional labels reflect validated fresh price moves with or without a named catalyst',()=>{
  const symbols = ['POS','NEG','CAT','MISMATCH','DELAY','STALE','QUIET'];
  const quotes = {
    POS:marketQuote('POS',108), NEG:marketQuote('NEG',89), CAT:marketQuote('CAT',96),
    MISMATCH:marketQuote('MISMATCH',120,{raw:{regularMarketChangePercent:90}}),
    DELAY:marketQuote('DELAY',120,{raw:{exchangeDataDelayedBy:15}}),
    STALE:marketQuote('STALE',125,{stamp:'2026-12-03T18:00:00Z'}),
    QUIET:marketQuote('QUIET',103.1)
  };
  const localEvents = [evidence('CAT','2026-12-02'),evidence('DELAY','2026-12-03')];
  const radar = buildCatalystRadar({symbols,quotes,localEvents,now});
  assert.equal(radar.bySymbol.POS.signal.direction,'upside');
  assert.equal(radar.bySymbol.NEG.signal.direction,'downside');
  assert.equal(radar.bySymbol.CAT.signal.direction,'downside');
  assert.equal(radar.bySymbol.CAT.signal.catalyst.symbol,'CAT');
  assert.equal(radar.bySymbol.DELAY.recent.find(row=>row.kind==='price-move').freshness,'DELAYED');
  assert.equal(radar.bySymbol.DELAY.signal.direction,'two-sided');
  assert.equal(radar.bySymbol.MISMATCH.recent.length,0);
  assert.equal(radar.bySymbol.STALE.recent.length,0);
  assert.equal(radar.bySymbol.QUIET.signal,null);
});

test('a verified prior regular close can be highlighted as historical only',()=>{
  const sunday = Date.parse('2026-12-06T22:00:00Z');
  const quotes = {
    MOD:marketQuote('MOD',113,{at:sunday,stamp:'2026-12-04T21:00:00Z'}),
    EARLY:marketQuote('EARLY',118,{at:sunday,stamp:'2026-12-04T18:00:00Z'})
  };
  const radar = buildCatalystRadar({symbols:['MOD','EARLY'],quotes,now:sunday});
  assert.deepEqual(radar.recent.map(row=>[row.symbol,row.session,row.freshness]),[['MOD','REGULAR','HISTORICAL']]);
  assert.equal(radar.bySymbol.MOD.signal,null);
});

test('confirmed conditions can flag upside or downside before a move while rumours remain two-sided',()=>{
  const now=Date.parse('2026-12-06T22:00:00Z');
  const symbols=['CBRS','QNT','MOD','AVGO'];
  const radar=buildCatalystRadar({symbols,localEvents:CATALYST_BULLETIN,now});
  assert.equal(radar.bySymbol.CBRS.signal.basis,'conditional');
  assert.equal(radar.bySymbol.CBRS.signal.direction,'upside');
  assert.equal(radar.bySymbol.QNT.signal.direction,'downside');
  assert.equal(radar.bySymbol.QNT.signal.change,null);
  assert.match(radar.bySymbol.QNT.signal.reasons.join(' '),/登記生效/);
  assert.equal(radar.bySymbol.MOD.signal.direction,'two-sided');
  assert.equal(radar.bySymbol.MOD.signal.catalyst.status,'reported');
  assert.equal(radar.bySymbol.AVGO.signal.direction,'two-sided');
  assert.equal(normalizeCatalyst(evidence('MOD','2026-12-06',{scenario:'upside'})).scenario,undefined);
  const rumor=evidence('MOD','2026-12-06',{scenario:'upside',scenarioCondition:'假設簽約'});
  assert.equal(buildCatalystRadar({symbols,localEvents:[rumor],now}).bySymbol.MOD.signal.direction,'two-sided');
});

test('material news stays visible ahead of newer market moves and undated follow-up stays out of scheduled events',()=>{
  const now=Date.parse('2026-12-06T22:00:00Z');
  const {bySymbol}=buildCatalystRadar({symbols:['MOD'],localEvents:CATALYST_BULLETIN,now});
  const move={kind:'price-move',date:'2026-12-06',change:55.41,quoteTimestamp:'2026-12-06T21:57:19Z'};
  const profile={...bySymbol.MOD,recent:[move,...bySymbol.MOD.recent]};
  const card=selectCatalystCard(profile);
  assert.match(card.news[0].title,/150 億美元/);
  assert.equal(card.news[0].status,'reported');
  assert.equal(card.moves[0],move);
  assert.deepEqual(card.upcoming,[]);
  assert.match(card.followUp.followUp,/日期仍待確認/);
  assert.equal(profile.recent[0],move);
  const future=evidence('MOD','2026-12-07',{phase:'upcoming',followUp:'Not an undated follow-up'});
  assert.equal(normalizeCatalyst(future).followUp,undefined);
  assert.equal(normalizeCatalyst({...future,phase:'recent',status:'unverified'}).followUp,undefined);
});
