/**
 * Trail Making Test (Part A & Part B) - ADHD-oriented computerised version (cTMT).
 *
 * Participants connect 25 circles in order: numbers only (Part A) or
 * alternating numbers and letters, 1-A-2-B-... up to 13-L (Part B). Beyond total
 * time, every target reach is time-stamped and the cursor is sampled at >= 60 Hz,
 * so intra-individual RT variability, error handling, path deviation, behavioural
 * states and motor inhibition can be derived. A Connect-2-Dots control trial
 * (Part A run) provides the psychomotor baseline.
 *
 * ---------------------------------------------------------------------------
 * REFERENCES
 * ---------------------------------------------------------------------------
 *
 * [1] Oades, R. D., & Christiansen, H. (2008). Cognitive switching processes in
 *     young people with ADHD. Archives of Clinical Neuropsychology, 23(1), 21-32.
 *     10.1016/j.acn.2007.09.002
 *     B-A latency and RT variability (SD, CV = SD / mean).
 * [2] Kalka, D., & Pawlowska, M. (2013). Attention and memory functioning in adult
 *     persons with the appearance of hyperactivity disorders. Acta
 *     Neuropsychologica, 11(4), 371-381. 25 targets; time and errors kept apart.
 * [3] Hagen, K., et al. (2014). Activation during the Trail Making Test measured
 *     with fNIRS in healthy elderly subjects. NeuroImage, 85, 583-591.
 *     doi:10.1016/j.neuroimage.2013.09.014. Self-corrected errors not counted.
 * [4] Linari, I., et al. (2022). Unveiling Trail Making Test. Scientific Reports,
 *     12, 14265. doi:10.1038/s41598-022-16431-9. Poisson grid layout, path
 *     deviation, correct vs. false detections (inhibition).
 * [5] Juantorena, G. E., et al. (2026). Machine learning based digital assessment
 *     of MCI using mouse trajectories during the TMT. Scientific Reports, 16,
 *     33163. doi:10.1038/s41598-026-62955-9. Search/Travel/Hesitation states.
 * [6] Zhao, S., et al. (2026). Remote digital cognitive assessment ... OCTAL.
 *     npj Digital Medicine, 9, 162. doi:10.1038/s41746-026-02346-6.
 *     Connect-2-Dots baseline, B/A ratio.
 * [7] Pucci, V., et al. (2024). Auto-GEMS. Aging Clinical and Experimental
 *     Research, 36, 216. doi:10.1007/s40520-024-02862-z. Web-based timing/scoring.
 *
 * ---------------------------------------------------------------------------
 * PARAMETERS AND SCORING
 * ---------------------------------------------------------------------------
 *
 * - Layout: 30 x 30 grid, Poisson(mu = 5) steps, non-crossing strokes, convex
 *   hull >= 40% of the grid [4][5]. Same layout for A and B (same seed).
 * - Baseline: 2 Connect-2-Dots trials at opposite corners before Part A [6].
 * - Timing: performance.now() at every correct reach; dt_i = t_i - t_(i-1) [1].
 * - Errors: wrong selection = error. Resolved by the participant before the
 *   prompt (`promptMs`) = self-corrected [3]; still pending at the prompt
 *   (red flash, like an examiner) = uncorrected [2].
 * - Switching: B - A, B / A and motor-corrected ratio (B - c) / (A - c) [1][2][6].
 * - Path: cumulative distance and integrated area to the ideal polyline [4][5].
 * - States: speed threshold = mean speed of the first segment (1 -> 2), a
 *   transition needs >= 5 consecutive samples [5].
 * - Inhibition: cursor displacement 50-300 ms after a dwell (slow cursor) near a
 *   correct vs. false target, the cursor analogue of a fixation [4].
 *
 * ---------------------------------------------------------------------------
 * ADAPTATIONS AND IMPLEMENTATION NOTES
 * ---------------------------------------------------------------------------
 *
 * - No time limit: completion time is analysed for every participant [2][3].
 * - Inhibition uses a cursor dwell as a in a way proxy for a gaze fixation [4] (no eye tracker).
 * - Cursor rate = max(pointer events, animation frames); the achieved rate is
 *   stored in `sampling`. Layout assumes the window is not resized mid-trial.
 */

import { BaseTask }     from './BaseTask.js';
import { SeededRandom } from '../utils/Random.js';
import { generatePoissonLayout } from '../utils/PoissonLayout.js';
import {
    interItemRTs, iirtv, resampleTrajectory, samplingStats, pathDeviation,
    segmentMeanSpeed, segmentStates, motorInhibition,
} from '../analysis/TrailMakingMetrics.js';

