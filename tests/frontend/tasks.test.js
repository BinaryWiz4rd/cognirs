// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NBackTask }                 from '../../src/tasks/NBackTask.js';
import { StroopTask }                from '../../src/tasks/StroopTask.js';
import { GoNoGoTask }                from '../../src/tasks/GoNoGoTask.js';
import { ContinuousPerformanceTask } from '../../src/tasks/ContinuousPerformanceTask.js';
import { DigitSpanTask }             from '../../src/tasks/DigitSpanTask.js';
import { TrailMakingTask }           from '../../src/tasks/TrailMakingTask.js';
import { ReactionTimeTask }          from '../../src/tasks/ReactionTimeTask.js';
import { TASK_REGISTRY, SETUP_BATTERY, createTask } from '../../src/tasks/taskRegistry.js';
import { DataUtils }                 from '../../src/utils/DataUtils.js';
import { SessionExporter }           from '../../src/session/SessionExporter.js';
import { renderHeader }              from '../../src/ui/components/Header.js';
import { renderSetupPage }           from '../../src/ui/pages/SetupPage.js';
import { stateManager }              from '../../src/core/StateManager.js';
import { eventBus, EVENTS }          from '../../src/core/EventBus.js';

function metricMap(metrics) {
    return Object.fromEntries(metrics.map((m) => [m.label, m.value]));
}

describe('COGNIRS Cognitive Tasks (DOM & Trial Logic)', () => {
    let box;

    beforeEach(() => {
        box = document.createElement('div');
        document.body.appendChild(box);
    });

    afterEach(() => {
        box.remove();
    });

    it('2-Back rejects 2nd consecutive identical letter (1-back lure) and accepts 3rd (2-back target) even in blank ISI', () => {
        const task = new NBackTask({ n: 2, trials: 2, stimDurationMs: 5000, isiMs: 5000 });
        task.mount(box);
        task._sequence = [
            { letter: 'K', isTarget: false, isPrime: true },
            { letter: 'G', isTarget: false, isPrime: true },
            { letter: 'G', isTarget: false, isPrime: false },
            { letter: 'G', isTarget: true,  isPrime: false },
        ];

        task._trialIndex = 2;
        task._nextStimulus();
        document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
        expect(box.querySelector('#nback-card').classList.contains('nback-card--miss')).toBe(true);
        expect(task.results[0].falseAlarm).toBe(true);

        task._trialIndex = 3;
        task._nextStimulus();
        task._onStimulusHide();
        document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
        expect(box.querySelector('#nback-card').classList.contains('nback-card--hit')).toBe(true);
        expect(task.results[1].hit).toBe(true);

        task.unmount();
    });

    it('Stroop scores ink color and ignores duplicate clicks', () => {
        const task = new StroopTask({ trials: 2, displayMs: 5000, itiMs: 5000 });
        task.mount(box);
        task.setup();
        const trial = task._trials[0];
        const btns = [...box.querySelectorAll('.stroop-choice-btn')];
        btns.find((b) => b.dataset.color === trial.inkColor.name).click();
        btns.find((b) => b.dataset.color !== trial.inkColor.name).click();
        expect(task.results).toHaveLength(1);
        expect(task.results[0].correct).toBe(true);
        task.unmount();
    });

    it('Go / No-Go records Go hit and No-Go commission error', () => {
        const task = new GoNoGoTask({ trials: 2, stimMs: 5000, responseMs: 5000 });
        task.mount(box);
        task._sequence = [{ isGo: true }, { isGo: false }];

        task._phase = 'iti';
        task._showStimulus();
        document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
        expect(task.results[0]).toMatchObject({ correct: true, commission: false });

        task._trialIndex = 1;
        task._responded = false;
        task._phase = 'iti';
        task._showStimulus();
        document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
        expect(task.results[1]).toMatchObject({ correct: false, commission: true });

        task.unmount();
    });

    it('CPT-AX never generates accidental A->X lure pairs and scores target hits', () => {
        const task = new ContinuousPerformanceTask({ trials: 100, stimMs: 5000, isiMs: 5000 });
        const seq = task._generateSequence();
        for (let i = 1; i < seq.length; i++) {
            if (seq[i - 1].letter === 'A' && seq[i].letter === 'X') {
                expect(seq[i].isTarget).toBe(true);
            }
        }
        task.mount(box);
        task._sequence = [{ letter: 'A', isTarget: false }, { letter: 'X', isTarget: true }];
        task._trialIndex = 1;
        task._nextStimulus();
        document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
        expect(task.results[0]).toMatchObject({ hit: true, correct: true });
        task.unmount();
    });

    it('Digit Span reverses digits in backward mode and steps up after 2 hits', () => {
        const task = new DigitSpanTask({ variant: 'backward', startSpan: 3, maxTrials: 3 });
        task.mount(box);
        for (let t = 0; t < 2; t++) {
            task._sequence = [1, 5, 9];
            task._phase = 'presentation';
            task._startResponsePhase();
            ['9', '5', '1'].forEach((k) => document.dispatchEvent(new KeyboardEvent('keydown', { key: k })));
            document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter' }));
        }
        expect(task.results.every((r) => r.correct)).toBe(true);
        expect(task._span).toBe(4);
        task.unmount();
    });

    it('Trail Making Part B enforces 1->A->2->B order and counts errors', () => {
        const task = new TrailMakingTask({ variant: 'B', count: 4 });
        task.mount(box);
        task.setup();
        expect(task._items.map((i) => i.label).join(',')).toBe('1,A,2,B');
        box.querySelector('#tmt-node-1').click();
        expect(task._errors).toBe(1);
        ['#tmt-node-0', '#tmt-node-1', '#tmt-node-2', '#tmt-node-3'].forEach((s) => box.querySelector(s).click());
        expect(task.results[0].errors).toBe(1);
        task.unmount();
    });

    it('Reaction Time Choice validates ArrowLeft vs ArrowRight', () => {
        const task = new ReactionTimeTask({ variant: 'choice', trials: 1, minItiMs: 5000, maxItiMs: 5000 });
        task.mount(box);
        task.setup();
        task._currentTrial = { variant: 'choice', side: 'left' };
        task._showStimulus();
        document.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight' }));
        expect(task.results[0].correct).toBe(false);
        task.unmount();
    });
});

