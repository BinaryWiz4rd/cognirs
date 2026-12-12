/**
 * Published Control / ADHD reference values for the metrics shown on the Results page,
 * and the helpers that turn them into a reference bar.
 *
 * IMPORTANT
 * - A group with no published value for a metric is simply left out; the bar then prints
 *   "no reference found for this metric" for that group.
 * - The samples differ in age, task version and group definition from your participant, so the
 *   bars are descriptive context, not clinical norms and not a diagnosis.
 * - CPT-AX, n-back and Trail Making have no comparable published values for these task versions,
 *   so they carry no reference bars (see docs/TECHNICAL.md, section 6.3).
 */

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
    kolodny2017: {
        citation: 'Kolodny, T., Mevorach, C., &amp; Shalev, L. (2017). <em>Cortex</em>, <em>88</em>, 173–185. https://doi.org/10.1016/j.cortex.2016.12.012',
        sample:   '20 healthy adults, rare- and prevalent-No-go runs; group means only (SD not reported).',
    },
    kolodny2020: {
        citation: 'Kolodny, T., et al. (2020). <em>NeuroImage: Clinical</em>, <em>25</em>, 102119. https://doi.org/10.1016/j.nicl.2019.102119',
        sample:   'Section 3.1: 37 adults with ADHD (mean age 26.6), same rare/prevalent-No-go task.',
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
        // Differences of the group means in Table 2 (841 - 772 and 999 - 880); the paper gives no SD for them.
        entry('Interference effect (RT)', s.interferenceRT, { ...ms, min0: false, control: meanOnly(69, K, n), adhd: meanOnly(119, K, n) }),
        // 5.0 - 3.6 and 9.9 - 4.8 percentage points.
        entry('Interference effect (errors)',
            finite(s.interferenceError) ? s.interferenceError * 100 : null,
            { unit: ' pp', decimals: 1, dir: 'lower', min0: false, control: meanOnly(1.4, K, n), adhd: meanOnly(5.1, K, n) }),
    ];
}

function goNoGoEntries(results) {
    const s = summarizeGoNoGo(results);
    if (!s.trials) return [];
    const C17 = 'kolodny2017';
    const A20 = 'kolodny2020';
    const pct = { unit: '%', decimals: 1, dir: 'lower' };
    const ms  = { unit: 'ms', decimals: 0, dir: 'lower' };
    const rate = (c) => (c.nogo ? c.commissionRate * 100 : null);

    return [
        entry('Commission errors (rare No-Go)',      rate(s.rare),      { ...pct, control: meanOnly(4, C17, 20),   adhd: norm(7.6, 5.7, A20, 37) }),
        entry('Commission errors (prevalent No-Go)', rate(s.prevalent), { ...pct, control: meanOnly(0.4, C17, 20), adhd: norm(1.0, 1.2, A20, 37) }),
        entry('Mean Go RT (rare No-Go)',      s.rare.meanRT,      { ...ms, control: meanOnly(493, C17, 20), adhd: norm(524, 77, A20, 37) }),
        entry('Mean Go RT (prevalent No-Go)', s.prevalent.meanRT, { ...ms, control: meanOnly(539, C17, 20), adhd: norm(586, 79, A20, 37) }),
        entry('RT variability (rare No-Go)',      s.rare.sdRT,      { ...ms, control: meanOnly(62, C17, 20), adhd: norm(82.3, 34.2, A20, 37) }),
        entry('RT variability (prevalent No-Go)', s.prevalent.sdRT, { ...ms, control: meanOnly(56, C17, 20), adhd: norm(81.9, 34.3, A20, 37) }),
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
        // 3.6 % errors on congruent and 9.6 % on incongruent trials (mostly-congruent list).
        entry('Congruent accuracy',   pct(s.accuracyCong),   { ...acc, control: meanOnly(96.4, B) }),
        entry('Incongruent accuracy', pct(s.accuracyIncong), { ...acc, control: meanOnly(90.4, B) }),
        entry('Task rule congruency effect', s.trce,       { ...ms, control: meanOnly(64, B) }),
        entry('Switch cost',                 s.switchCost, { ...ms, control: meanOnly(43, B) }),
    ];
}

const BUILDERS = {
    'stroop':         (t) => stroopEntries(t.results ?? []),
    'go-no-go':       (t) => goNoGoEntries(t.results ?? []),
    'digit-span':     (t) => digitSpanEntries(t.results ?? [], t.config),
    'bcst':           (t) => bcstEntries(t.results ?? []),
    'task-switching': (t) => taskSwitchingEntries(t.results ?? []),
};

export function buildMetricReferences(test) {
    const build = BUILDERS[test?.testId];
    const out = new Map();
    if (!build) return out;
    for (const spec of build(test)) {
        if (spec) out.set(spec.label, spec);
    }
    return out;
}

/**
 * Compares a value with the Control group. z > 0 means "worse than the Control mean".
 * Returns UNRATED when the Control group has no mean or no SD.
 */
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

/**
 * Axis range and tick positions that contain the individual value, both group means and their +/- SD.
 */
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