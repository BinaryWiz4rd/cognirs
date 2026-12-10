/**
 * Cued Task Switching - Letter/Number.
 *
 * This task measures cognitive flexibility, task-switching ability and
 * interference control. Participants are shown a letter-number pair
 * (e.g. "A3") and a cue indicating which element to classify. They must
 * decide whether the letter is a vowel or consonant, or whether the
 * number is odd or even, depending on the cue.
 *
 * A trial is congruent when both task rules indicate the same response
 * and incongruent when they indicate different responses. The difference
 * in reaction time between these conditions is called the Task Rule
 * Congruency Effect (TRCE). The difference between switch and repeat
 * trials is referred to as switch cost.
 *
 * ---------------------------------------------------------------------------
 * REFERENCE
 * ---------------------------------------------------------------------------
 *
 * [1] Bugg, J. M., & Braver, T. S. (2016). Proactive control of irrelevant
 *     task rules during cued task-switching. Psychological Research,
 *     80(5), 860–876. doi:10.1007/s00426-015-0686-5
 *
 *     Main reference for the task design, stimuli, experimental procedure
 *     and congruency effects. Additional background is provided by
 *     Sudevan & Taylor (1987), Meiran & Kessler (2008) and Wendt & Kiesel
 *     (2008), as discussed in [1].
 *
 * ---------------------------------------------------------------------------
 * PARAMETERS AND SCORING
 * ---------------------------------------------------------------------------
 *
 * - Stimuli: 16 letter-number combinations using A, B, E, D and digits
 *   1–4, with both congruent and incongruent combinations.
 * - Tasks: vowel/consonant classification and odd/even classification,
 *   sharing two response keys.
 * - Response mappings: four possible mapping combinations, selected
 *   using `mapping` (0–3).
 * - Trial sequence: fixation (300 ms), task cue (500 ms), CSI (1500 ms),
 *   target until response, followed by a response-stimulus interval.
 * - Congruency: 75% congruent and 25% incongruent trials.
 * - Switching: approximately 50% switch trials, with both tasks occurring
 *   equally often.
 * - Practice: six feedback-based trials, excluded from final results.
 * - Maximum RT: 3000 ms.
 *
 * Performance is evaluated using:
 * - TRCE: mean RT(incongruent) - mean RT(congruent).
 * - Switch cost: mean RT(switch) - mean RT(repeat).
 * - Error-rate TRCE: difference in error rates between congruent and
 *   incongruent trials.
 *
 * Reaction-time calculations exclude incorrect responses, trials following
 * an error, responses ≤ 200 ms and responses ≥ 3000 ms, following [1].
 *
 * ---------------------------------------------------------------------------
 * ADAPTATIONS AND IMPLEMENTATION NOTES
 * ---------------------------------------------------------------------------
 *
 * The original procedure was adapted to fit the Cognirs test battery:
 *
 * - 40 test trials instead of 192 per block, and six practice trials
 *   instead of eight.
 * - Response-stimulus interval reduced to 600 ms.
 * - Colour-based visual feedback displayed on the stimulus frame.
 * - Arrow keys used instead of the original A and L keys.
 * - Separate practice and test progress bars, with a practice label
 *   displayed only during training.
 * - The original list-wide congruency and incentive manipulations are
 *   not included; a single stimulus list is used.
 *
 * These changes were made to match the dashboard's design and test
 * duration.
 */

import { BaseTask }     from './BaseTask.js';
import { SeededRandom } from '../utils/Random.js';
import { DataUtils }    from '../utils/DataUtils.js';

const DEFAULT_CONFIG = {
    trials:           40,
    practiceTrials:   6,      // article: 8 practice trials with feedback + rule reminders
    reminderMs:       3500,   // how long the rule reminder stays after a practice error
    congruentRatio:   0.75,   // mostly-congruent list (article, Exp. 1 & 3)
    fixationMs:       300,
    cueMs:            500,
    csiMs:            1500,   // blank interval between cue and target (article, Exp. 3)
    stimMaxMs:        3000,
    rsiMs:            600,    // colour feedback + blank before the next trial
    mapping:          null,   // 0-3, null = derived from seed (counterbalance across participants)
    seed:             12,
    minRtMs:          200,    // outlier bounds from the article
    maxRtMs:          3000,
};

const LETTER_SETS = [
    { letters: ['A', 'B'], digits: [1, 2] },
    { letters: ['E', 'D'], digits: [3, 4] },
];
const VOWELS = ['A', 'E'];

