// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
    BergCardSortingTask, BCST_KEY_CARDS, buildBcstDeck, buildBcstRuleSequence,
    scoreBcstSort, summarizeBcst,
} from '../../src/tasks/BergCardSortingTask.js';
import { SeededRandom }          from '../../src/utils/Random.js';
import { TASK_REGISTRY, SETUP_BATTERY, createTask } from '../../src/tasks/taskRegistry.js';
import { buildIndicators }       from '../../src/analysis/SessionInsights.js';
import { SessionExporter }       from '../../src/session/SessionExporter.js';
import { eventBus, EVENTS }      from '../../src/core/EventBus.js';

const FEEDBACK_MS = 500;

function pileFor(card, dimension) {
    return BCST_KEY_CARDS.findIndex((k) => k[dimension] === card[dimension]);
}

function click(box, pile) {
    box.querySelector(`.bcst-pile[data-pile="${pile}"]`).click();
}

function play(task, box, choose) {
    let ended = null;
    const off = eventBus.on(EVENTS.TEST_ENDED, (p) => { ended = p; });
    task.mount(box);
    task.setup();
    for (let i = 0; i < 400 && !ended; i++) {
        click(box, choose(task));
        vi.advanceTimersByTime(FEEDBACK_MS);
    }
    off();
    return ended;
}

describe('BCST protocol building blocks', () => {
    it('builds the 64-card deck: every color x shape x number once', () => {
        const deck = buildBcstDeck(new SeededRandom(1), 64);
        expect(deck).toHaveLength(64);
        expect(new Set(deck.map((c) => `${c.color}-${c.shape}-${c.number}`)).size).toBe(64);
    });

    it('repeats the deck for the 128-card standard version', () => {
        const deck = buildBcstDeck(new SeededRandom(1), 128);
        expect(deck).toHaveLength(128);
        expect(new Set(deck.map((c) => `${c.color}-${c.shape}-${c.number}`)).size).toBe(64);
    });

    it('orders rules three times each with no immediate repeat, deterministically per seed', () => {
        for (let seed = 1; seed <= 25; seed++) {
            const seq = buildBcstRuleSequence(new SeededRandom(seed));
            expect(seq).toHaveLength(9);
            ['color', 'shape', 'number'].forEach((r) => expect(seq.filter((x) => x === r)).toHaveLength(3));
            seq.slice(1).forEach((r, i) => expect(r).not.toBe(seq[i]));
        }
        expect(buildBcstRuleSequence(new SeededRandom(9))).toEqual(buildBcstRuleSequence(new SeededRandom(9)));
    });

    it('uses the canonical key cards: red triangle 1, green star 2, yellow cross 3, blue circle 4', () => {
        expect(BCST_KEY_CARDS).toEqual([
            { color: 'red',    shape: 'triangle', number: 1 },
            { color: 'green',  shape: 'star',     number: 2 },
            { color: 'yellow', shape: 'cross',    number: 3 },
            { color: 'blue',   shape: 'circle',   number: 4 },
        ]);
    });

    it('scores perseveration against the previous rule, even when also correct (PEBL criterion)', () => {
        const card = { color: 'green', shape: 'triangle', number: 3 };

        const err = scoreBcstSort(card, 0, 'color', 'shape');
        expect(err).toMatchObject({ correct: false, perseverativeResponse: true, perseverativeError: true, uniqueError: false });

        const nonPers = scoreBcstSort(card, 3, 'color', 'shape');
        expect(nonPers).toMatchObject({ correct: false, perseverativeResponse: false, perseverativeError: false });
        expect(nonPers.uniqueError).toBe(true);

        const both = scoreBcstSort({ color: 'red', shape: 'triangle', number: 3 }, 0, 'color', 'shape');
        expect(both).toMatchObject({ correct: true, perseverativeResponse: true, perseverativeError: false });

        expect(scoreBcstSort(card, 0, 'color', null).perseverativeResponse).toBe(false);
    });
});

