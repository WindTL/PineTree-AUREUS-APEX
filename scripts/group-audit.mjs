import {readFile} from 'node:fs/promises';
import {DEFAULT_GROUPS, GROUP_SCHEMA_VERSION} from '../web/terminal-settings.mjs';

const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
const match=html.match(/DEFAULT='([^']+)'\.split\(' '\)/);
if (!match) throw Error('Default watchlist not found in index.html');
const symbols=match[1].split(' ');
const assignments=Object.fromEntries(symbols.map(symbol=>[symbol,DEFAULT_GROUPS.filter(group=>group.symbols.includes(symbol)).map(group=>group.id)]));
const unclassified=symbols.filter(symbol=>assignments[symbol].length===0);
const duplicateSymbols=symbols.filter((symbol,index)=>symbols.indexOf(symbol)!==index);
const report={schema:'aureus_apex_group_audit',groupSchema:GROUP_SCHEMA_VERSION,total:symbols.length,
  classified:symbols.length-unclassified.length,unclassified,duplicateSymbols,assignments,
  groups:DEFAULT_GROUPS.map(group=>({id:group.id,name:group.name,members:group.symbols.filter(symbol=>symbols.includes(symbol)).length}))};

console.log(JSON.stringify(report,null,2));
if (symbols.length!==90 || unclassified.length || duplicateSymbols.length) process.exitCode=1;
