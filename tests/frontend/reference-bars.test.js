import { describe, it, expect } from 'vitest';
import { buildMetricReferences, classifyAgainstControl, STATUS, computeAxis } from '../../src/analysis/NormativeReferences.js';
import { renderReferenceBar, renderReferenceList } from '../../src/ui/components/ReferenceBar.js';

const rows = (n, o) => Array.from({ length: n }, () => ({ ...o }));

describe('classifyAgainstControl', () => {
    const control = { mean: 100, sd: 10 };
    it('rates lower-is-better metrics by SD distance on the worse side', () => {
        expect(classifyAgainstControl(105, control, 'lower')).toBe(STATUS.NORMAL);
        expect(classifyAgainstControl(60, control, 'lower')).toBe(STATUS.NORMAL);
        expect(classifyAgainstControl(115, control, 'lower')).toBe(STATUS.BORDERLINE);
        expect(classifyAgainstControl(125, control, 'lower')).toBe(STATUS.OUTSIDE);
    });
    it('mirrors the rule for higher-is-better metrics', () => {
        expect(classifyAgainstControl(85, control, 'higher')).toBe(STATUS.BORDERLINE);
        expect(classifyAgainstControl(70, control, 'higher')).toBe(STATUS.OUTSIDE);
    });
    it('does not rate without a Control SD', () => {
        expect(classifyAgainstControl(5, { mean: 4, sd: null }, 'lower')).toBe(STATUS.UNRATED);
        expect(classifyAgainstControl(5, null, 'lower')).toBe(STATUS.UNRATED);
    });
});

describe('reference specs and bars', () => {
    const gng = { testId: 'go-no-go', results: [
        ...rows(27, { condition: 'rare-no-go', isGo: true, correct: true, reactionTime: 520 }),
        ...rows(1, { condition: 'rare-no-go', isGo: false, commission: true, correct: false }),
        ...rows(8, { condition: 'rare-no-go', isGo: false, correctRejection: true, correct: true }),
    ] };

    it('only creates specs for metrics with published values', () => {
        expect(buildMetricReferences(gng).has('Commission errors (rare No-Go)')).toBe(true);
        expect(buildMetricReferences({ testId: 'cpt', results: [] }).size).toBe(0);
        expect(buildMetricReferences({ testId: 'n-back', results: [] }).size).toBe(0);
    });

    it('derives Stroop SDs from the SEM (SD = SEM x sqrt(22))', () => {
        const stroop = { testId: 'stroop', results: [
            ...rows(16, { condition: 'neutral', correct: true, reactionTime: 800 }),
            ...rows(16, { condition: 'incongruent', correct: true, reactionTime: 900 }),
        ] };
        const spec = buildMetricReferences(stroop).get('Mean RT (neutral)');
        expect(spec.control.sd).toBeCloseTo(140.7, 1);
        expect(spec.adhd.sd).toBeCloseTo(173.5, 1);
    });

    it('prints a no-reference note for a group without published values', () => {
        const html = renderReferenceBar({ label: 'x', value: 5, unit: '', decimals: 1, dir: 'higher', min0: true,
            control: { mean: 4, sd: 1, n: null, src: 'woods2011' }, adhd: null });
        expect(html).toContain('← Worse');
        expect(html).toContain('No reference found for this metric');
    });

    it('renders the Control + ADHD bar with colour status and references', () => {
        const spec = buildMetricReferences(gng).get('Commission errors (rare No-Go)');
        const cited = [];
        const html = renderReferenceBar(spec, (id) => { cited.push(id); return cited.length; });
        expect(html).toContain('← Better');
        expect(html).toContain('Control');
        expect(html).toContain('ADHD');
        expect(html).toMatch(/refbar--(normal|borderline|outside|unrated)/);
        expect(html).toContain('refbar__pill');
        expect(cited).toEqual(['kolodny2020']);
        expect(renderReferenceList(['kolodny2020'])).toContain('doi.org/10.1016/j.nicl.2019.102119');
    });

    it('keeps every tick and the value inside the axis range', () => {
        const spec = buildMetricReferences(gng).get('Commission errors (rare No-Go)');
        const a = computeAxis(spec);
        expect(spec.value).toBeGreaterThanOrEqual(a.lo);
        expect(spec.value).toBeLessThanOrEqual(a.hi);
        a.ticks.forEach((t) => { expect(t).toBeGreaterThanOrEqual(a.lo - 1e-9); expect(t).toBeLessThanOrEqual(a.hi + 1e-9); });
    });
});

