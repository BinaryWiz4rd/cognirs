// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TrailMakingTask } from '../../src/tasks/TrailMakingTask.js';
import { TASK_REGISTRY } from '../../src/tasks/taskRegistry.js';
import { metricMap } from './helpers.js';

describe('Trail Making task (DOM & trial logic)', () => {
    let box;

    beforeEach(() => {
        box = document.createElement('div');
        document.body.appendChild(box);
    });

    afterEach(() => {
        box.remove();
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

    it('uses 25 targets (A: 1-25, B: 1-13 + A-L) on a shared Poisson layout', () => {
        const a = new TrailMakingTask({ variant: 'A', connect2Trials: 0 });
        const b = new TrailMakingTask({ variant: 'B', connect2Trials: 0 });
        const ia = a._generateItems();
        const ib = b._generateItems();
        expect(ia).toHaveLength(25);
        expect(ia[24].label).toBe('25');
        expect(ib[23].label).toBe('L');
        expect(ib[24].label).toBe('13');
        expect(ia.map((i) => [i.gx, i.gy])).toEqual(ib.map((i) => [i.gx, i.gy]));
        expect(a._layoutInfo.coverage).toBeGreaterThanOrEqual(0.4);
    });

    describe('timing, errors and Connect-2-Dots', () => {
        let now;
        beforeEach(() => {
            vi.useFakeTimers();
            now = 1000;
            vi.spyOn(performance, 'now').mockImplementation(() => now);
        });
        afterEach(() => {
            vi.restoreAllMocks();
            vi.useRealTimers();
        });

        const click = (id) => box.querySelector(`#tmt-node-${id}`).click();

        it('splits self-corrected from prompted (uncorrected) errors and computes IIRTV', () => {
            const task = new TrailMakingTask({ variant: 'A', count: 5, connect2Trials: 0, promptMs: 1000 });
            task.mount(box);
            task.setup();
            const t0 = task._startTime;

            const reach = [300, 800, 1100, 1900, 2600];
            now = t0 + reach[0]; click(0);
            now = t0 + 500;      click(3);
            now = t0 + reach[1]; click(1);
            now = t0 + 900;      click(4);
            vi.advanceTimersByTime(1000);
            now = t0 + reach[2] + 1000;
            reach[2] = now - t0; click(2);
            now = t0 + reach[2] + 800; reach[3] = now - t0; click(3);
            now = t0 + reach[3] + 700; reach[4] = now - t0; click(4);

            const r = task.results[0];
            expect(r.errors).toBe(2);
            expect(r.selfCorrectedErrors).toBe(1);
            expect(r.uncorrectedErrors).toBe(1);
            expect(r.reachTimesMs).toEqual(reach);
            expect(r.interItemRTs).toHaveLength(4);
            expect(r.iirtv.cv).toBeCloseTo(r.iirtv.sdMs / r.iirtv.meanMs, 10);
            expect(r.totalTime).toBe(reach[4]);
            task.unmount();
        });

        it('runs Connect-2-Dots before Part A and stores the baseline', () => {
            const task = new TrailMakingTask({ variant: 'A', count: 4, connect2Trials: 1 });
            task.mount(box);
            task.setup();
            now = 1000; vi.advanceTimersByTime(0);
            now = 1400; click(0);
            now = 1900; click(1);
            vi.advanceTimersByTime(3700);              // 500 ms hold + 3 s countdown
            expect(box.querySelectorAll('.tmt-node')).toHaveLength(4);
            const t0 = task._startTime;
            [0, 1, 2, 3].forEach((i) => { now = t0 + (i + 1) * 600; click(i); });
            const r = task.results[0];
            expect(r.baseline.connect2Ms).toBeGreaterThan(0);
            expect(r.motor.totalMinusConnect2).toBeCloseTo(r.totalTime - r.baseline.connect2Ms, 6);
            expect(r.motor.totalOverConnect2).toBeCloseTo(r.totalTime / r.baseline.connect2Ms, 6);
            task.unmount();
        });
    });

    it('Trail Making metrics handle a zero completion time', () => {
        const tmtZero = metricMap(TASK_REGISTRY['trail-making'].buildMetrics([
            { totalTime: 0, errors: 0 },
        ]));
        expect(tmtZero['Completion time']).toBe('0.00 s');
        expect(tmtZero['Errors']).toBe(0);
    });
});
