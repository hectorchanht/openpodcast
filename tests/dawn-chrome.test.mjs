// scripts/dawn-chrome.mjs is a CI gate: it must never pass unless the fetched component ran and said OK.
// The download is faked, so these tests need no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/dawn-chrome.mjs', import.meta.url));
const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');

function run(component, { status = 200, args = [] } = {}) {
  const stub = `globalThis.fetch = async () => new Response(${JSON.stringify(component)}, { status: ${status} });`;
  const preload = 'data:text/javascript;base64,' + Buffer.from(stub).toString('base64');
  return spawnSync(process.execPath, ['--import', preload, script, ...args], { encoding: 'utf8' });
}

test('passes when the component says OK; defaults to `check` on this repo', () => {
  const r = run("console.log('dawn-chrome: OK', JSON.stringify(process.argv.slice(2)))");
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes(JSON.stringify(['check', root])), r.stdout);
});

test('fails when the component cannot be fetched', () => {
  const r = run("console.log('dawn-chrome: OK')", { status: 503 });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /HTTP 503/);
});

test('fails when the component exits 0 without saying OK', () => {
  const r = run('');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /did not run/);
});

test('passes on the exit code and output of a failing component', () => {
  const r = run("console.error('drift in header'); process.exit(3)");
  assert.equal(r.status, 3);
  assert.match(r.stderr, /drift in header/);
});

test('fails when the component crashes or is killed', () => {
  assert.notEqual(run("throw new Error('boom')").status, 0);
  assert.notEqual(run("process.kill(process.pid, 'SIGKILL')").status, 0);
});

test('sync does not need the OK line', () => {
  assert.equal(run("console.log('synced')", { args: ['sync'] }).status, 0);
});