const CUE_TEXT = { letter: 'ATTEND LETTER', number: 'ATTEND NUMBER' };

/** mapping 0-3 -> which key a vowel / an odd digit requires. */
export function resolveMapping(index) {
    const i = ((index % 4) + 4) % 4;
    return {
        index:   i,
        vowel:   i & 1 ? 'right' : 'left',
        odd:     i & 2 ? 'right' : 'left',
    };
}

function keyFor(rule, map, target) {
    if (rule === 'letter') {
        const isVowel = VOWELS.includes(target);
        return isVowel ? map.vowel : (map.vowel === 'left' ? 'right' : 'left');
    }
    const isOdd = target % 2 === 1;
    return isOdd ? map.odd : (map.odd === 'left' ? 'right' : 'left');
}

/** All 16 stimuli of the article with their congruency under the given mapping. */
export function buildStimulusPool(map) {
    const pool = [];
    LETTER_SETS.forEach(({ letters, digits }) => {
        letters.forEach((letter) => digits.forEach((digit) => {
            const congruent = keyFor('letter', map, letter) === keyFor('number', map, digit);
            [`${letter}${digit}`, `${digit}${letter}`].forEach((text) => {
                pool.push({ text, letter, digit, congruent });
            });
        }));
    });
    return pool;
}

