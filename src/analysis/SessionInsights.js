/**
 * Builds a short, plain-language summary of a finished session:
 * per-area performance indicators (good / average / to work on), one-line tips for the weak areas
 * and, when real fNIRS samples exist, a brief hemodynamic interpretation.
 * In simulation mode no samples are recorded, so no hemodynamic analysis is produced.
 *
 * IMPORTANT: the cut-offs come from src/analysis/Cutoffs.js (published healthy-control values, with a
 * child set for participants aged 12 or younger). They are for the simplified tasks used in COGNIRS,
 * are NOT clinical norms and carry no sex adjustment. The output is descriptive, never diagnostic.
 */

import { computeDPrime }            from '../tasks/taskRegistry.js';
import { summarizeDigitSpan }       from '../tasks/DigitSpanTask.js';
import { summarizeBcst }            from '../tasks/BergCardSortingTask.js';
import { summarizeTaskSwitching }   from '../tasks/CuedTaskSwitchingTask.js';
import { summarizeGoNoGo }          from '../tasks/GoNoGoTask.js';
import { summarizeStroop }          from '../tasks/StroopTask.js';
import { analyzeHemodynamics, RESPONSE_EFFECT_SIZE } from './HemodynamicAnalysis.js';
import { switchingIndices } from './TrailMakingMetrics.js';
import { getCutoff }        from './Cutoffs.js';

export const LEVEL = { STRONG: 'strong', TYPICAL: 'typical', WEAK: 'weak' };

const TIPS = {
    stroop:        'Slow down slightly on conflicting items and practise tasks with competing cues.',
    inhibition:    'Use a "pause - check - respond" habit and practise go/no-go or stop-signal tasks.',
    nback:         'Practise n-back step by step; chunk items and rehearse them silently.',
    digitForward:  'Group digits into chunks (e.g. 3-3-4) and rehearse them.',
    digitBackward: 'Picture the sequence and read it back from the end; start with short lists.',
    flexibility:   'Practise alternating rules or categories and plan the next step before switching.',
    speed:         'Regular aerobic exercise, enough sleep and short visual-scanning practice help speed.',
};

const KEEP = 'Good result! Keep it up.';

function grade(value, spec) {
    if (!spec || value === null || value === undefined || !Number.isFinite(value)) return null;
    const { strong, weak = null, higherIsBetter = true } = spec;
    const hasWeak = Number.isFinite(weak);
    if (higherIsBetter) {
        if (value >= strong) return LEVEL.STRONG;
        if (hasWeak && value < weak) return LEVEL.WEAK;
    } else {
        if (value <= strong) return LEVEL.STRONG;
        if (hasWeak && value > weak) return LEVEL.WEAK;
    }
    return LEVEL.TYPICAL;
}

function combine(levels) {
    const valid = levels.filter(Boolean);
    if (!valid.length) return null;
    if (valid.includes(LEVEL.WEAK)) return LEVEL.WEAK;
    if (valid.every((l) => l === LEVEL.STRONG)) return LEVEL.STRONG;
    return LEVEL.TYPICAL;
}

function validRTs(arr) {
    return arr
        .filter((r) => Number.isFinite(r.reactionTime) && r.reactionTime > 0)
        .map((r) => r.reactionTime);
}

const pctOf = (n, d) => (d > 0 ? (n / d) * 100 : null);
const fmtPct = (v) => (v === null ? '—' : `${Math.round(v)}%`);

function indicatorStroop(t) {
    const s = summarizeStroop(t.results ?? []);
    if (!s.trials) return null;
    const acc = s.accuracy * 100;
    const interference = s.interferenceRT;
    const level = combine([
        grade(acc, getCutoff('stroop.accuracy')),
        grade(interference, getCutoff('stroop.interferenceRT')),
    ]);
    return {
        id: 'stroop', area: 'Selective attention & interference control', domain: 'Attention & Inhibitory Control',
        testIds: ['stroop'], level,
        detail: `accuracy ${fmtPct(acc)}${interference !== null ? `, interference ${Math.round(interference)} ms vs. neutral` : ''}`,
        tip: TIPS.stroop,
    };
}

