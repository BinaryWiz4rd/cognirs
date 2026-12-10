/**
 * Letter N-Back - verbal working memory (1-, 2- and 3-back).
 *
 * This task measures working-memory updating and load-dependent
 * prefrontal engagement. A stream of single letters is shown and the
 * participant presses a key whenever the current letter is identical to the
 * one presented n trials earlier. Load is manipulated through n: 1-back is
 * the low-load condition, 2-back the high-load condition and 3-back an
 * additional, still higher load.
 *
 * ---------------------------------------------------------------------------
 * REFERENCES
 * ---------------------------------------------------------------------------
 *
 * [1] Ehlis, A.-C., Bähne, C. G., Jacob, C. P., Herrmann, M. J., &
 *     Fallgatter, A. J. (2008). Reduced lateral prefrontal activation in
 *     adult patients with attention-deficit/hyperactivity disorder (ADHD)
 *     during a working memory task: A functional near-infrared spectroscopy
 *     (fNIRS) study. Journal of Psychiatric Research, 42(14), 1060-1067.
 *     doi:10.1016/j.jpsychires.2007.11.011
 *
 *     It was themain reference for the stimulus timing (300 ms letter, 1700 ms
 *     inter-stimulus interval), the 1-back / 2-back conditions, the
 *     single-button response rule and the number of targets (12 per
 *     condition) following its ADHD fNIRS paradigm as well.
 *
 * [2] Barth, B., Strehl, U., Fallgatter, A. J., & Ehlis, A.-C. (2016).
 *     Near-infrared spectroscopy based neurofeedback of prefrontal cortex
 *     activity: A proof-of-concept study. Frontiers in Human Neuroscience,
 *     10, 633. doi:10.3389/fnhum.2016.00633
 *
 *     Even though it was a verbal letter n-back but it also had the same 
 *     300 ms / 1700 ms timing, a space-bar response "as fast as possible",
 *     1-back as low and 2-back as high working-memory load, three repetitions
 *     per condition (10 letters per block, i.e. 30 trials per condition).
 *     So it was an additional reference that confirmed the params from [1].
 *
 * [3] Fishburn, F. A., Norr, M. E., Medvedev, A. V., & Vaidya, C. J. (2014).
 *     Sensitivity of fNIRS to cognitive state and load. Frontiers in Human
 *     Neuroscience, 8, 76. doi:10.3389/fnhum.2014.00076
 *
 *     It was again a verbal n-back with consonant letters and three loads
 *     (1-, 2-, 3-back). Prefrontal oxygenated-haemoglobin activation
 *     increased linearly with load; accuracy was highest for 1- and
 *     2-back and lower for 3-back, and reaction time was fastest at 1-back.
 *     It was mainly helpful for the summary results, but still confirmed [1][2].
 *
 * [4] Schecklmann, M., Romanos, M., Bretscher, F., Plichta, M. M., Warnke,
 *     A., & Fallgatter, A. J. (2010). Prefrontal oxygenation during working
 *     memory in ADHD. Journal of Psychiatric Research, 44(10), 621-628.
 *     doi:10.1016/j.jpsychires.2009.11.018
 *
 *     It was just a background (review of working-memory imaging in ADHD, Table 1).
 *     It used a different paradigm (object / spatial matching), so no
 *     n-back parameters were taken from it. It was just for a general idea and context.
 *
 * ---------------------------------------------------------------------------
 * PARAMETERS AND SCORING
 * ---------------------------------------------------------------------------
 *
 * - Load levels: n = 1, 2 or 3.
 * - Stimuli: single upper-case consonants presented one at a time [3].
 * - Timing: letter shown for 300 ms followed by a 1700 ms blank interval,
 *   i.e. a 2000 ms stimulus-onset asynchrony [1][2].
 * - Response: a single key (Space) pressed whenever the letter matches the
 *   one n trials back; no key is pressed otherwise [1][2][3]. The response
 *   window spans the whole 2000 ms SOA.
 * - Trials: 30 scored trials per load level (3 x 10 letters in [2]), each
 *   preceded by n unscored prime letters that cannot be targets.
 * - Targets: 12 of the 30 scored trials (targetRatio 0.4), following the
 *   12 targets per condition reported in [1]. A non-target never equals the
 *   letter n back.
 *
 * Performance is evaluated using:
 * - Hit rate, false-alarm rate and misses (omission errors in [1]).
 * - Sensitivity d' with the log-linear correction (explanation in docs/TECHNICAL.md).
 * - Mean and SD of hit reaction times.
 * - Accuracy and reaction time are expected to worsen with load [3].
 *
 * ---------------------------------------------------------------------------
 * ADAPTATIONS AND IMPLEMENTATION NOTES
 * ---------------------------------------------------------------------------
 *
 * The original procedures were adapted to fit the Cognirs test battery:
 *
 * - The references use alternating 1-back / 2-back task blocks separated by
 *   rest periods (30 s task / 30 s rest in [1], 20 s / 20 s in [2], 27 s task
 *   / 14 s fixation in [3]). But here every load level is its own test of 30
 *   consecutive trials; rest and baseline periods for fNIRS are provided by
 *   the battery's rest recording instead of inside the task.
 * - [1] and [2] present 45 and 30 trials per condition respectively; 30 is
 *   used here. [3] uses a slower pace (500 ms letter, 2500 ms lag) and is
 *   followed only for the choice of loads and consonant stimuli.
 * - The first n letters are unscored primes, since no target is possible
 *   before n letters have been shown.
 * - Colour-based hit / false-alarm feedback is shown on the stimulus card.
 *
 * These changes were made to match the dashboard's design and test duration.
 */