const DEFAULT_CONFIG = {
    variant:         'A',
    count:           25,       // [2][3][6]: 25 targets (A: 1-25, B: 1-13 + A-L)
    seed:            99,
    connect2Trials:  null,     // null to 2 for Part A, 0 for Part B [6]
    baseline:        null,     // pass Part A's baseline to Part B: { connect2Ms, ... }
    promptMs:        2500,     // pending error -> flagged ("uncorrected"); 0 = at once, null = never
    sampleHz:        60,
    minRun:          5,
    speedThreshold:  null,     // px/ms; null -> first-segment mean speed of this trial [5]
    storeTrajectory: true,
    layout:          {},       // overrides for generatePoissonLayout (grid, mu, minCoverage, ...)
};

const MARGIN_X = 5;
const MARGIN_Y = 8;
const rafOf = () => (typeof window !== 'undefined' && window.requestAnimationFrame
    ? window.requestAnimationFrame.bind(window)
    : (fn) => setTimeout(fn, 16));
const cafOf = () => (typeof window !== 'undefined' && window.cancelAnimationFrame
    ? window.cancelAnimationFrame.bind(window)
    : clearTimeout);

export class TrailMakingTask extends BaseTask {
    constructor(config = {}) {
        const cfg = { ...DEFAULT_CONFIG, ...config };
        super('trail-making', `Trail Making Test — Part ${cfg.variant}`, cfg);
        this._items         = [];
        this._nextExpected  = 0;
        this._errors        = 0;
        this._startTime     = null;
        this._points        = [];
        this._errorTimers   = new Set();
        this._baseline      = cfg.baseline ?? null;
        this._reach         = [];
        this._errorEvents   = [];
        this._pending       = [];
        this._promptFired   = false;
        this._promptTimer   = null;
        this._layoutInfo    = null;
        this._traj          = null;
        this._tracking      = false;
        this._cursor        = null;
        this._lastSampleT   = -Infinity;
        this._trackRaf      = null;
        this._handlers      = null;
        this._wrap          = null;
        this._rect          = { left: 0, top: 0, width: 0, height: 0 };
        this._nodeRadiusPx  = 22;
    }

    unmount() {
        this._errorTimers.forEach(id => clearTimeout(id));
        this._errorTimers.clear();
        this._stopTracking();
        this._promptTimer  = null;
        this._startTime    = null;
        this._nextExpected = 0;
        super.unmount();
    }

    _connect2Count() {
        const { connect2Trials, variant, baseline } = this.config;
        return connect2Trials ?? (variant === 'A' && !baseline ? 2 : 0);
    }

    _renderInstructions() {
        const isB    = this.config.variant === 'B';
        const target = isB ? '1 → A → 2 → B → 3 → C …' : '1 → 2 → 3 → 4 …';
        this._buildInstructionShell({
            title:    `Trail Making — Part ${this.config.variant}`,
            subtitle: isB
                ? 'Connect circles by <strong>alternating between numbers and letters</strong>.'
                : 'Connect the numbered circles <strong>in ascending order</strong>.',
            bullets: [
                this._connect2Count() > 0 ? 'First, a short warm-up: connect two circles at opposite corners' : '',
                `Tap each circle in sequence: ${target}`,
                'Connect them as quickly as possible',
                isB ? 'Strictly alternate: always number → letter → number → letter' : '',
                'If you notice a wrong circle, just tap the correct one — a mistake left in place will flash red',
                `${this.config.count} circles total`,
            ].filter(Boolean),
            references: [
                'Oades, R. D., &amp; Christiansen, H. (2008). <em>Archives of Clinical Neuropsychology</em>, <em>23</em>(1), 21–32. https://doi.org/10.1016/j.acn.2007.09.002',
                'Linari, I., et al. (2022). <em>Scientific Reports</em>, <em>12</em>, 14265. https://doi.org/10.1038/s41598-022-16431-9',
            ],
        });
    }