function indicatorGoNoGo(t, age) {
    const s = summarizeGoNoGo(t.results ?? []);
    // (Kolodny et al., 2020)
    const source = s.rare.nogo ? s.rare : s.all;
    if (!source.nogo) return null;
    const commission = pctOf(source.commissions, source.nogo);
    const omission = pctOf(s.all.omissions, s.all.go);
    // Only graded for children (Vaurio et al., 2009). No paper gives
    // healthy-adult commission rates (Kolodny et al., 2020 tested adults with ADHD only), so adults are not graded;
    // omissions have no published healthy reference and are only reported.
    const level = grade(commission, getCutoff('gonogo.commission', { age }));
    return {
        id: 'go-no-go', area: 'Response inhibition', domain: 'Attention & Inhibitory Control',
        testIds: ['go-no-go'], level,
        detail: `commission errors ${fmtPct(commission)}${s.rare.nogo ? ' (rare No-Go)' : ''}, omissions ${fmtPct(omission)}`,
        tip: TIPS.inhibition,
    };
}

function indicatorNBack(tests, age) {
    const nb = tests
        .filter((t) => t.testId === 'n-back')
        .map((t) => ({ n: t.config?.n ?? 2, results: t.results ?? [] }))
        .filter((t) => t.results.length)
        .sort((a, b) => b.n - a.n);
    if (!nb.length) return null;
    const top = nb[0];
    const hits = top.results.filter((x) => x.hit).length;
    const misses = top.results.filter((x) => x.miss).length;
    const fas = top.results.filter((x) => x.falseAlarm).length;
    const crs = top.results.filter((x) => !x.isTarget && !x.falseAlarm).length;
    const dp = computeDPrime({ hits, misses, falseAlarms: fas, correctRejections: crs });
    if (dp === null) return null;
    const thresholds = getCutoff('nback.dprime', { age, n: top.n });   // null for adults: no published healthy d'
    return {
        id: 'n-back', area: 'Working memory updating (n-back)', domain: 'Working Memory',
        testIds: tests.filter((t) => t.testId === 'n-back').map((t) => `nback-${t.config?.n ?? 2}`),
        level: grade(dp, thresholds),
        detail: `d′ ${dp.toFixed(2)} at ${top.n}-back`,
        tip: TIPS.nback,
    };
}

function indicatorDigitSpan(tests, variant) {
    const t = tests.find((x) => x.testId === 'digit-span' && x.config?.variant === variant);
    if (!t || !(t.results ?? []).length) return null;
    const { ms, ml } = summarizeDigitSpan(t.results);
    if (ms === null) return null;
    const forward = variant === 'forward';
    // mean span against the community norms of Woods et al. (2011), Exp. 2
    return {
        id: `digit-${variant}`,
        area: forward ? 'Verbal short-term memory (digit span forward)' : 'Verbal working memory (digit span backward)',
        domain: 'Working Memory',
        testIds: [forward ? 'digit-fwd' : 'digit-bwd'],
        level: grade(ms, getCutoff(forward ? 'digit.forward' : 'digit.backward')),
        detail: `mean span ${ms.toFixed(2)} (max length ${ml})`,
        tip: forward ? TIPS.digitForward : TIPS.digitBackward,
    };
}

