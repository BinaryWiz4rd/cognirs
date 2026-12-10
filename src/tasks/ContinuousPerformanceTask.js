/**
 * Continuous Performance Test - AX variant (AX-CPT).
 *
 * This task measures sustained attention, impulsivity / response inhibition
 * and the stability of performance over time. Letters are showed one at a
 * time. Participants press Space only when the target letter X immediately
 * follows the cue letter A.
 *
 * An omission error is a missed A-X target. A commission error is a response
 * to any other stimulus. Signal detection indices separate sensitivity (d')
 * from response bias (ln beta), and the variability of each index across the
 * four task blocks describes how stable performance was.
 *
 * The scores are research measures. They are not norm-referenced and must not
 * be used on their own to diagnose or rule out ADHD [2].
 *
 * ---------------------------------------------------------------------------
 * REFERENCE
 * ---------------------------------------------------------------------------
 *
 * [1] Park, Y., & Waldman, I. D. (2014). Influence of the COMT val108/158met
 *     polymorphism on Continuous Performance Task indices. Neuropsychologia,
 *     61, 45-55. doi:10.1016/j.neuropsychologia.2014.06.008
 *
 *     Main reference for the task design, stimulus timing, target frequency,
 *     blocks and error / signal detection scoring. The task was given to 380
 *     clinic-referred and non-referred children, including children with
 *     ADHD.
 *
 * [2] Zhou, Y., & Zhao, X. (2026). Continuous performance tests in the
 *     assessment of children with attention-deficit/hyperactivity disorder:
 *     a narrative review. Frontiers in Neuroscience, 20, 1962306.
 *     doi:10.3389/fnins.2026.1962306
 *
 *     Reference for reaction-time measures and for the limits of clinical
 *     interpretation.
 *
 * [3] Levy, F., Pipingas, A., Harris, E. V., Farrow, M., & Silberstein, R. B.
 *     (2018). Continuous performance task in ADHD: Is reaction time
 *     variability a key measure? Neuropsychiatric Disease and Treatment, 14,
 *     781-786. doi:10.2147/NDT.S158308
 *
 *     Reference for the coefficient of variation (SD / mean RT). In that
 *     study, A-X-task RT variability and CV were not related to ADHD symptom
 *     level and did not change significantly with medication, unlike the CV
 *     of a simple X-task.
 *
 * ---------------------------------------------------------------------------
 * PARAMETERS AND SCORING
 * ---------------------------------------------------------------------------
 *
 * - Trial sequence: letter (200 ms), then interstimulus interval
 *   (1500 ms) [1]. The timing of [3] (2 s letter, 1.5 s interval) is not
 *   used, I am following [1] because it is the main reference and the task is shorter.
 * - Length: 80 stimuli with 16 A-X targets (20%), as in the A-X task of
 *   [3], split into 4 blocks of 20 stimuli with 4 targets each; about 2.5
 *   minutes including practice.
 * - Practice: a brief practice before the test [1], not recorded.
 * - Response: Space bar [1].
 *
 * Performance is evaluated using:
 * - Omission errors: no response to an A-X target [1].
 * - Commission errors: response to a non-target [1].
 * - d' = z(hit rate) - z(false alarm rate) [1].
 * - ln beta = (z(false alarm rate)^2 - z(hit rate)^2) / 2; lower values mean
 *   a more impulsive response style, higher values a more cautious one [1].
 * - Variability: within-person SD of omission errors, commission errors, d'
 *   and ln beta across the 4 blocks [1].
 * - Mean hit RT and hit RT SD [2], and coefficient of variation [3].
 *
 * ---------------------------------------------------------------------------
 * ADAPTATIONS AND IMPLEMENTATION NOTES
 * ---------------------------------------------------------------------------
 *
 * The articles do not specify the following things, so they are choices made for the
 * Cognirs test battery:
 *
 * - Letters other than A and X: B, C, D, F, G, H, J, K, L.
 * - 8% "A without X" and 8% "X without A" lures. The other stimuli are
 *   neutral letters.
 * - The 1500 ms interval is timed from letter offset to the next onset, and
 *   responses are accepted until the next onset.
 * - 10 practice stimuli with 2 targets.
 * - Colour feedback on the stimulus card, as in the other tests of the
 *   battery: green after a response to a target, red after a response to
 *   any other letter. It is not described in [1] or [3]. A missed target
 *   cannot be flagged during the test because the next letter follows
 *   immediately, so only practice shows it (red card, short pause).
 * - No breaks between blocks.
 * - Hit and false alarm rates use the log-linear correction
 *   (count + 0.5) / (n + 1), so that z stays finite.
 */

