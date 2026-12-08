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

    it('Go / No-Go separates commissions/omissions and returns "—" for SD when fewer than 2 Go hits exist', () => {
        const { buildMetrics } = TASK_REGISTRY['go-no-go'];

        const m = metricMap(buildMetrics([
            { isGo: true,  correct: true,  timedOut: false, omission: false, reactionTime: 320 },
            { isGo: true,  correct: false, timedOut: true,  omission: true,  reactionTime: null },
            { isGo: false, correct: false, timedOut: false, commission: true,  correctRejection: false },
            { isGo: false, correct: true,  timedOut: true,  commission: false, correctRejection: true },
        ]));

        expect(m['Go accuracy']).toBe('50%');
        expect(m['Commission errors']).toBe('1 / 2');
        expect(m['Omission errors']).toBe('1 / 2');
        expect(m['Correct rejections']).toBe('1 / 2');
        expect(m['Mean Go RT']).toBe('320 ms');
        expect(m['RT variability (SD)']).toBe('—');
    });

    it('CPT-AX computes vigilance decrement across early, middle, and late thirds', () => {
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

        expect(m['Hit rate']).toBe('67%');
        expect(m['False alarm rate']).toBe('33%');
        expect(m['Mean RT (hits)']).toBe('420 ms');
        expect(m['Accuracy — early']).toBe('100%');
        expect(m['Accuracy — middle']).toBe('67%');
        expect(m['Accuracy — late']).toBe('33%');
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