import { BaseTask }     from './BaseTask.js';
import { SeededRandom } from '../utils/Random.js';

const LETTERS = ['B','C','D','F','G','H','J','K','L','M',
    'N','P','Q','R','S','T','V','W','Y'];

const DEFAULT_CONFIG = {
    n:              2,
    trials:         30,
    targetRatio:    0.4,
    stimDurationMs: 300,
    isiMs:          1700,
    seed:           17,
};

export class NBackTask extends BaseTask {
    constructor(config = {}) {
        const cfg = { ...DEFAULT_CONFIG, ...config };
        super('n-back', `${cfg.n}-Back Task`, cfg);
        this._rng       = new SeededRandom(cfg.seed);
        this._sequence  = [];
        this._responded = false;
        this._stimTimer = null;
        this._isiTimer  = null;
        this._phase     = 'idle';
    }

    unmount() {
        this._phase = 'idle';
        this._clearTimers();
        super.unmount();
    }

    _renderInstructions() {
        const n = this.config.n;
        const rule = {
            1: 'Press <strong>Space</strong> when the current letter is the same as the <strong>previous</strong> one.',
            2: 'Press <strong>Space</strong> when the current letter matches the one shown <strong>two letters ago</strong>.',
            3: 'Press <strong>Space</strong> when the current letter matches the one shown <strong>three letters ago</strong>.',
        }[n] ?? `Press <strong>Space</strong> when the current letter matches the one shown <strong>${n} letters ago</strong>.`;

        this._buildInstructionShell({
            title:    `${n}-Back Task`,
            subtitle: rule,
            bullets: [
                `A single letter appears on screen for ${this.config.stimDurationMs / 1000} s, followed by a blank interval`,
                'Press Space if it matches — do nothing if it does not',
                'Respond as quickly as you can; do not press for non-matching letters',
                `${this.config.trials} letters total`,
            ],
            keysHtml: `
        <div style="display:flex; align-items:center; gap:10px;">
          <kbd style="
            font-family:monospace; font-size:0.78rem; font-weight:600;
            padding:4px 12px; background:#fff;
            border:1.5px solid var(--color-border-strong,#a8c4ee);
            border-radius:5px; color:var(--color-text,#1e2d4a);
            box-shadow:0 1px 0 var(--color-border-strong,#a8c4ee);
          ">Space</kbd>
          <span style="font-size:0.85rem; color:var(--color-text-muted,#8aa4c0);">= target match</span>
        </div>
      `,
            references: [
                'Ehlis, A.-C., et al. (2008). <em>Journal of Psychiatric Research</em>, <em>42</em>(14), 1060–1067. https://doi.org/10.1016/j.jpsychires.2007.11.011',
            ],
        });
    }

    _renderDemo() {
        const n = this.config.n;
        this._buildDemoShell(`${n}-Back — live preview`);

        const seq = n === 1
            ? ['K', 'K', 'B', 'T', 'T']
            : n === 2
                ? ['G', 'M', 'G', 'B', 'M', 'B']
                : ['G', 'M', 'T', 'G', 'B', 'T', 'K', 'M'];

        const isTarget = seq.map((l, i) => i >= n && l === seq[i - n]);

        const stage = document.getElementById('demo-stage');
        stage.innerHTML = `
      <div class="demo-nback">
        <div class="demo-nback__card" id="demo-nback-card">
          <span class="demo-nback__letter" id="demo-nback-letter"></span>
        </div>
        <div class="demo-nback__trail" id="demo-nback-trail">
          ${seq.map((_, i) => `<div class="demo-trail-dot" id="demo-dot-${i}"></div>`).join('')}
        </div>
      </div>
    `;

        let cur = 0;
        const CYCLE = this.config.stimDurationMs + this.config.isiMs;

        const showFrame = () => {
            const card   = document.getElementById('demo-nback-card');
            const letter = document.getElementById('demo-nback-letter');
            if (!card || !letter) return;

            document.querySelectorAll('.demo-trail-dot').forEach((d, i) => {
                d.classList.toggle('demo-trail-dot--active', i === cur);
                d.classList.toggle('demo-trail-dot--past',   i < cur);
            });

            letter.textContent = seq[cur];
            card.className = 'demo-nback__card';
            void card.offsetWidth;
            card.classList.add('demo-nback__card--show');
            this._demoTimeout(() => {
                if (isTarget[cur]) {
                    card.classList.add('demo-nback__card--hit');
                }
                this._demoTimeout(() => {
                    card.classList.remove('demo-nback__card--show', 'demo-nback__card--hit');
                    letter.textContent = '';
                    cur = (cur + 1) % seq.length;
                }, 300);
            }, this.config.stimDurationMs - 300);
        };

        showFrame();
        this._demoInterval(showFrame, CYCLE);
    }

