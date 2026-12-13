// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { analyzeHemodynamics, extractTaskWindows } from '../../src/analysis/HemodynamicAnalysis.js';
import { buildSessionInsights, LEVEL } from '../../src/analysis/SessionInsights.js';

function lcg(seed) {
    let s = seed;
    return () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
}

// 50 Hz, 8 channels; 5 s rest, then tasks of 10 s each with a chosen HbO shift per task
function recording(shifts, { rest = 5000 } = {}) {
    const rand = lcg(7);
    const samples = [];
    const markers = [];
    const ids = Object.keys(shifts);
    let t = 0;
    const push = (until, dO, dR) => {
        for (; t < until; t += 20) {
            for (let ch = 0; ch < 8; ch++) {
                samples.push({ channel: ch, hbo: 0.5 + dO + (rand() - 0.5) * 0.1, hbr: 0.2 + dR + (rand() - 0.5) * 0.1, relativeTime: t });
            }
        }
    };
    push(rest, 0, 0);
    ids.forEach((id) => {
        markers.push({ type: 'TEST_START', relativeTime: t, payload: { testId: id, name: id } });
        push(t + 10000, shifts[id], -shifts[id] / 2);
        markers.push({ type: 'TEST_END', relativeTime: t, payload: { testId: id } });
    });
    return { samples, markers, duration: t };
}

describe('hemodynamic analysis', () => {
    it('pairs TEST_START / TEST_END markers into windows', () => {
        const w = extractTaskWindows([
            { type: 'TEST_END', relativeTime: 9000, payload: { testId: 'a' } },
            { type: 'TEST_START', relativeTime: 1000, payload: { testId: 'a', name: 'A' } },
            { type: 'TRIAL_START', relativeTime: 1500, payload: { testId: 'a' } },
        ]);
        expect(w).toEqual([{ testId: 'a', name: 'A', startMs: 1000, endMs: 9000 }]);
    });

    it('detects activation vs no response against the rest baseline', () => {
        const h = analyzeHemodynamics(recording({ 'nback-1': 0.02, 'nback-2': 0.1, 'nback-3': 0.2, stroop: 0 }));
        expect(h.available).toBe(true);
        expect(h.baseline).toBe('rest');
        const by = Object.fromEntries(h.tests.map((t) => [t.testId, t]));
        expect(by['nback-3'].pattern).toBe('activation');
        expect(by.stroop.pattern).toBe('none');
        expect(h.nBackLoad.increasing).toBe(true);
        expect(h.channels).toHaveLength(8);
    });

    it('falls back to the session mean when there is no rest period', () => {
        const h = analyzeHemodynamics(recording({ a: 0, b: 0.2 }, { rest: 0 }));
        expect(h.available).toBe(true);
        expect(h.baseline).toBe('session');
    });

    it('reports why the analysis is unavailable', () => {
        expect(analyzeHemodynamics(null).reason).toBe('no-recording');
        expect(analyzeHemodynamics({ samples: [], markers: [] }).reason).toBe('no-samples');
        expect(analyzeHemodynamics({ samples: [{ relativeTime: 1, channel: 0, hbo: 1, hbr: 1 }], markers: [], truncatedOnReload: true }).reason).toBe('cleared-on-reload');
        expect(analyzeHemodynamics({ samples: [{ relativeTime: 1, channel: 0, hbo: 1, hbr: 1 }], markers: [] }).reason).toBe('no-task-windows');
    });
});