function indicatorTrail(tests) {
    const trail = tests.filter((t) => t.testId === 'trail-making');
    const timeOf = (v) => {
        const t = trail.find((x) => x.config?.variant === v);
        const r = t?.results?.[0];
        return Number.isFinite(r?.totalTime)
            ? { time: r.totalTime / 1000, errors: r.uncorrectedErrors ?? r.errors ?? 0, cv: r.iirtv?.cv ?? null, rec: r }
            : null;
    };
    const a = timeOf('A');
    const b = timeOf('B');
    if (!a && !b) return null;
    const out = [];
    if (a && b) {
        const ratio = b.time / a.time;
        const sw    = switchingIndices(a.rec, b.rec);
        const errs = a.errors + b.errors;
        out.push({
            id: 'tmt-flex', area: 'Cognitive flexibility (Trail Making B vs A)', domain: 'Executive Function',
            testIds: ['tmt-a', 'tmt-b'],
            level: grade(ratio, getCutoff('tmt.ratio')),
            detail: `B/A time ratio ${ratio.toFixed(2)}, ${errs} error${errs === 1 ? '' : 's'}`
                + (sw?.ratioMotorCorrected ? `, motor-corrected ratio ${sw.ratioMotorCorrected.toFixed(1)}` : '')
                + (Number.isFinite(b.cv) ? `, RT CV ${b.cv.toFixed(2)}` : ''),
            tip: TIPS.flexibility,
        });
    } else {
        const only = a ?? b;
        out.push({
            id: 'tmt-speed', area: 'Visuomotor processing speed (Trail Making)', domain: 'Executive Function',
            testIds: [a ? 'tmt-a' : 'tmt-b'],
            level: grade(only.time, getCutoff(a ? 'tmt.timeA' : 'tmt.timeB')),
            detail: `${only.time.toFixed(1)} s, ${only.errors} error${only.errors === 1 ? '' : 's'}`,
            tip: TIPS.speed,
        });
    }
    return out[0];
}

/**
 * Reference points: first-64-trial values of the museum sample in Fox et al. (2013), PLoS ONE 8(5): e63885, Table 1
 */
function indicatorBcst(t) {
    const r = t.results ?? [];
    if (r.length < 10) return null;
    const s = summarizeBcst(r);
    const errPct  = pctOf(s.errors, s.trials);
    const persPct = pctOf(s.perseverativeErrors, s.trials);
    return {
        id: 'bcst', area: 'Set-shifting & perseveration (Berg Card Sorting)', domain: 'Executive Function',
        testIds: ['bcst'],
        level: combine([
            grade(persPct, getCutoff('bcst.perseverative')),
            grade(errPct,  getCutoff('bcst.total')),
        ]),
        detail: `perseverative errors ${fmtPct(persPct)}, total errors ${fmtPct(errPct)}, ${s.categoriesCompleted} categor${s.categoriesCompleted === 1 ? 'y' : 'ies'} completed`,
        tip: TIPS.flexibility,
    };
}

/**
 * Reference points: Bugg & Braver (2016), Psychological Research 80(5), Experiment 1 (mostly congruent list):
 */
function indicatorTaskSwitching(t) {
    const r = t.results ?? [];
    if (r.length < 10) return null;
    const s = summarizeTaskSwitching(r);
    if (s.accuracy === null) return null;
    const acc = s.accuracy * 100;
    const parts = [`accuracy ${fmtPct(acc)}`];
    if (s.trce !== null)       parts.push(`congruency effect ${Math.round(s.trce)} ms`);
    if (s.switchCost !== null) parts.push(`switch cost ${Math.round(s.switchCost)} ms`);
    return {
        id: 'task-switching', area: 'Task switching & rule interference (Cued Task Switching)', domain: 'Executive Function',
        testIds: ['task-switching'],
        level: combine([
            grade(acc,           getCutoff('ts.accuracy')),
            grade(s.trce,        getCutoff('ts.trce')),
            grade(s.switchCost,  getCutoff('ts.switchCost')),
        ]),
        detail: parts.join(', '),
        tip: TIPS.flexibility,
    };
}

const SHORT_NAMES = {
    'stroop':         'Interference control (Stroop)',
    'go-no-go':       'Response inhibition (Go/No-Go)',
    'n-back':         'Working memory (n-back)',
    'digit-forward':  'Digit span forward',
    'digit-backward': 'Digit span backward',
    'tmt-flex':       'Flexibility (Trail Making)',
    'tmt-speed':      'Visuomotor speed (Trail Making)',
    'bcst':           'Set-shifting (Card Sorting)',
    'task-switching': 'Task switching',
};

