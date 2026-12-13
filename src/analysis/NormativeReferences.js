/**
 * Published Control / ADHD reference values for the metrics shown on the Results page,
 * plus the helpers that turn them into a "per-metric dual-track" reference bar.
 *
 * IMPORTANT
 * - A group with no published value for a metric is simply left out; the bar then prints
 *   "no reference found for this metric" for that group.
 * - The samples differ in age, task version and group definition from your participant, so the
 *   bars are descriptive context, not clinical norms and not a diagnosis.
 * - Participants aged 12 or younger get child references where a child sample exists (Go/No-Go
 *   commission errors and Go RT, n-back d'); for them the adult Go/No-Go bars are left out.
 * - CPT-AX has no comparable published values for this task version, so it carries no reference
 *   bars (see docs/TECHNICAL.md, section 6.3).
 */

import { computeDPrime }          from '../tasks/taskRegistry.js';
import { ageBandOf }              from './Cutoffs.js';
import { summarizeStroop }        from '../tasks/StroopTask.js';
import { summarizeGoNoGo }        from '../tasks/GoNoGoTask.js';
import { summarizeDigitSpan }     from '../tasks/DigitSpanTask.js';
import { summarizeBcst }          from '../tasks/BergCardSortingTask.js';
import { summarizeTaskSwitching } from '../tasks/CuedTaskSwitchingTask.js';

export const STATUS = {
    NORMAL:     'normal',      // inside Control mean +/- 1 SD, or better than the Control mean
    BORDERLINE: 'borderline',  // 1-2 SD on the worse side of the Control mean
    OUTSIDE:    'outside',     // more than 2 SD on the worse side
    UNRATED:    'unrated',     // no Control SD (or no Control mean) to judge against
};

export const SOURCES = {
    king2007: {
        citation: 'King, J. A., et al. (2007). <em>Behavioral and Brain Functions</em>, <em>3</em>, 42. https://doi.org/10.1186/1744-9081-3-42',
        sample:   'Table 2: 22 adults with persistent ADHD vs. 22 matched healthy controls (18-45 y), same 4-colour manual Stroop paradigm. SD = SEM × √22.',
    },
    kolodny2020: {
        citation: 'Kolodny, T., et al. (2020). <em>NeuroImage: Clinical</em>, <em>25</em>, 102119. https://doi.org/10.1016/j.nicl.2019.102119',
        sample: 'Sections 2.1 & 3.1: 37 adults with ADHD (mean age 26.6, 19-34 y), same rare/prevalent-No-go task. No healthy control group.',
    },
    vaurio2009: {
        citation: 'Vaurio, R. G., Simmonds, D. J., &amp; Mostofsky, S. H. (2009). <em>Neuropsychologia</em>, <em>47</em>(12), 2389–2396. https://doi.org/10.1016/j.neuropsychologia.2009.01.022',
        sample:   'Table 2, simple Go/No-go task (3:1 Go to No-go): 83 healthy children vs. 57 children with ADHD, 8-13 y.',
    },
    yan2023: {
        citation: 'Yan, X., &amp; Huang-Pollock, C. (2023). <em>Research on Child and Adolescent Psychopathology</em>, <em>51</em>(10), 1497–1509. https://doi.org/10.1007/s10802-023-01080-x',
        sample:   'Table 1: letter n-back, 99 trials per level: 32 healthy children vs. 46 children with ADHD, 8-12 y.',
    },
    fishburn2014: {
        citation: 'Fishburn, F. A., et al. (2014). <em>Frontiers in Human Neuroscience</em>, <em>8</em>, 76. https://doi.org/10.3389/fnhum.2014.00076',
        sample: 'Subjects & Results: 16 healthy young adults recruited (18-24 y; n = 11 in behavioral paired comparisons, t(10)), letter n-back; mean RT of correct trials, group means only. No ADHD group.',
    },
    zhao2026: {
        citation: 'Zhao, S., et al. (2026). <em>npj Digital Medicine</em>. https://doi.org/10.1038/s41746-026-02346-6',
        sample: 'Study 1, Table 2: 194 English-speaking healthy adults (mean age 31.60), digital 25-node Trail Making on a touch device. No ADHD group.',
    },
    woods2011: {
        citation: 'Woods, D. L., et al. (2011). <em>Journal of Clinical and Experimental Neuropsychology</em>, <em>33</em>(1), 101–111. https://doi.org/10.1080/13803395.2010.493149',
        sample:   'Experiment 2: community sample of adults (mean span, not clinically screened). No ADHD group.',
    },
    fox2013: {
        citation: 'Fox, C. J., et al. (2013). <em>PLoS ONE</em>, <em>8</em>(5), e63885. https://doi.org/10.1371/journal.pone.0063885',
        sample:   'Table 1: museum-visitor sample, first 64 trials (not clinically screened). No ADHD group.',
    },
    bugg2016: {
        citation: 'Bugg, J. M., &amp; Braver, T. S. (2016). <em>Psychological Research</em>, <em>80</em>(5), 860–876. https://doi.org/10.1007/s00426-015-0686-5',
        sample:   'Experiment 1, mostly-congruent list: healthy undergraduates; means only. No ADHD group.',
    },
};