    setup() {
        this._sequence  = this._generateSequence();
        this._phase     = 'idle';
        this._nextStimulus();
    }

    _generateSequence() {
        const n        = this.config.n;
        const total    = this.config.trials;
        const nTargets = Math.round(total * this.config.targetRatio);
        const sequence = [];

        for (let i = 0; i < n; i++) {
            sequence.push({ letter: this._rng.pick(LETTERS), isTarget: false, isPrime: true });
        }

        const targetSlots = new Set();
        while (targetSlots.size < nTargets) {
            targetSlots.add(this._rng.nextInt(0, total - 1));
        }

        for (let i = 0; i < total; i++) {
            const nBackLetter = sequence[sequence.length - n].letter;
            const letter = targetSlots.has(i)
                ? nBackLetter
                : this._rng.pick(LETTERS.filter(l => l !== nBackLetter));
            sequence.push({ letter, isTarget: targetSlots.has(i), isPrime: false });
        }

        return sequence;
    }

    _nextStimulus() {
        if (this._unmounted) return;
        if (this._trialIndex >= this._sequence.length) {
            this._phase = 'idle';
            this._detachKey();
            this._done();
            return;
        }

        const stimulus  = this._sequence[this._trialIndex];
        this._responded = false;
        this._phase     = 'stim';

        this._renderStimulusScreen(stimulus);

        if (!stimulus.isPrime) {
            this._startTrial(stimulus);
            this._attachKey(this._makeResponseHandler(stimulus));
        }

        this._stimTimer = setTimeout(() => this._onStimulusHide(), this.config.stimDurationMs);

        this._isiTimer  = setTimeout(
            () => this._onTrialComplete(stimulus),
            this.config.stimDurationMs + this.config.isiMs
        );
    }

    _onStimulusHide() {
        if (this._unmounted || this._phase !== 'stim') return;
        this._phase = 'isi';

        const card = document.getElementById('nback-card');
        if (card) {
            card.classList.remove('nback-card--show');
            if (!this._responded) {
                card.classList.remove('nback-card--hit', 'nback-card--miss');
            }
            const letter = card.querySelector('.nback-letter');
            if (letter) letter.textContent = '';
        }
    }

    _onTrialComplete(stimulus) {
        if (this._unmounted || (this._phase !== 'stim' && this._phase !== 'isi')) return;
        this._detachKey();

        if (!stimulus.isPrime) {
            if (!this._responded) {
                this._endTrial({
                    correct:    !stimulus.isTarget,
                    hit:        false,
                    miss:       stimulus.isTarget,
                    falseAlarm: false,
                    isTarget:   stimulus.isTarget,
                });
            }
        } else {
            this._trialIndex++;
        }

        this._nextStimulus();
    }

    _makeResponseHandler(stimulus) {
        return (e) => {
            if (e.code !== 'Space') return;
            e.preventDefault();
            if ((this._phase !== 'stim' && this._phase !== 'isi') || this._responded) return;

            this._responded = true;
            this._detachKey();

            const correct = stimulus.isTarget;

            if (!stimulus.isPrime) {
                this._endTrial({
                    correct,
                    hit:        correct,
                    miss:       false,
                    falseAlarm: !stimulus.isTarget,
                    isTarget:   stimulus.isTarget,
                });
            }

            const card = document.getElementById('nback-card');
            if (card) {
                card.classList.add(correct ? 'nback-card--hit' : 'nback-card--miss');
                this._feedbackTimer = setTimeout(() => {
                    card.classList.remove('nback-card--hit', 'nback-card--miss');
                }, 350);
            }
        };
    }

    _renderStimulusScreen(stimulus) {
        const nonPrimeIdx = this._trialIndex - this.config.n;
        const pct         = Math.max(0, (nonPrimeIdx / this.config.trials) * 100);

        this._container.innerHTML = `
      <div class="test-screen">
        <div class="test-progress">
          <div class="progress-bar">
            <div class="progress-bar__fill" style="width:${pct}%;"></div>
          </div>
        </div>
        <div class="test-arena nback-arena">
          <div class="nback-card nback-card--show" id="nback-card">
            <span class="nback-letter">${stimulus.letter}</span>
          </div>
        </div>
      </div>
    `;
    }

    _clearTimers() {
        clearTimeout(this._stimTimer);
        clearTimeout(this._isiTimer);
        this._stimTimer = null;
        this._isiTimer  = null;
    }
}