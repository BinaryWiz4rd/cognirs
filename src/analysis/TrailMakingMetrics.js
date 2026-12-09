/**
 * Pure analysis helpers for the cursor-based Trail Making Test.
 * All times are DOMHighResTimeStamp milliseconds, all positions canvas pixels.
 * Trajectory = { t: number[], x: number[], y: number[] } (sorted by t).
 */

import { DataUtils } from '../utils/DataUtils.js';

const hypot = Math.hypot;

export function interItemRTs(reachAbs) {
    return reachAbs.slice(1).map((t, i) => t - reachAbs[i]);
}

export function iirtv(values) {
    const v    = (values ?? []).filter((x) => Number.isFinite(x));
    const mean = DataUtils.mean(v);
    const sd   = DataUtils.std(v);
    return { n: v.length, meanMs: mean, sdMs: sd, cv: mean && sd !== null ? sd / mean : null };
}

export function resampleTrajectory(traj, hz = 60) {
    const n = traj?.t?.length ?? 0;
    if (n < 2) return null;
    const dt = 1000 / hz;
    const t = [];
    const x = [];
    const y = [];
    let j = 0;
    for (let tt = traj.t[0]; tt <= traj.t[n - 1]; tt += dt) {
        while (j < n - 2 && traj.t[j + 1] < tt) j++;
        const span = traj.t[j + 1] - traj.t[j];
        const a    = span > 0 ? Math.min(1, Math.max(0, (tt - traj.t[j]) / span)) : 0;
        t.push(tt);
        x.push(traj.x[j] + a * (traj.x[j + 1] - traj.x[j]));
        y.push(traj.y[j] + a * (traj.y[j + 1] - traj.y[j]));
    }
    return t.length >= 2 ? { t, x, y, dt } : null;
}

export function samplingStats(traj) {
    const n = traj?.t?.length ?? 0;
    if (n < 2) return { n, medianHz: null, maxGapMs: null };
    const gaps = traj.t.slice(1).map((t, i) => t - traj.t[i]).filter((g) => g > 0);
    const med  = DataUtils.median(gaps);
    return { n, medianHz: med ? 1000 / med : null, maxGapMs: Math.max(...gaps) };
}

function pointSegDist(px, py, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    const u  = l2 ? Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / l2)) : 0;
    return hypot(px - (a.x + u * dx), py - (a.y + u * dy));
}

export function pathDeviation(rs, nodes, reachAbs) {
    if (!rs || nodes.length < 2 || reachAbs.length < 2) return null;
    let cum = 0, area = 0, actual = 0, ideal = 0, count = 0;
    const segments = [];

    for (let i = 0; i < Math.min(nodes.length, reachAbs.length) - 1; i++) {
        const a = nodes[i];
        const b = nodes[i + 1];
        const L = hypot(b.x - a.x, b.y - a.y);
        if (!L) continue;
        const ux = (b.x - a.x) / L;
        const uy = (b.y - a.y) / L;
        let sCum = 0, sArea = 0, sLen = 0, sN = 0, prev = null;

        for (let k = 0; k < rs.t.length; k++) {
            if (rs.t[k] < reachAbs[i] || rs.t[k] > reachAbs[i + 1]) continue;
            const rx = rs.x[k] - a.x;
            const ry = rs.y[k] - a.y;
            const s  = rx * ux + ry * uy;
            const h  = -rx * uy + ry * ux;
            sCum += pointSegDist(rs.x[k], rs.y[k], a, b);
            sN++;
            if (prev) {
                sArea += 0.5 * (Math.abs(h) + Math.abs(prev.h)) * Math.abs(s - prev.s);
                sLen  += hypot(rs.x[k] - prev.x, rs.y[k] - prev.y);
            }
            prev = { s, h, x: rs.x[k], y: rs.y[k] };
        }
        if (sN < 2) continue;
        cum += sCum; area += sArea; actual += sLen; ideal += L; count += sN;
        segments.push({ from: i, to: i + 1, meanDeviationPx: sCum / sN, areaPx2: sArea, lengthRatio: sLen / L });
    }
    if (!count) return null;
    return {
        cumulativeDistancePx: cum,
        meanDeviationPx:      cum / count,
        integratedAreaPx2:    area,
        actualLengthPx:       actual,
        idealLengthPx:        ideal,
        lengthRatio:          actual / ideal,
        segments,
    };
}

