/**
 * Go / No-Go Task - rare vs. prevalent No-Go.
 *
 * This task measures response inhibition: the ability to stop an
 * automatic response. Participants view coloured shapes presented
 * one at a time. A red square is the Go stimulus (press Space);
 * all other colour-shape combinations are No-Go stimuli (withhold
 * the response).
 *
 * The task has two conditions. In the rare-No-go condition, 75% of
 * trials are Go, which encourages participants to respond. In the
 * prevalent-No-go condition, 75% are No-Go, making responses less
 * frequent. Comparing the conditions helps assess how well
 * participants inhibit an established response tendency.
 *
 * Commission errors (presses on No-Go trials) are the main measure
 * of response inhibition, especially in the rare-No-go condition.
 *
 * ---------------------------------------------------------------------------
 * REFERENCES
 * ---------------------------------------------------------------------------
 *
 * [1] Kolodny, T., Mevorach, C., Stern, P., Biderman, N., Ankaoua, M.,
 *     Tsafrir, S., & Shalev, L. (2020). Fronto-parietal engagement in
 *     response inhibition is inversely scaled with attention-deficit/
 *     hyperactivity disorder symptom severity. NeuroImage: Clinical, 25,
 *     102119. doi:10.1016/j.nicl.2019.102119
 *
 *     Main source for task design, stimuli, trial proportions, timing
 *     and behavioural measures (Methods 2.3-2.5, Results 3.1 and Fig. 1).
 *
 * [2] Kolodny et al. (2020), Supplementary Materials, Section S.2
 *     ("The Go/No-go task"), doi:10.1016/j.nicl.2019.102119
 *
 *     Details of the stimuli, No-Go classes, timing, trial sequence
 *     and scoring.
 *
 * [3] Kolodny, T., Mevorach, C., & Shalev, L. (2017). Isolating response
 *     inhibition in the brain: Parietal vs. frontal contribution. Cortex,
 *     88, 173-185. doi:10.1016/j.cortex.2016.12.012
 *
 *     It was referenced in [1], and it is a original description of the
 *     rare/prevalent No-Go design.
 *
 * ---------------------------------------------------------------------------
 * PARAMETERS AND SCORING
 * ---------------------------------------------------------------------------
 *
 * - Go stimulus: red square. No-Go stimuli: the other 15 combinations
 *   of red, blue, green and yellow with square, circle, triangle and star [2].
 * - No-Go classes (each 1/3 of No-Go trials) [2]:
 *   same colour (3 stimuli), same shape (3 stimuli), and different
 *   colour and shape (9 stimuli).
 * - Conditions: rare-No-go (75% Go, 25% No-Go) and prevalent-No-go
 *   (25% Go, 75% No-Go) [1, 2].
 * - Block order: counterbalanced using `seed` (odd = rare first) [1].
 * - Stimulus duration: 100 ms [1, 2].
 * - Inter-stimulus interval: jittered, minimum 1800 ms [2].
 * - Sequence constraint: no more than 3 rare events in a row [2].
 * - Response: Space bar. Reaction time is measured from stimulus onset [2].
 *
 * Scores are calculated separately for each condition [1, 2]:
 * - Commission errors: presses on No-Go trials (false alarms).
 * - Omission errors: missed Go trials.
 * - Mean reaction time and RT standard deviation for correct Go responses.
 *
 * The following effects are used to check the condition difference [1]:
 * - Prevalence RT effect: mean RT(prevalent) - mean RT(rare).
 * - Commission effect: commission rate(rare) - commission rate(prevalent).
 *
 * Go responses are expected to be faster, and commission errors more
 * frequent, in the rare-No-go condition.
 *
 * ---------------------------------------------------------------------------
 * ADAPTATIONS AND IMPLEMENTATION NOTES
 * ---------------------------------------------------------------------------
 *
 * The original procedure was adapted to fit the Cognirs test battery:
 *
 * - Trial count: one 36-trial block per condition (72 trials total),
 *   instead of two 164-trial blocks per condition [1, 2]. The test takes
 *   about 3 minutes, but each block has only 9 rare events, giving a
 *   commission rate resolution of about 11 percentage points.
 * - Inter-stimulus interval: 1800-4000 ms (shifted exponential,
 *   mean about 2.25 s), instead of 1.8-12 s (mean 2.75 s) [2].
 *   I used a shorter range to reduce test duration while keeping the
 *   original minimum interval.
 * - Visual feedback: The article did not mention feedback, but I have
 *   decided to match other cognitive tasks in the battery, so I added it.
 *   The frame turns green after a press on a Go stimulus and red after a press on a
 *   No-Go stimulus, and lasts 350 ms. 
 * - Practice: eight unscored trials with a fixed 1800 ms interval and
 *   equal numbers of Go and No-Go stimuli, instead of a separate
 *   familiarisation session [1].
 * - Response input: Space bar instead of an MRI-compatible response box [1].
 * - Response window: 1000 ms after stimulus onset. The article does
 *   not specify a response deadline, so I made the later responses ignored.
 * - Display: a fixation cross appears inside a framed stimulus area
 *   on the dashboard background instead of a full-screen black display.
 * - A 3 s pause separates the two blocks.
 * - Trial-start and trial-end markers are sent to the fNIRS recorder
 *   instead of to the fMRI.
 */