describe('session insights', () => {
    const gngRows = (condition, { go, nogo, commissions }) => [
        ...Array.from({ length: go }, () => ({ condition, isGo: true, correct: true, reactionTime: 300 })),
        ...Array.from({ length: commissions }, () => ({ condition, isGo: false, commission: true, correct: false })),
        ...Array.from({ length: nogo - commissions }, () => ({ condition, isGo: false, correctRejection: true, correct: true })),
    ];
    const goodGoNoGo = () => ({
        testId: 'go-no-go', name: 'Go', config: {},
        results: [
            ...gngRows('rare-no-go',      { go: 27, nogo: 9,  commissions: 0 }),
            ...gngRows('prevalent-no-go', { go: 9,  nogo: 27, commissions: 0 }),
        ],
    });
    const poorGoNoGo = () => ({
        testId: 'go-no-go', name: 'Go', config: {},
        results: [
            ...gngRows('rare-no-go',      { go: 27, nogo: 9,  commissions: 7 }),   // 78 % commission errors
            ...gngRows('prevalent-no-go', { go: 9,  nogo: 27, commissions: 1 }),
        ],
    });
    const child = { age: 10 };   // only children have published healthy Go/No-Go and n-back values

    it('grades strong and weak areas and only gives tips for weak ones', () => {
        const strong = buildSessionInsights({ participant: child, tests: [goodGoNoGo()], fnirs: null });
        expect(strong.strong.map((i) => i.id)).toEqual(['go-no-go']);
        expect(strong.weak).toHaveLength(0);

        const weak = buildSessionInsights({ participant: child, tests: [poorGoNoGo()], fnirs: null });
        expect(weak.weak[0].level).toBe(LEVEL.WEAK);
        expect(weak.weak[0].tip.length).toBeGreaterThan(10);
        expect(weak.summary).toMatch(/response inhibition/);
    });

    it('does not grade Go/No-Go or n-back for adults, because no healthy adult values are published', () => {
        const adult = { age: 30 };
        const nb = { testId: 'n-back', config: { n: 2 }, results: [{ isTarget: true, hit: true }, {}] };
        expect(buildSessionInsights({ participant: adult, tests: [goodGoNoGo(), nb] }).indicators).toHaveLength(0);
    });

    it('computes d-prime based grading for n-back at the highest level', () => {
        const mk = (n, good) => ({
            testId: 'n-back', name: `${n}-Back`, config: { n },
            results: [
                ...Array.from({ length: 10 }, () => (good ? { isTarget: true, hit: true } : { isTarget: true, miss: true })),
                ...Array.from({ length: 20 }, () => (good ? {} : { falseAlarm: true })),
            ],
        });
        const kid = { participant: { age: 10 } };
        expect(buildSessionInsights({ ...kid, tests: [mk(1, true), mk(3, true)] }).strong[0].id).toBe('n-back');
        expect(buildSessionInsights({ ...kid, tests: [mk(2, false)] }).weak[0].id).toBe('n-back');
    });

    it('includes the hemodynamic interpretation when fNIRS data exist, and a message otherwise', () => {
        const withHemo = buildSessionInsights({ tests: [goodGoNoGo()], fnirs: recording({ 'go-no-go': 0.2 }) });
        expect(withHemo.hemodynamics.available).toBe(true);
        expect(withHemo.hemodynamics.lines.join(' ')).toMatch(/activation/);

        const none = buildSessionInsights({ tests: [goodGoNoGo()], fnirs: null });
        expect(none.hemodynamics.available).toBe(false);
        expect(none.hemodynamics.message).toMatch(/No fNIRS/);
    });
});

describe('ResultsPage content', () => {
    let mount;
    beforeEach(() => {
        vi.resetModules();
        sessionStorage.clear();
        document.body.innerHTML = '';
        mount = document.createElement('div');
        document.body.appendChild(mount);
    });

    async function render(session) {
        const { stateManager } = await import('../../src/core/StateManager.js');
        const { renderResultsPage } = await import('../../src/ui/pages/ResultsPage.js');
        stateManager.setState({ session });
        return renderResultsPage(mount);
    }

    const session = (extra = {}) => ({
        id: 'x', endTime: new Date().toISOString(), events: [],
        participant: { id: 'P1', age: 20, sex: 'F', group: 'adhd' },
        tests: [{ testId: 'go-no-go', name: 'Go', config: {}, results: [{ isGo: true, correct: true, reactionTime: 300 }, { isGo: false, correctRejection: true, correct: true }] }],
        fnirs: { source: { simulated: true }, samples: [], markers: [], duration: 10, quality: { gapCount: 2 } },
        ...extra,
    });

    it('shows ID, age and sex as identical grey badges and never the group or simulation type', async () => {
        const cleanup = await render(session());
        const badges = [...mount.querySelectorAll('.results-participant-info .badge')];
        expect(badges.map((b) => b.textContent.trim())).toEqual(['ID: P1', 'Age: 20', 'Female']);
        badges.forEach((b) => expect(b.className).toBe('badge badge--neutral'));
        // the participant's own group / simulation flag is never shown in the header badges
        expect(mount.querySelector('.results-participant-info').textContent).not.toMatch(/ADHD|control|Simulated/i);
        cleanup();
    });

    it('cites the GDPR articles in the demographics notice', async () => {
        const cleanup = await render(session());
        expect(mount.textContent).toContain('GDPR');
        expect(mount.textContent).toContain('Art. 5(1)(c)');
        expect(mount.textContent).toContain('Art. 5(1)(e)');
        cleanup();
    });

    it('removed the pooled-accuracy / tests-completed / sample stat blocks and the fNIRS Recording card', async () => {
        const cleanup = await render(session());
        const text = mount.textContent;
        expect(mount.querySelectorAll('.stat-block')).toHaveLength(0);
        expect(text).not.toMatch(/Pooled accuracy|Tests completed|fNIRS Recording|Event markers|Signal gaps|Duration/);
        expect(text).toContain('Summary & interpretation');
        expect(text).toContain('Hemodynamic analysis');
        cleanup();
    });
});

describe('simulation mode and reference bars', () => {
    it('skips the hemodynamic analysis for simulated sessions', () => {
        const r = buildSessionInsights({ tests: [], fnirs: { source: { simulated: true }, samples: [{ relativeTime: 1, channel: 0, hbo: 1, hbr: 1 }], markers: [] } });
        expect(r.hemodynamics.available).toBe(false);
        expect(r.hemodynamics.simulated).toBe(true);
        expect(r.hemodynamics.message).toMatch(/no real fNIRS samples were recorded/);
    });
});
