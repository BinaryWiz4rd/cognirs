/**
 * Stroop Colour-Word Test
 *
 * Measures interference control: the ability to ignore word meaning
 * and identify the ink colour. Participants select the ink colour
 * using one of four buttons labelled with colour names in black ink.
 *
 * Three trial types are presented in a pseudorandom sequence:
 * neutral ("XXXX"), congruent (word and ink match) and incongruent
 * (word and ink differ). Interference is measured as the increase
 * in reaction time and errors on incongruent trials relative to
 * neutral trials. Facilitation is the RT improvement on congruent
 * trials relative to neutral trials.
 *
 * ---------------------------------------------------------------------------
 * REFERENCES
 * ---------------------------------------------------------------------------
 *
 * [1] King, J. A., Colla, M., Brass, M., Heuser, I., & von Cramon, D. Y.
 *     (2007). Inefficient cognitive control in adult ADHD: evidence from
 *     trial-by-trial Stroop test and cued task switching performance.
 *     Behavioral and Brain Functions, 3, 42. doi:10.1186/1744-9081-3-42
 *
 *     Main source for task design, stimuli, timing, randomisation,
 *     RT exclusions and behavioural measures.
 *
 * [2] Yasumura, A., et al. (2014). Neurobehavioral and hemodynamic
 *     evaluation of Stroop and reverse Stroop interference in children
 *     with ADHD. Brain & Development, 36, 97-106.
 *     doi:10.1016/j.braindev.2013.01.005
 *
 *     Backup source for black-ink colour-name response buttons, neutral
 *     baseline and interference rate.
 *
 * [3] Jourdan Moser, S., et al. (2009). Right prefrontal brain activation
 *     due to Stroop interference is altered in ADHD. Psychiatry Research:
 *     Neuroimaging, 173, 190-195.
 *     doi:10.1016/j.pscychresns.2008.10.003
 *
 *     It was more for the summary, its an fNIRS study.
 *
 * [4] Assef, E. C. S., Capovilla, A. G. S., & Capovilla, F. C. (2007).
 *     Computerized Stroop Test to assess selective attention in children
 *     with ADHD. The Spanish Journal of Psychology, 10(1), 33-40.
 *     doi:10.1017/S1138741600006000
 *
 *     Supporting source for baseline-relative interference RT.
 *
 * [5] Hong, Y., et al. (2026). Decreased brain activity within the
 *     dorsolateral prefrontal cortex in adolescents during cognitive
 *     control tasks: a fNIRS study. Neurophotonics, 13(S1), S13009.
 *     doi:10.1117/1.NPh.13.S1.S13009
 *
 *     Supporting fNIRS evidence for the incongruent condition and DLPFC.
 *
 * ---------------------------------------------------------------------------
 * PARAMETERS AND SCORING
 * ---------------------------------------------------------------------------
 *
 * - Ink colours and response mapping: red, green, blue and yellow [1].
 * - Conditions: neutral ("XXXX"), congruent and incongruent [1].
 * - Trials: 48 scored trials (16 per condition) and 6 practice trials.
 * - Randomisation: each ink colour occurs four times per condition,
 *   with condition transitions distributed as evenly as possible [1].
 * - Timing [1]: 200 ms fixation, 1500 ms target, 2000 ms response
 *   window and 2200 ms blank/feedback interval. Total: 4.4 s per trial.
 * - RT is measured from target onset. Incorrect, missed and premature
 *   responses (RT < 100 ms) are excluded from RT analysis [1].
 *
 * Condition scores:
 * - Error rate: incorrect responses and response failures.
 * - Mean RT: correct responses remaining after RT exclusions.
 *
 * Derived measures [1, 2, 3, 4]:
 * - RT interference: mean RT(incongruent) - mean RT(neutral).
 * - Error interference: error rate(incongruent) - error rate(neutral).
 * - RT facilitation: mean RT(neutral) - mean RT(congruent).
 * - Interference rate: (correct neutral - correct incongruent) /
 *   correct neutral [2].
 * - RT coefficient of variation: RT SD / RT mean across valid responses.
 *
 * ---------------------------------------------------------------------------
 * ADAPTATIONS AND IMPLEMENTATION NOTES
 * ---------------------------------------------------------------------------
 *
 * Adapted for the Cognirs test battery:
 *
 * - Language: English colour words replace the German words in [1].
 * - Responses: mouse clicks on four on-screen buttons replace the
 *   external keypad in [1]. Buttons display full colour names in black
 *   ink [2] and are enabled only during the response window.
 * - Trial count: reduced from 96 to 48 trials (16 per condition),
 *   giving an estimated test duration of 3.5 minutes.
 * - Feedback: I have decided to keep it more minimum, than [1], so
 *   here the stimulus frame turns green after a correct response
 *   and red after an incorrect response for 350 ms. Missed test
 *   responses receive no feedback; missed practice responses turn
 *   the frame red.
 * - Practice and display: because the test is shorter, there are six
 *   practice trails instead of 20 as it was in [1]. Stimuli appear inside a
 *   framed area on the dashboard rather than on a full-screen grey
 *   background.
 */