import { BaseTask }     from './BaseTask.js';
import { SeededRandom } from '../utils/Random.js';
import { DataUtils }    from '../utils/DataUtils.js';

export const CONDITION = {
    RARE:      'rare-no-go',
    PREVALENT: 'prevalent-no-go',
};

const DEFAULT_CONFIG = {
    trials:           72,     // total test trials, split over the two conditions (mentioned above)
    rareRatio:        0.25,   // proportion of rare events in a block (25% / 75%) [1]
    practiceTrials:   8,      // separate familiarisation session
    stimMs:           100,    // stimulus duration [1]
    responseWindowMs: 1000,
    feedbackMs:       350,    // colour flash after a press
    minIsiMs:         1800,   // 1.8-12 s ISI range in [1]
    maxIsiMs:         4000,
    isiScaleMs:       450,    // mean of the exponential part above minIsiMs
    leadInMs:         1000,   // fixation before the first stimulus of a run
    blockBreakMs:     3000,   // pause between the two blocks
    maxRareRun:       3,      // [1]
    blockOrder:       null,   // 'rare-first' | 'prevalent-first', null = derived from seed
    seed:             31,
};

const COLORS = ['red', 'blue', 'green', 'yellow'];
const SHAPES = ['square', 'circle', 'triangle', 'star'];
const NO_GO_TYPES = ['same-color', 'same-shape', 'different'];

const GO_STIMULUS = { id: 'red-square', color: 'red', shape: 'square', noGoType: null };

function makeStimulus(color, shape, noGoType) {
    return { id: `${color}-${shape}`, color, shape, noGoType };
}

/** The 15 No-Go stimuli grouped by their relation to the Go stimulus (supplement S.2). */
export function buildNoGoPools() {
    const otherColors = COLORS.filter((c) => c !== 'red');
    const otherShapes = SHAPES.filter((s) => s !== 'square');
    return {
        'same-color': otherShapes.map((s) => makeStimulus('red', s, 'same-color')),
        'same-shape': otherColors.map((c) => makeStimulus(c, 'square', 'same-shape')),
        'different':  otherColors.flatMap((c) => otherShapes.map((s) => makeStimulus(c, s, 'different'))),
    };
}

function starPoints(cx, cy, outer, inner) {
    const pts = [];
    for (let i = 0; i < 10; i++) {
        const angle = -Math.PI / 2 + (i * Math.PI) / 5;
        const r     = i % 2 === 0 ? outer : inner;
        pts.push(`${(cx + r * Math.cos(angle)).toFixed(1)},${(cy + r * Math.sin(angle)).toFixed(1)}`);
    }
    return pts.join(' ');
}

const SHAPE_MARKUP = {
    square:   '<rect x="14" y="14" width="72" height="72" rx="2"/>',
    circle:   '<circle cx="50" cy="50" r="40"/>',
    triangle: '<polygon points="50,12 92,86 8,86"/>',
    star:     `<polygon points="${starPoints(50, 53, 46, 19)}"/>`,
};

function shapeSvg(shape, color, cls = 'gng-shape') {
    return `<svg class="${cls} gng-shape--${color}" viewBox="0 0 100 100" aria-hidden="true">${SHAPE_MARKUP[shape]}</svg>`;
}

function legendHtml() {
    return `
        <div class="gng-legend">
          <div class="gng-legend__item">
            <div class="gng-legend__stim">${shapeSvg('square', 'red', 'gng-shape gng-shape--sm')}</div>
            <div class="gng-legend__text"><kbd class="gng-kbd">Space</kbd><span>Go · red square</span></div>
          </div>
          <div class="gng-legend__item">
            <div class="gng-legend__stim">
              ${shapeSvg('square', 'blue', 'gng-shape gng-shape--sm')}
              ${shapeSvg('circle', 'red', 'gng-shape gng-shape--sm')}
              ${shapeSvg('star', 'green', 'gng-shape gng-shape--sm')}
            </div>
            <div class="gng-legend__text"><span class="gng-legend__none">No press</span><span>No-Go · anything else</span></div>
          </div>
        </div>`;
}