/** Inline SVG arrow so the glyph renders identically on every font / OS. */
function arrowIcon(dir) {
    const d = dir === 'left' ? 'M19 12H5M11 6l-6 6 6 6' : 'M5 12h14M13 6l6 6-6 6';
    return `<svg class="ts-arrow" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
}

function legendHtml(map) {
    const l = mappingLegend(map);
    return `
        <div class="ts-legend">
          <div class="ts-legend__item"><kbd class="ts-kbd">${arrowIcon('left')}</kbd><span>${l.left}</span></div>
          <div class="ts-legend__item"><kbd class="ts-kbd">${arrowIcon('right')}</kbd><span>${l.right}</span></div>
        </div>`;
}

function mappingLegend(map) {
    const left  = map.vowel === 'left' ? 'vowel' : 'consonant';
    const leftN = map.odd   === 'left' ? 'odd'   : 'even';
    const right  = map.vowel === 'right' ? 'vowel' : 'consonant';
    const rightN = map.odd   === 'right' ? 'odd'   : 'even';
    return { left: `${left} · ${leftN}`, right: `${right} · ${rightN}` };
}

/** Pure scoring helper shared by the registry and the insights (article exclusion rules). */
export function summarizeTaskSwitching(results = [], { minRtMs = 200, maxRtMs = 3000 } = {}) {
    const trials = results.filter((r) => r && r.correct !== undefined);
    const clean  = trials.filter((r) =>
        r.correct && !r.timedOut && r.previousCorrect !== false
        && typeof r.reactionTime === 'number' && Number.isFinite(r.reactionTime)
        && r.reactionTime > minRtMs && r.reactionTime < maxRtMs);

    const rtMean = (list) => DataUtils.mean(list.map((r) => r.reactionTime));
    const rate   = (list, pred) => (list.length ? list.filter(pred).length / list.length : null);
    const diff   = (a, b) => (typeof a === 'number' && typeof b === 'number' ? a - b : null);

    const cong   = trials.filter((r) => r.congruent);
    const incong = trials.filter((r) => !r.congruent);

    const rtCong   = rtMean(clean.filter((r) => r.congruent));
    const rtIncong = rtMean(clean.filter((r) => !r.congruent));
    const rtRepeat = rtMean(clean.filter((r) => r.isSwitch === false));
    const rtSwitch = rtMean(clean.filter((r) => r.isSwitch === true));

    const errCong   = rate(cong,   (r) => !r.correct);
    const errIncong = rate(incong, (r) => !r.correct);

    return {
        trials:         trials.length,
        accuracy:       rate(trials, (r) => r.correct),
        accuracyCong:   rate(cong,   (r) => r.correct),
        accuracyIncong: rate(incong, (r) => r.correct),
        timeouts:       trials.filter((r) => r.timedOut).length,
        cleanTrials:    clean.length,
        rtCong, rtIncong, rtRepeat, rtSwitch,
        trce:           diff(rtIncong, rtCong),
        switchCost:     diff(rtSwitch, rtRepeat),
        errorTrce:      diff(errIncong, errCong),
    };
}

export class CuedTaskSwitchingTask extends BaseTask {
    constructor(config = {}) {
        const cfg = { ...DEFAULT_CONFIG, ...config };
        if (cfg.mapping === null || cfg.mapping === undefined) cfg.mapping = cfg.seed % 4;
        super('task-switching', 'Cued Task Switching', cfg);
        this._map           = resolveMapping(cfg.mapping);
        this._rng           = new SeededRandom(cfg.seed);
        this._trials        = [];
        this._phase         = 'idle';
        this._current       = null;
        this._timers        = [];
        this._lastCorrect   = null;
        this._practice      = false;
        this._practiceTrials = [];
        this._practiceIndex = 0;
    }

    unmount() {
        this._phase = 'idle';
        this._clearTimers();
        super.unmount();
    }

    _renderInstructions() {
        const np = this.config.practiceTrials;
        this._buildInstructionShell({
            title:    'Cued Task Switching',
            subtitle: 'A cue tells you which task to do, then a <strong>letter + number</strong> pair appears. Follow the cue and ignore the other character.',
            bullets: [
                '<strong>ATTEND LETTER</strong> → is the letter a vowel (A, E) or a consonant (B, D)?',
                '<strong>ATTEND NUMBER</strong> → is the number odd or even?',
                'The cue changes unpredictably — read it on every trial',
                'Memorise the key mapping below — it will not be shown during the test',
                `${this.config.trials} test trials · approximately 3 minutes`,
                'Respond as quickly and accurately as possible',
            ],
            keysHtml: `
        ${np > 0 ? `
        <div class="ts-practice-row">
          <span class="ts-pill">Practice</span>
          <span>${np} practice trials come first. They give feedback and are not scored.</span>
        </div>` : ''}
        ${legendHtml(this._map)}
      `,
            references: [
                'Bugg, J. M., &amp; Braver, T. S. (2016). <em>Psychological Research</em>, <em>80</em>(5), 860–876. https://doi.org/10.1007/s00426-015-0686-5',
            ],
        });
    }

    _renderDemo() {
        this._buildDemoShell('Cued Task Switching — live preview');
        const stage  = document.getElementById('demo-stage');
        const legend = mappingLegend(this._map);

        stage.innerHTML = `
      <div class="demo-ts">
        <div class="demo-ts__cue" id="demo-ts-cue"></div>
        <div class="demo-ts__frame" id="demo-ts-frame">
          <span class="demo-ts__stim" id="demo-ts-stim"></span>
        </div>
        <div class="demo-ts__keys">
          <div class="demo-ts__key" id="demo-ts-left"><kbd class="ts-kbd">${arrowIcon('left')}</kbd><span>${legend.left}</span></div>
          <div class="demo-ts__key" id="demo-ts-right"><kbd class="ts-kbd">${arrowIcon('right')}</kbd><span>${legend.right}</span></div>
        </div>
      </div>
    `;

        const np = this.config.practiceTrials;
        if (np > 0) {
            stage.insertAdjacentHTML('afterend', `
        <div class="ts-practice-row ts-practice-row--demo">
          <span class="ts-pill">Practice</span>
          <span>Next: ${np} practice trials with feedback (not scored), then the ${this.config.trials}-trial test.</span>
        </div>`);
            const btn = document.getElementById('demo-begin-btn');
            if (btn) btn.textContent = 'Begin practice';
        }

        const demoTrials = [
            { rule: 'letter', text: '3A' },
            { rule: 'number', text: 'B2' },
            { rule: 'number', text: 'E4' },
            { rule: 'letter', text: 'D1' },
        ];
        const PERIOD = 4200;
        let cur = 0;

        const runFrame = () => {
            const cue   = document.getElementById('demo-ts-cue');
            const frame = document.getElementById('demo-ts-frame');
            const stim  = document.getElementById('demo-ts-stim');
            if (!cue || !frame || !stim) return;

            const t       = demoTrials[cur % demoTrials.length];
            const letter  = t.text.match(/[A-Z]/)[0];
            const digit   = parseInt(t.text.match(/\d/)[0], 10);
            const correct = keyFor(t.rule, this._map, t.rule === 'letter' ? letter : digit);

            ['left', 'right'].forEach((k) => document.getElementById(`demo-ts-${k}`)?.classList.remove('demo-ts__key--hit'));
            frame.className = 'demo-ts__frame';
            stim.textContent = '+';
            cue.textContent  = '';

            this._demoTimeout(() => {
                cue.textContent = CUE_TEXT[t.rule];
                stim.textContent = '';

                this._demoTimeout(() => {
                    cue.textContent = '';

                    this._demoTimeout(() => {
                        stim.textContent = t.text;

                        this._demoTimeout(() => {
                            document.getElementById(`demo-ts-${correct}`)?.classList.add('demo-ts__key--hit');
                            frame.classList.add('demo-ts__frame--correct');

                            this._demoTimeout(() => {
                                stim.textContent = '';
                                frame.className  = 'demo-ts__frame';
                                ['left', 'right'].forEach((k) => document.getElementById(`demo-ts-${k}`)?.classList.remove('demo-ts__key--hit'));
                                cur++;
                            }, 600);
                        }, 900);
                    }, 700);
                }, 900);
            }, 400);
        };

        runFrame();
        this._demoInterval(runFrame, PERIOD);
    }

    setup() {
        this._phase       = 'idle';
        this._lastCorrect = null;
        const np = this.config.practiceTrials;
        if (np > 0) {
            this._practice       = true;
            this._practiceIndex  = 0;
            this._practiceTrials = this._generateTrials(np);
            this._runTrial(this._practiceTrials[0]);
        } else {
            this._beginMain();
        }
    }

    _beginMain() {
        this._practice    = false;
        this._lastCorrect = null;
        this._trials      = this._generateTrials();
        this._nextTrial();
    }

    /**
     * Intermixed task sequence with ~50% switches and balanced cues, the exact
     * congruent / incongruent ratio, and stimuli drawn from the 16-item pool.
     */
    _generateTrials(count = this.config.trials) {
        const n    = count;
        const pool = buildStimulusPool(this._map);
        const congPool   = pool.filter((s) => s.congruent);
        const incongPool = pool.filter((s) => !s.congruent);

        const nCong = Math.round(n * this.config.congruentRatio);
        const congFlags = this._rng.shuffle(Array.from({ length: n }, (_, i) => i < nCong));

        const nSwitch = Math.floor((n - 1) / 2);
        let rules = [];
        for (let attempt = 0; attempt < 200; attempt++) {
            const switchFlags = this._rng.shuffle(Array.from({ length: n - 1 }, (_, i) => i < nSwitch));
            let rule = this._rng.pick(['letter', 'number']);
            rules = [rule];
            switchFlags.forEach((sw) => {
                if (sw) rule = rule === 'letter' ? 'number' : 'letter';
                rules.push(rule);
            });
            const letters = rules.filter((r) => r === 'letter').length;
            if (Math.abs(letters - (n - letters)) <= 2) break;
        }

        // Cycle through shuffled copies of the pool so stimulus frequencies stay even.
        const bag = { true: [], false: [] };
        const draw = (congruent) => {
            if (!bag[congruent].length) bag[congruent] = this._rng.shuffle(congruent ? congPool : incongPool);
            return bag[congruent].pop();
        };

        return rules.map((rule, i) => {
            const congruent = congFlags[i];
            const stim = draw(congruent);
            const target = rule === 'letter' ? stim.letter : stim.digit;
            return {
                rule,
                stimulus:   stim.text,
                congruent,
                isSwitch:   i === 0 ? null : rule !== rules[i - 1],
                correctKey: keyFor(rule, this._map, target),
            };
        });
    }

    _nextTrial() {
        if (this._unmounted) return;
        if (this._practice) {
            this._practiceIndex++;
            if (this._practiceIndex < this._practiceTrials.length) {
                this._runTrial(this._practiceTrials[this._practiceIndex]);
            } else {
                this._phase = 'transition';
                this._detachKey();
                this._renderScreen();
                this._setContent('<span class="ts-note">Practice complete<br>The test starts now</span>');
                this._later(() => this._beginMain(), 2500);
            }
            return;
        }
        if (this._trialIndex >= this._trials.length) {
            this._phase = 'idle';
            this._detachKey();
            this._done();
            return;
        }
        this._runTrial(this._trials[this._trialIndex]);
    }

    _runTrial(trial) {
        this._current = trial;
        this._phase   = 'fixation';
        this._renderScreen();
        this._setContent('<span class="ts-fixation">+</span>');
        this._attachKey(this._makeResponseHandler());

        this._later(() => {
            this._phase = 'cue';
            this._setContent(`<span class="ts-cue">${CUE_TEXT[trial.rule]}</span>`);

            this._later(() => {
                this._phase = 'csi';
                this._setContent('');

                this._later(() => this._showStimulus(), this.config.csiMs);
            }, this.config.cueMs);
        }, this.config.fixationMs);
    }

    _showStimulus() {
        if (this._unmounted || this._phase !== 'csi') return;
        this._phase = 'stimulus';
        this._setContent(`<span class="ts-stimulus">${this._current.stimulus}</span>`);
        if (this._practice) this._timer.start();
        else this._startTrial({
            rule: this._current.rule, stimulus: this._current.stimulus,
            congruent: this._current.congruent, isSwitch: this._current.isSwitch,
        });

        this._later(() => {
            if (this._phase !== 'stimulus') return;
            this._finishTrial({ key: null, timedOut: true });
        }, this.config.stimMaxMs);
    }

    _makeResponseHandler() {
        return (e) => {
            if (e.code !== 'ArrowLeft' && e.code !== 'ArrowRight') return;
            e.preventDefault();
            if (this._phase !== 'stimulus') return;
            this._finishTrial({ key: e.code === 'ArrowLeft' ? 'left' : 'right', timedOut: false });
        };
    }

    _finishTrial({ key, timedOut }) {
        if (this._phase !== 'stimulus') return;
        this._phase = 'feedback';
        this._clearTimers();

        const t       = this._current;
        const correct = !timedOut && key === t.correctKey;

        if (this._practice) {
            const frame = document.getElementById('ts-frame');
            if (frame) frame.classList.add(correct ? 'ts-frame--correct' : 'ts-frame--wrong');
            if (!correct) this._showReminder();
            this._later(() => this._nextTrial(), correct ? this.config.rsiMs : this.config.reminderMs);
            return;
        }

        this._endTrial({
            key,
            correct,
            timedOut,
            cue:             t.rule,
            stimulus:        t.stimulus,
            congruent:       t.congruent,
            isSwitch:        t.isSwitch,
            previousCorrect: this._lastCorrect,
        });
        this._lastCorrect = correct;

        const frame = document.getElementById('ts-frame');
        if (frame) frame.classList.add(correct ? 'ts-frame--correct' : 'ts-frame--wrong');
        this._setContent(`<span class="ts-stimulus">${t.stimulus}</span>`);

        this._later(() => this._nextTrial(), this.config.rsiMs);
    }

    _renderScreen() {
        // Practice has its own bar (0 -> 100%); the test bar restarts from 0.
        const total = this._practice ? this.config.practiceTrials : this.config.trials;
        const done  = this._practice ? this._practiceIndex : this._trialIndex;
        const pct   = total > 0 ? Math.min(100, (done / total) * 100) : 0;

        this._container.innerHTML = `
      <div class="test-screen">
        <div class="test-progress${this._practice ? ' ts-progress--practice' : ''}">
          <div class="progress-bar">
            <div class="progress-bar__fill" style="width:${pct}%;"></div>
          </div>
        </div>
        <div class="test-arena ts-test-arena">
          <div class="ts-practice-label">${this._practice ? 'Practice' : ''}</div>
          <div class="ts-frame" id="ts-frame">
            <div class="ts-content" id="ts-content"></div>
          </div>
          <div class="ts-reminder" id="ts-reminder"></div>
        </div>
      </div>
    `;
    }

    /** Practice only: re-show the task rules after an error (article procedure). */
    _showReminder() {
        const el = document.getElementById('ts-reminder');
        if (!el) return;
        const l = mappingLegend(this._map);
        el.innerHTML = `
          <div class="ts-reminder__title">Remember the rules</div>
          <div class="ts-reminder__row"><strong>ATTEND LETTER</strong>
            <span>${arrowIcon('left')} ${this._map.vowel === 'left' ? 'vowel' : 'consonant'}</span>
            <span>${arrowIcon('right')} ${this._map.vowel === 'right' ? 'vowel' : 'consonant'}</span></div>
          <div class="ts-reminder__row"><strong>ATTEND NUMBER</strong>
            <span>${arrowIcon('left')} ${this._map.odd === 'left' ? 'odd' : 'even'}</span>
            <span>${arrowIcon('right')} ${this._map.odd === 'right' ? 'odd' : 'even'}</span></div>`;
    }

    _setContent(html) {
        const el = document.getElementById('ts-content');
        if (el) el.innerHTML = html;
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
        this._timers = [];
    }
}
