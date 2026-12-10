import { StroopTask, summarizeStroop } from './StroopTask.js';
import { GoNoGoTask, summarizeGoNoGo }  from './GoNoGoTask.js';
import { ContinuousPerformanceTask } from './ContinuousPerformanceTask.js';
import { NBackTask }                 from './NBackTask.js';
import { DigitSpanTask, summarizeDigitSpan } from './DigitSpanTask.js';
import { CuedTaskSwitchingTask, summarizeTaskSwitching } from './CuedTaskSwitchingTask.js';
import { TrailMakingTask }           from './TrailMakingTask.js';
import { BergCardSortingTask, summarizeBcst } from './BergCardSortingTask.js';
import { DataUtils }                 from '../utils/DataUtils.js';

function pct(arr, predicate) {
    if (!arr.length) return '—';
    return `${Math.round((arr.filter(predicate).length / arr.length) * 100)}%`;
}

function validRTs(arr) {
    return arr
        .filter((r) => typeof r.reactionTime === 'number' && Number.isFinite(r.reactionTime) && r.reactionTime > 0)
        .map((r) => r.reactionTime);
}

function meanRT(arr) {
    const rts = validRTs(arr);
    return rts.length ? DataUtils.mean(rts) : null;
}

function stdRT(arr) {
    const rts = validRTs(arr);
    return rts.length >= 2 ? DataUtils.std(rts) : null;
}

export function inverseNormalCdf(p) {
    const a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02,
        1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00];
    const b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02,
        6.680131188771972e+01, -1.328068155288572e+01];
    const c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00,
        -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00];
    const d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00,
        3.754408661907416e+00];
    const pLow  = 0.02425;
    const pHigh = 1 - pLow;

    if (p <= 0 || p >= 1) return NaN;

    if (p < pLow) {
        const q = Math.sqrt(-2 * Math.log(p));
        return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
            ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    }
    if (p <= pHigh) {
        const q = p - 0.5;
        const r = q * q;
        return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q /
            (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
    }
    const q = Math.sqrt(-2 * Math.log(1 - p));
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
        ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
}

export function computeDPrime({ hits, misses, falseAlarms, correctRejections }) {
    const nTargets    = hits + misses;
    const nNonTargets = falseAlarms + correctRejections;
    if (nTargets <= 0 || nNonTargets <= 0) return null;

    const hitRate = (hits + 0.5) / (nTargets + 1);
    const faRate  = (falseAlarms + 0.5) / (nNonTargets + 1);
    return inverseNormalCdf(hitRate) - inverseNormalCdf(faRate);
}

/** here are AX-CPT indices (Park & Waldman, 2014). */
function cptIndices(trials) {
    const targets     = trials.filter((r) => r.isTarget);
    const nonTargets  = trials.filter((r) => !r.isTarget);
    const omissions   = targets.filter((r) => !r.correct).length;
    const commissions = nonTargets.filter((r) => r.falseAlarm).length;
    const counts = { omissions, commissions, targets: targets.length, nonTargets: nonTargets.length };
    if (!targets.length || !nonTargets.length) return { ...counts, dPrime: null, lnBeta: null };

    const zHit = inverseNormalCdf((targets.length - omissions + 0.5) / (targets.length + 1));
    const zFa  = inverseNormalCdf((commissions + 0.5) / (nonTargets.length + 1));
    return { ...counts, dPrime: zHit - zFa, lnBeta: (zFa ** 2 - zHit ** 2) / 2 };
}

function sampleSd(values) {
    const v = values.filter(Number.isFinite);
    if (v.length < 2) return null;
    const m = DataUtils.mean(v);
    return Math.sqrt(v.reduce((sum, x) => sum + (x - m) ** 2, 0) / (v.length - 1));
}

