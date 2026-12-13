/**
 * Per metric dual track reference bar.
 *
 * Draws, inside one metric card, the participant's value against the published Control and ADHD
 * group means (+/- 1 SD) on a shared horizontal axis.
 *
 * Pure string output (no DOM access) so it can be unit-tested and rendered by ResultsPage.
 */

import {
    STATUS, classifyAgainstControl, computeAxis, formatReferenceValue, SOURCES,
} from '../../analysis/NormativeReferences.js';

const HTML_ESCAPE_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch]);

const W = 360;                 // viewBox width (compact)
const X0 = 44;                 // left edge of the plot (room for the "Control" / "ADHD" labels)
const X1 = W - 12;             // right edge of the plot
const TRACK_H = 14;
const TRACK_Y = { control: 16, adhd: 33 };
const AXIS_Y = TRACK_Y.adhd + TRACK_H + 5;
const TICK_LABEL_Y = AXIS_Y + 10;
const PILL_Y = AXIS_Y + 14;
const PILL_H = 14;
const H = PILL_Y + PILL_H + 4;

const STATUS_TEXT = {
    [STATUS.NORMAL]:     'Within range',
    [STATUS.BORDERLINE]: 'Borderline',
    [STATUS.OUTSIDE]:    'Outside range',
};

const BETTER_TEXT = 'Better than average';
const UNRATED_NO_SD_TEXT = 'Not rated: no SD';

const f1 = (n) => Math.round(n * 10) / 10;

const hasUsableSd = (g) => !!g && Number.isFinite(g.mean) && Number.isFinite(g.sd) && g.sd > 0;

/** Signed SD distance on the worse side of the Control mean (negative = better). Mirrors classifyAgainstControl. */
function worseZ(value, control, dir) {
    return dir === 'higher' ? (control.mean - value) / control.sd : (value - control.mean) / control.sd;
}

/** Rectangle with only the requested sides rounded (so zones follow the track's rounded ends). */
function zonePath(xa, xb, y, h, r, roundLeft, roundRight) {
    const rl = roundLeft ? r : 0;
    const rr = roundRight ? r : 0;
    return `M${f1(xa + rl)} ${y}H${f1(xb - rr)}`
        + (rr ? `A${rr} ${rr} 0 0 1 ${f1(xb)} ${y + rr}V${f1(y + h - rr)}A${rr} ${rr} 0 0 1 ${f1(xb - rr)} ${y + h}` : `V${y + h}`)
        + `H${f1(xa + rl)}`
        + (rl ? `A${rl} ${rl} 0 0 1 ${f1(xa)} ${f1(y + h - rl)}V${f1(y + rl)}A${rl} ${rl} 0 0 1 ${f1(xa + rl)} ${y}` : `V${y}`)
        + 'Z';
}

/**
 * Rating zones for the Control track, in axis order (left to right).
 * Within/better = green, 1-2 SD worse = amber, >2 SD worse = red. Direction decides which side is "worse".
 */
function controlZones(control, dir, xs) {
    const { mean, sd } = control;
    const clampX = (v) => Math.min(X1, Math.max(X0, xs(v)));
    const higher = dir === 'higher';
    const edges = higher
        ? [[-Infinity, mean - 2 * sd, 'bad'], [mean - 2 * sd, mean - sd, 'warn'], [mean - sd, Infinity, 'ok']]
        : [[-Infinity, mean + sd, 'ok'], [mean + sd, mean + 2 * sd, 'warn'], [mean + 2 * sd, Infinity, 'bad']];
    return edges.map(([a, b, kind]) => {
        const xa = a === -Infinity ? X0 : clampX(a);
        const xb = b === Infinity ? X1 : clampX(b);
        return { kind, xa, xb };
    }).filter((z) => z.xb - z.xa > 0.05);
}

function groupSummary(label, g, spec, cite) {
    if (!g) return '';
    const spread = Number.isFinite(g.sd) ? ` ± ${formatReferenceValue(g.sd, { ...spec, unit: '' })}` : ' (no SD)';
    return `<span class="refbar-caption__item">${label} ${esc(formatReferenceValue(g.mean, spec))}${esc(spread)} <sup>[${cite(g.src)}]</sup></span>`;
}