import { BaseTask }     from './BaseTask.js';
import { SeededRandom } from '../utils/Random.js';
import { DataUtils }    from '../utils/DataUtils.js';

export const CONDITION = {
    NEUTRAL:     'neutral',
    CONGRUENT:   'congruent',
    INCONGRUENT: 'incongruent',
};

const CONDITIONS = [CONDITION.NEUTRAL, CONDITION.CONGRUENT, CONDITION.INCONGRUENT];

export const COLORS = [
    { name: 'RED',    css: 'var(--stroop-red)' },
    { name: 'GREEN',  css: 'var(--stroop-green)' },
    { name: 'BLUE',   css: 'var(--stroop-blue)' },
    { name: 'YELLOW', css: 'var(--stroop-yellow)' },
];

const NEUTRAL_STRING = 'XXXX';

const DEFAULT_CONFIG = {
    trials:           48,     // 16 per condition
    practiceTrials:   6,      // 2 per condition
    fixationMs:       200,    // [1]
    stimMs:           1500,   // target duration [1]
    responseWindowMs: 2000,   // 1500 ms target + 500 ms blank [1]
    feedbackMs:       350,
    pressMs:          150,    // blue highlight of the clicked button
    itiMs:            2200,   // 200 ms feedback screen + 2000 ms blank [1]
    minRtMs:          100,    // premature responses excluded from RT [1]
    seed:             42,
};

function colorByName(name) {
    return COLORS.find((c) => c.name === name);
}

function conditionStats(trials, { minRtMs, maxRtMs }) {
    const errors   = trials.filter((r) => !r.correct).length;
    const timeouts = trials.filter((r) => r.timedOut).length;
    const rts = trials
        .filter((r) => r.correct && !r.timedOut
            && typeof r.reactionTime === 'number' && Number.isFinite(r.reactionTime)
            && r.reactionTime >= minRtMs && r.reactionTime <= maxRtMs)
        .map((r) => r.reactionTime);

    return {
        trials:    trials.length,
        correct:   trials.length - errors,
        errors,
        timeouts,
        errorRate: trials.length ? errors / trials.length : null,
        rtCount:   rts.length,
        meanRT:    rts.length ? DataUtils.mean(rts) : null,
        sdRT:      rts.length >= 2 ? DataUtils.std(rts) : null,
        rts,
    };
}

export function summarizeStroop(results = [], {
    minRtMs = DEFAULT_CONFIG.minRtMs,
    maxRtMs = DEFAULT_CONFIG.responseWindowMs,
} = {}) {
    const trials = results.filter((r) => r && CONDITIONS.includes(r.condition));
    const opts   = { minRtMs, maxRtMs };
    const of     = (c) => conditionStats(trials.filter((r) => r.condition === c), opts);
    const neutral     = of(CONDITION.NEUTRAL);
    const congruent   = of(CONDITION.CONGRUENT);
    const incongruent = of(CONDITION.INCONGRUENT);
    const all         = conditionStats(trials, opts);
    const diff = (a, b) => (typeof a === 'number' && typeof b === 'number' ? a - b : null);

    const allMean = all.meanRT;
    const cv = all.rts.length >= 2 && allMean ? all.sdRT / allMean : null;

    return {
        trials: trials.length,
        accuracy: trials.length ? all.correct / trials.length : null,
        neutral, congruent, incongruent, all,
        interferenceRT:    diff(incongruent.meanRT, neutral.meanRT),
        interferenceError: diff(incongruent.errorRate, neutral.errorRate),
        facilitationRT:    diff(neutral.meanRT, congruent.meanRT),
        interferenceRate:  neutral.correct > 0 && incongruent.trials > 0
            ? (neutral.correct - incongruent.correct) / neutral.correct
            : null,
        cv,
    };
}