export function summarizeCpt(results) {
    const blockIds = [...new Set(results.map((r) => r.block).filter(Number.isFinite))];
    const blocks   = blockIds.map((id) => cptIndices(results.filter((r) => r.block === id)));
    const hitRTs   = validRTs(results.filter((r) => r.isTarget && r.correct));
    const meanHitRT = hitRTs.length ? DataUtils.mean(hitRTs) : null;
    const sdHitRT   = sampleSd(hitRTs);

    return {
        ...cptIndices(results),
        meanHitRT,
        sdHitRT,
        cv:            sdHitRT !== null && meanHitRT ? sdHitRT / meanHitRT : null,
        omissionsSd:   sampleSd(blocks.map((b) => (b.targets ? b.omissions : null))),
        commissionsSd: sampleSd(blocks.map((b) => (b.nonTargets ? b.commissions : null))),
        dPrimeSd:      sampleSd(blocks.map((b) => b.dPrime)),
        lnBetaSd:      sampleSd(blocks.map((b) => b.lnBeta)),
    };
}

export const TASK_REGISTRY = {
    'stroop': {
        label: 'Stroop Color–Word Test',
        create: (cfg) => new StroopTask(cfg),
        buildMetrics: (results) => {
            const s = summarizeStroop(results);
            const rate = (c) => (c.trials ? `${Math.round(c.errorRate * 100)}%` : '—');
            const pp   = (v) => (typeof v === 'number' ? `${v > 0 ? '+' : ''}${(v * 100).toFixed(1)} pp` : '—');
            const num  = (v) => (typeof v === 'number' ? v.toFixed(2) : '—');

            return [
                { label: 'Overall accuracy',            value: s.accuracy === null ? '—' : `${Math.round(s.accuracy * 100)}%` },
                { label: 'Error rate (neutral)',        value: rate(s.neutral) },
                { label: 'Error rate (congruent)',      value: rate(s.congruent) },
                { label: 'Error rate (incongruent)',    value: rate(s.incongruent) },
                { label: 'Mean RT (neutral)',           value: DataUtils.formatMs(s.neutral.meanRT),     note: 'Correct responses, 100–2000 ms' },
                { label: 'Mean RT (congruent)',         value: DataUtils.formatMs(s.congruent.meanRT),   note: 'Correct responses, 100–2000 ms' },
                { label: 'Mean RT (incongruent)',       value: DataUtils.formatMs(s.incongruent.meanRT), note: 'Correct responses, 100–2000 ms' },
                { label: 'Interference effect (RT)',    value: DataUtils.formatMs(s.interferenceRT),     note: 'RT incongruent − neutral' },
                { label: 'Interference effect (errors)', value: pp(s.interferenceError),                 note: 'Error rate incongruent − neutral' },
                { label: 'Facilitation effect (RT)',    value: DataUtils.formatMs(s.facilitationRT),     note: 'RT neutral − congruent' },
                { label: 'Interference rate',           value: num(s.interferenceRate),                  note: '(correct neutral − correct incongruent) ÷ correct neutral' },
                { label: 'RT variability (CV)',         value: num(s.cv),                                note: 'SD ÷ mean of valid RTs' },
                { label: 'Too slow',                    value: s.all.timeouts,                           note: 'No response within 2000 ms' },
            ];
        },
    },

    'go-no-go': {
        label: 'Go / No-Go Task',
        create: (cfg) => new GoNoGoTask(cfg),
        buildMetrics: (results) => {
            const s = summarizeGoNoGo(results);
            const count = (n, d) => (d > 0 ? `${n} / ${d} (${Math.round((n / d) * 100)}%)` : '—');

            return [
                { label: 'Commission errors (rare No-Go)',      value: count(s.rare.commissions, s.rare.nogo),           note: 'Presses on No-Go trials; main index of response inhibition' },
                { label: 'Commission errors (prevalent No-Go)', value: count(s.prevalent.commissions, s.prevalent.nogo), note: 'Same stimuli when No-Go is the common event' },
                { label: 'Omission errors',                     value: count(s.all.omissions, s.all.go),                 note: 'Missed Go responses' },
                { label: 'Mean Go RT (rare No-Go)',             value: DataUtils.formatMs(s.rare.meanRT),                note: 'Correct Go responses only' },
                { label: 'Mean Go RT (prevalent No-Go)',        value: DataUtils.formatMs(s.prevalent.meanRT),           note: 'Correct Go responses only' },
                { label: 'RT variability (rare No-Go)',         value: DataUtils.formatMs(s.rare.sdRT),                  note: 'SD of correct Go RTs' },
                { label: 'RT variability (prevalent No-Go)',    value: DataUtils.formatMs(s.prevalent.sdRT),             note: 'SD of correct Go RTs' },
                { label: 'Prevalence RT effect',                value: DataUtils.formatMs(s.prevalenceRtEffect),         note: 'RT prevalent − rare' },
            ];
        },
    },

    'cpt': {
        label: 'Continuous Performance Test',
        create: (cfg) => new ContinuousPerformanceTask(cfg),
        buildMetrics: (results) => {
            const s = summarizeCpt(results);
            const num = (v) => (v === null ? '—' : v.toFixed(2));

            return [
                { label: 'Omission errors',      value: `${s.omissions} / ${s.targets}`,      note: 'Missed A-X targets' },
                { label: 'Commission errors',    value: `${s.commissions} / ${s.nonTargets}`, note: 'Responses to non-targets' },
                { label: "d′ (sensitivity)",     value: num(s.dPrime) },
                { label: 'ln β (response bias)', value: num(s.lnBeta), note: 'Lower = more impulsive style' },
                { label: 'Omission SD',          value: num(s.omissionsSd),   note: 'Across blocks' },
                { label: 'Commission SD',        value: num(s.commissionsSd), note: 'Across blocks' },
                { label: 'd′ SD',                value: num(s.dPrimeSd),      note: 'Across blocks' },
                { label: 'ln β SD',              value: num(s.lnBetaSd),      note: 'Across blocks' },
                { label: 'Mean RT (hits)',       value: DataUtils.formatMs(s.meanHitRT) },
                { label: 'RT SD (hits)',         value: DataUtils.formatMs(s.sdHitRT) },
                { label: 'RT CV (hits)',         value: num(s.cv), note: 'SD ÷ mean' },
            ];
        },
    },

    'n-back': {
        label: 'N-Back Task',
        create: (cfg) => new NBackTask(cfg),
        buildMetrics: (results) => {
            const hits      = results.filter((r) => r.hit);
            const misses    = results.filter((r) => r.miss);
            const fas       = results.filter((r) => r.falseAlarm);
            const crs       = results.filter((r) => !r.isTarget && !r.falseAlarm);
            const totalTarg = hits.length + misses.length;
            const totalNon  = fas.length + crs.length;
            const hr        = totalTarg > 0 ? hits.length / totalTarg : null;
            const far       = totalNon > 0 ? fas.length / totalNon : null;
            const dpRaw     = computeDPrime({
                hits:              hits.length,
                misses:            misses.length,
                falseAlarms:       fas.length,
                correctRejections: crs.length,
            });
            const dp        = dpRaw === null ? '—' : dpRaw.toFixed(2);

            return [
                { label: 'Hit rate',            value: hr !== null ? `${Math.round(hr * 100)}%` : '—' },
                { label: 'False alarm rate',    value: far !== null ? `${Math.round(far * 100)}%` : '—' },
                { label: 'Misses',              value: misses.length },
                { label: "d′ (sensitivity)",    value: dp, note: 'Log-linear corrected; higher = better discrimination' },
                { label: 'Mean RT (hits)',      value: DataUtils.formatMs(meanRT(hits)) },
                { label: 'RT variability (SD)', value: DataUtils.formatMs(stdRT(hits)) },
            ];
        },
    },

    'digit-span': {
        label: 'Digit Span',
        create: (cfg) => new DigitSpanTask(cfg),
        buildMetrics: (results) => {
            const s = summarizeDigitSpan(results);
            if (!s.trials) {
                return ['Mean span (MS)', 'Maximum length (ML)', 'Two-error span (TE-ML)', 'Lists correct', 'Digit accuracy']
                    .map((label) => ({ label, value: '—' }));
            }
            return [
                { label: 'Mean span (MS)',         value: s.ms.toFixed(2), note: 'Length at which 50% of lists are correct (sub-digit precision)' },
                { label: 'Maximum length (ML)',    value: s.ml,            note: 'Longest list reported correctly' },
                { label: 'Two-error span (TE-ML)', value: s.teMl,          note: 'Longest list before two misses at one length (Wechsler-style)' },
                { label: 'Lists correct',          value: `${s.correct} / ${s.trials}` },
                { label: 'Digit accuracy',         value: `${Math.round(s.digitAccuracy * 100)}%`, note: 'Digits in the correct position (partial credit)' },
            ];
        },
    },

    'task-switching': {
        label: 'Cued Task Switching',
        create: (cfg) => new CuedTaskSwitchingTask(cfg),
        buildMetrics: (results) => {
            const s = summarizeTaskSwitching(results);
            const pctOrDash = (v) => (typeof v === 'number' ? `${Math.round(v * 100)}%` : '—');
            const msOrDash  = (v) => (typeof v === 'number' ? DataUtils.formatMs(v) : '—');

            return [
                { label: 'Overall accuracy',      value: pctOrDash(s.accuracy) },
                { label: 'Congruent accuracy',    value: pctOrDash(s.accuracyCong) },
                { label: 'Incongruent accuracy',  value: pctOrDash(s.accuracyIncong) },
                { label: 'Mean RT (congruent)',   value: msOrDash(s.rtCong) },
                { label: 'Mean RT (incongruent)', value: msOrDash(s.rtIncong) },
                { label: 'Task rule congruency effect', value: msOrDash(s.trce), note: 'RT incongruent − congruent' },
                { label: 'Switch cost',           value: msOrDash(s.switchCost), note: 'RT switch − repeat' },
                { label: 'Timeouts',              value: s.timeouts },
            ];
        },
    },

    'bcst': {
        label: 'Berg Card Sorting Test',
        create: (cfg) => new BergCardSortingTask(cfg),
        buildMetrics: (results) => {
            const s = summarizeBcst(results);
            if (!s.trials) {
                return [
                    'Categories completed', 'Total errors', 'Perseverative responses', 'Perseverative errors',
                    'Non-perseverative errors', 'Trials to 1st category', 'Failure to maintain set',
                    'Conceptual level responses', 'Learning to learn', 'Mean RT',
                ].map((label) => ({ label, value: '—' }));
            }
            const withPct = (n) => `${n} (${Math.round((n / s.trials) * 100)}%)`;

            return [
                { label: 'Categories completed',       value: `${s.categoriesCompleted} / ${s.categoriesExperienced}`, note: 'Completed / experienced' },
                { label: 'Total errors',               value: withPct(s.errors) },
                { label: 'Perseverative responses',    value: withPct(s.perseverativeResponses), note: 'PEBL criterion (liberal)' },
                { label: 'Perseverative errors',       value: withPct(s.perseverativeErrors),    note: 'PEBL criterion (liberal)' },
                { label: 'Non-perseverative errors',   value: withPct(s.nonPerseverativeErrors) },
                { label: 'Trials to 1st category',     value: s.trialsToFirstCategory ?? '—' },
                { label: 'Failure to maintain set',    value: s.failureToMaintainSet, note: 'Error after 5+ correct in a row' },
                { label: 'Conceptual level responses', value: withPct(s.conceptualLevelResponses), note: 'Correct runs of 3 or more' },
                {
                    label: 'Learning to learn',
                    value: s.learningToLearn === null ? '—' : `${s.learningToLearn > 0 ? '+' : ''}${s.learningToLearn.toFixed(1)} pp`,
                    note:  'Mean change in % errors per category; negative = improving',
                },
                { label: 'Mean RT',                    value: DataUtils.formatMs(meanRT(results)) },
            ];
        },
    },

    'trail-making': {
        label: 'Trail Making Test',
        create: (cfg) => new TrailMakingTask(cfg),
        buildMetrics: (results) => {
            const r   = results[0] ?? {};
            const num = (v) => typeof v === 'number' && Number.isFinite(v);
            const rows = [
                {
                    label: 'Completion time',
                    value: num(r.totalTime) ? `${(r.totalTime / 1000).toFixed(2)} s` : '—',
                },
                { label: 'Errors', value: r.errors ?? '—' },
                { label: 'Self-corrected errors', value: r.selfCorrectedErrors ?? '—' },
                { label: 'Uncorrected errors', value: r.uncorrectedErrors ?? '—' },
                { label: 'Inter-item RT SD', value: DataUtils.formatMs(r.iirtv?.sdMs) },
                { label: 'RT variability (CV)', value: num(r.iirtv?.cv) ? r.iirtv.cv.toFixed(2) : '—' },
            ];
            if (r.motor) {
                rows.push(
                    { label: 'Connect-2 baseline', value: DataUtils.formatMs(r.motor.connect2Ms) },
                    { label: 'Time ÷ Connect-2', value: r.motor.totalOverConnect2.toFixed(1) },
                );
            }
            return rows;
        },
    },
};

