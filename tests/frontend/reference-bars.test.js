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
        expect(cited).toEqual(expect.arrayContaining(['kolodny2017', 'kolodny2020']));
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
