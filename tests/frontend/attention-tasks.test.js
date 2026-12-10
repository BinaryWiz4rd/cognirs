// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { StroopTask, CONDITION } from '../../src/tasks/StroopTask.js';
import { GoNoGoTask } from '../../src/tasks/GoNoGoTask.js';
import { ContinuousPerformanceTask } from '../../src/tasks/ContinuousPerformanceTask.js';

describe('Attention & inhibition tasks (DOM & trial logic)', () => {
    let box;

    beforeEach(() => {
        box = document.createElement('div');
        document.body.appendChild(box);
    });

    afterEach(() => {
        box.remove();
    });

    it('Stroop records a click at once, flashes the frame like Go / No-Go and ignores duplicate clicks', () => {
        vi.useFakeTimers();
        const task = new StroopTask({ trials: 3, practiceTrials: 0 });
        task.mount(box);
        task.setup();
        const trial = task._trials[0];
        vi.advanceTimersByTime(200);
        const btns = [...box.querySelectorAll('.stroop-choice-btn')];
        expect(btns.map((b) => b.dataset.color)).toEqual(['RED', 'GREEN', 'BLUE', 'YELLOW']);
        btns.find((b) => b.dataset.color === trial.inkColor).click();
        btns.find((b) => b.dataset.color !== trial.inkColor).click();
        expect(task.results).toHaveLength(1);
        expect(task.results[0]).toMatchObject({ correct: true, timedOut: false, response: trial.inkColor });
        expect(btns.find((b) => b.dataset.color === trial.inkColor).classList.contains('stroop-choice-btn--selected')).toBe(true);
        vi.advanceTimersByTime(150);
        expect(box.querySelector('.stroop-choice-btn--selected')).toBeNull();
        const frame = document.getElementById('stroop-display');
        expect(frame.classList.contains('stroop-word-display--correct')).toBe(true);
        vi.advanceTimersByTime(200);
        expect(frame.classList.contains('stroop-word-display--correct')).toBe(false);
        task.unmount();
        vi.useRealTimers();
    });

    it('Stroop ignores keys, gives no feedback for a missed test trial and keeps a fixed 4.4 s trial', () => {
        vi.useFakeTimers();
        const task = new StroopTask({ trials: 3, practiceTrials: 0 });
        task.mount(box);
        task.setup();
        task._trials[0] = { condition: CONDITION.INCONGRUENT, word: 'RED', inkColor: 'BLUE' };
        task._trials[1] = { condition: CONDITION.NEUTRAL, word: 'XXXX', inkColor: 'GREEN' };
        task._runTrial(task._trials[0]);
        vi.advanceTimersByTime(200 + 1600);
        document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit2' }));
        expect(task.results).toHaveLength(0);
        box.querySelector('.stroop-choice-btn[data-color="GREEN"]').click();
        expect(task.results[0]).toMatchObject({ condition: 'incongruent', response: 'GREEN', correct: false });
        expect(document.getElementById('stroop-display').classList.contains('stroop-word-display--wrong')).toBe(true);

        vi.advanceTimersByTime(400 + 2200);
        expect(task._current).toBe(task._trials[1]);
        vi.advanceTimersByTime(200 + 2000);
        expect(task.results[1]).toMatchObject({ condition: 'neutral', timedOut: true, correct: false, reactionTime: null });
        expect(document.getElementById('stroop-display').classList.contains('stroop-word-display--wrong')).toBe(false);
        task.unmount();
        vi.useRealTimers();
    });

    it('Stroop sequence has 16 trials per condition, equal ink colours and balanced transitions', () => {
        const task = new StroopTask();
        expect(task.config).toMatchObject({ trials: 48, practiceTrials: 6, fixationMs: 200, stimMs: 1500, responseWindowMs: 2000, feedbackMs: 350, itiMs: 2200 });
        const seq = task._generateSequence(48);
        expect(seq).toHaveLength(48);
        for (const c of ['neutral', 'congruent', 'incongruent']) {
            const items = seq.filter((t) => t.condition === c);
            expect(items).toHaveLength(16);
            for (const ink of ['RED', 'GREEN', 'BLUE', 'YELLOW']) {
                expect(items.filter((t) => t.inkColor === ink)).toHaveLength(4);
            }
        }
        seq.forEach((t) => {
            if (t.condition === 'neutral')     expect(t.word).toBe('XXXX');
            if (t.condition === 'congruent')   expect(t.word).toBe(t.inkColor);
            if (t.condition === 'incongruent') expect(t.word).not.toBe(t.inkColor);
        });
        const counts = {};
        for (let i = 1; i < seq.length; i++) {
            const k = `${seq[i - 1].condition}>${seq[i].condition}`;
            counts[k] = (counts[k] ?? 0) + 1;
        }
        expect(Object.keys(counts)).toHaveLength(9);
        Object.values(counts).forEach((n) => expect(Math.abs(n - 47 / 9)).toBeLessThanOrEqual(1.5));
    });

    it('Go / No-Go records Go hit and No-Go commission error', () => {
        const task = new GoNoGoTask({ trials: 2, practiceTrials: 0 });
        task.mount(box);
        const go   = { condition: 'rare-no-go', block: 1, isGo: true,  noGoType: null, isiMs: 1800, stimulus: { id: 'red-square', color: 'red', shape: 'square', noGoType: null } };
        const nogo = { condition: 'rare-no-go', block: 1, isGo: false, noGoType: 'same-shape', isiMs: 1800, stimulus: { id: 'blue-square', color: 'blue', shape: 'square', noGoType: 'same-shape' } };
        task._blocks = [[go, nogo], []];
        task._sequence = [go, nogo];
        task._blockIndex = 0;
        task._practice = false;
        task._renderScreen();
        task._attachKey(task._makeResponseHandler());

        task._runTrial(go);
        document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
        expect(task.results[0]).toMatchObject({ correct: true, commission: false, omission: false, condition: 'rare-no-go' });

        task._posInBlock = 1;
        task._runTrial(nogo);
        document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
        expect(task.results[1]).toMatchObject({ correct: false, commission: true, noGoType: 'same-shape' });

        task.unmount();
    });

    it('CPT-AX default sequence has 80 stimuli and 16 targets in 4 blocks', () => {
        const task = new ContinuousPerformanceTask();
        expect(task.config).toMatchObject({ trials: 80, blocks: 4, stimMs: 200, isiMs: 1500 });
        const allowed = new Set(['A', 'X', 'B', 'C', 'D', 'F', 'G', 'H', 'J', 'K', 'L']);
        for (let seed = 1; seed <= 200; seed++) {
            const seq = new ContinuousPerformanceTask({ seed })._generateSequence();
            expect(seq).toHaveLength(80);
            expect(seq.filter((s) => s.isTarget)).toHaveLength(16);
            seq.forEach((s) => expect(allowed.has(s.letter)).toBe(true));
            [1, 2, 3, 4].forEach((blk) => {
                const block = seq.filter((s) => s.block === blk);
                expect(block).toHaveLength(20);
                expect(block.filter((s) => s.isTarget)).toHaveLength(4);
            });
            seq.forEach((s, i) => expect(s.letter === 'X' && seq[i - 1]?.letter === 'A').toBe(s.isTarget));
        }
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

    it('CPT-AX colours the card green for a hit and red for a false alarm', () => {
        const task = new ContinuousPerformanceTask({ stimMs: 5000, isiMs: 5000 });
        task.mount(box);
        task._practice = false;
        task._sequence = [
            { letter: 'X', isTarget: true,  block: 1 },
            { letter: 'B', isTarget: false, block: 1 },
        ];
        task._nextStimulus();
        document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
        expect(document.getElementById('cpt-card').classList.contains('cpt-card--hit')).toBe(true);

        task._nextStimulus();
        document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
        expect(document.getElementById('cpt-card').classList.contains('cpt-card--miss')).toBe(true);
        task.unmount();
    });
});