function trackSvg(key, label, g, xs, spec, zones = false) {
    const y = TRACK_Y[key];
    const mid = y + TRACK_H / 2;
    const cls = `refbar__${key}`;
    const parts = [
        `<text class="refbar__label" x="${X0 - 6}" y="${mid + 3}" text-anchor="end">${label}</text>`,
        `<rect class="refbar__track" x="${X0}" y="${y}" width="${X1 - X0}" height="${TRACK_H}" rx="5" ry="5"/>`,
    ];

    if (!g) {
        parts.push(`<text class="refbar__missing" x="${(X0 + X1) / 2}" y="${mid + 3}" text-anchor="middle">No reference found for this metric</text>`);
        return parts.join('');
    }

    const mx = xs(g.mean);
    const showZones = zones && hasUsableSd(g);
    if (showZones) {
        const ZX0 = X0 + 1;
        const ZX1 = X1 - 1;
        for (const z of controlZones(g, spec.dir, xs)) {
            const xa = Math.max(ZX0, z.xa);
            const xb = Math.min(ZX1, z.xb);
            if (xb - xa <= 0.05) continue;
            parts.push(`<path class="refbar__zone refbar__zone--${z.kind}" data-zone="${z.kind}" d="${zonePath(xa, xb, y + 1, TRACK_H - 2, 4, xa <= ZX0 + 0.01, xb >= ZX1 - 0.01)}"/>`);
        }
    }
    if (Number.isFinite(g.sd)) {
        const lo = xs(g.mean - g.sd);
        const hi = xs(g.mean + g.sd);
        const bx0 = Math.max(X0, lo);
        const bx1 = Math.min(X1, hi);
        if (!showZones) parts.push(`<rect class="refbar__band ${cls}" x="${f1(bx0)}" y="${y + 1}" width="${f1(Math.max(0, bx1 - bx0))}" height="${TRACK_H - 2}" rx="3" ry="3"/>`);
        parts.push(`<line class="refbar__whisker ${cls}" x1="${f1(bx0)}" y1="${mid}" x2="${f1(bx1)}" y2="${mid}"/>`);
        if (lo >= X0) parts.push(`<line class="refbar__cap ${cls}" x1="${f1(lo)}" y1="${mid - 4}" x2="${f1(lo)}" y2="${mid + 4}"/>`);
        if (hi <= X1) parts.push(`<line class="refbar__cap ${cls}" x1="${f1(hi)}" y1="${mid - 4}" x2="${f1(hi)}" y2="${mid + 4}"/>`);
    }
    parts.push(`<line class="refbar__mean ${cls}" x1="${f1(mx)}" y1="${y + 2}" x2="${f1(mx)}" y2="${y + TRACK_H - 2}"/>`);
    return parts.join('');
}

/**
 * @param {object}   spec  one entry from buildMetricReferences()
 * @param {function} cite  (sourceId) => reference number shown as [n]; registers the source for the card
 * @returns {string} HTML for the chart and its caption
 */
