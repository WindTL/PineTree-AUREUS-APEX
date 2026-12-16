import {createHash} from 'node:crypto';
import {cp, mkdir, readFile, readdir, rename, stat, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const workflowDir = path.dirname(fileURLToPath(import.meta.url));
const defaultProjectRoot = path.dirname(workflowDir);

function parseArgs(argv) {
  const out = {command: argv[2] || 'status'};
  for (let i = 3; i < argv.length; i++) {
    const item = argv[i];
    if (!item.startsWith('--')) continue;
    const key = item.slice(2).replaceAll('-', '_');
    if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) out[key] = argv[++i];
    else out[key] = true;
  }
  return out;
}

const args = parseArgs(process.argv);
const projectRoot = path.resolve(args.project_root || defaultProjectRoot);
const configPath = path.join(projectRoot, 'workflow', 'config', 'workflow.json');
const config = JSON.parse(await readFile(configPath, 'utf8'));
const privateDir = path.join(projectRoot, 'workflow', 'private');
const inboxRoot = path.join(privateDir, 'inbox');
const runsRoot = path.join(privateDir, 'runs');
const currentRunPath = path.join(privateDir, 'current_run.json');

const sha256 = data => createHash('sha256').update(data).digest('hex');
const pad = value => String(value).padStart(2, '0');

function torontoParts(value = new Date()) {
  return Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: config.timezone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZoneName: 'longOffset'
  }).formatToParts(value).filter(x => x.type !== 'literal').map(x => [x.type, x.value]));
}

