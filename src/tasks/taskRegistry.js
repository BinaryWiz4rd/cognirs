import { StroopTask }                from './StroopTask.js';
import { GoNoGoTask }                from './GoNoGoTask.js';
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

function splitThirds(arr) {
    const n = arr.length;
    const cut = (i) => Math.floor((i * n) / 3);
    return [arr.slice(cut(0), cut(1)), arr.slice(cut(1), cut(2)), arr.slice(cut(2), n)];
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

export const TASK_REGISTRY = {
    'stroop': {
        label: 'Stroop Color–Word Test',
        create: (cfg) => new StroopTask(cfg),
        buildMetrics: (results) => {
            const cong         = results.filter((r) => r.congruent);
            const incong       = results.filter((r) => !r.congruent);
            const congMeanRT   = meanRT(cong.filter((r) => r.correct && !r.timedOut));
            const incongMeanRT = meanRT(incong.filter((r) => r.correct && !r.timedOut));
            const hasBothMeans = typeof congMeanRT === 'number' && typeof incongMeanRT === 'number'
                && Number.isFinite(congMeanRT) && Number.isFinite(incongMeanRT);

            return [
                { label: 'Overall accuracy',      value: pct(results, (r) => r.correct) },
                { label: 'Congruent accuracy',    value: pct(cong,    (r) => r.correct) },
                { label: 'Incongruent accuracy',  value: pct(incong,  (r) => r.correct) },
                { label: 'Mean RT (congruent)',   value: DataUtils.formatMs(congMeanRT) },
                { label: 'Mean RT (incongruent)', value: DataUtils.formatMs(incongMeanRT) },
                {
                    label: 'Interference effect',
                    value: hasBothMeans ? DataUtils.formatMs(incongMeanRT - congMeanRT) : '—',
                    note: 'RT incongruent − congruent',
                },
            ];
        },
    },

    'go-no-go': {
        label: 'Go / No-Go Task',
        create: (cfg) => new GoNoGoTask(cfg),
        buildMetrics: (results) => {
            const go        = results.filter((r) => r.isGo);
            const nogo      = results.filter((r) => !r.isGo);
            const comm      = nogo.filter((r) => r.commission);
            const omit      = go.filter((r) => r.omission);
            const cr        = nogo.filter((r) => r.correctRejection);
            const correctGo = go.filter((r) => r.correct && !r.timedOut);

            return [
                { label: 'Go accuracy',         value: pct(go, (r) => r.correct) },
                { label: 'Commission errors',   value: `${comm.length} / ${nogo.length}`, note: 'Failed inhibitions (No-Go presses)' },
                { label: 'Omission errors',     value: `${omit.length} / ${go.length}`,   note: 'Missed Go responses' },
                { label: 'Correct rejections',  value: `${cr.length} / ${nogo.length}` },
                { label: 'Mean Go RT',          value: DataUtils.formatMs(meanRT(correctGo)) },
                { label: 'RT variability (SD)', value: DataUtils.formatMs(stdRT(correctGo)) },
            ];
        },
    },

    'cpt': {
        label: 'Continuous Performance Test',
        create: (cfg) => new ContinuousPerformanceTask(cfg),
        buildMetrics: (results) => {
            const targets    = results.filter((r) => r.isTarget);
            const nontargets = results.filter((r) => !r.isTarget);
            const thirds     = splitThirds(results);

            return [
                { label: 'Hit rate',          value: pct(targets,    (r) => r.correct) },
                { label: 'False alarm rate',  value: pct(nontargets, (r) => r.falseAlarm) },
                { label: 'Mean RT (hits)',    value: DataUtils.formatMs(meanRT(targets.filter((r) => r.correct))) },
                { label: 'Accuracy — early',  value: pct(thirds[0], (r) => r.correct), note: 'First third' },
                { label: 'Accuracy — middle', value: pct(thirds[1], (r) => r.correct), note: 'Middle third' },
                { label: 'Accuracy — late',   value: pct(thirds[2], (r) => r.correct), note: 'Final third — vigilance decrement' },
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

export const SETUP_BATTERY = [
    { id: 'stroop',    taskId: 'stroop',        config: {},                       label: 'Stroop Color-Word',               sub: '24 trials · selective attention & inhibition',   group: 'Attention & Inhibition' },
    { id: 'go-no-go',  taskId: 'go-no-go',      config: {},                       label: 'Go / No-Go',                      sub: '60 trials · response inhibition',                group: 'Attention & Inhibition' },
    { id: 'cpt',       taskId: 'cpt',           config: {},                       label: 'Continuous Performance (CPT-AX)', sub: '100 trials · sustained attention & vigilance',   group: 'Attention & Inhibition' },
    { id: 'nback-0',   taskId: 'n-back',        config: { n: 0 },                 label: '0-Back Task',                     sub: '30 trials · control working memory condition',   group: 'Working Memory' },
    { id: 'nback-1',   taskId: 'n-back',        config: { n: 1 },                 label: '1-Back Task',                     sub: '30 trials · working memory (easy)',              group: 'Working Memory' },
    { id: 'nback-2',   taskId: 'n-back',        config: { n: 2 },                 label: '2-Back Task',                     sub: '30 trials · working memory (standard)',          group: 'Working Memory' },
    { id: 'digit-fwd', taskId: 'digit-span',    config: { variant: 'forward' },   label: 'Digit Span - Forward',            sub: '14 lists · adaptive 1:2 staircase · verbal short-term memory', group: 'Working Memory' },
    { id: 'digit-bwd', taskId: 'digit-span',    config: { variant: 'backward' },  label: 'Digit Span - Backward',           sub: '14 lists · adaptive 1:2 staircase · verbal working memory', group: 'Working Memory' },
    { id: 'tmt-a',     taskId: 'trail-making',  config: { variant: 'A' },         label: 'Trail Making - Part A',           sub: '25 nodes · processing speed · Connect-2 baseline',                    group: 'Executive Function' },
    { id: 'tmt-b',     taskId: 'trail-making',  config: { variant: 'B' },         label: 'Trail Making - Part B',           sub: '25 nodes · cognitive flexibility',               group: 'Executive Function' },
    { id: 'bcst',      taskId: 'bcst',          config: {},                       label: 'Berg Card Sorting (BCST-64)',     sub: '64 cards · set-shifting & perseveration',        group: 'Executive Function' },
    { id: 'cued-switch', taskId: 'task-switching', config: {},                   label: 'Cued Task Switching',             sub: '40 trials · task switching & rule interference', group: 'Executive Function' },
];

export function createTask(taskId, config = {}) {
    const entry = TASK_REGISTRY[taskId];
    if (!entry) throw new Error(`Unknown cognitive task: "${taskId}"`);
    return entry.create(config);
}