const round1 = (v) => Math.round(v * 10) / 10;

/** Group norm from a mean and an SD printed in the paper. */
const norm = (mean, sd, src, n = null) => ({ mean, sd, n, src, sdDerived: false });

/** Group norm from a mean and a standard error of the mean: SD = SEM x sqrt(n). */
const normSem = (mean, sem, n, src) => ({ mean, sd: round1(sem * Math.sqrt(n)), n, src, sdDerived: true });

/** Group norm from a mean only (the paper gives no spread). */
const meanOnly = (mean, src, n = null) => ({ mean, sd: null, n, src, sdDerived: false });

const finite = (v) => typeof v === 'number' && Number.isFinite(v);

function entry(label, value, { unit = '', decimals, dir, min0 = true, control = null, adhd = null }) {
    if (!finite(value) || (!control && !adhd)) return null;
    return { label, value, unit, decimals, dir, min0, control, adhd };
}

function stroopEntries(results) {
    const s = summarizeStroop(results);
    if (!s.trials) return [];
    const K = 'king2007';
    const n = 22;
    const err = (c) => (c.trials ? c.errorRate * 100 : null);
    const err1 = { unit: '%', decimals: 1, dir: 'lower' };
    const ms   = { unit: 'ms', decimals: 0, dir: 'lower' };

    return [
        entry('Error rate (neutral)',     err(s.neutral),     { ...err1, control: normSem(3.6, 1.3, n, K), adhd: normSem(4.8, 1.9, n, K) }),
        entry('Error rate (congruent)',   err(s.congruent),   { ...err1, control: normSem(2.3, 0.7, n, K), adhd: normSem(4.3, 1.5, n, K) }),
        entry('Error rate (incongruent)', err(s.incongruent), { ...err1, control: normSem(5.0, 1.6, n, K), adhd: normSem(9.9, 2.0, n, K) }),
        entry('Mean RT (neutral)',        s.neutral.meanRT,     { ...ms, control: normSem(772, 30, n, K), adhd: normSem(880, 37, n, K) }),
        entry('Mean RT (congruent)',      s.congruent.meanRT,   { ...ms, control: normSem(741, 32, n, K), adhd: normSem(863, 41, n, K) }),
        entry('Mean RT (incongruent)',    s.incongruent.meanRT, { ...ms, control: normSem(841, 27, n, K), adhd: normSem(999, 45, n, K) }),
        // Differences of the group means in Table 2; the paper gives no SD for them.
        entry('Interference effect (RT)', s.interferenceRT, { ...ms, min0: false, control: meanOnly(69, K, n), adhd: meanOnly(119, K, n) }),
        entry('Interference effect (errors)',
            finite(s.interferenceError) ? s.interferenceError * 100 : null,
            { unit: ' pp', decimals: 1, dir: 'lower', min0: false, control: meanOnly(1.4, K, n), adhd: meanOnly(5.1, K, n) }),
    ];
}