function torontoIso(value = new Date()) {
  const p = torontoParts(value);
  const offset = (p.timeZoneName || 'GMT-05:00').replace('GMT', '') || 'Z';
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}${offset}`;
}

function today() {
  const p = torontoParts();
  return `${p.year}-${p.month}-${p.day}`;
}

function addDays(date, days) {
  const [y,m,d] = date.split('-').map(Number);
  return new Date(Date.UTC(y,m-1,d+days)).toISOString().slice(0,10);
}

async function exists(file) {
  try { await stat(file); return true; } catch { return false; }
}

async function atomicJson(file, value) {
  await mkdir(path.dirname(file), {recursive:true});
  const temp = `${file}.${process.pid}.tmp`;
  await writeFile(temp, JSON.stringify(value, null, 2) + '\n', 'utf8');
  await rename(temp, file);
}

async function allFiles(dir) {
  if (!(await exists(dir))) return [];
  const out = [];
  for (const entry of await readdir(dir, {withFileTypes:true})) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await allFiles(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i=0; i<text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i+1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell=''; }
    else if (ch === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row=[]; cell=''; }
    else cell += ch;
  }
  if (cell.length || row.length) { row.push(cell.replace(/\r$/, '')); rows.push(row); }
  return rows;
}

function classify(name, sample) {
  const s = `${name}\n${sample}`.toLowerCase();
  if (/\.template\.|data_export_checklist|daily_code[x]?_command/.test(name.toLowerCase())) return 'TEMPLATE';
  if (/aureus_apex_market_snapshot|aureus[_ -]?apex[_ -]?market[_ -]?prices|market[_ -]?prices.*\.json/.test(s)) return 'MARKET_EXPORT';
  if (/karen/.test(s) && /(portfolio|holdings|kraken|snapshot)/.test(s)) return 'KAREN_SNAPSHOT';
  if (/zero[_ -]?open[_ -]?orders|active[_ -]?buy[_ -]?orders[_ -]?confirmed[_ -]?zero/.test(s)) return 'ZERO_OPEN_ORDERS_CONFIRMATION';
  if (/open.?orders|gtc|order.?status|pending.?orders/.test(s)) return 'OPEN_ORDERS';
  if (/activities|transactions|trade.?history|executed.?orders|成交/.test(s)) return 'ACTIVITIES';
  if (/holdings|positions|portfolio|market value|book value|持仓/.test(s)) return 'HOLDINGS';
  if (/settled.?buying.?power|cycle.?start.?value|account.?control|raw.?cash/.test(s)) return 'ACCOUNT_CONTROL';
  if (/watchlist|current price|quote time/.test(s)) return 'WATCHLIST';
  if (/btc|tao|usdc|crypto|coinbase|kraken/.test(s)) return 'CRYPTO';
  if (/owner.?map|account.?owner|karen/.test(s)) return 'OWNER_MAP';
  if (/resp.*withdraw|education.*date|教育.*日期/.test(s)) return 'RESP_HORIZON';
  if (/household|mortgage|pension|emergency.?fund|房产|负债|养老金/.test(s)) return 'HOUSEHOLD_CONTEXT';
  if (/fxusdcad|usd.?cad|exchange.?rate|汇率/.test(s)) return 'FX_SNAPSHOT';
  return 'UNKNOWN';
}

async function inventory(inboxDir) {
  const records = [];
  for (const file of await allFiles(inboxDir)) {
    const data = await readFile(file);
    const ext = path.extname(file).toLowerCase();
    const sample = ['.csv','.json','.md','.txt','.tsv'].includes(ext) ? data.subarray(0, 32768).toString('utf8') : '';
    const s = await stat(file);
    records.push({
      path:file,
      relative_path:path.relative(inboxDir,file).replaceAll('\\','/'),
      bytes:data.length,
      modified_at:s.mtime.toISOString(),
      sha256:sha256(data),
      type:classify(path.basename(file), sample)
    });
  }
  return records;
}

async function sourceReceipt() {
  const rows = [];
  for (const rel of config.source_prompts) {
    const file = path.join(projectRoot, rel);
    if (!(await exists(file))) { rows.push({path:file,relative_path:rel,status:'MISSING',sha256:null,bytes:null}); continue; }
    const data = await readFile(file); const s = await stat(file);
    rows.push({path:file,relative_path:rel,status:'READABLE',sha256:sha256(data),bytes:data.length,modified_at:s.mtime.toISOString()});
  }
  return rows;
}

function accountNamesFromHoldings(records) {
  const names = new Set();
  for (const rec of records.filter(x => x.type === 'HOLDINGS' && /\.csv$/i.test(x.path))) {
    try {
      const rows = parseCsv(rec._text || '');
      const headers = (rows[0] || []).map(x => x.trim().toLowerCase());
      const index = headers.findIndex(x => x === 'account name' || x === 'account_name');
      if (index < 0) continue;
      for (const row of rows.slice(1)) {
        const name = String(row[index] || '').trim();
        if (name && !/^as of\b/i.test(name)) names.add(name);
      }
    } catch {}
  }
  if (records.some(x => x.type === 'KAREN_SNAPSHOT')) names.add('Karen / Kraken screenshot');
  return [...names];
}

function symbolsFromInventory(records) {
  const found = new Set(['^VIX','^VXN','CADUSD=X']);
  for (const rec of records.filter(x => ['HOLDINGS','WATCHLIST'].includes(x.type) && /\.csv$/i.test(x.path))) {
    try {
      const rows = parseCsv(rec._text || '');
      const headers = (rows[0] || []).map(x => x.trim().toLowerCase());
      const index = headers.findIndex(x => ['symbol','ticker'].includes(x));
      if (index < 0) continue;
      for (const row of rows.slice(1)) {
        const symbol = String(row[index] || '').trim().toUpperCase();
        if (/^[A-Z0-9^=.-]{1,20}$/.test(symbol)) found.add(symbol);
      }
    } catch {}
  }
  return [...found].slice(0,100);
}

async function enrichText(records) {
  for (const rec of records) {
    if (/\.(csv|tsv|txt)$/i.test(rec.path)) rec._text = await readFile(rec.path, 'utf8');
  }
  return records;
}

async function fetchJson(url, timeoutMs) {
  const response = await fetch(url, {headers:{'Accept':'application/json'}, signal:AbortSignal.timeout(timeoutMs)});
  if (!response.ok) throw Error(`HTTP ${response.status}`);
  return response.json();
}

async function marketSnapshot(symbols, records, runDir, skip, allowLocalFallback) {
  const result = {status:'UNAVAILABLE',input_mode:config.market_input_mode,health:null,symbol_count:symbols.length,source:null,reason:null,raw_file:null,csv_file:null};
  if (skip) { result.status='SKIPPED'; result.reason='--skip-market'; return result; }
  const exports = records.filter(x => x.type === 'MARKET_EXPORT').sort((a,b)=>b.modified_at.localeCompare(a.modified_at));
  if (exports.length) {
    try {
      const selected=exports[0], raw=JSON.parse(await readFile(selected.path,'utf8'));
      if (raw.schema!=='aureus_apex_market_snapshot'||raw.schema_version!=='1.0'||!Array.isArray(raw.quotes)) throw Error('Expected aureus_apex_market_snapshot schema_version 1.0 with quotes[]');
      const rawDir=path.join(runDir,'raw'); await mkdir(rawDir,{recursive:true});
      const rawFile=path.join(rawDir,'market_export_source.json'); await cp(selected.path,rawFile);
      const headers=['symbol','currency','quote_type','exchange','mic','venue','asset_type','export_status','provider_session_status','selected_price','selected_session','quote_timestamp','fetch_timestamp','source','source_field','freshness','validation_status','previous_close','regular_price','pre_market_price','after_hours_price','overnight_price','delay_seconds','anomalies'];
      const cell=value=>value==null?'':/[",\r\n]/.test(String(value))?`"${String(value).replaceAll('"','""')}"`:String(value);
      const rows=raw.quotes.map(q=>[q.symbol,q.latest?.currency??q.currency,q.latest?.quote_type,q.exchange,q.mic,q.latest?.venue??q.venue,q.asset_type,q.export_status,q.provider_session_status,q.latest?.price,q.latest?.session,q.latest?.quote_timestamp,q.latest?.fetch_time,q.latest?.source,q.latest?.source_field,q.latest?.freshness,q.latest?.validation_status,q.previous_close,q.regular?.price,q.pre_market?.price,q.after_hours?.price,q.overnight?.price,q.latest?.delay_seconds,(q.anomalies||[]).join('|')]);
      const csvFile=path.join(runDir,'market_snapshot.csv'); await writeFile(csvFile,[headers,...rows].map(r=>r.map(cell).join(',')).join('\r\n')+'\r\n','utf8');
      Object.assign(result,{status:'UPLOADED_EXPORT',source:'USER_PROVIDED_FILE',source_file:selected.path,source_sha256:selected.sha256,schema:raw.schema,schema_version:raw.schema_version,dashboard_version:raw.dashboard_version,exported_at:raw.exported_at,requested_at:raw.requested_at,request_completed_at:raw.request_completed_at,raw_file:rawFile,csv_file:csvFile,quote_count:rows.length,coverage:raw.coverage,provider_warning:raw.provider_warning??null,embedded_fx:raw.fx_usd_cad??null});
      return result;
    } catch(error) { result.reason=`Invalid uploaded market export: ${error.message}`; return result; }
  }
  if (!allowLocalFallback) { result.reason='No uploaded MARKET_EXPORT. Localhost access is disabled by default.'; return result; }
  result.source=config.quote_service;
  try {
    result.health = await fetchJson(`${config.quote_service}/api/health`, 3500);
    const url = new URL('/api/quotes', config.quote_service);
    url.searchParams.set('symbols', symbols.join(','));
    const raw = await fetchJson(url, 90000);
    const rawDir = path.join(runDir, 'raw'); await mkdir(rawDir, {recursive:true});
    const rawFile = path.join(rawDir, 'market_raw.json'); await atomicJson(rawFile, raw);
    const headers = ['symbol','currency','quote_type','exchange','venue','selected_price','selected_session','quote_timestamp','fetch_timestamp','source','source_field','freshness','validation_status','previous_close','regular_price','pre_market_price','after_hours_price','overnight_price','delay_seconds','anomalies'];
    const cell = value => value == null ? '' : /[",\r\n]/.test(String(value)) ? `"${String(value).replaceAll('"','""')}"` : String(value);
    const rows = Object.values(raw.quotes || {}).map(q => [q.symbol,q.currency,q.quoteType,q.exchange,q.venue,q.latest?.price,q.latest?.session,q.latest?.quoteTimestamp,q.fetchedTimestamp,q.latest?.source,q.latest?.sourceField,q.latest?.freshnessStatus,q.latest?.validationStatus,q.latest?.referencePrice,q.regular?.price,q.pre?.price,q.post?.price,q.overnight?.price,q.latest?.delaySeconds,(q.diagnostics?.anomalies||[]).join('|')]);
    const csvFile = path.join(runDir, 'market_snapshot.csv');
    await writeFile(csvFile, [headers,...rows].map(r=>r.map(cell).join(',')).join('\r\n')+'\r\n', 'utf8');
    Object.assign(result,{status:'LOCAL_READ_ONLY_FALLBACK',raw_file:rawFile,csv_file:csvFile,quote_count:rows.length,fetched_at:raw.fetchedAt,coverage:raw.coverage});
  } catch (error) { result.reason=String(error.message); }
  return result;
}

