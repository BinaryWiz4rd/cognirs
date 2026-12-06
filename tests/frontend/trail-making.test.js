// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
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

    it('Trail Making metrics handle a zero completion time', () => {
        const tmtZero = metricMap(TASK_REGISTRY['trail-making'].buildMetrics([
            { totalTime: 0, errors: 0 },
        ]));
        expect(tmtZero['Completion time']).toBe('0.00 s');
        expect(tmtZero['Errors']).toBe(0);
    });
});