function sampleSd(values) {
    return DataUtils.std(values);
}

function conditionStats(trials) {
    const go      = trials.filter((r) => r.isGo);
    const nogo    = trials.filter((r) => !r.isGo);
    const commissions = nogo.filter((r) => r.commission).length;
    const omissions   = go.filter((r) => r.omission).length;
    const rts = go
        .filter((r) => r.correct && typeof r.reactionTime === 'number'
            && Number.isFinite(r.reactionTime) && r.reactionTime > 0)
        .map((r) => r.reactionTime);

    return {
        trials:         trials.length,
        go:             go.length,
        nogo:           nogo.length,
        commissions,
        omissions,
        commissionRate: nogo.length ? commissions / nogo.length : null,
        omissionRate:   go.length ? omissions / go.length : null,
        rtCount:        rts.length,
        meanRT:         DataUtils.mean(rts),
        sdRT:           sampleSd(rts),
    };
}

export function summarizeGoNoGo(results = []) {
    const trials = results.filter((r) => r && r.isGo !== undefined);
    const rare       = conditionStats(trials.filter((r) => r.condition === CONDITION.RARE));
    const prevalent  = conditionStats(trials.filter((r) => r.condition === CONDITION.PREVALENT));
    const all        = conditionStats(trials);
    const diff = (a, b) => (typeof a === 'number' && typeof b === 'number' ? a - b : null);

    return {
        trials:           trials.length,
        rare, prevalent, all,
        prevalenceRtEffect: diff(prevalent.meanRT, rare.meanRT),
        commissionEffect:   diff(rare.commissionRate, prevalent.commissionRate),
    };
}

export class GoNoGoTask extends BaseTask {
    constructor(config = {}) {
        const cfg = { ...DEFAULT_CONFIG, ...config };
        if (cfg.blockOrder === null || cfg.blockOrder === undefined) {
            cfg.blockOrder = cfg.seed % 2 === 1 ? 'rare-first' : 'prevalent-first';
        }
        super('go-no-go', 'Go / No-Go Task', cfg);
        this._rng            = new SeededRandom(cfg.seed);
        this._blocks         = [];
        this._sequence       = [];
        this._blockIndex     = 0;
        this._posInBlock     = 0;
        this._current        = null;
        this._timers         = [];
        this._windowTimer    = null;
        this._nextTimer      = null;
        this._phase          = 'idle';
        this._responded      = false;
        this._practice       = false;
        this._practiceTrials = [];
        this._practiceIndex  = 0;
    }

    unmount() {
        this._phase = 'idle';
        this._clearTimers();
        super.unmount();
    }

    _renderInstructions() {
        const np = this.config.practiceTrials;
        this._buildInstructionShell({
            title:    'Go / No-Go Task',
            subtitle: 'Coloured shapes flash briefly, one at a time. Press <strong>Space</strong> for the <strong>red square</strong>. Do <strong>nothing</strong> for any other shape or colour.',
            bullets: [
                'Respond as quickly as possible to the red square (Go)',
                'Withhold completely for every other shape and colour (No-Go) — do not press',
                'Each shape is visible for only 100 ms — keep your eyes on the cross',
                'The frame flashes green after a correct press and red after a press on a No-Go',
                `${this.config.trials} test trials in two short blocks · approximately 3 minutes`,
            ],
            keysHtml: `
        ${np > 0 ? `
        <div class="gng-practice-row">
          <span class="gng-pill">Practice</span>
          <span>${np} practice trials come first. They are not scored.</span>
        </div>` : ''}
        ${legendHtml()}
      `,
            references: [
                'Kolodny, T., et al. (2020). <em>NeuroImage: Clinical</em>, <em>25</em>, 102119. https://doi.org/10.1016/j.nicl.2019.102119',
            ],
        });
    }