describe('DataUtils Statistical Helpers', () => {
    it('computes mean, median, and sample SD accurately', () => {
        expect(DataUtils.mean([100, 200, 300])).toBe(200);
        expect(DataUtils.median([300, 100, 200])).toBe(200);
        expect(DataUtils.median([100, 200, 300, 400])).toBe(250);
        expect(DataUtils.std([100, 200])).toBeCloseTo(70.710678, 4);
    });

    it('returns null instead of NaN when sample size is less than 2', () => {
        expect(DataUtils.std([])).toBeNull();
        expect(DataUtils.std([420])).toBeNull();
        expect(DataUtils.mean([])).toBeNull();
        expect(DataUtils.median([])).toBeNull();
    });

    it('formats valid milliseconds and falls back to em-dash for invalid values', () => {
        expect(DataUtils.formatMs(245.6)).toBe('246 ms');
        expect(DataUtils.formatMs(null)).toBe('—');
        expect(DataUtils.formatMs(NaN)).toBe('—');
    });
});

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

    it('Digit Span, Reaction Time, and Trail Making handle edge cases safely', () => {
        const ds = metricMap(TASK_REGISTRY['digit-span'].buildMetrics([
            { span: 3, correct: true },
            { span: 4, correct: true },
            { span: 5, correct: false },
        ]));
        expect(ds['Max span passed']).toBe(4);
        expect(ds['Trials correct']).toBe('2 / 3');
        expect(ds['Mean passed span']).toBe('3.5');

        const rt = metricMap(TASK_REGISTRY['reaction-time'].buildMetrics([
            { falseStart: true },
            { falseStart: false, correct: true,  timedOut: false, reactionTime: 240 },
            { falseStart: false, correct: true,  timedOut: false, reactionTime: 280 },
            { falseStart: false, correct: false, timedOut: true,  reactionTime: null },
        ]));
        expect(rt['False starts']).toBe(1);
        expect(rt['Timeouts']).toBe(1);
        expect(rt['Accuracy']).toBe('67%');
        expect(rt['Mean RT']).toBe('260 ms');
        expect(rt['Median RT']).toBe('260 ms');

        const tmtZero = metricMap(TASK_REGISTRY['trail-making'].buildMetrics([
            { totalTime: 0, errors: 0 },
        ]));
        expect(tmtZero['Completion time']).toBe('0.00 s');
        expect(tmtZero['Errors']).toBe(0);
    });
});

