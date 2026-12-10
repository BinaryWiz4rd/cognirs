// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { TASK_REGISTRY, SETUP_BATTERY, createTask } from '../../src/tasks/taskRegistry.js';
import { metricMap } from './helpers.js';

describe('TASK_REGISTRY & SETUP_BATTERY Integrity', () => {
    it('maps every SETUP_BATTERY entry to a registered task and instantiates cleanly', () => {
        expect(SETUP_BATTERY).toHaveLength(12);
        const ids = new Set();

        for (const item of SETUP_BATTERY) {
            expect(ids.has(item.id)).toBe(false);
            ids.add(item.id);
            expect(TASK_REGISTRY[item.taskId]).toBeDefined();

            const instance = createTask(item.taskId, item.config);
            expect(instance).toBeTruthy();
        }
    });

    it('throws a clear error on unknown task IDs', () => {
        expect(() => createTask('non-existent-task')).toThrow(/Unknown cognitive task/);
    });
});

describe('Task Metric Calculations & Edge Cases', () => {
    it('Stroop calculates interference effect only from valid, correct RTs and guards null subtraction', () => {
        const { buildMetrics } = TASK_REGISTRY['stroop'];

        const valid = metricMap(buildMetrics([
            { congruent: true,  correct: true,  timedOut: false, reactionTime: 500 },
            { congruent: true,  correct: false, timedOut: false, reactionTime: 100 },
            { congruent: false, correct: true,  timedOut: false, reactionTime: 650 },
        ]));

        expect(valid['Overall accuracy']).toBe('67%');
        expect(valid['Congruent accuracy']).toBe('50%');
        expect(valid['Incongruent accuracy']).toBe('100%');
        expect(valid['Mean RT (congruent)']).toBe('500 ms');
        expect(valid['Mean RT (incongruent)']).toBe('650 ms');
        expect(valid['Interference effect']).toBe('150 ms');

        const allIncongTimedOut = metricMap(buildMetrics([
            { congruent: true,  correct: true,  timedOut: false, reactionTime: 480 },
            { congruent: false, correct: false, timedOut: true,  reactionTime: null },
        ]));

        expect(allIncongTimedOut['Mean RT (incongruent)']).toBe('—');
        expect(allIncongTimedOut['Interference effect']).toBe('—');
    });

    it('Go / No-Go reports commissions, omissions and RT per condition', () => {
        const { buildMetrics } = TASK_REGISTRY['go-no-go'];

        const m = metricMap(buildMetrics([
            { condition: 'rare-no-go',      isGo: true,  correct: true,  omission: false, reactionTime: 500 },
            { condition: 'rare-no-go',      isGo: true,  correct: true,  omission: false, reactionTime: 520 },
            { condition: 'rare-no-go',      isGo: true,  correct: false, omission: true,  reactionTime: null },
            { condition: 'rare-no-go',      isGo: false, correct: false, commission: true,  correctRejection: false, reactionTime: 400 },
            { condition: 'rare-no-go',      isGo: false, correct: true,  commission: false, correctRejection: true },
            { condition: 'prevalent-no-go', isGo: true,  correct: true,  omission: false, reactionTime: 600 },
            { condition: 'prevalent-no-go', isGo: false, correct: true,  commission: false, correctRejection: true },
            { condition: 'prevalent-no-go', isGo: false, correct: true,  commission: false, correctRejection: true },
        ]));

        expect(m['Commission errors (rare No-Go)']).toBe('1 / 2 (50%)');
        expect(m['Commission errors (prevalent No-Go)']).toBe('0 / 2 (0%)');
        expect(m['Omission errors']).toBe('1 / 4 (25%)');
        expect(m['Mean Go RT (rare No-Go)']).toBe('510 ms');
        expect(m['Mean Go RT (prevalent No-Go)']).toBe('600 ms');
        expect(m['RT variability (rare No-Go)']).toBe('14 ms');
        expect(m['RT variability (prevalent No-Go)']).toBe('—');
        expect(m['Prevalence RT effect']).toBe('90 ms');
    });

    it('CPT-AX reports errors, signal detection indices and RT measures', () => {
        const { buildMetrics } = TASK_REGISTRY['cpt'];
        const m = metricMap(buildMetrics([
            { isTarget: true,  correct: true,  reactionTime: 400 },
            { isTarget: false, correct: true,  falseAlarm: false },
            { isTarget: false, correct: true,  falseAlarm: false },
            { isTarget: true,  correct: true,  reactionTime: 440 },
            { isTarget: false, correct: false, falseAlarm: true },
            { isTarget: false, correct: true,  falseAlarm: false },
            { isTarget: true,  correct: false, reactionTime: null },
            { isTarget: false, correct: false, falseAlarm: true },
            { isTarget: false, correct: true,  falseAlarm: false },
        ]));

        expect(m['Omission errors']).toBe('1 / 3');
        expect(m['Commission errors']).toBe('2 / 6');
        expect(m['Mean RT (hits)']).toBe('420 ms');
        expect(m['RT CV (hits)']).toBe('0.07');
        expect(m['d′ SD']).toBe('—');
    });

    it('N-Back guards zero-target d′ and ignores null RTs in SD', () => {
        const { buildMetrics } = TASK_REGISTRY['n-back'];

        const zeroTargets = metricMap(buildMetrics([
            { isTarget: false, falseAlarm: false },
            { isTarget: false, falseAlarm: true },
        ]));
        expect(zeroTargets['Hit rate']).toBe('—');
        expect(zeroTargets["d′ (sensitivity)"]).toBe('—');

        const nullHitRT = metricMap(buildMetrics([
            { isTarget: true, hit: true, miss: false, reactionTime: 500 },
            { isTarget: true, hit: true, miss: false, reactionTime: null },
        ]));
        expect(nullHitRT['Mean RT (hits)']).toBe('500 ms');
        expect(nullHitRT['RT variability (SD)']).toBe('—');
    });

    it('Digit Span metrics handle partial passes safely', () => {
        const ds = metricMap(TASK_REGISTRY['digit-span'].buildMetrics([
            { span: 3, correct: true },
            { span: 4, correct: true },
            { span: 5, correct: false },
        ]));
        expect(ds['Mean span (MS)']).toBe('4.50');
        expect(ds['Maximum length (ML)']).toBe(4);
        expect(ds['Two-error span (TE-ML)']).toBe(4);
        expect(ds['Lists correct']).toBe('2 / 3');
        expect(ds['Digit accuracy']).toBe('58%');
        expect(metricMap(TASK_REGISTRY['digit-span'].buildMetrics([]))['Mean span (MS)']).toBe('—');
    });
});