export function segmentMeanSpeed(rs, t0, t1) {
    if (!rs || !(t1 > t0)) return null;
    let len = 0, prev = null;
    for (let k = 0; k < rs.t.length; k++) {
        if (rs.t[k] < t0 || rs.t[k] > t1) continue;
        if (prev !== null) len += hypot(rs.x[k] - rs.x[prev], rs.y[k] - rs.y[prev]);
        prev = k;
    }
    return prev === null ? null : len / (t1 - t0);
}

/** its the cursor speed (px/ms) per sample, 3-point moving average */
export function smoothedSpeed(rs) {
    const n = rs.t.length;
    const speed = new Array(n).fill(0);
    for (let k = 1; k < n; k++) speed[k] = hypot(rs.x[k] - rs.x[k - 1], rs.y[k] - rs.y[k - 1]) / rs.dt;
    return speed.map((_, k) => (speed[Math.max(0, k - 1)] + speed[k] + speed[Math.min(n - 1, k + 1)]) / 3);
}

function confirmRuns(raw, minRun) {
    const out = new Array(raw.length);
    let cur = null;
    let i = 0;
    while (i < raw.length) {
        let j = i;
        while (j + 1 < raw.length && raw[j + 1] === raw[i]) j++;
        if (cur === null || (raw[i] !== cur && j - i + 1 >= minRun)) cur = raw[i];
        for (let k = i; k <= j; k++) out[k] = cur;
        i = j + 1;
    }
    return out;
}

/**
 * Search / Travel / Hesitation segmentation (Juantorena et al., 2026, after Lara-Garduno et al., 2022).
 * travel: speed > threshold; search: slow, inside a target or before any travel since the last target;
 * hesitation: slow, outside targets, right after a travel state.
 */
export function segmentStates(rs, nodes, { thresholdPxPerMs, nodeRadiusPx = 22, minRun = 5 } = {}) {
    if (!rs || !Number.isFinite(thresholdPxPerMs)) return null;
    const n = rs.t.length;
    const smooth = smoothedSpeed(rs);

    const raw = new Array(n);
    let travelSinceTarget = false;
    for (let k = 0; k < n; k++) {
        const inside = nodes.some((p) => hypot(rs.x[k] - p.x, rs.y[k] - p.y) <= nodeRadiusPx);
        if (smooth[k] > thresholdPxPerMs) { raw[k] = 'travel'; travelSinceTarget = true; }
        else if (inside)                  { raw[k] = 'search'; travelSinceTarget = false; }
        else                              { raw[k] = travelSinceTarget ? 'hesitation' : 'search'; }
    }
    const labels = confirmRuns(raw, minRun);

    const out = {};
    for (const s of ['search', 'travel', 'hesitation']) {
        out[s] = { timeMs: 0, distancePx: 0, meanSpeedPxPerMs: null, episodes: 0, maxDurationMs: 0 };
    }
    let transitions = 0, runStart = 0;
    for (let k = 0; k < n; k++) {
        const s = out[labels[k]];
        s.timeMs += rs.dt;
        if (k > 0) s.distancePx += hypot(rs.x[k] - rs.x[k - 1], rs.y[k] - rs.y[k - 1]);
        const endOfRun = k === n - 1 || labels[k + 1] !== labels[k];
        if (endOfRun) {
            s.episodes++;
            s.maxDurationMs = Math.max(s.maxDurationMs, (k - runStart + 1) * rs.dt);
            if (k < n - 1) transitions++;
            runStart = k + 1;
        }
    }
    for (const s of Object.values(out)) s.meanSpeedPxPerMs = s.timeMs ? s.distancePx / s.timeMs : null;
    return { thresholdPxPerMs, minRun, transitions, ...out };
}

/**
 * Cursor-based motor-inhibition proxy (from Linari et al., 2022, which uses gaze fixations).
 * A "detection" is a dwell: >= minRun consecutive slow samples (speed <= threshold) inside the
 * capture zone of an uncompleted target, the cursor is like ananalogue of a fixation. It is correct if the
 * target is next in sequence, false otherwise. Displacement toward the target is measured
 * 50-300 ms after dwell onset, normalised by the distance at onset and clipped to [-1, 1]
 * (1 = target position). index = mean(correct) - mean(false); larger = more inhibition.
 * Passing a target at speed, or pausing on top of it (distance < minDistancePx), is not a detection.
 */
