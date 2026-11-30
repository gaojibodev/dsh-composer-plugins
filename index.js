/**
 * Host half: live context pressure plus session token cost.
 *
 * Pricing follows the published table: peak hours are Beijing time 09:00-12:00
 * and 14:00-18:00 on weekdays that are not holidays; everything else is the
 * off-peak half price. Each assistant message is priced with the timestamp of
 * its own request, so a session that spans both windows is charged correctly.
 *
 * Holiday coverage is an approximation: weekends plus rough ranges for 元旦,
 * 春节, 清明, 五一, 端午, 中秋 and 十一. Adjust HOLIDAYS when the calendar moves.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

/** One zstd frame per event, concatenated; frames are located by magic bytes. */
const MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);

/**
 * Where the session logs live. The plugin config's `sessionsRoot` wins; the
 * default is DSH's own home, which is what a stock install uses.
 */
function sessionsRootFor(config) {
  const configured = config?.sessionsRoot;
  if (typeof configured === 'string' && configured.trim()) return configured;
  return path.join(os.homedir(), '.dsh', 'sessions');
}

function readLog(file) {
  let raw;
  try { raw = fs.readFileSync(file); } catch { return []; }
  const events = [];
  let pos = 0;
  while (true) {
    const begin = raw.indexOf(MAGIC, pos);
    if (begin < 0) break;
    const next = raw.indexOf(MAGIC, begin + 4);
    const end = next < 0 ? raw.length : next;
    try {
      const text = zlib.zstdDecompressSync(raw.subarray(begin, end)).toString('utf8');
      for (const line of text.split('\n')) {
        if (!line.trim()) continue;
        try { events.push(JSON.parse(line)); } catch { /* torn tail */ }
      }
    } catch { /* unreadable frame */ }
    pos = end;
  }
  return events;
}

const RATES = {
  peak: { cachedInput: 0.04, input: 2, output: 8 },
  offPeak: { cachedInput: 0.02, input: 1, output: 4 },
};

const PER_MILLION = 1_000_000;
const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;

/** Inclusive [from, to] date ranges billed at the off-peak rate. */
const HOLIDAYS = [
  // 2026（国务院办公厅 2026 年放假安排）
  ['2026-01-01', '2026-01-03'], // 元旦 3 天
  ['2026-02-15', '2026-02-23'], // 春节 9 天
  ['2026-04-04', '2026-04-06'], // 清明 3 天
  ['2026-05-01', '2026-05-05'], // 劳动节 5 天
  ['2026-06-19', '2026-06-21'], // 端午 3 天
  ['2026-09-25', '2026-09-27'], // 中秋 3 天
  ['2026-10-01', '2026-10-07'], // 国庆 7 天
  // 2027
  ['2027-01-01', '2027-01-03'], // 元旦 3 天
  ['2027-02-05', '2027-02-13'], // 春节 9 天
  ['2027-04-03', '2027-04-05'], // 清明 3 天
  ['2027-05-01', '2027-05-05'], // 劳动节 5 天
  ['2027-06-09', '2027-06-09'], // 端午 1 天
  ['2027-09-15', '2027-09-15'], // 中秋 1 天
  ['2027-10-01', '2027-10-07'], // 国庆 7 天
];

/**
 * Weekend days that the State Council designates as working days (调休上班).
 * They behave like weekdays, so peak pricing applies inside the two windows.
 */
const MAKEUP_WORKDAYS = [
  '2026-01-04', // 元旦调休
  '2026-02-14', '2026-02-28', // 春节调休
  '2026-05-09', // 劳动节调休
  '2026-09-20', '2026-10-10', // 国庆调休
];

function beijingParts(timeMs) {
  const shifted = new Date(timeMs + BEIJING_OFFSET_MS);
  return {
    date: shifted.toISOString().slice(0, 10),
    day: shifted.getUTCDay(), // 0 = Sunday
    hour: shifted.getUTCHours() + shifted.getUTCMinutes() / 60,
  };
}