    _renderDemo() {
        this._buildDemoShell('Go / No-Go — live preview');
        const stage = document.getElementById('demo-stage');

        stage.innerHTML = `
      <div class="demo-gng">
        <div class="demo-gng__frame" id="demo-gng-frame">
          <div class="demo-gng__content" id="demo-gng-content"></div>
        </div>
        <div class="demo-gng__label" id="demo-gng-label"></div>
        <div class="demo-gng__keys">
          <div class="demo-gng__key" id="demo-gng-go"><kbd class="gng-kbd">Space</kbd><span>red square</span></div>
          <div class="demo-gng__key" id="demo-gng-nogo"><span class="gng-legend__none">No press</span><span>anything else</span></div>
        </div>
      </div>
    `;

        const np = this.config.practiceTrials;
        if (np > 0) {
            stage.insertAdjacentHTML('afterend', `
        <div class="gng-practice-row gng-practice-row--demo">
          <span class="gng-pill">Practice</span>
          <span>Next: ${np} practice trials (not scored), then the ${this.config.trials}-trial test.</span>
        </div>`);
            const btn = document.getElementById('demo-begin-btn');
            if (btn) btn.textContent = 'Begin practice';
        }

        const demoTrials = [
            { color: 'red',    shape: 'square' },
            { color: 'blue',   shape: 'square' },
            { color: 'red',    shape: 'square' },
            { color: 'red',    shape: 'circle' },
            { color: 'red',    shape: 'square' },
            { color: 'green',  shape: 'triangle' },
            { color: 'yellow', shape: 'star' },
            { color: 'red',    shape: 'square' },
        ];
        const PERIOD = 2900;
        let cur = 0;

        const runFrame = () => {
            const frame   = document.getElementById('demo-gng-frame');
            const content = document.getElementById('demo-gng-content');
            const label   = document.getElementById('demo-gng-label');
            if (!frame || !content || !label) return;

            const t    = demoTrials[cur % demoTrials.length];
            const isGo = t.color === 'red' && t.shape === 'square';

            document.getElementById('demo-gng-go')?.classList.remove('demo-gng__key--hit');
            document.getElementById('demo-gng-nogo')?.classList.remove('demo-gng__key--hit');
            frame.className     = 'demo-gng__frame';
            content.innerHTML   = '<span class="gng-fixation">+</span>';
            label.textContent   = '';

            this._demoTimeout(() => {
                content.innerHTML = shapeSvg(t.shape, t.color);

                this._demoTimeout(() => {
                    content.innerHTML = '<span class="gng-fixation">+</span>';
                    label.textContent = isGo ? 'Go — press Space' : 'No-Go — do nothing';
                    document.getElementById(isGo ? 'demo-gng-go' : 'demo-gng-nogo')?.classList.add('demo-gng__key--hit');
                    frame.classList.add('demo-gng__frame--correct');

                    this._demoTimeout(() => { cur++; }, 1300);
                }, this.config.stimMs);
            }, 900);
        };

        runFrame();
        this._demoInterval(runFrame, PERIOD);
    }

    setup() {
        this._phase = 'idle';
        this._clearTimers();
        const np = this.config.practiceTrials;
        if (np > 0) {
            this._practice       = true;
            this._practiceIndex  = 0;
            this._practiceTrials = this._generatePractice(np);
            this._startRun(this._practiceTrials);
        } else {
            this._beginMain();
        }
    }

    _beginMain() {
        if (this._unmounted) return;
        this._practice = false;
        const order = this.config.blockOrder === 'rare-first'
            ? [CONDITION.RARE, CONDITION.PREVALENT]
            : [CONDITION.PREVALENT, CONDITION.RARE];
        const sizes = this._blockSizes(this.config.trials);

        this._blocks     = order.map((condition, i) => this._generateBlock(condition, sizes[i], i + 1));
        this._sequence   = this._blocks.flat();
        this._posInBlock = 0;
        this._blockIndex = this._blocks.findIndex((b) => b.length > 0);
        if (this._blockIndex < 0) {
            this._finish();
            return;
        }
        this._startRun(this._blocks[this._blockIndex]);
    }

    _blockSizes(total) {
        const first = Math.ceil(total / 2);
        return [first, total - first];
    }

    _generateBlock(condition, size, block = 1) {
        const nRare  = Math.min(size, Math.round(size * this.config.rareRatio));
        const nCommon = size - nRare;
        const nGo    = condition === CONDITION.RARE ? nCommon : nRare;
        const nNoGo  = size - nGo;

        const trials = [
            ...Array.from({ length: nGo }, () => ({ isGo: true, stimulus: GO_STIMULUS })),
            ...this._drawNoGo(nNoGo),
        ].map((t) => ({
            condition,
            block,
            isGo:      t.isGo ?? false,
            stimulus:  t.stimulus,
            noGoType:  t.stimulus.noGoType,
            isiMs:     this._drawIsi(),
        }));

        const rareIsGo = condition === CONDITION.PREVALENT;
        return this._arrange(trials, (t) => t.isGo === rareIsGo);
    }