async function fxSnapshot(runDir, offline, market) {
  const result = {status:'UNAVAILABLE',pair:'USD/CAD',convention:'1 USD = CAD',rate:null,observation_date:null,source:config.bank_of_canada_fx_url,reason:null};
  if (!offline) try {
    const raw = await fetchJson(config.bank_of_canada_fx_url, 12000);
    const rows = (raw.observations || []).map(x => ({date:x.d,rate:Number(x.FXUSDCAD?.v)})).filter(x => Number.isFinite(x.rate)).sort((a,b)=>a.date.localeCompare(b.date));
    if (!rows.length) throw Error('No FXUSDCAD observation');
    const last = rows.at(-1);
    Object.assign(result,{status:'OFFICIAL_INDICATIVE',rate:last.rate,observation_date:last.date,reciprocal:1/last.rate,retrieved_at:torontoIso(),trading_or_settlement_rate:false});
  } catch (error) { result.reason=String(error.message); }
  if (result.status==='UNAVAILABLE'||result.status==='SKIPPED') {
    const observations=Array.isArray(market.embedded_fx)?market.embedded_fx:[];
    const direct=observations.find(x=>x.raw_pair==='USD/CAD'&&Number.isFinite(Number(x.usd_cad)))||observations.find(x=>Number.isFinite(Number(x.usd_cad)));
    if (direct) Object.assign(result,{status:'UPLOADED_MARKET_FX',rate:Number(direct.usd_cad),observation_date:direct.raw_observation?.trading_date??null,observed_at:direct.raw_observation?.quote_timestamp??null,source:'USER_PROVIDED_MARKET_EXPORT',source_symbol:direct.symbol,freshness:direct.freshness,trading_or_settlement_rate:false,reason:offline?'Official lookup skipped; using embedded market observation.':result.reason});
    else if (offline) { result.status='SKIPPED'; result.reason='--offline and uploaded market export contains no usable USD/CAD observation'; }
  }
  await atomicJson(path.join(runDir,'fx_snapshot.json'),result);
  return result;
}