export class StroopTask extends BaseTask {
    constructor(config = {}) {
        super('stroop', 'Stroop Color–Word Test', { ...DEFAULT_CONFIG, ...config });
        this._rng            = new SeededRandom(this.config.seed);
        this._trials         = [];
        this._practiceTrials = [];
        this._practiceIndex  = 0;
        this._practice       = false;
        this._current        = null;
        this._phase          = 'idle';
        this._responded      = false;
        this._timers         = [];
    }

    unmount() {
        this._phase = 'idle';
        this._clearTimers();
        super.unmount();
    }

    _renderInstructions() {
        const np = this.config.practiceTrials;
        this._buildInstructionShell({
            title:    'Stroop Color–Word Test',
            subtitle: 'A word or a row of X’s appears in coloured ink. Select the <strong>ink colour</strong> — ignore what the word says.',
            bullets: [
                'Focus on the colour of the letters, not the meaning of the word',
                'Click the button with the ink colour',
                'Respond as quickly and accurately as possible — you have 2 seconds',
                'The frame flashes green after a correct answer and red after a wrong one',
                `${this.config.trials} test trials · approximately 4 minutes`,
            ],
            keysHtml: `
        ${np > 0 ? `
        <div class="stroop-practice-row">
          <span class="stroop-pill">Practice</span>
          <span>${np} practice trials come first. They are not scored.</span>
        </div>` : ''}
      `,
            references: [
                'King, J. A., et al. (2007). <em>Behavioral and Brain Functions</em>, <em>3</em>, 42. https://doi.org/10.1186/1744-9081-3-42',
            ],
        });
    }

    _renderDemo() {
        this._buildDemoShell('Stroop — live preview');
        const stage = document.getElementById('demo-stage');

        stage.innerHTML = `
      <div class="demo-stroop">
        <div class="demo-stroop__display" id="demo-stroop-display">
          <span class="demo-stroop__word" id="demo-stroop-word"></span>
        </div>
        <div class="demo-stroop__label" id="demo-stroop-label"></div>
        <div class="demo-stroop__buttons">
          ${COLORS.map((c) => `
            <button class="demo-stroop__btn" id="demo-stroop-${c.name}" tabindex="-1">${c.name}</button>
          `).join('')}
        </div>
      </div>
    `;

        const np = this.config.practiceTrials;
        if (np > 0) {
            stage.insertAdjacentHTML('afterend', `
        <div class="stroop-practice-row stroop-practice-row--demo">
          <span class="stroop-pill">Practice</span>
          <span>Next: ${np} practice trials (not scored), then the ${this.config.trials}-trial test.</span>
        </div>`);
            const btn = document.getElementById('demo-begin-btn');
            if (btn) btn.textContent = 'Begin practice';
        }

        const demoTrials = [
            { word: NEUTRAL_STRING, ink: 'BLUE',   pick: 'BLUE',   label: 'Neutral — XXXX in blue ink → BLUE' },
            { word: 'GREEN',        ink: 'GREEN',  pick: 'GREEN',  label: 'Congruent — word and ink match → GREEN' },
            { word: 'RED',          ink: 'YELLOW', pick: 'RED',    label: 'Incongruent — the word was read, the ink is yellow' },
            { word: 'BLUE',         ink: 'RED',    pick: 'RED',    label: 'Incongruent — ignore the word, the ink is red → RED' },
        ];
        const PERIOD = 3000;
        let cur = 0;

        const runFrame = () => {
            const display = document.getElementById('demo-stroop-display');
            const wordEl  = document.getElementById('demo-stroop-word');
            const label   = document.getElementById('demo-stroop-label');
            if (!display || !wordEl || !label) return;

            const t       = demoTrials[cur % demoTrials.length];
            const correct = t.pick === t.ink;

            COLORS.forEach((c) => document.getElementById(`demo-stroop-${c.name}`)
                ?.classList.remove('demo-stroop__btn--selected'));
            display.className    = 'demo-stroop__display';
            wordEl.className     = 'demo-stroop__word demo-stroop__word--fixation';
            wordEl.textContent   = '+';
            wordEl.style.color   = '';
            label.textContent    = '';

            this._demoTimeout(() => {
                wordEl.className   = 'demo-stroop__word';
                wordEl.textContent = t.word;
                wordEl.style.color = colorByName(t.ink).css;

                this._demoTimeout(() => {
                    const picked = document.getElementById(`demo-stroop-${t.pick}`);
                    picked?.classList.add('demo-stroop__btn--selected');
                    this._demoTimeout(() => picked?.classList.remove('demo-stroop__btn--selected'), this.config.pressMs);
                    display.classList.add(correct ? 'demo-stroop__display--correct' : 'demo-stroop__display--wrong');
                    label.textContent = t.label;

                    this._demoTimeout(() => {
                        display.className  = 'demo-stroop__display';
                        wordEl.textContent = '';
                        this._demoTimeout(() => { cur++; }, 900);
                    }, 900);
                }, 800);
            }, 400);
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
            this._practiceTrials = this._generateSequence(np);
            this._startRun();
        } else {
            this._beginMain();
        }
    }