function goNoGoEntries(results, age = null) {
    const s = summarizeGoNoGo(results);
    if (!s.trials) return [];
    if (ageBandOf(age) === 'child') {
        const V = 'vaurio2009';
        return [
            entry('Commission errors (rare No-Go)', s.rare.nogo ? s.rare.commissionRate * 100 : null,
                { unit: '%', decimals: 1, dir: 'lower', control: norm(29, 19, V, 83), adhd: norm(38, 20, V, 57) }),
            entry('Mean Go RT (rare No-Go)', s.rare.meanRT,
                { unit: 'ms', decimals: 0, dir: 'lower', control: norm(395.6, 109.5, V, 83), adhd: norm(401.6, 85.0, V, 57) }),
        ];
    }
    const A20 = 'kolodny2020';
    const pct = { unit: '%', decimals: 1, dir: 'lower' };
    const ms  = { unit: 'ms', decimals: 0, dir: 'lower' };
    const rate = (c) => (c.nogo ? c.commissionRate * 100 : null);

    // Section 3.1 of Kolodny et al. (2020): adults with ADHD only, so these bars have no Control track.
    return [
        entry('Commission errors (rare No-Go)',      rate(s.rare),      { ...pct, adhd: norm(7.6, 5.7, A20, 37) }),
        entry('Commission errors (prevalent No-Go)', rate(s.prevalent), { ...pct, adhd: norm(1.0, 1.2, A20, 37) }),
        entry('Mean Go RT (rare No-Go)',      s.rare.meanRT,      { ...ms, adhd: norm(524, 77, A20, 37) }),
        entry('Mean Go RT (prevalent No-Go)', s.prevalent.meanRT, { ...ms, adhd: norm(586, 79, A20, 37) }),
        entry('RT variability (rare No-Go)',      s.rare.sdRT,      { ...ms, adhd: norm(82.3, 34.2, A20, 37) }),
        entry('RT variability (prevalent No-Go)', s.prevalent.sdRT, { ...ms, adhd: norm(81.9, 34.3, A20, 37) }),
    ];
}

function digitSpanEntries(results, config) {
    const s = summarizeDigitSpan(results);
    if (!s.trials || !finite(s.ms)) return [];
    const forward = config?.variant !== 'backward';
    return [
        entry('Mean span (MS)', s.ms, {
            unit: '', decimals: 2, dir: 'higher',
            control: forward ? norm(6.52, 1.00, 'woods2011') : norm(4.91, 1.06, 'woods2011'),
        }),
    ];
}

function bcstEntries(results) {
    const s = summarizeBcst(results);
    if (!s.trials) return [];
    const pct = { unit: '%', decimals: 1, dir: 'lower' };
    return [
        entry('Total errors',        (s.errors / s.trials) * 100,              { ...pct, control: norm(30.8, 14.8, 'fox2013') }),
        entry('Perseverative errors', (s.perseverativeErrors / s.trials) * 100, { ...pct, control: norm(12.9, 8.7, 'fox2013') }),
    ];
}

function taskSwitchingEntries(results) {
    const s = summarizeTaskSwitching(results);
    if (s.accuracy === null) return [];
    const B = 'bugg2016';
    const ms = { unit: 'ms', decimals: 0, dir: 'lower', min0: false };
    const acc = { unit: '%', decimals: 1, dir: 'higher', min0: false };
    const pct = (v) => (finite(v) ? v * 100 : null);
    return [
        // Table 2 of Bugg Braver(2016)
        entry('Congruent accuracy',   pct(s.accuracyCong),   { ...acc, control: meanOnly(96.4, B) }),
        entry('Incongruent accuracy', pct(s.accuracyIncong), { ...acc, control: meanOnly(89.3, B) }),
        entry('Task rule congruency effect', s.trce,       { ...ms, control: meanOnly(64, B) }),
        entry('Switch cost',                 s.switchCost, { ...ms, control: meanOnly(43, B) }),
    ];
}

// Yan & Huang-Pollock (2023), Table 1
const NBACK_CHILD = {
    1: { control: [2.74, 0.92], adhd: [2.37, 1.02] },
    2: { control: [1.40, 0.47], adhd: [1.00, 0.61] },
    3: { control: [0.93, 0.45], adhd: [0.55, 0.56] },
};
// Fishburn et al. (2014)
const NBACK_ADULT_RT = { 1: 559, 2: 665, 3: 800 };