function preflightIssues(records, sources, market, fx, confirmations) {
  const issues = [];
  for (const group of config.daily_required_input_groups) {
    if (!group.accept_any.some(type => records.some(x => x.type === type))) issues.push({id:`INPUT-${group.id}`,severity:'BLOCKER',scope:['S0','S2','S3','S4','S5'],description:`Missing daily input group ${group.id}`,accepted_types:group.accept_any});
  }
  for (const group of config.order_readiness_input_groups) {
    const present = group.accept_any.some(type => records.some(x => x.type === type)) || (group.id === 'OPEN_ORDERS' && confirmations.no_open_orders === true);
    if (!present) issues.push({id:`ORDER-${group.id}`,severity:'ORDER_BLOCKER',scope:['S3','S4'],description:'Open Orders/GTC snapshot is missing. If every covered account has zero active orders, rerun with --confirm-no-open-orders.',accepted_types:group.accept_any});
  }
  for (const src of sources.filter(x => x.status !== 'READABLE')) issues.push({id:`SOURCE-${path.basename(src.relative_path)}`,severity:'BLOCKER',scope:['S0','S1'],description:`Required source prompt missing: ${src.relative_path}`});
  if (!records.some(x => x.type === 'ACCOUNT_CONTROL')) issues.push({id:'ORDER-ACCOUNT_CONTROL',severity:'ORDER_BLOCKER',scope:['S3','S4'],description:'Cycle-start value uses CURRENT_HOLDINGS_PROXY until confirmed; settled buying power is required before manual-order readiness.'});
  if (!records.some(x => x.type === 'KAREN_SNAPSHOT')) issues.push({id:'KAREN-SNAPSHOT',severity:'WARN',scope:['S0','S2','S5'],description:'Karen snapshot is absent; family view will exclude Karen rather than estimate it.'});
  if (!['UPLOADED_EXPORT','LOCAL_READ_ONLY_FALLBACK'].includes(market.status)) issues.push({id:'MARKET-SNAPSHOT',severity:'BLOCKER',scope:['S0','S4'],description:`Uploaded market snapshot unavailable or invalid: ${market.reason || market.status}`});
  if (!['OFFICIAL_INDICATIVE','UPLOADED_MARKET_FX'].includes(fx.status)) issues.push({id:'FX-SNAPSHOT',severity:'ORDER_BLOCKER',scope:['S3','S4'],description:`Usable USD/CAD snapshot unavailable: ${fx.reason || fx.status}`});
  if (records.some(x => x.type === 'UNKNOWN')) issues.push({id:'UNKNOWN-FILES',severity:'WARN',scope:['S0'],description:'Some inbox files require content-level classification',files:records.filter(x=>x.type==='UNKNOWN').map(x=>x.relative_path)});
  return issues;
}