describe('BergCardSortingTask flow', () => {
    let box;

    beforeEach(() => {
        vi.useFakeTimers();
        box = document.createElement('div');
        document.body.appendChild(box);
    });

    afterEach(() => {
        vi.useRealTimers();
        box.remove();
    });

    it('sorts all 64 cards, completes 6 categories and records contiguous trials when always correct', () => {
        const task  = new BergCardSortingTask();
        const ended = play(task, box, (t) => pileFor(t._card, t._rule));

        expect(ended.results).toHaveLength(64);
        expect(ended.results.map((r) => r.trialIndex)).toEqual(Array.from({ length: 64 }, (_, i) => i));
        expect(ended.results.every((r) => r.correct)).toBe(true);

        const s = summarizeBcst(ended.results);
        expect(s).toMatchObject({ errors: 0, categoriesCompleted: 6, categoriesExperienced: 7, trialsToFirstCategory: 10 });
        ended.results.forEach((r) => expect(typeof r.reactionTime).toBe('number'));
    });

    it('changes the rule silently after 10 consecutive correct sorts and flags perseveration', () => {
        const task   = new BergCardSortingTask();
        let firstRule = null;
        const ended  = play(task, box, (t) => {
            firstRule ??= t._rule;
            return pileFor(t._card, firstRule);
        });
        const r = ended.results;

        expect(r.slice(0, 10).every((x) => x.correct && x.rule === firstRule)).toBe(true);
        expect(r[9].categoryComplete).toBe(true);
        expect(r[10].rule).not.toBe(firstRule);
        expect(r[10].lastRule).toBe(firstRule);
        expect(r[10].category).toBe(2);

        const afterChange = r.slice(10);
        expect(afterChange.every((x) => x.perseverativeResponse)).toBe(true);
        afterChange.filter((x) => !x.correct).forEach((x) => expect(x.perseverativeError).toBe(true));
        expect(summarizeBcst(r).perseverativeErrors).toBeGreaterThan(0);
    });

    it('stops after maxCategories completed categories', () => {
        const task  = new BergCardSortingTask({ trials: 128, maxCategories: 2 });
        const ended = play(task, box, (t) => pileFor(t._card, t._rule));
        expect(ended.results).toHaveLength(20);
        expect(summarizeBcst(ended.results).categoriesCompleted).toBe(2);
    });

    it('ignores clicks while feedback is showing and never double-records a trial', () => {
        const task = new BergCardSortingTask();
        task.mount(box);
        task.setup();

        click(box, 0);
        click(box, 1);
        click(box, 2);
        expect(task.results).toHaveLength(1);
        expect(box.querySelector('.bcst-pile--correct, .bcst-pile--wrong')).not.toBeNull();

        vi.advanceTimersByTime(FEEDBACK_MS);
        expect(box.querySelector('.bcst-pile--correct, .bcst-pile--wrong')).toBeNull();
        click(box, 0);
        expect(task.results).toHaveLength(2);
        task.unmount();
    });

    it('shows feedback with color classes only (no text) and is not full-screen', () => {
        const task = new BergCardSortingTask();
        task.mount(box);
        task.setup();
        const card = task._card;
        const rule = task._rule;
        const good = pileFor(card, rule);
        const bad  = [0, 1, 2, 3].find((i) => i !== good && !scoreBcstSort(card, i, rule, null).correct);

        click(box, bad ?? (good + 1) % 4);
        if (bad !== undefined) expect(box.querySelector('.bcst-pile--wrong')).not.toBeNull();

        expect(box.querySelector('.test-screen--fill')).toBeNull();
        expect(box.querySelector('.bcst-arena').textContent.replace(/\s+/g, '')).toBe('');
        task.unmount();
    });

    it('supports keyboard responses 1-4 when useMouse is false and ignores key repeat', () => {
        const task = new BergCardSortingTask({ useMouse: false });
        task.mount(box);
        task.setup();
        expect(box.querySelector('.bcst-arena--keys')).not.toBeNull();

        document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit3' }));
        expect(task.results).toHaveLength(1);
        expect(task.results[0].key).toBe('3');

        vi.advanceTimersByTime(FEEDBACK_MS);
        document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit2', repeat: true }));
        expect(task.results).toHaveLength(1);
        document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Numpad4' }));
        expect(task.results).toHaveLength(2);

        click(box, 0);
        expect(task.results).toHaveLength(2);
        task.unmount();
    });

    it('renders the instruction and demo phases and cleans up timers on unmount', () => {
        const task = new BergCardSortingTask();
        task.mount(box);
        expect(box.textContent).toContain('Berg Card Sorting');
        box.querySelector('#instr-demo-btn').click();
        expect(box.querySelector('#demo-bcst-card')).not.toBeNull();
        expect(box.querySelectorAll('.demo-bcst__pile')).toHaveLength(4);
        vi.advanceTimersByTime(3000);
        task.unmount();
        expect(vi.getTimerCount()).toBe(0);
    });
});