import { BaseTask }     from './BaseTask.js';
import { SeededRandom } from '../utils/Random.js';

const FILLERS = ['B', 'C', 'D', 'F', 'G', 'H', 'J', 'K', 'L'];

const DEFAULT_CONFIG = {
    trials:          80,    // total nr of stimuli [3]
    blocks:          4,     // [1]
    axRatio:         0.20,  // 16 AX targets in 80 stimuli (beause 20%) [3]
    lureRatio:       0.08,  // each lure type (not specified in [1])
    stimMs:          200,   // [1]
    isiMs:           1500,  // [1]
    practiceTrials:  10,    // [1] says "brief"; length was not specified
    practiceTargets: 2,
    feedbackMs:      350,   // colour feedback on the card
    practiceMissMs:  700,   // pause after a missed practice target
    seed:            53,
};

export class ContinuousPerformanceTask extends BaseTask {
    constructor(config = {}) {
        const cfg = { ...DEFAULT_CONFIG, ...config };
        super('cpt', 'Continuous Performance Test', cfg);
        this._rng       = new SeededRandom(cfg.seed);
        this._sequence  = [];
        this._stimTimer = null;
        this._isiTimer  = null;
        this._phase     = 'idle';
        this._responded = false;
        this._practice  = false;
        this._practiceSequence = [];
        this._practiceIndex    = 0;
        this._feedbackTimer    = null;
    }

    unmount() {
        this._phase = 'idle';
        this._clearTimers();
        super.unmount();
    }

    _renderInstructions() {
        this._buildInstructionShell({
            title:    'Continuous Performance Test',
            subtitle: 'Letters appear one at a time. Press <strong>Space</strong> only when you see <strong>X</strong> immediately after <strong>A</strong>.',
            bullets: [
                'Most letters require no response — do not press',
                'Seeing A alone: do not press',
                'Seeing X without A before it: do not press',
                'Only A followed immediately by X: press Space',
                `Short practice first, then ${this.config.trials} letters · about ${Math.max(1, Math.round(this.config.trials * (this.config.stimMs + this.config.isiMs) / 60000))} minutes without breaks`,
            ],
            keysHtml: `
        <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
          <div style="
            width:48px; height:48px; border-radius:8px;
            border:2px solid var(--color-accent-soft,#b8d4f8);
            background:var(--color-primary-xlt,#e6eef9);
            display:flex; align-items:center; justify-content:center;
            font-size:1.3rem; font-weight:600; font-family:monospace;
            color:var(--color-primary-dark,#2f5faa);
          ">A</div>
          <span style="font-size:1.1rem; color:var(--color-text-muted,#8aa4c0);">→</span>
          <div style="
            width:48px; height:48px; border-radius:8px;
            border:2px solid var(--color-success,#2d9e6b);
            background:var(--color-success-bg,#e8f7f0);
            display:flex; align-items:center; justify-content:center;
            font-size:1.3rem; font-weight:600; font-family:monospace;
            color:var(--color-success,#2d9e6b);
          ">X</div>
          <span style="font-size:0.85rem; color:var(--color-text-secondary,#4a6080); font-weight:500; margin-left:4px;">
            = press Space
          </span>
        </div>
      `,
            references: [
                'Park, Y., &amp; Waldman, I. D. (2014). <em>Neuropsychologia</em>, <em>61</em>, 45–55. https://doi.org/10.1016/j.neuropsychologia.2014.06.008',
            ],
        });
    }