async function commandNewDay(date) {
  const inbox = path.join(inboxRoot, date);
  await mkdir(inbox, {recursive:true});
  console.log(JSON.stringify({status:'READY_FOR_EXPORTS',date,inbox,required_files:[`holdings-report-${date}.csv`,`activities-export-${date}.csv`,`AUREUS_APEX_Market_Prices_${date}_HHMMSS_ET.json`],family_input:`karen-portfolio-${date}.png (when Karen is included)`,next:`Copy the two CSV files, downloaded market JSON, and Karen screenshot, then run daily --date ${date}`},null,2));
}

async function commandPreflight(date) {
  await mkdir(runsRoot,{recursive:true});
  const inbox = path.join(inboxRoot,date);
  let records = await enrichText(await inventory(inbox));
  const sources = await sourceReceipt();
  const p = torontoParts(); const baseStamp=`${p.year}${p.month}${p.day}_${p.hour}${p.minute}${p.second}`;
  let stamp=baseStamp, runDir=path.join(runsRoot,stamp), suffix=0;
  while (await exists(runDir)) { suffix++; stamp=`${baseStamp}_${pad(suffix)}`; runDir=path.join(runsRoot,stamp); }
  await mkdir(runDir,{recursive:false});
  const cycleStart = args.cycle_start || date, cycleEnd=addDays(cycleStart,config.cycle_days);
  const analysisCutoff=torontoIso(), inputDigest=sha256(Buffer.from([...records,...sources].map(x=>`${x.relative_path}:${x.sha256}`).join('\n')));
  const runId=`AUREUS-${stamp}`, snapshotId=`SNAP-${date.replaceAll('-','')}-${inputDigest.slice(0,12)}`;
  const symbols=symbolsFromInventory(records), market=await marketSnapshot(symbols,records,runDir,args.skip_market===true,args.allow_local_market===true), fx=await fxSnapshot(runDir,args.offline===true,market);
  const coveredAccounts=accountNamesFromHoldings(records);
  const confirmations={no_open_orders:args.confirm_no_open_orders===true,confirmed_at:args.confirm_no_open_orders===true?analysisCutoff:null,method:args.confirm_no_open_orders===true?'CLI_EXPLICIT_FLAG':null,covered_accounts:args.confirm_no_open_orders===true?coveredAccounts:[]};
  const issues=preflightIssues(records,sources,market,fx,confirmations), s0Blockers=issues.filter(x=>x.severity==='BLOCKER'&&x.scope.includes('S0')), orderBlockers=issues.filter(x=>x.severity==='ORDER_BLOCKER');
  const common={run_id:runId,snapshot_id:snapshotId,policy_version:config.policy.policy_version,workflow_version:config.workflow_version,analysis_cutoff:analysisCutoff,cycle_start:cycleStart,cycle_end:cycleEnd,next_review_date:cycleEnd,generated_at:analysisCutoff,parent_artifact_hashes:[]};
  const cleanRecords=records.map(({_text,...x})=>x);
  const manifest={...common,status:s0Blockers.length?'PREFLIGHT_PARTIAL':'PREFLIGHT_READY_FOR_S0',project_root:projectRoot,inbox_dir:inbox,run_dir:runDir,input_files:cleanRecords,source_files:sources,user_confirmations:confirmations,account_coverage:coveredAccounts,cycle_start_value_status:'CURRENT_HOLDINGS_PROXY_UNTIL_CONFIRMED',market,fx,issues,stages:{S0:{status:'NOT_STARTED'},S1A:{status:'NOT_STARTED'},S1B:{status:'NOT_STARTED'},S1C:{status:'NOT_STARTED'},S1D:{status:'NOT_STARTED'},S2:{status:'NOT_STARTED'},S3:{status:orderBlockers.length?'PARTIAL_INPUT':'NOT_STARTED'},S4:{status:'BLOCKED',reason:orderBlockers.map(x=>x.id)},S5:{status:'NOT_STARTED'}},next_action:s0Blockers.length?'Resolve S0 blockers and rerun preflight':'RUN S0',downstream_order_permission:'BLOCKED'};
  await atomicJson(path.join(runDir,'run_manifest.json'),manifest);
  await atomicJson(path.join(runDir,'policy.json'),{...common,status:'FROZEN',policy:config.policy});
  await atomicJson(path.join(runDir,'issues.json'),{...common,status:issues.length?'OPEN':'CLEAR',issues});
  const typeCounts=Object.fromEntries([...new Set(cleanRecords.map(x=>x.type))].sort().map(t=>[t,cleanRecords.filter(x=>x.type===t).length]));
  const table=cleanRecords.length?cleanRecords.map(x=>`| ${x.relative_path} | ${x.type} | ${x.bytes} | \`${x.sha256}\` |`).join('\n'):'| — | INPUT_MISSING | — | — |';
  const receipt=`# AUREUS DAILY PREFLIGHT\n\n- run_id: \`${runId}\`\n- snapshot_id: \`${snapshotId}\`\n- status: \`${manifest.status}\`\n- analysis_cutoff: ${analysisCutoff}\n- cycle: ${cycleStart} → ${cycleEnd}\n- downstream_order_permission: \`BLOCKED\`\n\n## 输入分类\n\n${JSON.stringify(typeCounts,null,2)}\n\n| 文件 | 类型 | 字节 | SHA-256 |\n|---|---|---:|---|\n${table}\n\n## 简化确认\n\n- Covered accounts: ${coveredAccounts.join(' | ') || 'none'}\n- User confirmed zero active open orders: ${confirmations.no_open_orders}\n- Cycle-start value: CURRENT_HOLDINGS_PROXY until confirmed\n- Settled buying power: required only before S4 manual-order readiness\n\n## 行情与汇率\n\n- Local market snapshot: \`${market.status}\` (${market.quote_count ?? 0} quotes)\n- USD/CAD: \`${fx.status}\` ${fx.rate ?? 'null'} as of ${fx.observation_date ?? 'null'}\n\n## 门闸\n\n- S0 blockers: ${s0Blockers.length}\n- Order-readiness blockers: ${orderBlockers.length}\n- 下一步：${manifest.next_action}\n- 预检不等于 S0 完成；必须由 Codex 读取原始输入并生成正式 S0 产物。\n`;
  await writeFile(path.join(runDir,'00_preflight_receipt.md'),receipt,'utf8');
  const codexTemplate=await readFile(path.join(projectRoot,'workflow','templates','DAILY_CODEX_COMMAND.md'),'utf8');
  await writeFile(path.join(runDir,'NEXT_CODEX_COMMAND.md'),codexTemplate.replaceAll('<RUN_DIR>',runDir),'utf8');
  await atomicJson(currentRunPath,{run_id:runId,snapshot_id:snapshotId,run_dir:runDir,updated_at:analysisCutoff});
  console.log(JSON.stringify({status:manifest.status,run_id:runId,snapshot_id:snapshotId,run_dir:runDir,s0_blockers:s0Blockers,order_readiness_blockers:orderBlockers,next_action:manifest.next_action},null,2));
}