function isHoliday(date) {
  return HOLIDAYS.some(([from, to]) => date >= from && date <= to);
}

/** Peak = a working day inside one of the two published windows. */
function isPeak(timeMs) {
  if (!Number.isFinite(timeMs)) return false;
  const { date, day, hour } = beijingParts(timeMs);
  if (isHoliday(date)) return false;
  const weekend = day === 0 || day === 6;
  if (weekend && !MAKEUP_WORKDAYS.includes(date)) return false;
  return (hour >= 9 && hour < 12) || (hour >= 14 && hour < 18);
}

function priceTokens(tokens, timeMs) {
  const rate = isPeak(timeMs) ? RATES.peak : RATES.offPeak;
  return {
    cached: (tokens.cachedInputTokens / PER_MILLION) * rate.cachedInput,
    fresh: ((tokens.inputTokens + tokens.cacheWriteTokens) / PER_MILLION) * rate.input,
    output: (tokens.outputTokens / PER_MILLION) * rate.output,
  };
}

/** Sum recorded usage per assistant message, pricing each at its own time. */
function sumUsage(session) {
  const totals = {
    inputTokens: 0,
    cachedInputTokens: 0,
    cacheWriteTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    rounds: 0,
    peakRounds: 0,
  };
  let cost = 0;
  for (const event of session.ownEvents()) {
    if (event.type !== 'assistant/message') continue;
    const usage = event.data?.usage;
    if (!usage) continue;
    const slice = {
      inputTokens: Number(usage.inputTokens ?? 0),
      cachedInputTokens: Number(usage.cacheReadTokens ?? 0),
      cacheWriteTokens: Number(usage.cacheWriteTokens ?? 0),
      outputTokens: Number(usage.outputTokens ?? 0),
      reasoningTokens: Number(usage.reasoningTokens ?? 0),
    };
    totals.inputTokens += slice.inputTokens;
    totals.cachedInputTokens += slice.cachedInputTokens;
    totals.cacheWriteTokens += slice.cacheWriteTokens;
    totals.outputTokens += slice.outputTokens;
    totals.reasoningTokens += slice.reasoningTokens;
    totals.rounds += 1;
    if (isPeak(event.time)) totals.peakRounds += 1;
    const priced = priceTokens(slice, event.time);
    cost += priced.cached + priced.fresh + priced.output;
  }
  totals.cost = cost;
  return totals;
}

/** Reason reported by the most recent completed turn, e.g. 'max-tokens'. */
function lastTurnReason(session) {
  let reason = null;
  for (const event of session.ownEvents()) {
    if (event.type !== 'turn/end') continue;
    const kind = event.data?.reason?.kind;
    if (typeof kind === 'string') reason = kind;
  }
  return reason;
}

/**
 * True when the newest compaction is younger than the newest model call.
 *
 * `contextPressure` reports the context of the last *completed* request. The
 * compaction run is itself a request, so right after `/compact` the reading
 * still shows the pre-compaction size until the next turn runs.
 */
function staleAfterCompaction(session) {
  let lastAssistant = -1;
  let lastCompaction = -1;
  for (const event of session.ownEvents()) {
    if (event.type === 'assistant/message') lastAssistant = Math.max(lastAssistant, event.seq ?? -1);
    else if (event.type === 'compaction/summary') lastCompaction = Math.max(lastCompaction, event.seq ?? -1);
  }
  return lastCompaction > lastAssistant;
}

/** Start of today in Beijing time, as an epoch millisecond value. */
function startOfBeijingToday() {
  const now = new Date(Date.now() + BEIJING_OFFSET_MS);
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const d = now.getUTCDate();
  return Date.UTC(y, m, d) - BEIJING_OFFSET_MS;
}

/**
 * Sum today's spend across every session log on disk.
 *
 * Reading them costs a few milliseconds, and the client polls slowly, so the
 * result is cached for one minute.
 */