function nBackEntries(results, config, age = null) {
    if (!results.length) return [];
    const n = Math.min(3, Math.max(1, Number(config?.n) || 1));
    const hits = results.filter((r) => r.hit);
    if (ageBandOf(age) === 'child') {
        const dp = computeDPrime({
            hits: hits.length,
            misses: results.filter((r) => r.miss).length,
            falseAlarms: results.filter((r) => r.falseAlarm).length,
            correctRejections: results.filter((r) => !r.isTarget && !r.falseAlarm).length,
        });
        const ref = NBACK_CHILD[n];
        return [entry('d′ (sensitivity)', dp, {
            unit: '', decimals: 2, dir: 'higher', min0: false,
            control: norm(ref.control[0], ref.control[1], 'yan2023', 32),
            adhd:    norm(ref.adhd[0],    ref.adhd[1],    'yan2023', 46),
        })];
    }
    const rts = hits.map((r) => r.reactionTime).filter((v) => finite(v) && v > 0);
    const meanRT = rts.length ? rts.reduce((a, b) => a + b, 0) / rts.length : null;
    return [entry('Mean RT (hits)', meanRT, {
        unit: 'ms', decimals: 0, dir: 'lower', control: meanOnly(NBACK_ADULT_RT[n], 'fishburn2014', 11),
    })];
}

function trailEntries(results, config) {
    const time = results?.[0]?.totalTime;
    if (!finite(time)) return [];
    // Zhao et al. (2026), Study 1, Table 2 (English healthy adults, N = 194)
    const ref = config?.variant === 'B' ? norm(29.01, 11.54, 'zhao2026', 194)
        : config?.variant === 'A' ? norm(20.28, 9.24, 'zhao2026', 194) : null;
    if (!ref) return [];
    return [entry('Completion time', time / 1000, { unit: ' s', decimals: 1, dir: 'lower', control: ref })];
    }

const BUILDERS = {
    'stroop':         (t) => stroopEntries(t.results ?? []),
    'go-no-go':       (t, age) => goNoGoEntries(t.results ?? [], age),
    'n-back':         (t, age) => nBackEntries(t.results ?? [], t.config, age),
    'trail-making':   (t) => trailEntries(t.results ?? [], t.config),
    'digit-span':     (t) => digitSpanEntries(t.results ?? [], t.config),
    'bcst':           (t) => bcstEntries(t.results ?? []),
    'task-switching': (t) => taskSwitchingEntries(t.results ?? []),
};

export function buildMetricReferences(test, participant = null) {
    const build = BUILDERS[test?.testId];
    const out = new Map();
    if (!build) return out;
    for (const spec of build(test, participant?.age ?? null)) {
        if (spec) out.set(spec.label, spec);
    }
    return out;
}

export function classifyAgainstControl(value, control, dir) {
    if (!finite(value) || !control || !finite(control.mean) || !finite(control.sd) || control.sd <= 0) {
        return STATUS.UNRATED;
    }
    const z = dir === 'higher' ? (control.mean - value) / control.sd : (value - control.mean) / control.sd;
    if (z <= 1) return STATUS.NORMAL;
    if (z <= 2) return STATUS.BORDERLINE;
    return STATUS.OUTSIDE;
}

export function formatReferenceValue(v, { unit = '', decimals = 1 } = {}) {
    if (!finite(v)) return '—';
    const num = v.toFixed(decimals);
    if (unit === '%') return `${num}%`;
    if (unit === 'ms') return `${num} ms`;
    if (unit) return `${num}${unit}`;
    return num;
}

function niceStep(rough) {
    const pow = 10 ** Math.floor(Math.log10(rough));
    const f = rough / pow;
    const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10;
    return nice * pow;
}

export function computeAxis(spec) {
    const pts = [spec.value];
    for (const g of [spec.control, spec.adhd]) {
        if (!g) continue;
        pts.push(g.mean);
        if (finite(g.sd)) pts.push(g.mean - g.sd, g.mean + g.sd);
    }
    let lo = Math.min(...pts);
    let hi = Math.max(...pts);
    const span = hi - lo || Math.abs(hi) || 1;
    lo -= span * 0.12;
    hi += span * 0.12;
    if (spec.min0 && lo < 0) lo = 0;

    const step = niceStep((hi - lo) / 5);
    const ticks = [];
    for (let t = Math.ceil(lo / step) * step; t <= hi + step * 1e-9; t += step) {
        ticks.push(Math.round(t / step) * step);
    }
    return { lo, hi, step, ticks };
}