import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {profileCoverage, profileFor, riskAssessment} from '../lib/security-profiles.mjs';
import {DEFAULT_GROUPS} from '../web/terminal-settings.mjs';

const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
const symbols=html.match(/DEFAULT='([^']+)'\.split\(' '\)/)[1].split(' ');
const groupsFor=symbol=>DEFAULT_GROUPS.filter(group=>group.symbols.includes(symbol));

test('all 90 watchlist symbols receive a safe hover profile',()=>{
  const coverage=profileCoverage(symbols,groupsFor);
  assert.equal(coverage.total,90);
  assert.equal(coverage.profiled,90);
  assert.deepEqual(coverage.pending,[]);
  for(const symbol of symbols){
    const profile=profileFor(symbol,groupsFor(symbol));
    for(const key of ['name','business','moat','edge','leaderReason'])assert.ok(profile[key],symbol+' missing '+key);
    assert.ok(profile.baseRisk===null||(profile.baseRisk>=0&&profile.baseRisk<=100),symbol+' invalid base risk');
  }
});

test('reviewed leadership and aliases remain explicit',()=>{
  const nvda=profileFor('NVDA',groupsFor('NVDA'));
  assert.equal(nvda.leadership,'LEADER');
  assert.ok(nvda.leaderGroups.includes('semiconductors'));
  const cdr=profileFor('NVDA.TO',groupsFor('NVDA.TO'));
  assert.equal(cdr.canonical,'NVDA');
  assert.equal(cdr.alias,true);
  assert.equal(profileFor('VOO',groupsFor('VOO')).leadership,'ASSET');
  assert.equal(profileFor('CEV',groupsFor('CEV')).type,'基金／ETF');
  assert.equal(profileFor('MOD',groupsFor('MOD')).leadership,'SPECIALIST');
  assert.match(profileFor('MOD').source[1],/^https:\/\/www\.sec\.gov\//);
  assert.equal(profileFor('CUSTOM').baseRisk,null);
  assert.equal(profileFor('constructor').hasProfile,false);
});

test('risk index uses structural and timely market inputs and withholds an unsupported baseline',()=>{
  const profile=profileFor('NVDA',groupsFor('NVDA'));
  const quiet=riskAssessment(profile,{status:'RECENT',move:1});
  const stressed=riskAssessment(profile,{status:'REALTIME',move:12});
  assert.equal(quiet.base,profile.baseRisk);
  assert.equal(quiet.movePoints,0);
  assert.equal(stressed.movePoints,14);
  assert.equal(stressed.score,quiet.score+14);
  const delayed=riskAssessment(profile,{status:'DELAYED',move:53.6,dataScore:100});
  assert.equal(delayed.movePoints,null);
  assert.equal(delayed.score,quiet.base);
  assert.equal(riskAssessment(profileFor('CUSTOM'),{status:'REALTIME',move:20}).score,null);
});
