// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { StroopTask } from '../../src/tasks/StroopTask.js';
import { GoNoGoTask } from '../../src/tasks/GoNoGoTask.js';
import { ContinuousPerformanceTask } from '../../src/tasks/ContinuousPerformanceTask.js';
import { NBackTask } from '../../src/tasks/NBackTask.js';
import { DigitSpanTask } from '../../src/tasks/DigitSpanTask.js';
import { CuedTaskSwitchingTask } from '../../src/tasks/CuedTaskSwitchingTask.js';
import { TrailMakingTask } from '../../src/tasks/TrailMakingTask.js';
import { BergCardSortingTask } from '../../src/tasks/BergCardSortingTask.js';

const CASES = [
    [StroopTask, 'King, J. A.'],
    [GoNoGoTask, 'Kolodny, T.'],
    [ContinuousPerformanceTask, 'Park, Y.'],
    [NBackTask, 'Ehlis, A.-C.'],
    [DigitSpanTask, 'Woods, D. L.'],
    [CuedTaskSwitchingTask, 'Bugg, J. M.'],
    [TrailMakingTask, 'Oades, R. D.'],
    [BergCardSortingTask, 'Fox, C. J.'],
];

describe('instruction cards cite their source procedure', () => {
    afterEach(() => { document.body.innerHTML = ''; vi.useRealTimers(); });

    it.each(CASES)('%o shows an "Adapted from" note with its primary reference', (Task, author) => {
        vi.useFakeTimers();
        const box = document.createElement('div');
        document.body.appendChild(box);
        const task = new Task();
        task.mount(box);
        const note = box.querySelector('.instr-references');
        expect(note).not.toBeNull();
        expect(note.textContent).toContain('Adapted from');
        expect(note.textContent).toContain(author);
        expect(note.textContent).toMatch(/https:\/\/doi\.org\/10\./);
        task.unmount();
    });
});