export function buildIndicators(tests = [], age = null) {
    const byId = (id) => tests.find((t) => t.testId === id);
    return [
        byId('stroop') ? indicatorStroop(byId('stroop')) : null,
        byId('go-no-go') ? indicatorGoNoGo(byId('go-no-go'), age) : null,
        indicatorNBack(tests, age),
        indicatorDigitSpan(tests, 'forward'),
        indicatorDigitSpan(tests, 'backward'),
        indicatorTrail(tests),
        byId('bcst') ? indicatorBcst(byId('bcst')) : null,
        byId('task-switching') ? indicatorTaskSwitching(byId('task-switching')) : null,
    ].filter((i) => i && i.level).map((i) => ({ ...i, short: SHORT_NAMES[i.id] ?? i.area }));
}

const fmtD = (v) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}`;

function hemodynamicLines(h, tests) {
    const lines = [];
    const labelOf = (t) => t.name || tests.find((x) => x.testId === t.testId)?.name || t.testId;

    const active = h.tests.filter((t) => t.pattern === 'activation');
    const best = [...h.tests].sort((a, b) => b.hboEffect - a.hboEffect)[0];
    lines.push(`${active.length} of ${h.tests.length} tasks showed typical activation (HbO up, HbR down); strongest in "${labelOf(best)}" (${fmtD(best.hboEffect)} SD).`
        + (h.baseline === 'rest' ? '' : ' No rest period was recorded, so tasks are compared with the session average.'));

    const flat = h.tests.filter((t) => t.pattern !== 'activation');
    if (flat.length) {
        lines.push(`Little or unclear activation: ${flat.map((t) => `"${labelOf(t)}"`).join(', ')}.`);
    }

    if (h.trend && h.trend.delta <= -RESPONSE_EFFECT_SIZE) {
        lines.push('Activation dropped towards the end of the session, which may reflect fatigue.');
    }
    return lines;
}

const SIMULATED_TEXT = 'Simulation mode: no real fNIRS samples were recorded, so there is no hemodynamic analysis.';

const REASON_TEXT = {
    'no-recording':       'No fNIRS recording is attached to this session, so there is no hemodynamic analysis.',
    'cleared-on-reload':  'The raw fNIRS samples were removed when the page was reloaded, so there is no hemodynamic analysis.',
    'no-samples':         'No fNIRS samples were recorded, so there is no hemodynamic analysis.',
    'no-task-windows':    'Task markers are missing or too short, so there is no hemodynamic analysis.',
    'insufficient-signal':'The fNIRS signal during the tasks was too sparse or flat to analyse.',
};

export function buildSessionInsights(session) {
    const tests = session?.tests ?? [];
    const indicators = buildIndicators(tests, session?.participant?.age ?? null);
    const strong = indicators.filter((i) => i.level === LEVEL.STRONG);
    const weak = indicators.filter((i) => i.level === LEVEL.WEAK);
    const typical = indicators.filter((i) => i.level === LEVEL.TYPICAL);

    let summary;
    if (!indicators.length) {
        summary = 'Not enough completed trials to summarise performance.';
    } else {
        const focus = weak.length
            ? `Main areas to work on: ${weak.slice(0, 3).map((i) => i.short.toLowerCase()).join('; ')}.`
            : 'No clear weak area.';
        summary = `${strong.length} good, ${typical.length} average, ${weak.length} to work on (${indicators.length} areas). ${focus}`;
    }

    let hemodynamics;
    if (session?.fnirs?.source?.simulated) {
        hemodynamics = { available: false, simulated: true, message: SIMULATED_TEXT };
    } else {
        const hemo = analyzeHemodynamics(session?.fnirs);
        hemodynamics = hemo.available
            ? { available: true, lines: hemodynamicLines(hemo, tests), data: hemo }
            : { available: false, message: REASON_TEXT[hemo.reason] ?? REASON_TEXT['no-recording'] };
    }

    return { summary, indicators, strong, typical, weak, hemodynamics, keepMessage: KEEP };
}
