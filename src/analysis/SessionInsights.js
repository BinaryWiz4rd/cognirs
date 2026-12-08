/**
 * Builds a plain-language summary of a finished session:
 * per-area performance indicators (strong / typical / needs work),
 * improvement tips and, when fNIRS data exist, a hemodynamic interpretation.
 *
 * IMPORTANT: the thresholds below are fixed rule-of-thumb ranges for the
 * simplified tasks used in COGNIRS. They are NOT clinical norms and carry no
 * age / sex adjustment. The output is descriptive, never diagnostic.
 */

import { DataUtils }                from '../utils/DataUtils.js';
import { computeDPrime }            from '../tasks/taskRegistry.js';
import { summarizeDigitSpan }       from '../tasks/DigitSpanTask.js';
import { summarizeBcst }            from '../tasks/BergCardSortingTask.js';
import { summarizeTaskSwitching }   from '../tasks/CuedTaskSwitchingTask.js';
import { analyzeHemodynamics, RESPONSE_EFFECT_SIZE } from './HemodynamicAnalysis.js';

export const LEVEL = { STRONG: 'strong', TYPICAL: 'typical', WEAK: 'weak' };

const TIPS = {
    stroop:
        'Practise tasks with conflicting cues, trim multitasking and try short mindfulness-based attention exercises. Slow down slightly on conflicting items to protect accuracy.',
    inhibition:
        'Use a deliberate "pause - check - respond" habit, train with stop-signal or go/no-go practice and add regular aerobic exercise; avoid working under heavy time pressure.',
    sustained:
        'Work in focused blocks with short breaks (e.g. 25 / 5 min), remove distractions, protect sleep and keep regular aerobic activity to reduce the late-session drop.',
    nback:
        'Practise n-back variants progressively, use chunking and silent rehearsal, and offload details to notes so working memory is kept for the hard part of a task.',
    digitForward:
        'Group digits into chunks (e.g. 3-3-4), rehearse them aloud or silently and link them to meaningful patterns.',
    digitBackward:
        'Picture the sequence visually and read it back from the end; practise with short sequences first and grow the length gradually.',
    flexibility:
        'Practise task-switching (alternating rules or categories), plan the next step before moving and learn new skills that require changing strategy.',
    speed:
        'Aerobic exercise, enough sleep and short visual-scanning practice tend to help processing speed.',
};

const KEEP = 'Good result! Keep it up with regular practice.';

function grade(value, { strong, weak, higherIsBetter = true }) {
    if (value === null || value === undefined || !Number.isFinite(value)) return null;
    if (higherIsBetter) {
        if (value >= strong) return LEVEL.STRONG;
        if (value < weak)    return LEVEL.WEAK;
    } else {
        if (value <= strong) return LEVEL.STRONG;
        if (value > weak)    return LEVEL.WEAK;
    }
    return LEVEL.TYPICAL;
}

/** worst of several grades; strong only if all are strong. */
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

function splitThirds(arr) {
    const n = arr.length;
    const cut = (i) => Math.floor((i * n) / 3);
    return [arr.slice(cut(0), cut(1)), arr.slice(cut(2), n)];
}

function indicatorStroop(t) {
    const r = t.results ?? [];
    if (!r.length) return null;
    const acc = pctOf(r.filter((x) => x.correct).length, r.length);
    const rtOf = (list) => DataUtils.mean(validRTs(list.filter((x) => x.correct && !x.timedOut)));
    const c = rtOf(r.filter((x) => x.congruent));
    const i = rtOf(r.filter((x) => !x.congruent));
    const interference = c !== null && i !== null ? i - c : null;
    const level = combine([
        grade(acc, { strong: 95, weak: 85 }),
        grade(interference, { strong: 100, weak: 200, higherIsBetter: false }),
    ]);
    return {
        id: 'stroop', area: 'Selective attention & interference control', domain: 'Attention & Inhibition',
        testIds: ['stroop'], level,
        detail: `accuracy ${fmtPct(acc)}${interference !== null ? `, interference ${Math.round(interference)} ms` : ''}`,
        tip: TIPS.stroop,
    };
}