    _beginMain() {
        if (this._unmounted) return;
        this._practice = false;
        this._trials   = this._generateSequence(this.config.trials);
        if (!this._trials.length) {
            this._finish();
            return;
        }
        this._startRun();
    }

    _split(n, k) {
        const parts = Array.from({ length: k }, () => Math.floor(n / k));
        this._rng.shuffle([...Array(k).keys()]).slice(0, n % k).forEach((i) => { parts[i]++; });
        return parts;
    }

    _generateSequence(total) {
        const perCondition = this._split(total, CONDITIONS.length);
        const items = [];

        CONDITIONS.forEach((condition, ci) => {
            const inkCounts = this._split(perCondition[ci], COLORS.length);
            COLORS.forEach((ink, ii) => {
                const others = this._rng.shuffle(COLORS.filter((c) => c.name !== ink.name));
                for (let k = 0; k < inkCounts[ii]; k++) {
                    let word = ink.name;
                    if (condition === CONDITION.NEUTRAL)     word = NEUTRAL_STRING;
                    if (condition === CONDITION.INCONGRUENT) word = others[k % others.length].name;
                    items.push({ condition, word, inkColor: ink.name });
                }
            });
        });

        return this._balanceTransitions(this._rng.shuffle(items));
    }

    _balanceTransitions(seq) {
        if (seq.length < 3) return seq;
        const idx = Object.fromEntries(CONDITIONS.map((c, i) => [c, i]));
        const target = (seq.length - 1) / (CONDITIONS.length ** 2);
        const cost = (s) => {
            const m = new Array(CONDITIONS.length ** 2).fill(0);
            for (let i = 1; i < s.length; i++) m[idx[s[i - 1].condition] * CONDITIONS.length + idx[s[i].condition]]++;
            return m.reduce((sum, v) => sum + (v - target) ** 2, 0);
        };

        let best = [...seq];
        let bestCost = cost(best);
        for (let it = 0; it < 4000 && bestCost > 0; it++) {
            const a = this._rng.nextInt(0, best.length - 1);
            const b = this._rng.nextInt(0, best.length - 1);
            if (a === b || best[a].condition === best[b].condition) continue;
            [best[a], best[b]] = [best[b], best[a]];
            const c = cost(best);
            if (c <= bestCost) {
                bestCost = c;
            } else {
                [best[a], best[b]] = [best[b], best[a]];
            }
        }
        return best;
    }

    _list() {
        return this._practice ? this._practiceTrials : this._trials;
    }

    _pos() {
        return this._practice ? this._practiceIndex : this._trialIndex;
    }

    _startRun() {
        this._renderScreen();
        this._runTrial(this._list()[this._pos()]);
    }

    _runTrial(trial) {
        if (this._unmounted) return;
        this._current   = trial;
        this._responded = false;
        this._phase     = 'fixation';
        this._updateProgress();
        this._setFrameState(null);
        this._setButtons(false);
        this._setContent('<span class="stroop-fixation">+</span>');

        this._later(() => this._showTarget(trial), this.config.fixationMs);
    }

