const unwrap=x=>x && typeof x==='object' && 'raw' in x ? x.raw : x;
const number=x=>Number.isFinite(unwrap(x))?unwrap(x):null;
const multiple=x=>number(x)>0?number(x):null;
const percent=x=>number(x)===null?null:100*number(x);
const isoCurrency=value=>typeof value==='string' && /^[A-Z]{3}$/.test(value)?value:null;
function quarterEnd(field,now){
  const raw=unwrap(field);
  if(raw==null || typeof raw==='boolean')return null;
  const date=new Date(typeof raw==='number' && raw<1e12?raw*1000:raw);
  return +date>0 && +date<=now?date.toISOString().slice(0,10):null;
}

// Never treat the quote currency as the reporting currency or guess a missing quarter.
export function normalizeFundamentals(symbol,data,now=Date.now()){
  const {price={},summaryDetail:d={},defaultKeyStatistics:k={},financialData:f={}}=data||{};
  if(price?.symbol!==symbol || price.quoteType!=='EQUITY')return null;
  const currency=isoCurrency(price.currency), reporting=isoCurrency(f?.financialCurrency);
  const quarter=quarterEnd(k?.mostRecentQuarter,now);
  const pe=multiple(d?.trailingPE), forward=multiple(d?.forwardPE)??multiple(k?.forwardPE);
  const eps=number(k?.trailingEps);
  const reason=!quarter?'缺少可核實的報表日期':!currency || !reporting?'幣別未確認':
    currency!==reporting?'報表與報價幣別不同':!(eps>0)?'每股盈餘缺失或非正值':null;
  return {symbol,source:'Yahoo Finance',fetchedAt:new Date(now).toISOString(),currency,reporting,quarter,
    pe,forward,ps:multiple(d?.priceToSalesTrailing12Months),pb:multiple(k?.priceToBook),
    multipleChange:pe && forward?(forward/pe-1)*100:null,
    evEbitda:multiple(k?.enterpriseToEbitda),marketCap:currency?multiple(price.marketCap):null,
    earningsYield:pe===null?null:100/pe,
    eps:quarter && reporting?eps:null,scenarioReason:reason,
    growth:quarter?percent(k?.earningsQuarterlyGrowth):null,
    revenueGrowth:quarter?percent(f?.revenueGrowth):null,
    margin:quarter?percent(f?.profitMargins):null,operating:quarter?percent(f?.operatingMargins):null,
    roe:quarter?percent(f?.returnOnEquity):null,
    cash:quarter && reporting?number(f?.totalCash):null,debt:quarter && reporting?number(f?.totalDebt):null,
    fcf:quarter && reporting?number(f?.freeCashflow):null};
}

export function valuationScenario(data,pe){
  if(!data?.quarter || !data.currency || data.currency!==data.reporting || !multiple(data.eps) ||
    !Number.isFinite(pe) || pe<=0 || !Number.isFinite(pe*data.eps))return null;
  return pe*data.eps;
}