export function renderReferenceBar(spec, cite = () => 1) {
    // Widen the axis to Control mean +/- 2 SD so the amber and red zones are always on the chart.
    const axisSpec = hasUsableSd(spec.control)
        ? { ...spec, control: { ...spec.control, sd: spec.control.sd * 2 } }
        : spec;
    const axis = computeAxis(axisSpec);
    const xs = (v) => X0 + ((v - axis.lo) / (axis.hi - axis.lo)) * (X1 - X0);
    const status = classifyAgainstControl(spec.value, spec.control, spec.dir);
    const higherBetter = spec.dir === 'higher';
    const header = higherBetter ? '← Worse  |  Better →' : '← Better  |  Worse →';

    const vx = xs(spec.value);
    const valueText = formatReferenceValue(spec.value, spec);
    const pillW = Math.max(32, valueText.length * 5.6 + 12);
    const pillX = Math.min(W - pillW - 2, Math.max(2, vx - pillW / 2));
    const midC = TRACK_Y.control + TRACK_H / 2;
    const midA = TRACK_Y.adhd + TRACK_H / 2;

    const grid = axis.ticks.map((t) => {
        const x = f1(xs(t));
        const label = formatReferenceValue(t, { unit: '', decimals: axis.step < 1 ? 1 : 0 });
        return `<line class="refbar__grid" x1="${x}" y1="${TRACK_Y.control - 3}" x2="${x}" y2="${AXIS_Y}"/>`
             + `<text class="refbar__tick" x="${x}" y="${TICK_LABEL_Y}" text-anchor="middle">${esc(label)}</text>`;
    }).join('');

    const control = spec.control;
    const betterThanAverage = status === STATUS.NORMAL && worseZ(spec.value, control, spec.dir) < -1;
    let statusLabel = STATUS_TEXT[status] ?? 'Not rated';
    if (betterThanAverage) statusLabel = BETTER_TEXT;
    else if (status === STATUS.UNRATED && control && !hasUsableSd(control)) statusLabel = UNRATED_NO_SD_TEXT;
    const aria = `${spec.label}: your value ${valueText}. ${statusLabel}. ${header.replace(/\s+/g, ' ')}.`;

    const svg = `
      <svg class="refbar__svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(aria)}" preserveAspectRatio="xMidYMid meet">
        <title>${esc(aria)}</title>
        <text class="refbar__direction" x="${(X0 + X1) / 2}" y="9" text-anchor="middle">${esc(header)}</text>
        ${grid}
        <line class="refbar__axis" x1="${X0}" y1="${AXIS_Y}" x2="${X1}" y2="${AXIS_Y}"/>
        ${trackSvg('control', 'Control', spec.control, xs, spec, true)}
        ${trackSvg('adhd', 'ADHD', spec.adhd, xs, spec)}
        <g class="refbar__pin">
          <line class="refbar__pin-line" x1="${f1(vx)}" y1="${TRACK_Y.control - 3}" x2="${f1(vx)}" y2="${PILL_Y}"/>
          <circle class="refbar__dot" cx="${f1(vx)}" cy="${midC}" r="3.5"/>
          <circle class="refbar__dot" cx="${f1(vx)}" cy="${midA}" r="3.5"/>
          <rect class="refbar__pill" x="${f1(pillX)}" y="${PILL_Y}" width="${f1(pillW)}" height="${PILL_H}" rx="${PILL_H / 2}" ry="${PILL_H / 2}"/>
          <text class="refbar__pill-text" x="${f1(pillX + pillW / 2)}" y="${PILL_Y + 10.5}" text-anchor="middle">${esc(valueText)}</text>
        </g>
      </svg>`;

    const badgeClass = {
        [STATUS.NORMAL]: 'badge--success', [STATUS.BORDERLINE]: 'badge--warning',
        [STATUS.OUTSIDE]: 'badge--danger', [STATUS.UNRATED]: 'badge--neutral',
    }[status];

    return `
      <div class="refbar refbar--${status}${betterThanAverage ? ' refbar--better' : ''}" data-status="${status}">
        <div class="refbar__scroll">${svg}</div>
        <div class="refbar-caption">
          <span class="badge ${badgeClass} refbar-caption__status">${esc(statusLabel)}</span>
          ${groupSummary('Control', spec.control, spec, cite)}
          ${groupSummary('ADHD', spec.adhd, spec, cite)}
        </div>
      </div>`;
}

/** "Reference values from" block listing the sources a card used, numbered like the [n] markers. */
export function renderReferenceList(sourceIds) {
    if (!sourceIds.length) return '';
    return `
      <div class="results-references">
        <span class="results-references__title">Reference values from</span>
        ${sourceIds.map((id, i) => `
          <div class="results-references__item">[${i + 1}] ${SOURCES[id].citation}
            <span class="results-references__sample">${esc(SOURCES[id].sample)}</span>
          </div>`).join('')}
      </div>`;
}