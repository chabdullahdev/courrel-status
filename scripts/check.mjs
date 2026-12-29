// Courrel status checker. Runs on GitHub Actions every 15 minutes (see .github/workflows/check.yml).
//
//   node scripts/check.mjs <checks.json> <status.json>
//
// Reads the list of services, checks each one from outside Courrel's servers, and updates status.json:
// the current state of every service, one uptime count per service per day (kept 90 days), and the
// outages it has seen (kept 90 days). No secrets: every address it checks is public.
//
// A service only counts as down when two tries in a row fail, 15 seconds apart, so one slow answer
// doesn't show up as an outage.

import { readFile, writeFile } from 'node:fs/promises';

const KEEP_DAYS = 90;
const TIMEOUT_MS = 10_000;
const RETRY_AFTER_MS = 15_000;
const SLOW_MS = 4_000;

const [checksPath, statusPath] = process.argv.slice(2);
if (!checksPath || !statusPath) {
  console.error('usage: node scripts/check.mjs <checks.json> <status.json>');
  process.exit(2);
}

const checks = JSON.parse(await readFile(checksPath, 'utf8'));
let state;
try {
  state = JSON.parse(await readFile(statusPath, 'utf8'));
} catch {
  state = {};
}
state.services ??= [];
state.days ??= {};
state.incidents ??= [];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function tryOnce(check) {
  const started = Date.now();
  try {
    const res = await fetch(check.url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'user-agent': 'courrel-status-checker (+https://status.courrel.com)', accept: '*/*' },
    });
    const ms = Date.now() - started;
    const body = await res.text();
    if (res.status < 200 || res.status >= 400) return { ok: false, ms, reason: `answered ${res.status}` };
    if (check.expectJson) {
      let json;
      try {
        json = JSON.parse(body);
      } catch {
        return { ok: false, ms, reason: 'answered with something other than JSON' };
      }
      for (const [k, v] of Object.entries(check.expectJson)) {
        if (json?.[k] !== v) return { ok: false, ms, reason: `reported "${String(json?.[k])}" instead of "${v}"` };
      }
    }
    return { ok: true, ms };
  } catch (err) {
    const ms = Date.now() - started;
    const name = err?.name ?? '';
    if (name === 'TimeoutError' || name === 'AbortError') return { ok: false, ms, reason: `gave no answer within ${TIMEOUT_MS / 1000} seconds` };
    return { ok: false, ms, reason: 'could not be reached' };
  }
}

async function run(check) {
  const first = await tryOnce(check);
  if (first.ok) return first;
  await sleep(RETRY_AFTER_MS);
  return tryOnce(check);
}

const now = new Date();
const nowIso = now.toISOString();
const today = nowIso.slice(0, 10);
const results = await Promise.all(checks.map(async (c) => ({ check: c, result: await run(c) })));

const previous = new Map(state.services.map((s) => [s.id, s]));
state.services = results.map(({ check, result }) => {
  const prev = previous.get(check.id);
  const status = result.ok ? (result.ms > SLOW_MS ? 'slow' : 'up') : 'down';
  const wasDown = prev?.status === 'down';
  const isDown = status === 'down';
  return {
    id: check.id,
    name: check.name,
    description: check.description,
    status,
    ms: result.ms,
    reason: result.ok ? undefined : result.reason,
    checked: nowIso,
    since: prev && wasDown === isDown && prev.since ? prev.since : nowIso,
  };
});

// One count per service per day: [checks that passed, checks run]. "Slow" still counts as up.
state.days[today] ??= {};
for (const { check, result } of results) {
  const d = (state.days[today][check.id] ??= [0, 0]);
  d[1] += 1;
  if (result.ok) d[0] += 1;
}

// Outages: open one when a service goes down, close it when it comes back.
for (const { check, result } of results) {
  const open = state.incidents.find((i) => i.service === check.id && !i.end);
  if (!result.ok && !open) {
    state.incidents.push({ id: `${check.id}-${nowIso}`, service: check.id, name: check.name, start: nowIso, end: null, reason: result.reason });
  } else if (result.ok && open) {
    open.end = nowIso;
  } else if (!result.ok && open) {
    open.reason = result.reason;
  }
}

// Forget anything older than 90 days, and services no longer in checks.json.
const cutoff = new Date(now.getTime() - KEEP_DAYS * 86_400_000).toISOString().slice(0, 10);
for (const day of Object.keys(state.days)) if (day < cutoff) delete state.days[day];
const ids = new Set(checks.map((c) => c.id));
state.incidents = state.incidents.filter((i) => ids.has(i.service) && (!i.end || i.end.slice(0, 10) >= cutoff));

state.updated = nowIso;
state.intervalMinutes = 15;
state.keepDays = KEEP_DAYS;

await writeFile(statusPath, JSON.stringify(state) + '\n');

for (const s of state.services) console.log(`${s.status.padEnd(4)}  ${String(s.ms).padStart(5)} ms  ${s.name}${s.reason ? ` (${s.reason})` : ''}`);