    _renderDemo() {
        const isB = this.config.variant === 'B';
        this._buildDemoShell(`Trail Making ${this.config.variant} — live preview`);
        const stage = document.getElementById('demo-stage');

        const demoNodes = isB
            ? [
                { label: '1', x: 15, y: 50 },
                { label: 'A', x: 35, y: 20 },
                { label: '2', x: 55, y: 50 },
                { label: 'B', x: 75, y: 25 },
                { label: '3', x: 88, y: 55 },
            ]
            : [
                { label: '1', x: 12, y: 55 },
                { label: '2', x: 30, y: 22 },
                { label: '3', x: 55, y: 48 },
                { label: '4', x: 75, y: 18 },
                { label: '5', x: 88, y: 60 },
            ];

        stage.innerHTML = `
      <div class="demo-tmt">
        <svg class="demo-tmt__svg" id="demo-tmt-svg" viewBox="0 0 100 100" preserveAspectRatio="none">
          <polyline id="demo-tmt-line" points="" fill="none"
            stroke="var(--color-primary)" stroke-width="3" vector-effect="non-scaling-stroke"
            stroke-linecap="round" stroke-linejoin="round" opacity="0.7"/>
        </svg>
        ${demoNodes.map((n, i) => `
          <div class="demo-tmt__node" id="demo-tmt-node-${i}"
            style="left:${n.x}%;top:${n.y}%;">
            ${n.label}
          </div>
        `).join('')}
      </div>
    `;

        let step   = 0;
        let pts    = [];
        const STEP = 900;

        const advance = () => {
            if (step >= demoNodes.length) {
                this._demoTimeout(() => {
                    pts  = [];
                    step = 0;
                    const line = document.getElementById('demo-tmt-line');
                    if (line) line.setAttribute('points', '');
                    demoNodes.forEach((_, i) => {
                        const nd = document.getElementById(`demo-tmt-node-${i}`);
                        if (nd) nd.className = 'demo-tmt__node';
                    });
                }, 1200);
                return;
            }

            const node = demoNodes[step];
            const nd   = document.getElementById(`demo-tmt-node-${step}`);
            if (nd) nd.classList.add('demo-tmt__node--done');

            pts.push(`${node.x},${node.y}`);
            const line = document.getElementById('demo-tmt-line');
            if (line) line.setAttribute('points', pts.join(' '));

            step++;
        };

        advance();
        this._demoInterval(advance, STEP);
    }

    setup() {
        this._baseline     = this.config.baseline ?? null;
        this._nextExpected = 0;
        this._errors       = 0;
        this._points       = [];
        this._startTime    = null;
        const n = this._connect2Count();
        if (n > 0) this._runConnect2(n);
        else       this._startMain();
    }

    _startMain() {
        this._items        = this._generateItems();
        this._nextExpected = 0;
        this._errors       = 0;
        this._points       = [];
        this._startTime    = null;
        this._reach        = [];
        this._errorEvents  = [];
        this._pending      = [];
        this._promptFired  = false;
        this._renderTrail();
    }

    // Connect-2-Dots baseline taken from [6]

    _later(fn, ms) {
        const id = setTimeout(() => {
            this._errorTimers.delete(id);
            if (!this._unmounted) fn();
        }, ms);
        this._errorTimers.add(id);
        return id;
    }

    _stampOnset(apply) {
        apply(performance.now());
        rafOf()(() => { if (!this._unmounted) apply(performance.now()); });
    }

    _runConnect2(n) {
        this._baselineTrials = [];
        this._connect2Trial(0, n);
    }

    _connect2Trial(k, n) {
        if (this._unmounted) return;
        const pair = k % 2 === 0
            ? [{ x: MARGIN_X + 2, y: MARGIN_Y + 2 }, { x: 100 - MARGIN_X - 2, y: 100 - MARGIN_Y - 2 }]
            : [{ x: 100 - MARGIN_X - 2, y: MARGIN_Y + 2 }, { x: MARGIN_X + 2, y: 100 - MARGIN_Y - 2 }];

        this._container.innerHTML = `
      <div class="test-screen test-screen--fill">
        <div class="tmt-canvas-wrap">
          <svg class="tmt-svg" id="tmt-svg" viewBox="0 0 100 100" preserveAspectRatio="none">
            <polyline id="tmt-polyline" points="" fill="none"
              stroke="var(--color-primary)" stroke-width="3" vector-effect="non-scaling-stroke"
              stroke-linecap="round" stroke-linejoin="round" opacity="0.65"/>
          </svg>
          ${pair.map((p, i) => `
            <button class="tmt-node" id="tmt-node-${i}"
              style="left:${p.x}%;top:${p.y}%;">${i + 1}</button>`).join('')}
        </div>
      </div>
    `;
        const wrap = this._container.querySelector('.tmt-canvas-wrap');
        this._points = [];
        this._beginTracking(wrap);

        const rec = { t0: null, hits: [] };
        this._stampOnset((t) => { if (!rec.hits.length) rec.t0 = t; });

        [0, 1].forEach((i) => {
            document.getElementById(`tmt-node-${i}`)?.addEventListener('click', (ev) => {
                const t = performance.now();
                if (this._unmounted || rec.hits.length !== i) return;
                if (Number.isFinite(ev.clientX) && this._tracking) this._pushSample(t, ev.clientX, ev.clientY);
                rec.hits.push(t);
                this._points.push(`${pair[i].x},${pair[i].y}`);
                document.getElementById('tmt-polyline')?.setAttribute('points', this._points.join(' '));
                const el = document.getElementById(`tmt-node-${i}`);
                el?.classList.add('tmt-node--done');
                if (el) el.disabled = true;
                if (i === 1) this._finishConnect2Trial(rec, k, n);
            });
        });
    }