function indicatorGoNoGo(t) {
    const r = t.results ?? [];
    const nogo = r.filter((x) => !x.isGo);
    const go = r.filter((x) => x.isGo);
    if (!nogo.length) return null;
    const commission = pctOf(nogo.filter((x) => x.commission).length, nogo.length);
    const omission = pctOf(go.filter((x) => x.omission).length, go.length);
    const level = combine([
        grade(commission, { strong: 15, weak: 30, higherIsBetter: false }),
        grade(omission, { strong: 5, weak: 15, higherIsBetter: false }),
    ]);
    return {
        id: 'go-no-go', area: 'Response inhibition', domain: 'Attention & Inhibition',
        testIds: ['go-no-go'], level,
        detail: `commission errors ${fmtPct(commission)}, omissions ${fmtPct(omission)}`,
        tip: TIPS.inhibition,
    };
}

function indicatorCpt(t) {
    const r = t.results ?? [];
    const targets = r.filter((x) => x.isTarget);
    const non = r.filter((x) => !x.isTarget);
    if (!targets.length) return null;
    const hit = pctOf(targets.filter((x) => x.correct).length, targets.length);
    const fa = pctOf(non.filter((x) => x.falseAlarm).length, non.length);
    const [early, late] = splitThirds(r);
    const accEarly = pctOf(early.filter((x) => x.correct).length, early.length);
    const accLate = pctOf(late.filter((x) => x.correct).length, late.length);
    const decrement = accEarly !== null && accLate !== null ? accEarly - accLate : null;
    const level = combine([
        grade(hit, { strong: 90, weak: 75 }),
        grade(fa, { strong: 10, weak: 25, higherIsBetter: false }),
        grade(decrement, { strong: 5, weak: 12, higherIsBetter: false }),
    ]);
    return {
        id: 'cpt', area: 'Sustained attention & vigilance', domain: 'Attention & Inhibition',
        testIds: ['cpt'], level,
        detail: `hits ${fmtPct(hit)}, false alarms ${fmtPct(fa)}${decrement !== null ? `, late-session change ${decrement > 0 ? '−' : '+'}${Math.abs(Math.round(decrement))} pp` : ''}`,
        tip: TIPS.sustained,
    };
}

function indicatorNBack(tests) {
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
    const thresholds = top.n >= 2 ? { strong: 2.0, weak: 1.0 } : { strong: 3.0, weak: 2.0 };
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
    // mean span against the community norms (taken fromWoods et al., 2011, Exp. 2):
    // forward 6.52 +- 1.00 (5th percentile 5.08); backward 4.91 ± 1.06 (about 3.25)
    return {
        id: `digit-${variant}`,
        area: forward ? 'Verbal short-term memory (digit span forward)' : 'Verbal working memory (digit span backward)',
        domain: 'Working Memory',
        testIds: [forward ? 'digit-fwd' : 'digit-bwd'],
        level: grade(ms, forward ? { strong: 7.0, weak: 5.1 } : { strong: 5.4, weak: 3.3 }),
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
            ? { time: r.totalTime / 1000, errors: r.uncorrectedErrors ?? r.errors ?? 0, cv: r.iirtv?.cv ?? null }
            : null;
    };
    const a = timeOf('A');
    const b = timeOf('B');
    if (!a && !b) return null;
    const out = [];
    if (a && b) {
        const ratio = b.time / a.time;
        const errs = a.errors + b.errors;
        out.push({
            id: 'tmt-flex', area: 'Cognitive flexibility (Trail Making B vs A)', domain: 'Executive Function',
            testIds: ['tmt-a', 'tmt-b'],
            level: combine([
                grade(ratio, { strong: 2.2, weak: 3.5, higherIsBetter: false }),
                grade(errs, { strong: 1, weak: 3, higherIsBetter: false }),
            ]),
            detail: `B/A time ratio ${ratio.toFixed(1)}, ${errs} error${errs === 1 ? '' : 's'}`
                + (Number.isFinite(b.cv) ? `, RT CV ${b.cv.toFixed(2)}` : ''),
            tip: TIPS.flexibility,
        });
    } else {
        const only = a ?? b;
        out.push({
            id: 'tmt-speed', area: 'Visuomotor processing speed (Trail Making)', domain: 'Executive Function',
            testIds: [a ? 'tmt-a' : 'tmt-b'],
            level: grade(only.errors, { strong: 1, weak: 3, higherIsBetter: false }),
            detail: `${only.time.toFixed(1)} s, ${only.errors} error${only.errors === 1 ? '' : 's'}`,
            tip: TIPS.speed,
        });
    }
    return out[0];
}