    _renderDemo() {
        this._buildDemoShell('CPT — live preview');
        const stage = document.getElementById('demo-stage');

        const demoSeq = [
            { letter: 'B', isTarget: false, isA: false },
            { letter: 'K', isTarget: false, isA: false },
            { letter: 'A', isTarget: false, isA: true  },
            { letter: 'X', isTarget: true,  isA: false },
            { letter: 'M', isTarget: false, isA: false },
            { letter: 'A', isTarget: false, isA: true  },
            { letter: 'B', isTarget: false, isA: false },
        ];

        stage.innerHTML = `
      <div class="demo-cpt">
        <div class="demo-cpt__card" id="demo-cpt-card">
          <span class="demo-cpt__letter" id="demo-cpt-letter"></span>
        </div>
        <div class="demo-cpt__trail">
          ${demoSeq.map((s, i) => `
            <div class="demo-trail-dot ${s.isA ? 'demo-trail-dot--a' : ''}" id="demo-cpt-dot-${i}"></div>
          `).join('')}
        </div>
      </div>
    `;

        let cur = 0;
        const DEMO_STIM_MS = 500;
        const PERIOD = 1500;

        const showFrame = () => {
            const card   = document.getElementById('demo-cpt-card');
            const letter = document.getElementById('demo-cpt-letter');
            if (!card || !letter) return;

            const item = demoSeq[cur];

            document.querySelectorAll('[id^="demo-cpt-dot-"]').forEach((d, i) => {
                d.classList.toggle('demo-trail-dot--active', i === cur);
                d.classList.toggle('demo-trail-dot--past',   i < cur);
            });

            letter.textContent = item.letter;
            card.className = `demo-cpt__card demo-cpt__card--show ${item.isA ? 'demo-cpt__card--a' : ''}`;

            this._demoTimeout(() => {
                if (item.isTarget) card.classList.add('demo-cpt__card--hit');
                this._demoTimeout(() => {
                    card.className = 'demo-cpt__card';
                    letter.textContent = '';
                    cur = (cur + 1) % demoSeq.length;
                }, 300);
            }, DEMO_STIM_MS - 200);
        };

        showFrame();
        this._demoInterval(showFrame, PERIOD);
    }

    setup() {
        this._clearTimers();
        this._sequence         = this._generateSequence();
        this._practiceSequence = this._buildSequence(this.config.practiceTrials, this.config.practiceTargets, 1);
        this._practiceIndex    = 0;
        this._practice         = this._practiceSequence.length > 0;
        this._phase            = 'idle';
        this._nextStimulus();
    }

    _generateSequence() {
        const total = this.config.trials;
        return this._buildSequence(total, Math.round(total * this.config.axRatio), this.config.blocks);
    }

    _buildSequence(total, targets, blocks) {
        const share = (n, i) => Math.floor(((i + 1) * n) / blocks) - Math.floor((i * n) / blocks);
        const seq = [];

        for (let b = 0; b < blocks; b++) {
            const size      = share(total, b);
            const nTargets  = Math.min(Math.floor(size / 2), share(targets, b));
            const remaining = size - 2 * nTargets;
            const nLures    = Math.round(size * this.config.lureRatio);
            const nCueLures = Math.min(nLures, Math.floor(remaining / 2));
            const nXLures   = Math.min(nLures, remaining - nCueLures);
            const units     = [];
            const single    = (letter) => [{ letter, isTarget: false }];

            for (let i = 0; i < nTargets; i++) {
                units.push([{ letter: 'A', isTarget: false }, { letter: 'X', isTarget: true }]);
            }
            for (let i = 0; i < nCueLures; i++) units.push(single('A'));
            for (let i = 0; i < nXLures; i++) units.push(single('X'));
            for (let i = remaining - nCueLures - nXLures; i > 0; i--) {
                units.push(single(this._rng.pick(FILLERS)));
            }

            seq.push(...this._rng.shuffle(units).flat().map((s) => ({ ...s, block: b + 1 })));
        }

        this._removeAccidentalTargets(seq);
        return seq;
    }

    _removeAccidentalTargets(seq) {
        for (let i = 1; i < seq.length; i++) {
            if (seq[i].letter !== 'X' || seq[i - 1].letter !== 'A' || seq[i].isTarget) continue;

            const j = seq.findIndex((s, k) =>
                s.block === seq[i].block && FILLERS.includes(s.letter) && seq[k - 1]?.letter !== 'A');

            if (j >= 0) {
                [seq[i], seq[j]] = [seq[j], seq[i]];
            } else {
                seq[i] = { ...seq[i], letter: this._rng.pick(FILLERS) };
            }
        }
    }