    _finishConnect2Trial(rec, k, n) {
        const rs = resampleTrajectory(this._traj, this.config.sampleHz);
        this._stopTracking();
        this._baselineTrials.push({
            connect2Ms:       rec.hits[1] - rec.t0,
            reach1Ms:         rec.hits[0] - rec.t0,
            transitMs:        rec.hits[1] - rec.hits[0],
            meanSpeedPxPerMs: segmentMeanSpeed(rs, rec.hits[0], rec.hits[1]),
        });

        if (k + 1 < n) {
            this._later(() => this._connect2Trial(k + 1, n), 700);
            return;
        }
        const trials = this._baselineTrials;
        const col    = (key) => trials.map((x) => x[key]).filter(Number.isFinite);
        const mean   = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
        const sorted = col('meanSpeedPxPerMs').sort((a, b) => a - b);
        this._baseline = {
            trials,
            connect2Ms:       mean(col('connect2Ms')),
            transitMs:        mean(col('transitMs')),
            meanSpeedPxPerMs: sorted.length ? sorted[Math.floor(sorted.length / 2)] : null,
        };
        this._later(() => {
            this._renderCountdown(3, () => { if (!this._unmounted) this._startMain(); });
        }, 500);
    }

    _generateItems() {
        const n      = this.config.count;
        const labels = this.config.variant === 'A'
            ? Array.from({ length: n }, (_, i) => String(i + 1))
            : Array.from({ length: n }, (_, i) =>
                i % 2 === 0
                    ? String(Math.floor(i / 2) + 1)
                    : String.fromCharCode(65 + Math.floor(i / 2))
            );

        const layout = generatePoissonLayout(new SeededRandom(this.config.seed), { count: n, ...this.config.layout });
        if (layout.cells.length !== n) throw new Error('TMT layout generation failed');
        this._layoutInfo = {
            seed: this.config.seed, grid: layout.grid, mu: layout.mu,
            coverage: layout.coverage, coverageMet: layout.coverageMet, attempts: layout.attempts,
        };

        const g = layout.grid - 1;
        return labels.map((label, i) => ({
            id: i, label, order: i,
            gx: layout.cells[i].x, gy: layout.cells[i].y,
            x:  MARGIN_X + (layout.cells[i].x / g) * (100 - 2 * MARGIN_X),
            y:  MARGIN_Y + (layout.cells[i].y / g) * (100 - 2 * MARGIN_Y),
        }));
    }

    // cursor tracking (>= 60 Hz) based on articles from references [4][5]

    _measure() {
        if (!this._wrap) return;
        const r = this._wrap.getBoundingClientRect();
        this._rect = { left: r.left, top: r.top, width: r.width, height: r.height };
        const node = this._wrap.querySelector('.tmt-node');
        this._nodeRadiusPx = (node?.offsetWidth || 44) / 2;
    }

    _pushSample(t, cx, cy) {
        if (!this._traj || !Number.isFinite(cx) || !Number.isFinite(cy)) return;
        const tt = Math.max(t, this._lastSampleT);
        this._traj.t.push(tt);
        this._traj.x.push(cx - this._rect.left);
        this._traj.y.push(cy - this._rect.top);
        this._cursor      = { cx, cy };
        this._lastSampleT = tt;
    }

