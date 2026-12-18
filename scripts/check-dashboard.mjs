// Exercise the production startup and static routes without binding a port,
// starting price alerts, or using any locally configured providers.
import assert from 'node:assert/strict';
import {readdir} from 'node:fs/promises';
import {Server} from 'node:http';
import {mock} from 'node:test';
import {SourceTextModule} from 'node:vm';

for (const key of Object.keys(process.env)) {
  if (key.startsWith('AUREUS_') || key.startsWith('APCA_')) delete process.env[key];
}
const listen = mock.method(Server.prototype, 'listen', function () { return this; });
await import('../server.mjs');
assert.equal(listen.mock.callCount(), 1, 'Expected dashboard server to start');
const {this: server, arguments: [port, host]} = listen.mock.calls[0];
assert.equal(host, '127.0.0.1');
const [handle] = server.listeners('request');
const assets = {};
async function collect(url) {
  const headers = {};
  let status, body;
  await handle({method:'GET', url, headers:{host:host+':'+port}}, {
    setHeader(key, value) { headers[key] = value; },
    writeHead(code, extra) { status = code; Object.assign(headers, extra); },
    end(value) { body = value.toString(); }
  });
  if (status === 404) return; // Server-only modules are intentionally private.
  assert.equal(status, 200, url);
  assets[url] = {headers, body};
}
for (const path of ['/', '/web/terminal.css', '/web/apex.svg', '/web/emerald-cut.svg', '/web/emerald-light.svg']) {
  await collect(path);
  assert.ok(assets[path], 'Missing dashboard asset '+path);
}
for (const dir of ['web', 'lib']) {
  for (const file of await readdir(new URL('../'+dir+'/', import.meta.url))) {
    if (file.endsWith('.mjs')) await collect('/'+dir+'/'+file);
  }
}

// Link the exact browser entry point, including named imports. Syntax checks
// alone cannot catch a module that lost an export during a merge.
const modules = new Map();
for (const [path, {body}] of Object.entries(assets)) {
  if (path !== '/' && !path.endsWith('.mjs')) continue;
  const source = path === '/' ? body.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1] : body;
  assert.ok(source, 'Missing dashboard module at '+path);
  modules.set(path, new SourceTextModule(source, {identifier:path}));
}
function resolve(specifier, parent) {
  const path = new URL(specifier, 'https://dashboard.test'+parent.identifier).pathname;
  assert.ok(modules.has(path), parent.identifier+' imports unavailable '+path);
  return modules.get(path);
}
for (const module of modules.values()) {
  if (module.status === 'unlinked') await module.link(resolve);
}
assert.ok(modules.get('/')?.status === 'linked', 'Dashboard did not link');
if (process.argv.includes('--assets')) process.stdout.write(JSON.stringify(assets));