describe('Control rating zones', () => {
    const mk = (value, dir, control = { mean: 100, sd: 10, n: null, src: 'woods2011' }, adhd = { mean: 110, sd: 12, n: null, src: 'woods2011' }) =>
        ({ label: 'x', value, unit: '', decimals: 1, dir, min0: false, control, adhd });
    const zonesOf = (html) => [...html.matchAll(/<path class="refbar__zone refbar__zone--(ok|warn|bad)" data-zone="\w+" d="M([\d.]+) /g)]
        .map((m) => ({ kind: m[1], x: parseFloat(m[2]) }));
    const trackSection = (html, label) => {
        const start = html.indexOf(`>${label}</text>`);
        const next = html.indexOf('refbar__label', start + 1);
        return html.slice(start, next === -1 ? html.indexOf('refbar__pin') : next);
    };

    it('draws green/amber/red zones on the Control track only', () => {
        const html = renderReferenceBar(mk(100, 'lower'));
        expect(trackSection(html, 'Control')).toContain('refbar__zone--ok');
        expect(trackSection(html, 'Control')).toContain('refbar__zone--warn');
        expect(trackSection(html, 'Control')).toContain('refbar__zone--bad');
        const adhd = trackSection(html, 'ADHD');
        expect(adhd).not.toContain('refbar__zone');
        expect(adhd).toContain('refbar__band refbar__adhd');
    });

    it('puts red on the high end for lower-is-better and on the low end for higher-is-better', () => {
        const lower = zonesOf(renderReferenceBar(mk(100, 'lower'))).map((z) => z.kind);
        const higher = zonesOf(renderReferenceBar(mk(100, 'higher'))).map((z) => z.kind);
        expect(lower).toEqual(['ok', 'warn', 'bad']);
        expect(higher).toEqual(['bad', 'warn', 'ok']);
    });

    it('labels scores by zone, including both directions', () => {
        const label = (v, dir) => renderReferenceBar(mk(v, dir)).match(/refbar-caption__status">([^<]+)</)[1];
        expect(label(105, 'lower')).toBe('Within range');
        expect(label(115, 'lower')).toBe('Borderline');
        expect(label(125, 'lower')).toBe('Outside range');
        expect(label(85, 'higher')).toBe('Borderline');
        expect(label(70, 'higher')).toBe('Outside range');
    });

    it('says "Better than average" only beyond 1 SD on the better side', () => {
        const label = (v, dir) => renderReferenceBar(mk(v, dir)).match(/refbar-caption__status">([^<]+)</)[1];
        expect(label(85, 'lower')).toBe('Better than average');
        expect(label(115, 'higher')).toBe('Better than average');
        expect(label(90, 'lower')).toBe('Within range');   // exactly 1 SD better
        expect(label(95, 'lower')).toBe('Within range');
        expect(label(105, 'higher')).toBe('Within range');
        const html = renderReferenceBar(mk(85, 'lower'));
        expect(html).toContain('data-status="normal"');
        expect(html).toContain('badge--success');
    });

    it('shows "Not rated: no SD" and no zones when the Control SD is missing', () => {
        for (const sd of [null, undefined, NaN, 0]) {
            const html = renderReferenceBar(mk(105, 'lower', { mean: 100, sd, n: null, src: 'woods2011' }));
            expect(html).toContain('Not rated: no SD');
            expect(html).toContain('data-status="unrated"');
            expect(html).not.toContain('refbar__zone');
        }
    });

    it('does not claim a missing SD when there is no Control reference at all', () => {
        const html = renderReferenceBar(mk(105, 'lower', null));
        expect(html).not.toContain('refbar__zone');
        expect(html).not.toContain('no SD</span>');
        expect(html).toContain('No reference found for this metric');
    });

    it('keeps zones inside the plot area even when the value sits far outside', () => {
        const html = renderReferenceBar(mk(400, 'lower'));
        const xs = [...html.matchAll(/refbar__zone[^>]* d="M([\d.]+) /g)].map((m) => parseFloat(m[1]));
        xs.forEach((x) => { expect(x).toBeGreaterThanOrEqual(44); expect(x).toBeLessThanOrEqual(348); });
    });
});