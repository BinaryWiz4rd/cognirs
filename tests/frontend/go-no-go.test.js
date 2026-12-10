// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { GoNoGoTask, CONDITION, buildNoGoPools, summarizeGoNoGo } from '../../src/tasks/GoNoGoTask.js';

function maxRareRun(block, isRare) {
    let run = 0;
    let max = 0;
    block.forEach((t) => { run = isRare(t) ? run + 1 : 0; max = Math.max(max, run); });
    return max;
}

describe('Go / No-Go (Kolodny et al., 2020) design', () => {
    it('has the article defaults: 100 ms stimuli, 1.8 s minimum ISI, 25% rare events', () => {
        const task = new GoNoGoTask();
        expect(task.config).toMatchObject({ trials: 72, rareRatio: 0.25, stimMs: 100, minIsiMs: 1800, maxRareRun: 3 });
    });

    it('uses the red square as the only Go stimulus and 15 No-Go stimuli in three classes', () => {
        const pools = buildNoGoPools();
        expect(pools['same-color'].map((s) => s.id).sort()).toEqual(['red-circle', 'red-star', 'red-triangle']);
        expect(pools['same-shape'].map((s) => s.id).sort()).toEqual(['blue-square', 'green-square', 'yellow-square']);
        expect(pools.different).toHaveLength(9);
        const all = Object.values(pools).flat();
        expect(new Set(all.map((s) => s.id)).size).toBe(15);
        expect(all.some((s) => s.id === 'red-square')).toBe(false);
    });

    it('builds rare (75% Go) and prevalent (25% Go) blocks with balanced No-Go classes', () => {
        for (let seed = 1; seed <= 100; seed++) {
            const task = new GoNoGoTask({ seed });
            const rare = task._generateBlock(CONDITION.RARE, 36);
            const prev = task._generateBlock(CONDITION.PREVALENT, 36);

            expect(rare.filter((t) => t.isGo)).toHaveLength(27);
            expect(prev.filter((t) => t.isGo)).toHaveLength(9);
            [rare, prev].forEach((block) => {
                const nogo = block.filter((t) => !t.isGo);
                ['same-color', 'same-shape', 'different'].forEach((type) => {
                    expect(nogo.filter((t) => t.noGoType === type)).toHaveLength(nogo.length / 3);
                });
            });
            expect(maxRareRun(rare, (t) => !t.isGo)).toBeLessThanOrEqual(3);
            expect(maxRareRun(prev, (t) => t.isGo)).toBeLessThanOrEqual(3);
        }
    });

    it('draws jittered intervals of at least 1800 ms', () => {
        const task = new GoNoGoTask();
        const isis = Array.from({ length: 500 }, () => task._drawIsi());
        expect(Math.min(...isis)).toBeGreaterThanOrEqual(1800);
        expect(Math.max(...isis)).toBeLessThanOrEqual(4000);
        expect(new Set(isis).size).toBeGreaterThan(50);
    });

    it('counterbalances block order through the seed', () => {
        expect(new GoNoGoTask({ seed: 31 }).config.blockOrder).toBe('rare-first');
        expect(new GoNoGoTask({ seed: 32 }).config.blockOrder).toBe('prevalent-first');
        expect(new GoNoGoTask({ seed: 32, blockOrder: 'rare-first' }).config.blockOrder).toBe('rare-first');
    });
});

describe('summarizeGoNoGo', () => {
    it('scores RT on correct Go trials per condition and the prevalence effects', () => {
        const s = summarizeGoNoGo([
            { condition: 'rare-no-go',      isGo: true,  correct: true,  reactionTime: 500 },
            { condition: 'rare-no-go',      isGo: true,  correct: true,  reactionTime: 520 },
            { condition: 'rare-no-go',      isGo: false, commission: true, correct: false, reactionTime: 300 },
            { condition: 'rare-no-go',      isGo: false, correctRejection: true, correct: true },
            { condition: 'prevalent-no-go', isGo: true,  correct: true,  reactionTime: 600 },
            { condition: 'prevalent-no-go', isGo: false, correctRejection: true, correct: true },
        ]);
        expect(s.rare.meanRT).toBe(510);
        expect(s.prevalent.meanRT).toBe(600);
        expect(s.prevalenceRtEffect).toBe(90);
        expect(s.rare.commissionRate).toBe(0.5);
        expect(s.prevalent.commissionRate).toBe(0);
        expect(s.commissionEffect).toBe(0.5);
    });
});