describe('BCST battery, metrics, insights and export', () => {
    it('puts BCST and Cued Task Switching in the executive-function group', () => {
        expect(SETUP_BATTERY.find((t) => t.id === 'rt-simple')).toBeUndefined();
        expect(SETUP_BATTERY.find((t) => t.id === 'rt-choice')).toBeUndefined();
        expect(SETUP_BATTERY.find((t) => t.id === 'cued-switch')).toMatchObject({ taskId: 'task-switching', group: 'Executive Function' });
        const entry = SETUP_BATTERY.find((t) => t.id === 'bcst');
        expect(entry).toMatchObject({ taskId: 'bcst', group: 'Executive Function' });
        expect(createTask('bcst', entry.config)).toBeInstanceOf(BergCardSortingTask);
    });

    const sample = () => {
        const mk = (o) => ({ correct: true, category: 1, runBefore: 0, run: 1, reactionTime: 800, ...o });
        return [
            ...Array.from({ length: 10 }, (_, i) => mk({ run: i + 1, runBefore: i, categoryComplete: i === 9 })),
            mk({ category: 2, correct: false, perseverativeResponse: true, perseverativeError: true, run: 0 }),
            mk({ category: 2, correct: false, uniqueError: true, run: 0 }),
            mk({ category: 2, run: 1 }),
        ];
    };

    it('builds the PEBL summary statistics', () => {
        const s = summarizeBcst(sample());
        expect(s).toMatchObject({
            trials: 13, errors: 2, perseverativeResponses: 1, perseverativeErrors: 1,
            nonPerseverativeErrors: 1, uniqueErrors: 1, categoriesCompleted: 1,
            categoriesExperienced: 2, trialsToFirstCategory: 10, failureToMaintainSet: 0,
            conceptualLevelResponses: 10, learningToLearn: null,
        });
    });

    it('counts failure to maintain set and conceptual runs ended by an error', () => {
        const mk = (o) => ({ category: 1, ...o });
        const s = summarizeBcst([
            mk({ correct: true, run: 1, runBefore: 0 }), mk({ correct: true, run: 2, runBefore: 1 }),
            mk({ correct: true, run: 3, runBefore: 2 }), mk({ correct: true, run: 4, runBefore: 3 }),
            mk({ correct: true, run: 5, runBefore: 4 }), mk({ correct: false, run: 0, runBefore: 5 }),
            mk({ correct: true, run: 1, runBefore: 0 }), mk({ correct: true, run: 2, runBefore: 1 }),
        ]);
        expect(s.failureToMaintainSet).toBe(1);
        expect(s.conceptualLevelResponses).toBe(5);
    });

    it('computes learning-to-learn from three completed categories', () => {
        const rows = [];
        const category = (n, errors) => {
            for (let i = 0; i < errors; i++) rows.push({ category: n, correct: false, run: 0, runBefore: 0 });
            for (let i = 0; i < 10; i++) rows.push({ category: n, correct: true, run: i + 1, runBefore: i, categoryComplete: i === 9 });
        };
        category(1, 10);
        category(2, 5);
        category(3, 0);
        const s = summarizeBcst(rows);
        expect(s.learningToLearn).toBeCloseTo(((5 / 15 - 10 / 20) * 100 + (0 - 5 / 15) * 100) / 2, 5);
        expect(s.learningToLearn).toBeLessThan(0);
    });

    it('registry metrics handle empty and populated results', () => {
        const empty = TASK_REGISTRY.bcst.buildMetrics([]);
        expect(empty.every((m) => m.value === '—')).toBe(true);

        const m = Object.fromEntries(TASK_REGISTRY.bcst.buildMetrics(sample()).map((x) => [x.label, x.value]));
        expect(m['Categories completed']).toBe('1 / 2');
        expect(m['Total errors']).toBe('2 (15%)');
        expect(m['Perseverative errors']).toBe('1 (8%)');
        expect(m['Trials to 1st category']).toBe(10);
        expect(m['Mean RT']).toBe('800 ms');
    });

    it('adds an executive-function indicator to the session summary', () => {
        const good = Array.from({ length: 64 }, (_, i) => ({ correct: i % 10 !== 9 }));
        const bad  = Array.from({ length: 64 }, (_, i) => ({ correct: i % 2 === 0, perseverativeError: i % 2 === 1 }));
        const level = (results) => buildIndicators([{ testId: 'bcst', config: {}, results }]).find((i) => i.id === 'bcst')?.level;
        expect(level(good)).toBe('strong');
        expect(level(bad)).toBe('weak');
        expect(buildIndicators([{ testId: 'bcst', config: {}, results: [] }])).toEqual([]);
    });

    it('exports the BCST columns to the behavioural CSV', async () => {
        const captured = [];
        const origCreate = URL.createObjectURL;
        URL.createObjectURL = (blob) => { captured.push(blob); return 'blob:x'; };
        try {
            SessionExporter.toCSV({
                id: 'abcdef123456',
                participant: { id: 'P1' },
                tests: [{
                    testId: 'bcst', name: 'Berg Card Sorting Test (BCST-64)', config: {},
                    results: [{
                        trialIndex: 0, variant: 'bcst-64', correct: false, reactionTime: 910.5, key: '2',
                        rule: 'color', lastRule: null, category: 1, cardColor: 'red', cardShape: 'star', cardNumber: 3,
                        perseverativeResponse: false, perseverativeError: false, uniqueError: false,
                    }],
                }],
            });
            const text   = await captured[0].text();
            const lines  = text.replace('\uFEFF', '').trim().split('\n');
            const header = lines[0].split(',');
            const row    = lines[1].split(',');
            const col    = (name) => row[header.indexOf(name)];

            expect(header.indexOf('response')).toBeLessThan(header.indexOf('rule'));
            expect(col('testId')).toBe('bcst');
            expect(col('variant')).toBe('bcst-64');
            expect(col('rule')).toBe('color');
            expect(col('lastRule')).toBe('');
            expect(col('cardShape')).toBe('star');
            expect(col('cardNumber')).toBe('3');
            expect(col('perseverativeResponse')).toBe('0');
            expect(col('reactionTime_ms')).toBe('910.5');
        } finally {
            URL.createObjectURL = origCreate;
        }
    });
});
