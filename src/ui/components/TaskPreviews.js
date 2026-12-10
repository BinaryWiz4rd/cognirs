/**
 * Animated miniature previews for the task tiles on the Setup page.
 */

import { bcstCardSvg, BCST_KEY_CARDS } from '../../tasks/BergCardSortingTask.js';

const VIEW_W = 160;
const VIEW_H = 90;

/** frames that take turns on hover, frame 0 here is the visible resting state */
function sequence(frames) {
    return `<g class="pv-seq">${frames.map((f) => `<g class="pv-f">${f}</g>`).join('')}</g>`;
}

function arrow(x1, x2, y) {
    const dir  = x2 >= x1 ? -1 : 1;
    const head = `M${x2 + dir * 3.5},${y - 2.6} L${x2},${y} L${x2 + dir * 3.5},${y + 2.6}`;
    return `<path class="pv-arrow" d="M${x1},${y} L${x2},${y} ${head}"/>`;
}

function caption(text, y = 76, x = 80) {
    return `<text class="pv-caption" x="${x}" y="${y}">${text}</text>`;
}

function stroop() {
    const trials = [['BLUE', 'red'], ['GREEN', 'green'], ['RED', 'blue'], ['XXXX', 'yellow']];
    const frames = trials.map(([word, ink]) =>
        `<text class="pv-stroop pv-ink--${ink}" x="80" y="31">${word}</text>`);
    const buttons = [19, 51, 83, 115]
        .map((x) => `<rect class="pv-btn" x="${x}" y="64" width="26" height="14" rx="4"/>`).join('');
    return `<rect class="pv-panel" x="20" y="8" width="120" height="46" rx="8"/>${sequence(frames)}${buttons}`;
}

function gngShape(shape, color) {
    const cls = `pv-shape pv-shape--${color}`;
    switch (shape) {
        case 'circle':   return `<circle class="${cls}" cx="80" cy="33" r="16"/>`;
        case 'triangle': return `<polygon class="${cls}" points="80,16 97,48 63,48"/>`;
        case 'star': {
            const pts = Array.from({ length: 10 }, (_, i) => {
                const rad = i % 2 === 0 ? 18 : 7.5;
                const ang = -Math.PI / 2 + (i * Math.PI) / 5;
                return `${(80 + rad * Math.cos(ang)).toFixed(1)},${(33 + rad * Math.sin(ang)).toFixed(1)}`;
            });
            return `<polygon class="${cls}" points="${pts.join(' ')}"/>`;
        }
        default:         return `<rect class="${cls}" x="64" y="17" width="32" height="32" rx="2"/>`;
    }
}

function goNoGo() {
    const trials = [
        { shape: 'square',   color: 'red',   go: true },
        { shape: 'circle',   color: 'blue' },
        { shape: 'triangle', color: 'green' },
        { shape: 'square',   color: 'red',   go: true },
    ];
    const frames = trials.map((t) => `
        <rect class="pv-panel${t.go ? ' pv-panel--ok' : ''}" x="50" y="3" width="60" height="60" rx="8"/>
        ${gngShape(t.shape, t.color)}
        <rect class="pv-pill${t.go ? ' pv-pill--on' : ''}" x="49" y="70" width="62" height="14" rx="7"/>
        <text class="pv-pill-text${t.go ? ' pv-pill-text--on' : ''}" x="80" y="77.5">${t.go ? 'SPACE' : 'NO PRESS'}</text>`);
    return sequence(frames);
}

function cpt() {
    const trials = [
        { letter: 'A', cls: ' pv-card--cue' },
        { letter: 'X', cls: ' pv-card--hit' },
        { letter: 'B', cls: '' },
        { letter: 'X', cls: '' },
    ];
    const frames = trials.map((t) => `
        <rect class="pv-card${t.cls}" x="55" y="5" width="50" height="50" rx="10"/>
        <text class="pv-letter" x="80" y="31">${t.letter}</text>`);
    return `${sequence(frames)}${caption('Press only for X after A', 74)}`;
}

function nBack({ n = 2 } = {}) {
    const letters = {
        1: ['K', 'T', 'T', 'M'],
        2: ['K', 'T', 'K', 'M'],
        3: ['K', 'T', 'M', 'K'],
    }[n] ?? ['K', 'T', 'K', 'M'];
    const frames = letters.map((letter, i) => `
        <rect class="pv-card${i === n ? ' pv-card--hit' : ''}" x="55" y="5" width="50" height="50" rx="10"/>
        <text class="pv-letter" x="80" y="31">${letter}</text>`);
    return `${sequence(frames)}
        <text class="pv-tag" x="8" y="12">${n}-BACK</text>
        ${caption(`Press if same as ${n} back`, 74)}`;
}