async function resolveRun() {
  if (args.run) return path.resolve(args.run);
  if (!(await exists(currentRunPath))) throw Error('No current run. Use new-day and preflight first.');
  return JSON.parse(await readFile(currentRunPath,'utf8')).run_dir;
}

async function commandStatus() {
  const runDir=await resolveRun(), manifest=JSON.parse(await readFile(path.join(runDir,'run_manifest.json'),'utf8'));
  console.log(JSON.stringify({run_id:manifest.run_id,snapshot_id:manifest.snapshot_id,status:manifest.status,analysis_cutoff:manifest.analysis_cutoff,stages:manifest.stages,issue_count:manifest.issues.length,next_action:manifest.next_action,run_dir:runDir},null,2));
}

async function commandValidate() {
  const runDir=await resolveRun(), errors=[], warnings=[];
  let manifest;
  try { manifest=JSON.parse(await readFile(path.join(runDir,'run_manifest.json'),'utf8')); } catch(e) { errors.push(`run_manifest.json: ${e.message}`); }
  if (manifest) {
    for (const input of manifest.input_files || []) {
      if (!(await exists(input.path))) errors.push(`Missing input: ${input.path}`);
      else { const data=await readFile(input.path); if (sha256(data)!==input.sha256) errors.push(`Input changed after freeze: ${input.relative_path}`); }
    }
    for (const src of manifest.source_files || []) {
      if (src.status!=='READABLE') errors.push(`Source unavailable: ${src.relative_path}`);
      else { const data=await readFile(src.path); if (sha256(data)!==src.sha256) errors.push(`Source changed after freeze: ${src.relative_path}`); }
    }
    for (const [stage,files] of Object.entries(config.stage_outputs)) {
      if (['COMPLETE','VERIFIED'].includes(manifest.stages?.[stage]?.status)) for (const file of files) if (!(await exists(path.join(runDir,file)))) errors.push(`${stage} claims complete but missing ${file}`);
    }
    if (manifest.downstream_order_permission!=='BLOCKED') warnings.push('Order permission is not BLOCKED; independently re-run S3/S4 checks before manual entry.');
  }
  console.log(JSON.stringify({status:errors.length?'FAIL':warnings.length?'PASS_WITH_WARNINGS':'PASS',run_dir:runDir,errors,warnings,checked_at:torontoIso()},null,2));
  if (errors.length) process.exitCode=2;
}

await mkdir(privateDir,{recursive:true});
const date=args.date || today();
if (args.command==='new-day') await commandNewDay(date);
else if (args.command==='preflight'||args.command==='daily') await commandPreflight(date);
else if (args.command==='status') await commandStatus();
else if (args.command==='validate') await commandValidate();
else throw Error(`Unknown command: ${args.command}`);
