import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, sep} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {readDashboardAsset} from '../lib/dashboard-assets.mjs';

test('the server starts and the published dashboard module graph links', () => {
  const check = fileURLToPath(new URL('../scripts/check-dashboard.mjs', import.meta.url));
  execFileSync(process.execPath, ['--experimental-vm-modules', check], {timeout:15000});
});

test('a reused server reads new UI files and hashes the current inline script', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'apex-ui-'));
  t.after(() => rm(dir, {recursive:true, force:true}));
  const base = pathToFileURL(dir+sep);
  await mkdir(join(dir, 'web'));
  for (const version of ['first', 'second']) {
    const script = `\nconsole.log("${version}");\n`;
    const html = `<script type="module">${script}</script>`.replaceAll('\n', '\r\n');
    await writeFile(join(dir, 'index.html'), html);
    await writeFile(join(dir, 'web', 'terminal.mjs'), script);
    await writeFile(join(dir, 'web', 'terminal.css'), `/* ${version} */`);
    const hash = createHash('sha256').update(script).digest('base64');
    for (const path of ['/', '/index.html']) {
      const {body, headers} = await readDashboardAsset(path, base);
      assert.equal(body.toString(), html);
      assert.ok(headers['Content-Security-Policy'].includes(`'sha256-${hash}'`));
    }
    assert.equal((await readDashboardAsset('/web/terminal.mjs', base)).body.toString(), script);
    assert.equal((await readDashboardAsset('/web/terminal.css', base)).body.toString(), `/* ${version} */`);
  }
});

test('only dashboard files on the allowlist can be served', async () => {
  for (const path of ['/.env', '/server.mjs', '/web/../server.mjs', '/web/long-term-portfolio.mjs']) {
    assert.equal(await readDashboardAsset(path), null);
  }
});