function digitSpan({ variant = 'forward' } = {}) {
    const backward = variant === 'backward';
    const digits   = backward ? ['7', '1', '6', '4'] : ['3', '8', '5', '2'];
    const frames   = digits.map((d) => `<text class="pv-digit" x="80" y="31">${d}</text>`);
    const note     = backward
        ? `${arrow(36, 18, 72)}${caption('Repeat in reverse', 76, 84)}`
        : `${caption('Repeat in order', 76, 76)}${arrow(124, 142, 72)}`;
    return `<rect class="pv-panel" x="50" y="5" width="60" height="50" rx="8"/>${sequence(frames)}${note}`;
}

const TMT_NODES = [[22, 62], [46, 22], [76, 58], [100, 20], [126, 62], [141, 30]];

function trailMaking({ variant = 'A' } = {}) {
    const labels = variant === 'B' ? ['1', 'A', '2', 'B', '3', 'C'] : ['1', '2', '3', '4', '5', '6'];
    const segments = TMT_NODES.slice(1).map(([x, y], i) => {
        const [px, py] = TMT_NODES[i];
        return `<line class="pv-seg pv-seg--${i + 1}" pathLength="1" x1="${px}" y1="${py}" x2="${x}" y2="${y}"/>`;
    }).join('');
    const nodes = TMT_NODES.map(([x, y], i) => `
        <g class="pv-node" transform="translate(${x} ${y})">
          <circle class="pv-node__ring" r="10"/>
          <text class="pv-node__label" y="0.5">${labels[i]}</text>
          <g class="pv-done pv-done--${i + 1}">
            <circle class="pv-node__fill" r="10"/>
            <text class="pv-node__label pv-node__label--on" y="0.5">${labels[i]}</text>
          </g>
        </g>`).join('');
    return `${segments}${nodes}`;
}

const BCST_KEY_X  = [16, 50, 84, 118];
const BCST_SCALE  = 0.26;
const BCST_START  = { x: 67, y: 50 };
const BCST_CARD_W = 100 * BCST_SCALE;
const BCST_CARD_H = 140 * BCST_SCALE;

function bcstFace(card) {
    return bcstCardSvg(card).replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
}

function bcstCard(card, extraClass = '') {
    return `<g transform="scale(${BCST_SCALE})">
        <rect class="pv-bcst-card ${extraClass}" x="2" y="2" width="96" height="136" rx="9"/>
        ${bcstFace(card)}
      </g>`;
}

function bcst() {
    const keys = BCST_KEY_CARDS.map((card, i) => `
        <g transform="translate(${BCST_KEY_X[i]} 4)" class="pv-key pv-key--${i + 1}">${bcstCard(card)}</g>`).join('');
    const dealt = [
        { card: { color: 'green', shape: 'cross',    number: 2 }, cls: 'pv-deal--a' },
        { card: { color: 'blue',  shape: 'triangle', number: 1 }, cls: 'pv-deal--b' },
    ];
    const deck = dealt.map(({ card, cls }) => `
        <g transform="translate(${BCST_START.x} ${BCST_START.y})"><g class="pv-deal ${cls}">${bcstCard(card)}</g></g>`).join('');
    return `${keys}${deck}`;
}

function taskSwitching() {
    const frames = [
        `<text class="pv-cue" x="80" y="33">ATTEND LETTER</text>`,
        `<text class="pv-stim" x="80" y="33">G7</text>`,
        `<text class="pv-cue" x="80" y="33">ATTEND NUMBER</text>`,
        `<text class="pv-stim" x="80" y="33">K4</text>`,
    ];
    const keys = `
        <rect class="pv-btn" x="56" y="66" width="21" height="14" rx="4"/>
        <rect class="pv-btn" x="83" y="66" width="21" height="14" rx="4"/>
        ${arrow(70, 62, 73)}${arrow(90, 98, 73)}`;
    return `<rect class="pv-panel" x="28" y="6" width="104" height="52" rx="8"/>${sequence(frames)}${keys}`;
}

const BUILDERS = {
    'stroop':         stroop,
    'go-no-go':       goNoGo,
    'cpt':            cpt,
    'n-back':         nBack,
    'digit-span':     digitSpan,
    'trail-making':   trailMaking,
    'bcst':           bcst,
    'task-switching': taskSwitching,
};

export function taskPreview(taskId, config = {}) {
    const build = BUILDERS[taskId];
    if (!build) return '';
    return `<svg class="pv" viewBox="0 0 ${VIEW_W} ${VIEW_H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">${build(config)}</svg>`;
}