    _drawNoGo(n) {
        const pools = buildNoGoPools();
        const counts = Object.fromEntries(NO_GO_TYPES.map((k) => [k, Math.floor(n / 3)]));
        this._rng.shuffle(NO_GO_TYPES).slice(0, n % 3).forEach((k) => { counts[k]++; });

        const bags = {};
        const draw = (type) => {
            if (!bags[type]?.length) bags[type] = this._rng.shuffle(pools[type]);
            return bags[type].pop();
        };
        return NO_GO_TYPES.flatMap((type) =>
            Array.from({ length: counts[type] }, () => ({ isGo: false, stimulus: draw(type) })));
    }

    _arrange(trials, isRare) {
        const max = this.config.maxRareRun;
        const ok = (seq) => {
            let run = 0;
            for (const t of seq) {
                run = isRare(t) ? run + 1 : 0;
                if (run > max) return false;
            }
            return true;
        };
        for (let attempt = 0; attempt < 500; attempt++) {
            const seq = this._rng.shuffle(trials);
            if (ok(seq)) return seq;
        }
        const rare   = this._rng.shuffle(trials.filter(isRare));
        const common = this._rng.shuffle(trials.filter((t) => !isRare(t)));
        const out = [];
        let r = 0;
        let c = 0;
        for (let i = 0; i < trials.length; i++) {
            const wantRare = r < rare.length && (c >= common.length || (i + 1) * rare.length >= (r + 1) * trials.length);
            out.push(wantRare ? rare[r++] : common[c++]);
        }
        return out;
    }

    _drawIsi() {
        const { minIsiMs, maxIsiMs, isiScaleMs } = this.config;
        for (let i = 0; i < 50; i++) {
            const isi = minIsiMs - Math.log(1 - this._rng.next()) * isiScaleMs;
            if (isi <= maxIsiMs) return Math.round(isi);
        }
        return minIsiMs;
    }

    _generatePractice(count) {
        const nGo    = Math.ceil(count / 2);
        const nNoGo  = count - nGo;
        const trials = [
            ...Array.from({ length: nGo }, () => ({ isGo: true, stimulus: GO_STIMULUS })),
            ...this._drawNoGo(nNoGo),
        ].map((t) => ({
            condition: 'practice',
            block:     0,
            isGo:      t.isGo ?? false,
            stimulus:  t.stimulus,
            noGoType:  t.stimulus.noGoType,
            isiMs:     this.config.minIsiMs,
        }));
        return this._rng.shuffle(trials);
    }

    _startRun(list) {
        this._phase = 'iti';
        this._renderScreen();
        this._attachKey(this._makeResponseHandler());
        this._showFixation();
        this._later(() => this._runTrial(list[0]), this.config.leadInMs);
    }

    _currentList() {
        return this._practice ? this._practiceTrials : this._blocks[this._blockIndex];
    }

    _currentPos() {
        return this._practice ? this._practiceIndex : this._posInBlock;
    }

    _runTrial(trial) {
        if (this._unmounted) return;
        const isLast = this._currentPos() >= this._currentList().length - 1;

        this._current   = trial;
        this._responded = false;
        this._phase     = 'stim';
        this._setFrameState(null);
        this._setContent(shapeSvg(trial.stimulus.shape, trial.stimulus.color));
        this._updateProgress();

        if (this._practice) {
            this._timer.start();
        } else {
            this._startTrial({
                condition: trial.condition,
                isGo:      trial.isGo,
                stimulus:  trial.stimulus.id,
                noGoType:  trial.noGoType,
            });
        }

        this._later(() => this._showFixation(), this.config.stimMs);

        this._windowTimer = this._later(() => this._finishTrial(false), this.config.responseWindowMs);

        const nextDelay = isLast
            ? this.config.responseWindowMs + 50
            : this.config.stimMs + trial.isiMs;
        this._nextTimer = this._later(() => this._advance(), nextDelay);
    }

    _makeResponseHandler() {
        return (e) => {
            if (e.code !== 'Space') return;
            e.preventDefault();
            if (this._phase !== 'stim' || this._responded) return;
            this._responded = true;
            this._finishTrial(true);
        };
    }