let todayCache = { at: 0, value: null };

function todaySpend(root) {
  if (Date.now() - todayCache.at < 60_000 && todayCache.value) return todayCache.value;

  const since = startOfBeijingToday();
  const totals = { cost: 0, outputTokens: 0, inputTokens: 0, rounds: 0 };

  // Layout is sessions/<workspace>/<session>/session.v4.jsonl.zstd; a bare
  // session directory is also accepted so an older root still counts.
  const files = [];
  let workspaceDirs = [];
  try { workspaceDirs = fs.readdirSync(root); } catch { return totals; }

  for (const workspace of workspaceDirs) {
    const workspacePath = path.join(root, workspace);
    let stat;
    try { stat = fs.statSync(workspacePath); } catch { continue; }
    if (!stat.isDirectory()) continue;

    const direct = path.join(workspacePath, 'session.v4.jsonl.zstd');
    if (fs.existsSync(direct)) { files.push(direct); continue; }

    let sessionDirs = [];
    try { sessionDirs = fs.readdirSync(workspacePath); } catch { continue; }
    for (const session of sessionDirs) {
      const file = path.join(workspacePath, session, 'session.v4.jsonl.zstd');
      if (fs.existsSync(file)) files.push(file);
    }
  }

  for (const file of files) {
    try {
      if (fs.statSync(file).mtimeMs < since) continue; // untouched today
    } catch { continue; }

    for (const event of readLog(file)) {
      if (event.type !== 'assistant/message') continue;
      if (!(event.time >= since)) continue;
      const usage = event.data?.usage;
      if (!usage) continue;
      const slice = {
        inputTokens: Number(usage.inputTokens ?? 0),
        cachedInputTokens: Number(usage.cacheReadTokens ?? 0),
        cacheWriteTokens: Number(usage.cacheWriteTokens ?? 0),
        outputTokens: Number(usage.outputTokens ?? 0),
      };
      const priced = priceTokens(slice, event.time);
      totals.cost += priced.cached + priced.fresh + priced.output;
      totals.outputTokens += slice.outputTokens;
      totals.inputTokens += slice.inputTokens + slice.cachedInputTokens + slice.cacheWriteTokens;
      totals.rounds += 1;
    }
  }

  todayCache = { at: Date.now(), value: totals };
  return totals;
}

export function apply(ctx, config) {
  const sessionsRoot = sessionsRootFor(config);
  ctx.inject(['webServer', 'sessions', 'tokenMeter'], (scope) => {
    scope.effect(() => scope.webServer.register({
      kind: 'exact',
      path: '/dsh-dock-stats/pressure',
      resource: async (request) => {
        const url = new URL(request.url);
        const id = url.searchParams.get('sessionId');
        if (!id) return Response.json({ ok: false, error: 'missing-session-id' }, { status: 400 });

        const session = scope.sessions.get(id);
        if (!session) return Response.json({ ok: false, error: 'no-live-session' }, { status: 404 });

        try {
          const pressure = scope.tokenMeter.contextPressure(session);
          const totals = sumUsage(session);
          return Response.json({
            ok: true,
            used: pressure?.pressureTokens ?? null,
            window: pressure?.contextWindow ?? null,
            stale: staleAfterCompaction(session),
            usage: { ...totals, peakNow: isPeak(Date.now()) },
            lastTurnReason: lastTurnReason(session),
          });
        } catch (error) {
          return Response.json(
            { ok: false, error: 'measure-failed', detail: String(error?.message ?? error) },
            { status: 500 },
          );
        }
      },
    }), 'dsh-dock-stats: pressure route');

    scope.effect(() => scope.webServer.register({
      kind: 'exact',
      path: '/dsh-dock-stats/today',
      resource: async () => Response.json({ ok: true, ...todaySpend(sessionsRoot) }),
    }), 'dsh-dock-stats: today route');
  });
}