export function motorInhibition(rs, nodes, reachAbs, {
    thresholdPxPerMs, minRun = 5, captureRadiusPx = 90, minDistancePx = 0, windowMs = [50, 300],
} = {}) {
    if (!rs || !nodes.length || !Number.isFinite(thresholdPxPerMs)) return null;
    const speed = smoothedSpeed(rs);
    const run   = new Array(nodes.length).fill(0);
    const fired = new Array(nodes.length).fill(false);
    const acc   = { correct: [], false: [] };
    const steps = [];
    for (let u = windowMs[0]; u <= windowMs[1]; u += rs.dt) steps.push(Math.round(u / rs.dt));
    const last = steps[steps.length - 1];
    const expectedAt = (t) => reachAbs.filter((r) => r <= t).length;
    const clip = (v) => Math.max(-1, Math.min(1, v));

    for (let k = 0; k < rs.t.length; k++) {
        for (let j = 0; j < nodes.length; j++) {
            const d = hypot(nodes[j].x - rs.x[k], nodes[j].y - rs.y[k]);
            const slowNear = speed[k] <= thresholdPxPerMs && d <= captureRadiusPx && d >= minDistancePx;
            run[j] = slowNear ? run[j] + 1 : 0;
            if (!slowNear) fired[j] = false;
            if (run[j] !== minRun || fired[j]) continue;
            fired[j] = true;

            const k0 = k - minRun + 1;
            const expected = expectedAt(rs.t[k0]);
            const d0 = hypot(nodes[j].x - rs.x[k0], nodes[j].y - rs.y[k0]);
            if (j < expected || d0 < 1e-6 || k0 + last >= rs.t.length) continue;
            const ux = (nodes[j].x - rs.x[k0]) / d0;
            const uy = (nodes[j].y - rs.y[k0]) / d0;
            const disp = steps.map((st) =>
                clip(((rs.x[k0 + st] - rs.x[k0]) * ux + (rs.y[k0 + st] - rs.y[k0]) * uy) / d0));
            acc[j === expected ? 'correct' : 'false'].push(DataUtils.mean(disp));
        }
    }
    const mc = DataUtils.mean(acc.correct);
    const mf = DataUtils.mean(acc.false);
    return {
        thresholdPxPerMs, minRun, captureRadiusPx, minDistancePx, windowMs,
        nCorrect: acc.correct.length, nFalse: acc.false.length,
        meanDisplacementCorrect: mc, meanDisplacementFalse: mf,
        inhibitionIndex: mc !== null && mf !== null ? mc - mf : null,
    };
}

export function switchingIndices(a, b, connect2Ms = a?.baseline?.connect2Ms ?? b?.baseline?.connect2Ms ?? null) {
    if (!Number.isFinite(a?.totalTime) || !Number.isFinite(b?.totalTime)) return null;
    const A = a.totalTime, B = b.totalTime;
    const ratioOf = (x, y) => (Number.isFinite(x) && Number.isFinite(y) && y !== 0 ? x / y : null);
    return {
        difference: B - A,
        ratio: ratioOf(B, A),
        ratioMotorCorrected: connect2Ms && A - connect2Ms > 0 ? (B - connect2Ms) / (A - connect2Ms) : null,
        differenceOverConnect2: connect2Ms ? (B - A) / connect2Ms : null,
        cvDifference: Number.isFinite(b.iirtv?.cv) && Number.isFinite(a.iirtv?.cv) ? b.iirtv.cv - a.iirtv.cv : null,
        sdDifferenceMs: Number.isFinite(b.iirtv?.sdMs) && Number.isFinite(a.iirtv?.sdMs) ? b.iirtv.sdMs - a.iirtv.sdMs : null,
        hesitationMaxDurationRatio: ratioOf(b.states?.hesitation?.maxDurationMs, a.states?.hesitation?.maxDurationMs),
        stateTransitionsRatio: ratioOf(b.states?.transitions, a.states?.transitions),
        selfCorrectedDifference: (b.selfCorrectedErrors ?? 0) - (a.selfCorrectedErrors ?? 0),
        uncorrectedDifference:   (b.uncorrectedErrors ?? 0) - (a.uncorrectedErrors ?? 0),
    };
}