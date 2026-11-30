import {readFile} from 'node:fs/promises';

const html=await readFile(new URL('../index.html',import.meta.url),'utf8'),match=html.match(/DEFAULT='([^']+)'\.split\(' '\)/);
if(!match)throw Error('Default watchlist not found');
const symbols=match[1].split(' '),duplicates=symbols.filter((s,i)=>symbols.indexOf(s)!==i),invalid=symbols.filter(s=>!/^[A-Z0-9^=.-]{1,20}$/.test(s));
const result={count:symbols.length,unique:new Set(symbols).size,duplicates,invalid,pass:symbols.length===90&&!duplicates.length&&!invalid.length,symbols};
console.log(JSON.stringify(result,null,2));if(!result.pass)process.exitCode=1;