/**
 * Battery shown on the Setup page. `size` and `duration` describe the run (`duration` is the
 * approximate time including practice), `skill` is the single construct the tile names.
 */
export const SETUP_BATTERY = [
    { id: 'stroop',      taskId: 'stroop',         config: {},                      label: 'Stroop Color-Word',               size: '48 trials', duration: '~4 min',   skill: 'Interference', group: 'Attention & Inhibitory Control' },
    { id: 'go-no-go',    taskId: 'go-no-go',       config: {},                      label: 'Go / No-Go',                      size: '72 trials', duration: '~3 min',   skill: 'Inhibition',   group: 'Attention & Inhibitory Control' },
    { id: 'cpt',         taskId: 'cpt',            config: {},                      label: 'Continuous Performance (CPT-AX)', size: '80 trials', duration: '~2.5 min', skill: 'Vigilance',    group: 'Attention & Inhibitory Control' },
    { id: 'nback-1',     taskId: 'n-back',         config: { n: 1 },                label: '1-Back Task',                     size: '30 trials', duration: '~1 min',   skill: 'Updating',     group: 'Working Memory' },
    { id: 'nback-2',     taskId: 'n-back',         config: { n: 2 },                label: '2-Back Task',                     size: '30 trials', duration: '~1 min',   skill: 'Updating',     group: 'Working Memory' },
    { id: 'nback-3',     taskId: 'n-back',         config: { n: 3 },                label: '3-Back Task',                     size: '30 trials', duration: '~1 min',   skill: 'Updating',     group: 'Working Memory' },
    { id: 'digit-fwd',   taskId: 'digit-span',     config: { variant: 'forward' },  label: 'Digit Span - Forward',            size: '14 lists',  duration: '~3 min',   skill: 'Retention',    group: 'Working Memory' },
    { id: 'digit-bwd',   taskId: 'digit-span',     config: { variant: 'backward' }, label: 'Digit Span - Backward',           size: '14 lists',  duration: '~3 min',   skill: 'Manipulation', group: 'Working Memory' },
    { id: 'tmt-a',       taskId: 'trail-making',   config: { variant: 'A' },        label: 'Trail Making - Part A',           size: '25 nodes',  duration: '~1 min',   skill: 'Speed',        group: 'Executive Function' },
    { id: 'tmt-b',       taskId: 'trail-making',   config: { variant: 'B' },        label: 'Trail Making - Part B',           size: '25 nodes',  duration: '~2 min',   skill: 'Flexibility',  group: 'Executive Function' },
    { id: 'bcst',        taskId: 'bcst',           config: {},                      label: 'Berg Card Sorting (BCST-64)',     size: '64 cards',  duration: '~3 min',   skill: 'Set-shifting', group: 'Executive Function' },
    { id: 'cued-switch', taskId: 'task-switching', config: {},                      label: 'Cued Task Switching',             size: '40 trials', duration: '~3 min',   skill: 'Switching',    group: 'Executive Function' },
];

export function createTask(taskId, config = {}) {
    const entry = TASK_REGISTRY[taskId];
    if (!entry) throw new Error(`Unknown cognitive task: "${taskId}"`);
    return entry.create(config);
}