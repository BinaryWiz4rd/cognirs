// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { NBackTask } from '../../src/tasks/NBackTask.js';
import { DigitSpanTask, generateDigitList, summarizeDigitSpan } from '../../src/tasks/DigitSpanTask.js';
import { SeededRandom } from '../../src/utils/Random.js';

describe('Working memory tasks (DOM & trial logic)', () => {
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

    it('n-back uses the article timing, loads 1-3 and has no 0-back', async () => {
        const { SETUP_BATTERY } = await import('../../src/tasks/taskRegistry.js');
        const t = new NBackTask();
        expect(t.config).toMatchObject({ n: 2, trials: 30, stimDurationMs: 300, isiMs: 1700 });
        expect(SETUP_BATTERY.filter((x) => x.taskId === 'n-back').map((x) => x.config.n)).toEqual([1, 2, 3]);
    });

    it.each([1, 2, 3])('%i-back sequences have 12 targets that match n back and lures never do', (n) => {
        const t = new NBackTask({ n });
        const seq = t._generateSequence();
        expect(seq).toHaveLength(30 + n);
        expect(seq.slice(0, n).every((s) => s.isPrime && !s.isTarget)).toBe(true);
        expect(seq.filter((s) => s.isTarget)).toHaveLength(12);
        seq.slice(n).forEach((s, i) => {
            const back = seq[i].letter;
            expect(s.letter === back).toBe(s.isTarget);
        });
    });

    it('Digit Span reverses digits in backward mode and follows the 1:2 staircase', () => {
        const task = new DigitSpanTask({ variant: 'backward', maxTrials: 6 });
        expect(task._span).toBe(2); // article: backward starts at 2 digits
        task.mount(box);
        const answer = (seq, keys) => {
            task._sequence = seq;
            task._phase = 'presentation';
            task._startResponsePhase();
            keys.forEach((k) => document.dispatchEvent(new KeyboardEvent('keydown', { key: String(k) })));
            document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter' }));
        };

        answer([1, 5], [5, 1]);
        expect(task.results[0].correct).toBe(true);
        expect(task._span).toBe(3); // one hit lengthens the list

        answer([1, 5, 9], [1, 5, 9]); // forward order is wrong in backward mode
        expect(task.results[1].correct).toBe(false);
        expect(task.results[1].digitsCorrect).toBe(1);
        expect(task._span).toBe(3); // one miss does not shorten it

        answer([1, 5, 9], [9, 5, 8]);
        expect(task._span).toBe(2); // two misses at the same length do
        task.unmount();
    });

    it('Digit Span lists follow the article constraints', () => {
        const rng = new SeededRandom(5);
        [3, 7, 9, 12].forEach((len) => {
            for (let i = 0; i < 20; i++) {
                const list = generateDigitList(len, rng);
                expect(list).toHaveLength(len);
                list.slice(1).forEach((d, j) => expect(Math.abs(d - list[j])).toBeGreaterThanOrEqual(3));
                const counts = {};
                list.forEach((d) => { counts[d] = (counts[d] ?? 0) + 1; });
                expect(Math.max(...Object.values(counts))).toBeLessThanOrEqual(len > 9 ? 2 : 1);
            }
        });
    });

    it('Digit Span reproduces the worked example of Woods et al. (2011, Table 1)', () => {
        const spans = [3, 4, 5, 6, 7, 7, 6, 7, 7, 8, 8, 9, 9, 8];
        const ok    = [1, 1, 1, 1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 0];
        const s = summarizeDigitSpan(spans.map((span, i) => ({ span, correct: !!ok[i] })));
        expect(s.ms).toBeCloseTo(7.08, 2);
        expect(s.ml).toBe(8);
        expect(s.teMl).toBe(6);
    });
});
