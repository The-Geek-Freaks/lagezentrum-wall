// Runs a chosen set of the fork's seed scripts on a schedule and keeps Redis fresh.
// Upstream runs all 314 seeders from a host cron job; this install has no Node on
// the host and needs only the keyless sources its wall views show.
//
// seeds.txt, one line per script:  <name> <every-minutes> [timeout-seconds]
//   <name> is the file name without "seed-" and ".mjs", e.g. "earthquakes".

import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPTS = join(HERE, '..', '..', 'scripts');
const LIST = join(HERE, 'seeds.txt');
const HEARTBEAT = '/tmp/seeder.heartbeat';
const DEFAULT_TIMEOUT_S = 600;
const TICK_MS = 60_000;

function readList() {
  const entries = [];
  for (const raw of readFileSync(LIST, 'utf8').split('\n')) {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) continue;
    const [name, every, timeout] = line.split(/\s+/);
    const minutes = Number(every);
    if (!/^[a-z0-9-]+$/.test(name) || !(minutes > 0)) {
      console.log(`[seeder] ignoring line: ${raw.trim()}`);
      continue;
    }
    const file = join(SCRIPTS, `seed-${name}.mjs`);
    if (!existsSync(file)) {
      console.log(`[seeder] no such seed script: ${name}`);
      continue;
    }
    entries.push({ name, file, everyMs: minutes * 60_000, timeoutS: Number(timeout) > 0 ? Number(timeout) : DEFAULT_TIMEOUT_S });
  }
  return entries;
}

function runSeed(entry) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(process.execPath, [entry.file], { cwd: join(SCRIPTS, '..'), stdio: ['ignore', 'pipe', 'pipe'] });
    let tail = '';
    const keep = (chunk) => { tail = (tail + chunk.toString()).slice(-600); };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
      setTimeout(() => child.kill('SIGKILL'), 15_000).unref();
    }, entry.timeoutS * 1000);
    child.on('close', (code) => {
      clearTimeout(timer);
      const seconds = ((Date.now() - started) / 1000).toFixed(1);
      const last = tail.trim().split('\n').pop()?.slice(0, 160) ?? '';
      let verdict = code === 0 ? 'OK' : 'FAIL';
      if (timedOut) verdict = 'TIMEOUT';
      else if (/skip|not set|missing.*key/i.test(last)) verdict = 'SKIP';
      console.log(`[seeder] ${entry.name} ${verdict} ${seconds}s${verdict === 'OK' ? '' : ` :: ${last}`}`);
      resolve(verdict);
    });
  });
}

const lastRun = new Map();

async function pass() {
  let entries;
  try {
    entries = readList();
  } catch (error) {
    console.log(`[seeder] cannot read ${LIST}: ${error.message}`);
    return;
  }
  for (const entry of entries) {
    const previous = lastRun.get(entry.name) ?? 0;
    if (Date.now() - previous < entry.everyMs) continue;
    lastRun.set(entry.name, Date.now());
    await runSeed(entry);
    writeFileSync(HEARTBEAT, String(Date.now()));
  }
  writeFileSync(HEARTBEAT, String(Date.now()));
}

console.log('[seeder] started');
for (;;) {
  await pass();
  await new Promise((resolve) => setTimeout(resolve, TICK_MS));
}
