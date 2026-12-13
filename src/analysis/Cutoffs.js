/**
 * Cut-offs used by SessionInsights.js to grade each area as strong / typical / weak.
 *
 * RULE (the same one the Results page uses for its reference bars)
 *   strong  = at or better than the published healthy-control mean.
 *   weak    = more than 2 SD worse than that mean ("outside" on the reference bar),
 *             or the published lower-tail threshold where the paper reports one
 *             (digit span: 5th percentile for forward, 3.8th percentile for backward).
 *   typical = everything in between.
 *
 * Every entry says where it comes from:
 *   basis 'printed'  mean and SD (or lower-tail threshold) are printed in the paper.
 *   basis 'derived'  computed from printed numbers (SEM x sqrt(n), F and means, ...).
 *   basis 'mean'     only the healthy mean is printed; there is no 'weak' value.
 *
 * Participants aged 12 or younger get the child values when a child sample exists; all others
 * get the adult values. Fixed cut-offs are NOT clinical norms and carry no sex adjustment.
 * The full table with references is in docs/TECHNICAL.md, section 6.3.
 */

export const CHILD_MAX_AGE = 12;

export const ageBandOf = (age) => {
  const a = Number(age);
  return Number.isFinite(a) && a > 0 && a <= CHILD_MAX_AGE ? 'child' : 'adult';
};

const lower = { higherIsBetter: false };
const higher = { higherIsBetter: true };

export const CUTOFFS = {
  // King et al. (2007), Table 2 (adults, same 4-colour manual Stroop).
  'stroop.accuracy': {
    adult: { strong: 96.4, weak: 85.1, ...higher, basis: 'derived', src: 'King et al., 2007, Table 2' },
  },
  'stroop.interferenceRT': {
    adult: { strong: 69, weak: 216, ...lower, basis: 'derived', src: 'King et al., 2007, Table 2 and F test' },
  },

  // Kolodny et al., 2020 tested adults with ADHD only, so adults are not graded.
  'gonogo.commission': {
    child: { strong: 29, weak: 67, ...lower, basis: 'printed', src: 'Vaurio et al., 2009, Table 2' },
  },

  // Children 8-12 y: (Yan & Huang-Pollock, 2023, Table 1)
  'nback.dprime': {
    child: [
      { n: 1, strong: 2.74, weak: 0.9, ...higher, basis: 'printed', src: 'Yan & Huang-Pollock, 2023, Table 1' },
      { n: 2, strong: 1.4, weak: 0.46, ...higher, basis: 'printed', src: 'Yan & Huang-Pollock, 2023, Table 1' },
      { n: 3, strong: 0.93, weak: 0.03, ...higher, basis: 'printed', src: 'Yan & Huang-Pollock, 2023, Table 1' },
    ],
  },

  // Woods et al. (2011), Exp. 2 (Table 6 means; lower-tail thresholds: 5.00% <= 5.08 FS, 3.8% < 3.25 BS)
  'digit.forward':  { adult: { strong: 6.52, weak: 5.08, ...higher, basis: 'printed', src: 'Woods et al., 2011, Exp. 2' } },
  'digit.backward': { adult: { strong: 4.91, weak: 3.25, ...higher, basis: 'printed', src: 'Woods et al., 2011, Exp. 2' } },

  // Zhao et al. (2026), Study 1, Table 2 (194 English-speaking healthy adults, mean age 31.60 y)
  'tmt.ratio': { adult: { strong: 1.48, weak: 2.19, ...lower, basis: 'printed', src: 'Zhao et al., 2026, Table 2' } },
  'tmt.timeA': { adult: { strong: 20.28, weak: 38.76, ...lower, basis: 'printed', src: 'Zhao et al., 2026, Table 2' } },
  'tmt.timeB': { adult: { strong: 29.01, weak: 52.09, ...lower, basis: 'printed', src: 'Zhao et al., 2026, Table 2' } },

  // Fox et al. (2013), Table 1, first 64 trials
  'bcst.perseverative': { adult: { strong: 12.9, weak: 30.3, ...lower, basis: 'printed', src: 'Fox et al., 2013, Table 1' } },
  'bcst.total':         { adult: { strong: 30.8, weak: 60.4, ...lower, basis: 'printed', src: 'Fox et al., 2013, Table 1' } },

  // Bugg & Braver (2016), Exp. 1 & Table 2
  'ts.accuracy':   { adult: { strong: 94.6, weak: 84.1, ...higher, basis: 'derived', src: 'Bugg & Braver, 2016, Table 2' } },
  'ts.trce':       { adult: { strong: 64, weak: null, ...lower, basis: 'mean', src: 'Bugg & Braver, 2016, Exp. 1' } },
  'ts.switchCost': { adult: { strong: 43, weak: null, ...lower, basis: 'mean', src: 'Bugg & Braver, 2016, Exp. 1' } },
};

/**
 * Returns the cut-off spec for one metric, picking the child values for participants aged 12 or younger
 * when a child sample exists. N-back also needs the load n (loads above the highest tabulated one reuse it).
 */
export function getCutoff(id, { age = null, n = null } = {}) {
  const entry = CUTOFFS[id];
  if (!entry) return null;
  const band = ageBandOf(age);
  let spec = band === 'child' && entry.child ? entry.child : entry.adult;
  if (!spec) return null; // no published reference for this age band: not graded
  if (Array.isArray(spec)) {
    const level = Math.max(1, Number(n) || 1);
    spec = spec.find((s) => s.n === level) ?? spec.filter((s) => s.n <= level).pop() ?? spec[spec.length - 1];
  }
  return { ...spec, band: entry.child && band === 'child' ? 'child' : 'adult' };
}