    _beginTracking(wrap) {
        this._stopTracking();
        this._wrap        = wrap;
        this._traj        = { t: [], x: [], y: [] };
        this._cursor      = null;
        this._lastSampleT = -Infinity;
        this._tracking    = true;
        this._measure();

        const stamp = (ev) => {
            const now = performance.now();
            return Number.isFinite(ev.timeStamp) && Math.abs(ev.timeStamp - now) < 1000 ? ev.timeStamp : now;
        };
        const onMove = (e) => {
            const list = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
            (list.length ? list : [e]).forEach((ev) => this._pushSample(stamp(ev), ev.clientX, ev.clientY));
        };
        const onLayout = () => this._measure();
        wrap.addEventListener('pointermove', onMove, { passive: true });
        window.addEventListener('resize', onLayout);
        window.addEventListener('scroll', onLayout, { passive: true, capture: true });
        this._handlers = { onMove, onLayout };

        const raf = rafOf();
        const gap = (0.9 * 1000) / this.config.sampleHz;
        const tick = () => {
            if (!this._tracking) return;
            const now = performance.now();
            if (this._cursor && now - this._lastSampleT >= gap) this._pushSample(now, this._cursor.cx, this._cursor.cy);
            this._trackRaf = raf(tick);
        };
        this._trackRaf = raf(tick);
    }

    _stopTracking() {
        this._tracking = false;
        if (this._trackRaf !== null) cafOf()(this._trackRaf);
        this._trackRaf = null;
        if (this._handlers) {
            this._wrap?.removeEventListener('pointermove', this._handlers.onMove);
            window.removeEventListener('resize', this._handlers.onLayout);
            window.removeEventListener('scroll', this._handlers.onLayout, { capture: true });
            this._handlers = null;
        }
    }

    _renderTrail() {
        this._startTrial({ variant: this.config.variant });

        this._container.innerHTML = `
      <div class="test-screen test-screen--fill">
        <div class="test-progress">
          <div class="progress-bar">
            <div class="progress-bar__fill" style="width:0%;"></div>
          </div>
        </div>
        <div class="tmt-canvas-wrap">
          <svg class="tmt-svg" id="tmt-svg" viewBox="0 0 100 100" preserveAspectRatio="none">
            <polyline id="tmt-polyline" points="" fill="none"
              stroke="var(--color-primary)" stroke-width="3" vector-effect="non-scaling-stroke"
              stroke-linecap="round" stroke-linejoin="round" opacity="0.65"/>
          </svg>
          ${this._items.map(item => `
            <button class="tmt-node" id="tmt-node-${item.id}"
              style="left:${item.x}%;top:${item.y}%;"
              data-order="${item.order}">${item.label}</button>
          `).join('')}
        </div>
      </div>
    `;

        this._beginTracking(this._container.querySelector('.tmt-canvas-wrap'));
        this._stampOnset((t) => { if (!this._reach.length) this._startTime = t; });

        this._items.forEach(item => {
            document.getElementById(`tmt-node-${item.id}`)
                ?.addEventListener('click', (ev) => this._handleClick(item, ev));
        });
    }

    _flash(node) {
        if (!node) return;
        node.classList.add('tmt-node--wrong', 'anim-shake');
        const timerId = setTimeout(() => {
            this._errorTimers.delete(timerId);
            if (!this._unmounted) node.classList.remove('tmt-node--wrong', 'anim-shake');
        }, 400);
        this._errorTimers.add(timerId);
    }

    _armPrompt() {
        const ms = this.config.promptMs;
        if (ms === null || ms === undefined || this._promptTimer !== null) return;
        if (ms <= 0) { this._firePrompt(); return; }
        this._promptTimer = setTimeout(() => {
            this._errorTimers.delete(this._promptTimer);
            this._promptTimer = null;
            if (!this._unmounted) this._firePrompt();
        }, ms);
        this._errorTimers.add(this._promptTimer);
    }

    _firePrompt() {
        this._promptFired = true;
        this._pending.forEach(({ evt, id }) => {
            if (evt.resolution === null) evt.resolution = 'prompted';
            this._flash(document.getElementById(`tmt-node-${id}`));
        });
    }

    _resolvePending(rel) {
        this._pending.forEach(({ evt, id }) => {
            if (evt.resolution === null) evt.resolution = 'self';
            evt.resolvedAtMs         = rel;
            evt.correctionLatencyMs  = rel - evt.tMs;
            document.getElementById(`tmt-node-${id}`)?.classList.remove('tmt-node--selected-wrong');
        });
        this._pending = [];
        if (this._promptTimer !== null) {
            clearTimeout(this._promptTimer);
            this._errorTimers.delete(this._promptTimer);
            this._promptTimer = null;
        }
        this._promptFired = false;
    }