/**
 * Reference points: first-64-trial means of the museum sample in Fox et al. (2013), PLoS ONE 8(5): e63885,
 * Table 1 (total errors 30.8 %, perseverative errors 12.9 % SD 8.7). "Strong" is at the sample mean,
 * "needs work" about one SD above it. Not clinical norms.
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
            grade(persPct, { strong: 13, weak: 22, higherIsBetter: false }),
            grade(errPct,  { strong: 31, weak: 46, higherIsBetter: false }),
        ]),
        detail: `perseverative errors ${fmtPct(persPct)}, total errors ${fmtPct(errPct)}, ${s.categoriesCompleted} categor${s.categoriesCompleted === 1 ? 'y' : 'ies'} completed`,
        tip: TIPS.flexibility,
    };
}

/**
 * Reference points: Bugg & Braver (2016), Psychological Research 80(5), Experiment 1 (mostly congruent list):
 * task rule congruency effect ~64 ms, switch cost ~43 ms, error rate ~3.6 % congruent vs ~9.6 % incongruent.
 * "Strong" is at about the article mean; "needs work" is roughly double the TRCE or a clearly larger switch cost.
 * Not clinical norms.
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
            grade(acc,           { strong: 92,  weak: 80 }),
            grade(s.trce,        { strong: 65,  weak: 150, higherIsBetter: false }),
            grade(s.switchCost,  { strong: 45,  weak: 120, higherIsBetter: false }),
        ]),
        detail: parts.join(', '),
        tip: TIPS.flexibility,
    };
}

export function buildIndicators(tests = []) {
    const byId = (id) => tests.find((t) => t.testId === id);
    return [
        byId('stroop') ? indicatorStroop(byId('stroop')) : null,
        byId('go-no-go') ? indicatorGoNoGo(byId('go-no-go')) : null,
        byId('cpt') ? indicatorCpt(byId('cpt')) : null,
        indicatorNBack(tests),
        indicatorDigitSpan(tests, 'forward'),
        indicatorDigitSpan(tests, 'backward'),
        indicatorTrail(tests),
        byId('bcst') ? indicatorBcst(byId('bcst')) : null,
        byId('task-switching') ? indicatorTaskSwitching(byId('task-switching')) : null,
    ].filter((i) => i && i.level);
}

const PATTERN_TEXT = {
    activation:   'typical activation (HbO up, HbR down)',
    ambiguous:    'HbO up without a clear HbR drop (can reflect motion or systemic changes)',
    deactivation: 'HbO decrease (reduced engagement or deactivation)',
    none:         'no clear response',
};

const fmtD = (v) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}`;

function hemodynamicLines(h, indicators, tests) {
    const lines = [];
    const labelOf = (t) => t.name || tests.find((x) => x.testId === t.testId)?.name || t.testId;

    lines.push(h.baseline === 'rest'
        ? 'Responses are compared with the resting signal recorded before the first task.'
        : 'No usable resting period was recorded before the first task, so each task is compared with the average level of the whole session; only relative differences between tasks are meaningful.');

    const active = h.tests.filter((t) => t.pattern === 'activation');
    const best = [...h.tests].sort((a, b) => b.hboEffect - a.hboEffect)[0];
    lines.push(`${active.length} of ${h.tests.length} tasks showed a typical activation pattern. The strongest oxygenation increase was during "${labelOf(best)}" (HbO effect ${fmtD(best.hboEffect)} SD).`);

    const flat = h.tests.filter((t) => t.pattern === 'none' || t.pattern === 'deactivation');
    if (flat.length) {
        lines.push(`Little or no activation: ${flat.map((t) => `"${labelOf(t)}" (${PATTERN_TEXT[t.pattern]})`).join('; ')}.`);
    }
    const amb = h.tests.filter((t) => t.pattern === 'ambiguous');
    if (amb.length) {
        lines.push(`Treat with caution (${PATTERN_TEXT.ambiguous}): ${amb.map((t) => `"${labelOf(t)}"`).join(', ')}.`);
    }

    // Behaviour x hemodynamics
    const respOf = (id) => h.tests.find((t) => t.testId === id);
    for (const ind of indicators.filter((i) => i.level === LEVEL.WEAK)) {
        const resp = ind.testIds.map(respOf).filter(Boolean);
        if (!resp.length) continue;
        const mean = DataUtils.mean(resp.map((r) => r.hboEffect));
        if (mean >= RESPONSE_EFFECT_SIZE) {
            lines.push(`${ind.area}: weak performance despite a clear oxygenation increase - this can mean the task demanded high effort rather than low engagement.`);
        } else {
            lines.push(`${ind.area}: weak performance with little prefrontal activation - lower engagement or attention lapses may have contributed.`);
        }
    }

    if (h.nBackLoad) {
        lines.push(h.nBackLoad.increasing
            ? 'The HbO response grew with n-back load (1 to 2 to 3), the expected pattern for working-memory demand.'
            : h.nBackLoad.delta > 0
                ? 'The HbO response was higher at 3-back than at 1-back, but did not increase steadily with load.'
                : 'The HbO response did not rise with n-back load, which may indicate that the harder levels were not fully engaged or the signal was noisy.');
    }

    if (h.trend) {
        if (h.trend.delta <= -RESPONSE_EFFECT_SIZE) {
            lines.push(`Activation was lower in the later part of the session (${fmtD(h.trend.early)} → ${fmtD(h.trend.late)} SD), suggesting fatigue or falling engagement.`);
        } else if (h.trend.delta >= RESPONSE_EFFECT_SIZE) {
            lines.push('Activation increased towards the end of the session, which can reflect growing effort.');
        } else {
            lines.push('Activation stayed stable across the session.');
        }
    }

    if (h.channels.length >= 2) {
        const top = h.channels[0];
        const low = h.channels[h.channels.length - 1];
        lines.push(`Most responsive channel: Ch ${top.channel} (${fmtD(top.hboEffect)} SD); least responsive: Ch ${low.channel} (${fmtD(low.hboEffect)} SD).`);
    }
    return lines;
}

const REASON_TEXT = {
    'no-recording':       'No fNIRS recording is attached to this session.',
    'cleared-on-reload':  'Raw fNIRS samples were removed when the page was reloaded, so hemodynamic analysis is not available.',
    'no-samples':         'No fNIRS samples were recorded, so hemodynamic analysis is not available.',
    'no-task-windows':    'Task markers were not long enough or are missing, so hemodynamic analysis is not available.',
    'insufficient-signal':'The fNIRS signal during the tasks was too sparse or flat for analysis.',
};

export function buildSessionInsights(session) {
    const tests = session?.tests ?? [];
    const indicators = buildIndicators(tests);
    const strong = indicators.filter((i) => i.level === LEVEL.STRONG);
    const weak = indicators.filter((i) => i.level === LEVEL.WEAK);
    const typical = indicators.filter((i) => i.level === LEVEL.TYPICAL);

    let summary;
    if (!indicators.length) {
        summary = 'There were not enough completed trials to summarise performance.';
    } else {
        const parts = [`${indicators.length} performance areas were assessed: ${strong.length} strong, ${typical.length} typical and ${weak.length} needing attention.`];
        if (strong.length) parts.push(`Strongest: ${strong.slice(0, 3).map((i) => i.area.toLowerCase()).join('; ')}.`);
        if (weak.length) parts.push(`Main areas to work on: ${weak.slice(0, 3).map((i) => i.area.toLowerCase()).join('; ')}.`);
        if (!weak.length) parts.push('No area stood out as a weakness.');
        summary = parts.join(' ');
    }

    const hemo = analyzeHemodynamics(session?.fnirs);
    const hemodynamics = hemo.available
        ? { available: true, lines: hemodynamicLines(hemo, indicators, tests), data: hemo }
        : { available: false, message: REASON_TEXT[hemo.reason] ?? REASON_TEXT['no-recording'] };

    return { summary, indicators, strong, typical, weak, hemodynamics, keepMessage: KEEP };
}