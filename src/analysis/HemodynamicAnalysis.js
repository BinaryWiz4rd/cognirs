/**
 * Task-evoked hemodynamic analysis of an fNIRS recording.
 *
 * Works on the recording stored in session.fnirs:
 *   samples: [{ channel, hbo, hbr, relativeTime (ms) }]
 *   markers: [{ type: 'TEST_START' | 'TEST_END', relativeTime (ms), payload: { testId } }]
 *
 * The concentration unit of the device is not assumed: every response is also
 * expressed as an effect size (Cohen's d-like: change / SD of the reference).
 * This is an exploratory, within-session analysis - not a clinical measure.
 */

import { DataUtils } from '../utils/DataUtils.js';

export const MIN_BASELINE_MS      = 2000;
export const MIN_SAMPLES_PER_WIN  = 10;
export const MIN_WINDOW_MS        = 3000;
export const RESPONSE_EFFECT_SIZE = 0.5;

function windowStats(samples, startMs, endMs) {
    const byChannel = new Map();
    for (const s of samples) {
        if (s.relativeTime < startMs || s.relativeTime > endMs) continue;
        if (!Number.isFinite(s.hbo) || !Number.isFinite(s.hbr)) continue;
        if (!byChannel.has(s.channel)) byChannel.set(s.channel, { hbo: [], hbr: [] });
        const bucket = byChannel.get(s.channel);
        bucket.hbo.push(s.hbo);
        bucket.hbr.push(s.hbr);
    }
    return byChannel;
}

/** Task windows has those paraneters: [{ testId, name, startMs, endMs }] from TEST_START / TEST_END markers. */
export function extractTaskWindows(markers = []) {
    const open = new Map();
    const windows = [];
    const sorted = [...markers]
        .filter((m) => m && (m.type === 'TEST_START' || m.type === 'TEST_END'))
        .sort((a, b) => a.relativeTime - b.relativeTime);

    for (const m of sorted) {
        const id = m.payload?.testId;
        if (!id) continue;
        if (m.type === 'TEST_START') {
            open.set(id, { testId: id, name: m.payload?.name ?? null, startMs: m.relativeTime });
        } else if (open.has(id)) {
            const w = open.get(id);
            open.delete(id);
            windows.push({ ...w, endMs: m.relativeTime });
        }
    }
    return windows;
}

function classify(dHbO, dHbR) {
    const thr = RESPONSE_EFFECT_SIZE;
    if (dHbO >= thr && dHbR <= -thr * 0.5) return 'activation';
    if (dHbO >= thr && dHbR > -thr * 0.5)  return 'ambiguous';
    if (dHbO <= -thr)                      return 'deactivation';
    return 'none';
}

/**
 * @returns {{ available: boolean, reason?: string, baseline?: string, tests?: Array,
 *             channels?: Array, nBackLoad?: object|null, trend?: object|null }}
 */
export function analyzeHemodynamics(fnirs) {
    const samples = fnirs?.samples ?? [];
    if (!fnirs) return { available: false, reason: 'no-recording' };
    if (fnirs.truncatedOnReload) return { available: false, reason: 'cleared-on-reload' };
    if (!samples.length) return { available: false, reason: 'no-samples' };

    const windows = extractTaskWindows(fnirs.markers)
        .filter((w) => w.endMs - w.startMs >= MIN_WINDOW_MS);
    if (!windows.length) return { available: false, reason: 'no-task-windows' };

    const firstStart = Math.min(...windows.map((w) => w.startMs));
    const preStats   = windowStats(samples, 0, firstStart);
    const preCount   = [...preStats.values()].reduce((n, b) => n + b.hbo.length, 0);
    const hasRest    = firstStart >= MIN_BASELINE_MS && preCount >= MIN_SAMPLES_PER_WIN;

    // this is eference level and spread per channel
    const ref = new Map();
    if (hasRest) {
        for (const [ch, b] of preStats) {
            ref.set(ch, {
                hbo: DataUtils.mean(b.hbo), hbr: DataUtils.mean(b.hbr),
                sdHbo: DataUtils.std(b.hbo), sdHbr: DataUtils.std(b.hbr),
            });
        }
    } else {
        const all = new Map();
        for (const w of windows) {
            for (const [ch, b] of windowStats(samples, w.startMs, w.endMs)) {
                if (!all.has(ch)) all.set(ch, { hbo: [], hbr: [] });
                all.get(ch).hbo.push(...b.hbo);
                all.get(ch).hbr.push(...b.hbr);
            }
        }
        for (const [ch, b] of all) {
            ref.set(ch, {
                hbo: DataUtils.mean(b.hbo), hbr: DataUtils.mean(b.hbr),
                sdHbo: DataUtils.std(b.hbo), sdHbr: DataUtils.std(b.hbr),
            });
        }
    }

    const channelAcc = new Map();
    const tests = [];

    for (const w of windows) {
        const stats = windowStats(samples, w.startMs, w.endMs);
        const dHbO = [];
        const dHbR = [];
        for (const [ch, b] of stats) {
            const r = ref.get(ch);
            if (!r || b.hbo.length < MIN_SAMPLES_PER_WIN) continue;
            const sdO = r.sdHbo > 1e-9 ? r.sdHbo : null;
            const sdR = r.sdHbr > 1e-9 ? r.sdHbr : null;
            if (!sdO || !sdR) continue;
            const o = (DataUtils.mean(b.hbo) - r.hbo) / sdO;
            const h = (DataUtils.mean(b.hbr) - r.hbr) / sdR;
            dHbO.push(o);
            dHbR.push(h);
            if (!channelAcc.has(ch)) channelAcc.set(ch, []);
            channelAcc.get(ch).push(o);
        }
        if (!dHbO.length) continue;
        const o = DataUtils.mean(dHbO);
        const h = DataUtils.mean(dHbR);
        tests.push({
            testId:   w.testId,
            name:     w.name,
            durationS: +((w.endMs - w.startMs) / 1000).toFixed(1),
            channels: dHbO.length,
            hboEffect: o,
            hbrEffect: h,
            pattern:  classify(o, h),
        });
    }

    if (!tests.length) return { available: false, reason: 'insufficient-signal' };

    const channels = [...channelAcc.entries()]
        .map(([channel, vals]) => ({ channel, hboEffect: DataUtils.mean(vals) }))
        .sort((a, b) => b.hboEffect - a.hboEffect);

    // Working-memory load sensitivity: HbO should not fall as n rises
    const nb = ['nback-1', 'nback-2', 'nback-3']
        .map((id) => tests.find((t) => t.testId === id));
    const nBackLoad = nb.every(Boolean)
        ? {
            values: nb.map((t) => t.hboEffect),
            increasing: nb[0].hboEffect < nb[1].hboEffect && nb[1].hboEffect < nb[2].hboEffect,
            delta: nb[2].hboEffect - nb[0].hboEffect,
        }
        : null;

    // here i analyse early vs late session (fatigue / reduced engagement)
    let trend = null;
    if (tests.length >= 4) {
        const half = Math.floor(tests.length / 2);
        const early = DataUtils.mean(tests.slice(0, half).map((t) => t.hboEffect));
        const late  = DataUtils.mean(tests.slice(-half).map((t) => t.hboEffect));
        trend = { early, late, delta: late - early };
    }

    return {
        available: true,
        baseline:  hasRest ? 'rest' : 'session',
        tests,
        channels,
        nBackLoad,
        trend,
    };
}