    _nextStimulus() {
        if (this._unmounted) return;

        if (this._practice && this._practiceIndex >= this._practiceSequence.length) {
            this._finishPractice();
            return;
        }
        if (!this._practice && this._trialIndex >= this._sequence.length) {
            this._phase = 'idle';
            this._detachKey();
            this._done();
            return;
        }

        const stimulus = this._practice
            ? this._practiceSequence[this._practiceIndex]
            : this._sequence[this._trialIndex];
        this._responded = false;
        this._phase     = 'stim';

        this._renderStimulusScreen(stimulus);
        if (!this._practice) this._startTrial(stimulus);
        this._attachKey(this._makeResponseHandler(stimulus));

        this._stimTimer = setTimeout(() => this._onStimulusHide(), this.config.stimMs);

        this._isiTimer = setTimeout(
            () => this._onTrialComplete(stimulus),
            this.config.stimMs + this.config.isiMs
        );
    }

    _finishPractice() {
        this._practice = false;
        this._phase    = 'idle';
        this._detachKey();
        this._renderCountdown(3, () => this._nextStimulus());
    }

    _onStimulusHide() {
        if (this._unmounted || this._phase !== 'stim') return;
        this._phase = 'isi';
        this._renderISI();
    }

    _onTrialComplete(stimulus) {
        if (this._unmounted || (this._phase !== 'stim' && this._phase !== 'isi')) return;
        this._detachKey();

        if (this._practice) {
            this._practiceIndex++;
            if (stimulus.isTarget && !this._responded) {
                this._phase = 'feedback';
                this._showFeedback(false);
                this._isiTimer = setTimeout(() => this._nextStimulus(), this.config.practiceMissMs);
                return;
            }
            this._nextStimulus();
            return;
        }

        if (!this._responded) {
            this._endTrial({
                correct:    !stimulus.isTarget,
                isTarget:   stimulus.isTarget,
                hit:        false,
                miss:       stimulus.isTarget,
                falseAlarm: false,
                letter:     stimulus.letter,
                block:      stimulus.block,
            });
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
            this._showFeedback(correct);
            if (this._practice) return;

            this._endTrial({
                correct,
                isTarget:   stimulus.isTarget,
                hit:        correct,
                miss:       false,
                falseAlarm: !stimulus.isTarget,
                letter:     stimulus.letter,
                block:      stimulus.block,
            });
        };
    }

    _showFeedback(correct) {
        const card = document.getElementById('cpt-card');
        if (!card) return;
        card.classList.add(correct ? 'cpt-card--hit' : 'cpt-card--miss');
        clearTimeout(this._feedbackTimer);
        this._feedbackTimer = setTimeout(
            () => card.classList.remove('cpt-card--hit', 'cpt-card--miss'),
            this.config.feedbackMs
        );
    }

    _renderStimulusScreen(stimulus) {
        const pct = this._practice
            ? (this._practiceIndex / this._practiceSequence.length) * 100
            : (this._trialIndex / this._sequence.length) * 100;
        this._container.innerHTML = `
      <div class="test-screen">
        <div class="test-progress">
          <div class="progress-bar">
            <div class="progress-bar__fill" style="width:${pct}%;"></div>
          </div>
        </div>
        <div class="test-arena cpt-arena">
          ${this._practice ? '<div class="cpt-practice">Practice</div>' : ''}
          <div class="cpt-card cpt-card--show" id="cpt-card">
            <span class="cpt-letter">${stimulus.letter}</span>
          </div>
        </div>
      </div>
    `;
    }

    _renderISI() {
        const card = document.getElementById('cpt-card');
        if (card) {
            card.classList.remove('cpt-card--show');
            const l = card.querySelector('.cpt-letter');
            if (l) l.textContent = '';
        }
    }

    _clearTimers() {
        clearTimeout(this._stimTimer);
        clearTimeout(this._isiTimer);
        clearTimeout(this._feedbackTimer);
        this._stimTimer     = null;
        this._isiTimer      = null;
        this._feedbackTimer = null;
    }
}