    _finishTrial(pressed) {
        if (this._phase !== 'stim') return;
        this._phase = 'iti';
        clearTimeout(this._windowTimer);
        this._windowTimer = null;

        const t    = this._current;
        const isGo = t.isGo;
        const outcome = {
            correct:          isGo ? pressed : !pressed,
            commission:       !isGo && pressed,
            omission:         isGo && !pressed,
            correctRejection: !isGo && !pressed,
        };

        // Like CPT-AX: feedback follows a press only; practice also flags a missed Go.
        if (pressed || (this._practice && outcome.omission)) {
            this._setFrameState(outcome.correct ? 'correct' : 'wrong');
            this._later(() => this._setFrameState(null), this.config.feedbackMs);
        }

        if (this._practice) return;

        this._endTrial({
            condition: t.condition,
            block:     t.block,
            isGo,
            stimulus:  t.stimulus.id,
            noGoType:  t.noGoType,
            key:       pressed ? 'space' : null,
            isiMs:     t.isiMs,
            ...outcome,
        });
    }

    _advance() {
        if (this._unmounted) return;

        if (this._practice) {
            this._practiceIndex++;
            if (this._practiceIndex < this._practiceTrials.length) {
                this._runTrial(this._practiceTrials[this._practiceIndex]);
                return;
            }
            this._phase = 'transition';
            this._detachKey();
            this._renderScreen();
            this._setContent('<span class="gng-note">Practice complete<br>The test starts now</span>');
            this._later(() => this._beginMain(), 2500);
            return;
        }

        this._posInBlock++;
        const block = this._blocks[this._blockIndex];
        if (this._posInBlock < block.length) {
            this._runTrial(block[this._posInBlock]);
            return;
        }

        const next = this._blocks.findIndex((b, i) => i > this._blockIndex && b.length > 0);
        if (next === -1) {
            this._finish();
            return;
        }

        const done  = this._blocks.filter((b, i) => i <= this._blockIndex && b.length > 0).length;
        const total = this._blocks.filter((b) => b.length > 0).length;
        this._phase = 'transition';
        this._detachKey();
        this._renderScreen();
        this._setContent(`<span class="gng-note">Block ${done} of ${total} complete<br>The next block starts now</span>`);
        this._blockIndex = next;
        this._posInBlock = 0;
        this._later(() => this._startRun(this._blocks[this._blockIndex]), this.config.blockBreakMs);
    }

    _finish() {
        this._phase = 'idle';
        this._detachKey();
        this._clearTimers();
        this._done();
    }

    _renderScreen() {
        const total = this._practice ? this._practiceTrials.length : this._sequence.length;
        const done  = this._practice ? this._practiceIndex : this._trialIndex;
        const pct   = total > 0 ? Math.min(100, (done / total) * 100) : 0;

        this._container.innerHTML = `
      <div class="test-screen">
        <div class="test-progress${this._practice ? ' gng-progress--practice' : ''}">
          <div class="progress-bar">
            <div class="progress-bar__fill" id="gng-progress" style="width:${pct}%;"></div>
          </div>
        </div>
        <div class="test-arena gng-test-arena">
          <div class="gng-practice-label">${this._practice ? 'Practice' : ''}</div>
          <div class="gng-frame" id="gng-frame">
            <div class="gng-content" id="gng-content"></div>
          </div>
        </div>
      </div>
    `;
    }

    _updateProgress() {
        const total = this._practice ? this._practiceTrials.length : this._sequence.length;
        const done  = this._practice ? this._practiceIndex : this._trialIndex;
        const fill  = document.getElementById('gng-progress');
        if (fill && total > 0) fill.style.width = `${Math.min(100, (done / total) * 100)}%`;
    }

    _showFixation() {
        this._setContent('<span class="gng-fixation">+</span>');
    }

    _setContent(html) {
        const el = document.getElementById('gng-content');
        if (el) el.innerHTML = html;
    }

    _setFrameState(state) {
        const frame = document.getElementById('gng-frame');
        if (!frame) return;
        frame.classList.remove('gng-frame--correct', 'gng-frame--wrong');
        if (state) frame.classList.add(`gng-frame--${state}`);
    }

    _later(fn, ms) {
        const id = setTimeout(() => {
            this._timers = this._timers.filter((x) => x !== id);
            if (!this._unmounted) fn();
        }, ms);
        this._timers.push(id);
        return id;
    }

    _clearTimers() {
        this._timers.forEach((id) => clearTimeout(id));
        this._timers      = [];
        this._windowTimer = null;
        this._nextTimer   = null;
    }
}