    _showTarget(trial) {
        this._phase = 'stim';
        const ink = colorByName(trial.inkColor);
        this._setContent(`<span class="stroop-word-text" style="color:${ink.css};">${trial.word}</span>`);
        this._setButtons(true);

        if (this._practice) {
            this._timer.start();
        } else {
            this._startTrial({ condition: trial.condition, word: trial.word, inkColor: trial.inkColor });
        }

        this._later(() => {
            if (this._phase === 'stim') this._phase = 'blank';
            this._setContent('');
        }, this.config.stimMs);

        this._later(() => this._closeWindow(), this.config.responseWindowMs);
    }

    _respond(color) {
        if ((this._phase !== 'stim' && this._phase !== 'blank') || this._responded) return;
        this._responded = true;
        const rt      = Math.round(this._timer.elapsed());
        const correct = color === this._current.inkColor;
        this._setButtons(false, color);
        this._later(() => this._setButtons(false), this.config.pressMs);
        this._flash(correct ? 'correct' : 'wrong');
        this._record({ color, reactionTime: rt, correct, timedOut: false });
    }

    _closeWindow() {
        if (this._phase !== 'stim' && this._phase !== 'blank') return;
        this._phase = 'iti';
        this._setContent('');
        if (!this._responded) {
            this._setButtons(false);
            if (this._practice) this._flash('wrong');
            this._record({ color: null, reactionTime: null, correct: false, timedOut: true });
        }
        this._later(() => this._advance(), this.config.itiMs);
    }

    _record({ color, reactionTime, correct, timedOut }) {
        if (this._practice) return;
        const t = this._current;
        this._endTrial({
            condition: t.condition,
            word:      t.word,
            inkColor:  t.inkColor,
            response:  color,
            correct,
            timedOut,
            premature: !timedOut && reactionTime < this.config.minRtMs,
            reactionTime,
        });
    }

    _flash(state) {
        this._setFrameState(state);
        this._later(() => this._setFrameState(null), this.config.feedbackMs);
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
            this._renderScreen();
            this._setContent('<span class="stroop-note">Practice complete<br>The test starts now</span>');
            this._later(() => this._beginMain(), 2500);
            return;
        }

        if (this._trialIndex < this._trials.length) {
            this._runTrial(this._trials[this._trialIndex]);
            return;
        }
        this._finish();
    }

    _finish() {
        this._phase = 'idle';
        this._clearTimers();
        this._done();
    }

    _renderScreen() {
        const total = this._list().length;
        const pct   = total > 0 ? Math.min(100, (this._pos() / total) * 100) : 0;

        this._container.innerHTML = `
      <div class="test-screen">
        <div class="test-progress${this._practice ? ' stroop-progress--practice' : ''}">
          <div class="progress-bar">
            <div class="progress-bar__fill" id="stroop-progress" style="width:${pct}%;"></div>
          </div>
        </div>
        <div class="test-arena stroop-test-arena">
          <div class="stroop-practice-label">${this._practice ? 'Practice' : ''}</div>
          <div class="stroop-word-display" id="stroop-display">
            <div class="stroop-content" id="stroop-content"></div>
          </div>
          <div class="stroop-btn-grid">
            ${COLORS.map((c) => `
              <button class="stroop-choice-btn" data-color="${c.name}" disabled>${c.name}</button>
            `).join('')}
          </div>
        </div>
      </div>
    `;

        this._container.querySelectorAll('.stroop-choice-btn').forEach((btn) => {
            btn.addEventListener('click', () => this._respond(btn.dataset.color));
        });
    }

    _updateProgress() {
        const total = this._list().length;
        const fill  = document.getElementById('stroop-progress');
        if (fill && total > 0) fill.style.width = `${Math.min(100, (this._pos() / total) * 100)}%`;
    }

    _setContent(html) {
        const el = document.getElementById('stroop-content');
        if (el) el.innerHTML = html;
    }

    _setFrameState(state) {
        const frame = document.getElementById('stroop-display');
        if (!frame) return;
        frame.classList.remove('stroop-word-display--correct', 'stroop-word-display--wrong');
        if (state) frame.classList.add(`stroop-word-display--${state}`);
    }

    _setButtons(enabled, selected = null) {
        this._container?.querySelectorAll('.stroop-choice-btn').forEach((b) => {
            b.disabled = !enabled;
            b.classList.toggle('stroop-choice-btn--selected', b.dataset.color === selected);
        });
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