describe('SessionExporter CSV & fNIRS Serialization', () => {
    let capturedBlob;

    beforeEach(() => {
        capturedBlob = null;
        URL.createObjectURL = vi.fn((blob) => {
            capturedBlob = blob;
            return 'blob:mock-url';
        });
        URL.revokeObjectURL = vi.fn();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('RFC-4180 escapes fields containing commas and quotes in behavioral CSV', async () => {
        const session = {
            id: '12345678-abcd-4ef0-9999-000000000000',
            participant: { id: 'P,001', group: 'adhd', sex: 'F', age: 12 },
            tests: [{
                testId: 'stroop',
                name: 'Stroop, "Color-Word"',
                config: {},
                results: [{ trialIndex: 0, correct: true, reactionTime: 412.345, timedOut: false }],
            }],
        };

        SessionExporter.toCSV(session);
        expect(capturedBlob).toBeTruthy();

        const text = await capturedBlob.text();
        expect(text).toContain('"P,001"');
        expect(text).toContain('"Stroop, ""Color-Word"""');
        expect(text).toContain('412.35');
    });

    it('interleaves markers with fNIRS samples and handles null optical values without throwing', async () => {
        const session = {
            id: 'abcdef12-0000-4000-8000-000000000000',
            fnirs: {
                samples: [
                    { relativeTime: 100, deviceTimestamp: 1000, channel: 'CH1', hbo: 0.1234567, hbr: -0.05 },
                    { relativeTime: 300, deviceTimestamp: 1200, channel: 'CH1', hbo: null, hbr: NaN },
                ],
                markers: [
                    { relativeTime: 200, type: 'TRIAL_START', payload: { trial: 1 } },
                ],
            },
        };

        SessionExporter.toFNIRSCSV(session);
        expect(capturedBlob).toBeTruthy();

        const lines = (await capturedBlob.text()).trim().split('\n');
        expect(lines[0]).toContain('relativeTime_ms,deviceTimestamp_ms,channel,hbo,hbr');
        expect(lines[1]).toBe('100.000,1000,CH1,0.123457,-0.050000');
        expect(lines[2]).toContain('# MARKER,TRIAL_START,200.000');
        expect(lines[3]).toBe('300.000,1200,CH1,,');
    });
});

describe('UI Navigation Guard & Setup Draft Persistence', () => {
    let mount;

    beforeEach(() => {
        mount = document.createElement('div');
        document.body.appendChild(mount);
        sessionStorage.clear();
        stateManager.setState({ currentPage: 'home', fnirsStatus: 'disconnected', fnirsMode: 'cortivision' });
    });

    afterEach(() => {
        mount.remove();
        sessionStorage.clear();
        vi.restoreAllMocks();
    });

    it('prompts for confirmation before navigating away during an active test session', () => {
        renderHeader(mount);
        stateManager.setState({ currentPage: 'test', fnirsStatus: 'recording' });

        const navSpy = vi.fn();
        const unsub = eventBus.on(EVENTS.NAVIGATE, navSpy);

        const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValueOnce(false);
        mount.querySelector('[data-page="home"]').click();
        expect(confirmSpy).toHaveBeenCalledTimes(1);
        expect(navSpy).not.toHaveBeenCalled();

        confirmSpy.mockReturnValueOnce(true);
        mount.querySelector('[data-page="home"]').click();
        expect(navSpy).toHaveBeenCalledWith('home');

        unsub();
    });

    it('preserves participant draft fields and selected tests across SetupPage re-renders', () => {
        const cleanup1 = renderSetupPage(mount);

        const idInput = mount.querySelector('#p-id');
        idInput.value = 'P042';
        idInput.dispatchEvent(new Event('input', { bubbles: true }));

        const firstCheckbox = mount.querySelector('.test-checkbox');
        firstCheckbox.checked = true;
        firstCheckbox.dispatchEvent(new Event('change', { bubbles: true }));

        cleanup1();

        const cleanup2 = renderSetupPage(mount);
        expect(mount.querySelector('#p-id').value).toBe('P042');
        expect(mount.querySelector('.test-checkbox').checked).toBe(true);
        expect(mount.querySelector('#battery-count').textContent).toContain('1 of');

        cleanup2();
    });
});