    _handleClick(item, ev) {
        const t = performance.now();
        if (this._unmounted) return;
        if (Number.isFinite(ev?.clientX) && this._tracking) this._pushSample(t, ev.clientX, ev.clientY);

        const node = document.getElementById(`tmt-node-${item.id}`);
        const rel  = t - this._startTime;

        this._points.push(`${item.x},${item.y}`);
        document.getElementById('tmt-polyline')?.setAttribute('points', this._points.join(' '));

        if (item.order === this._nextExpected) {
            this._reach.push(t);
            this._resolvePending(rel);
            if (node) {
                node.classList.add('tmt-node--done');
                node.disabled = true;
            }

            this._nextExpected++;

            const pct  = Math.min(100, (this._nextExpected / Math.max(1, this._items.length)) * 100);
            const fill = this._container.querySelector('.progress-bar__fill');
            if (fill) fill.style.width = `${pct}%`;

            if (this._nextExpected >= this._items.length) {
                this._finish();
            }
        } else {
            this._errors++;
            const evt = {
                tMs: rel, expectedOrder: this._nextExpected, selectedOrder: item.order,
                resolution: this._promptFired ? 'prompted' : null,
                resolvedAtMs: null, correctionLatencyMs: null,
            };
            this._errorEvents.push(evt);
            this._pending.push({ evt, id: item.id });
            node?.classList.add('tmt-node--selected-wrong');
            if (this._promptFired) this._flash(node);
            else this._armPrompt();
        }
    }

    _finish() {
        const hz = this.config.sampleHz;
        this._stopTracking();
        this._measure();

        const reachAbs = this._reach;
        const rel      = reachAbs.map((t) => t - this._startTime);
        const totalTime = rel[rel.length - 1];
        const deltas   = interItemRTs(rel);
        const clean    = deltas.filter((_, i) =>
            !this._errorEvents.some((e) => e.tMs > rel[i] && e.tMs <= rel[i + 1]));

        const rs    = resampleTrajectory(this._traj, hz);
        const nodes = this._items.map((it) => ({
            x: (it.x / 100) * this._rect.width,
            y: (it.y / 100) * this._rect.height,
        }));
        const threshold = this.config.speedThreshold
            ?? segmentMeanSpeed(rs, reachAbs[0], reachAbs[1])
            ?? this._baseline?.meanSpeedPxPerMs ?? null;
        const c = this._baseline?.connect2Ms ?? null;
        const r1 = (v) => Math.round(v * 10) / 10;

        const errorEvents = this._errorEvents.map((e) => ({ ...e }));
        this._endTrial({
            variant:             this.config.variant,
            totalTime,
            errors:              this._errors,
            selfCorrectedErrors: errorEvents.filter((e) => e.resolution === 'self').length,
            uncorrectedErrors:   errorEvents.filter((e) => e.resolution === 'prompted').length,
            errorEvents,
            startLatencyMs:      rel[0],
            reachTimesMs:        rel,
            interItemRTs:        deltas,
            iirtv:               iirtv(deltas),
            iirtvClean:          iirtv(clean),
            baseline:            this._baseline,
            motor:               c ? { connect2Ms: c, totalMinusConnect2: totalTime - c, totalOverConnect2: totalTime / c } : null,
            path:                pathDeviation(rs, nodes, reachAbs),
            states:              segmentStates(rs, nodes, {
                thresholdPxPerMs: threshold, nodeRadiusPx: this._nodeRadiusPx, minRun: this.config.minRun,
            }),
            inhibition:          motorInhibition(rs, nodes, reachAbs, {
                thresholdPxPerMs: threshold, minRun: this.config.minRun,
                captureRadiusPx: this._nodeRadiusPx * 4, minDistancePx: this._nodeRadiusPx,
            }),
            layout:              this._layoutInfo,
            sampling:            { ...samplingStats(this._traj), targetHz: hz },
            viewport:            { width: this._rect.width, height: this._rect.height, dpr: window.devicePixelRatio ?? 1 },
            trajectory:          this.config.storeTrajectory && this._traj
                ? { t: this._traj.t.map((v) => r1(v - this._startTime)), x: this._traj.x.map(r1), y: this._traj.y.map(r1) }
                : null,
        });
        this._done();
    }

    renderTrial()     {}
    processResponse() {}
}