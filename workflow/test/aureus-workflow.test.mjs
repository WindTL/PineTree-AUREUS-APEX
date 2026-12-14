import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, readFile, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const here=path.dirname(fileURLToPath(import.meta.url));
const packageRoot=path.resolve(here,'..','..');
const script=path.join(packageRoot,'workflow','aureus-workflow.mjs');

test('new-day and offline preflight create immutable manifest with blockers', async()=>{
  const root=await mkdtemp(path.join(tmpdir(),'aureus-workflow-'));
  await mkdir(path.join(root,'workflow','config'),{recursive:true});
  await mkdir(path.join(root,'workflow','templates'),{recursive:true});
  const config=JSON.parse(await readFile(path.join(packageRoot,'workflow','config','workflow.json'),'utf8'));
  await writeFile(path.join(root,'workflow','config','workflow.json'),JSON.stringify(config));
  for(const f of ['ACCOUNT_CONFIRMATIONS.template.json','DATA_EXPORT_CHECKLIST.md','DAILY_CODEX_COMMAND.md']) await writeFile(path.join(root,'workflow','templates',f),await readFile(path.join(packageRoot,'workflow','templates',f)));
  for(const rel of config.source_prompts){const f=path.join(root,rel);await mkdir(path.dirname(f),{recursive:true});await writeFile(f,`source ${rel}`);}
  let r=spawnSync(process.execPath,[script,'new-day','--project-root',root,'--date','2026-12-01'],{encoding:'utf8'});
  assert.equal(r.status,0,r.stderr);
  const inbox=path.join(root,'workflow','private','inbox','2026-12-01');
  await writeFile(path.join(inbox,'holdings.csv'),'Account Name,Symbol,Quantity,Market Value\nTFSA,VFV.TO,10,1000\n');
  r=spawnSync(process.execPath,[script,'preflight','--project-root',root,'--date','2026-12-01','--offline','--skip-market'],{encoding:'utf8'});
  assert.equal(r.status,0,r.stderr);
  const result=JSON.parse(r.stdout);
  assert.equal(result.status,'PREFLIGHT_PARTIAL');
  assert.ok(result.s0_blockers.some(x=>x.id==='INPUT-ACTIVITIES'));
  const manifest=JSON.parse(await readFile(path.join(result.run_dir,'run_manifest.json'),'utf8'));
  assert.equal(manifest.downstream_order_permission,'BLOCKED');
  assert.match(manifest.snapshot_id,/^SNAP-20261201-/);
  r=spawnSync(process.execPath,[script,'validate','--project-root',root,'--run',result.run_dir],{encoding:'utf8'});
  assert.equal(r.status,0,r.stderr);
  assert.equal(JSON.parse(r.stdout).status,'PASS');
  await writeFile(path.join(inbox,'holdings.csv'),'Account Name,Symbol,Quantity,Market Value\nTFSA,VFV.TO,11,1100\n');
  r=spawnSync(process.execPath,[script,'validate','--project-root',root,'--run',result.run_dir],{encoding:'utf8'});
  assert.equal(r.status,2,r.stderr);
  assert.ok(JSON.parse(r.stdout).errors.some(x=>x.includes('Input changed after freeze')));

  await writeFile(path.join(inbox,'activities-export-2026-12-01.csv'),'effective_date,account_name,activity_type,symbol\n2026-12-01,TFSA,Trade,VFV.TO\n');
  await writeFile(path.join(inbox,'karen-portfolio-2026-12-01.png'),'test image bytes');
  await writeFile(path.join(inbox,'AUREUS_APEX_Market_Prices_2026-12-01_155838_ET.json'),JSON.stringify({schema:'aureus_apex_market_snapshot',schema_version:'1.0',dashboard_version:'2.0.0',exported_at:'2026-12-01T20:58:38Z',coverage:{requested:1,with_latest:1},fx_usd_cad:[{symbol:'USDCAD=X',raw_pair:'USD/CAD',usd_cad:1.4275,freshness:'RECENT',raw_observation:{trading_date:'2026-12-01',quote_timestamp:'2026-12-01T20:58:38Z'}}],quotes:[{symbol:'VFV.TO',currency:'CAD',exchange:'TOR',mic:'XTSE',asset_type:'ETF',venue:'Toronto',export_status:'RECENT',provider_session_status:'RECENT',latest:{price:187.37,currency:'CAD',quote_type:'PROVIDER_PRICE_OBSERVATION',session:'REGULAR',quote_timestamp:'2026-12-01T20:58:38Z',fetch_time:'2026-12-01T20:58:38Z',source:'Yahoo Finance',source_field:'regularMarketPrice',freshness:'RECENT',validation_status:'VALID',delay_seconds:0},regular:{price:187.37},previous_close:186,anomalies:[]}]}));
  r=spawnSync(process.execPath,[script,'preflight','--project-root',root,'--date','2026-12-01','--offline','--confirm-no-open-orders'],{encoding:'utf8'});
  assert.equal(r.status,0,r.stderr);
  const ready=JSON.parse(r.stdout);
  assert.equal(ready.status,'PREFLIGHT_READY_FOR_S0');
  assert.equal(ready.s0_blockers.length,0);
  const readyManifest=JSON.parse(await readFile(path.join(ready.run_dir,'run_manifest.json'),'utf8'));
  assert.equal(readyManifest.user_confirmations.no_open_orders,true);
  assert.ok(readyManifest.input_files.some(x=>x.type==='KAREN_SNAPSHOT'));
  assert.ok(readyManifest.input_files.some(x=>x.type==='MARKET_EXPORT'));
  assert.equal(readyManifest.market.status,'UPLOADED_EXPORT');
  assert.equal(readyManifest.fx.status,'UPLOADED_MARKET_FX');
});
