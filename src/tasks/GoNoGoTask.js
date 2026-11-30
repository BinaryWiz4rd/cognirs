/***
 * Response-inhibition paradigm in ADHD research.
 * (Aron & Poldrack 2006; Rubia et al. 2005; Tsujii et al. 2013 fNIRS)
 *
 * Go trials  (80%): press Space when filled circle appears then fast response
 * No-Go trials (20%): withhold press when outline circle appears then inhibition
 *
 * Timing (per Rubia 2005):
 * stimMs      = ...  — circle visible
 * responseMs  = ...  — response window AFTER circle disappears
 * Total trial = stimMs + responseMs + jittered ITI
 *
 * The key ADHD measure is commission errors on No-Go trials
 * (failing to inhibit) and mean RT on Go trials.
 *
 * ISI is jittered (800–1400 ms) to prevent temporal prediction
 */

import { BaseTask }     from './BaseTask.js';
import { SeededRandom } from '../utils/Random.js';

const DEFAULT_CONFIG = {
    trials:     60,
    goRatio:    0.80,
    stimMs:     500,    // stimulus display time
    responseMs: 1000,   // response window after circle disappears
    minIsiMs:   800,
    maxIsiMs:   1400,
    seed:       31,
};

export class GoNoGoTask extends BaseTask {
    constructor(config = {}) {
        const cfg = { ...DEFAULT_CONFIG, ...config };
        super('go-no-go', 'Go / No-Go Task', cfg);
        this._rng           = new SeededRandom(cfg.seed);
        this._sequence      = [];
        this._stimTimer     = null;
        this._respTimer     = null;
        this._isiTimer      = null;
        this._feedbackTimer = null;
        this._phase         = 'idle';
        this._responded     = false;
    }

    unmount() {
        this._phase = 'idle';
        this._clearTimers();
        super.unmount();
    }

    _renderInstructions() {
        this._buildInstructionShell({
            title:    'Go / No-Go Task',
            subtitle: 'A circle will appear briefly. Press <strong>Space</strong> for a filled circle. Do <strong>nothing</strong> for an outline circle.',
            bullets: [
                'Respond as quickly as possible on Go trials (filled circle)',
                'Withhold completely on No-Go trials (outline circle) — do not press',
                'Most circles require a response; stay alert for the rare outline',
                `${this.config.trials} trials · approximately 3 minutes`,
            ],
            keysHtml: `
        <div style="display:flex; gap:24px; align-items:center; flex-wrap:wrap;">
          <div style="display:flex; align-items:center; gap:10px;">
            <div style="
              width:32px; height:32px; border-radius:50%;
              background:var(--color-primary,#4a7fd4);
              flex-shrink:0;
            "></div>
            <span style="font-size:0.85rem; color:var(--color-text-secondary,#4a6080); font-weight:500;">
              Filled → Press Space
            </span>
          </div>
          <div style="display:flex; align-items:center; gap:10px;">
            <div style="
              width:32px; height:32px; border-radius:50%;
              background:transparent;
              border:2.5px solid var(--color-primary,#4a7fd4);
              flex-shrink:0;
            "></div>
            <span style="font-size:0.85rem; color:var(--color-text-secondary,#4a6080); font-weight:500;">
              Outline → Do nothing
            </span>
          </div>
        </div>
      `,
        });
    }

    _renderDemo() {
        this._buildDemoShell('Go / No-Go — live preview');
        const stage = document.getElementById('demo-stage');

        stage.innerHTML = `
      <div class="demo-gng">
        <div class="demo-gng__circle" id="demo-gng-circle"></div>
        <div class="demo-gng__label" id="demo-gng-label"></div>
      </div>
    `;

        const pattern  = [true, true, false, true, true, false, true, false];
        let cur        = 0;
        const PERIOD   = 1200;

        const runFrame = () => {
            const circle = document.getElementById('demo-gng-circle');
            const label  = document.getElementById('demo-gng-label');
            if (!circle || !label) return;

            const isGo = pattern[cur % pattern.length];
            circle.className = `demo-gng__circle demo-gng__circle--${isGo ? 'go' : 'nogo'} demo-gng__circle--appear`;
            label.textContent = '';

            this._demoTimeout(() => {
                if (!isGo) {
                    label.textContent = '';
                    circle.classList.add('demo-gng__circle--fade');
                } else {
                    circle.classList.add('demo-gng__circle--pressed');
                }
                this._demoTimeout(() => {
                    circle.className = 'demo-gng__circle';
                    cur++;
                }, 350);
            }, this.config.stimMs + 150);
        };

        runFrame();
        this._demoInterval(runFrame, PERIOD);
    }

    setup() {
        this._sequence = this._generateSequence();
        this._phase    = 'idle';
        this._startITI();
    }

    _generateSequence() {
        const total  = this.config.trials;
        const nGo    = Math.round(total * this.config.goRatio);
        const arr    = [
            ...Array(nGo).fill(true),
            ...Array(total - nGo).fill(false),
        ];
        return this._rng.shuffle(arr).map(isGo => ({ isGo }));
    }

    _startITI() {
        if (this._unmounted) return;
        if (this._trialIndex >= this._sequence.length) {
            this._phase = 'idle';
            this._done();
            return;
        }
        this._phase     = 'iti';
        this._responded = false;
        this._renderFixation();

        const delay = this._rng.nextInt(this.config.minIsiMs, this.config.maxIsiMs);
        clearTimeout(this._isiTimer);
        this._isiTimer = setTimeout(() => this._showStimulus(), delay);
    }

    _showStimulus() {
        if (this._unmounted || this._phase !== 'iti') return;
        this._phase = 'stim';

        const trial = this._sequence[this._trialIndex];
        this._renderStimulus(trial);
        this._startTrial(trial);

        this._attachKey(trial.isGo
            ? this._makeGoHandler(trial)
            : this._makeNoGoHandler(trial)
        );

        clearTimeout(this._stimTimer);
        this._stimTimer = setTimeout(() => {
            const circle = document.getElementById('gng-circle');
            if (circle && this._phase === 'stim') {
                circle.className = 'gng-circle gng-circle--blank';
            }
        }, this.config.stimMs);

        clearTimeout(this._respTimer);
        this._respTimer = setTimeout(
            () => this._onTrialTimeout(trial),
            this.config.stimMs + this.config.responseMs
        );
    }

    _onTrialTimeout(trial) {
        if (this._unmounted || this._phase !== 'stim' || this._responded) return;
        this._detachKey();
        this._phase = 'iti';

        this._endTrial({
            correct:          !trial.isGo,
            isGo:             trial.isGo,
            commission:       false,
            omission:         trial.isGo,
            correctRejection: !trial.isGo,
        });

        this._startITI();
    }

    _makeGoHandler(trial) {
        return (e) => {
            if (e.code !== 'Space') return;
            e.preventDefault();
            if (this._phase !== 'stim' || this._responded) return;

            this._responded = true;
            this._phase     = 'feedback';
            clearTimeout(this._stimTimer);
            clearTimeout(this._respTimer);
            this._detachKey();

            this._endTrial({
                correct:          true,
                isGo:             true,
                commission:       false,
                omission:         false,
                correctRejection: false,
            });

            const circle = document.getElementById('gng-circle');
            if (circle) {
                circle.className = 'gng-circle gng-circle--pressed';
            }

            clearTimeout(this._feedbackTimer);
            this._feedbackTimer = setTimeout(() => {
                if (this._unmounted || this._phase !== 'feedback') return;
                this._startITI();
            }, 350);
        };
    }

    _makeNoGoHandler(trial) {
        return (e) => {
            if (e.code !== 'Space') return;
            e.preventDefault();
            if (this._phase !== 'stim' || this._responded) return;

            this._responded = true;
            this._phase     = 'feedback';
            clearTimeout(this._stimTimer);
            clearTimeout(this._respTimer);
            this._detachKey();

            this._endTrial({
                correct:          false,
                isGo:             false,
                commission:       true,
                omission:         false,
                correctRejection: false,
            });

            const circle = document.getElementById('gng-circle');
            if (circle) {
                circle.className = 'gng-circle gng-circle--commission';
            }

            clearTimeout(this._feedbackTimer);
            this._feedbackTimer = setTimeout(() => {
                if (this._unmounted || this._phase !== 'feedback') return;
                this._startITI();
            }, 400);
        };
    }

    _renderFixation() {
        const pct = (this._trialIndex / this._sequence.length) * 100;
        this._container.innerHTML = `
      <div class="test-screen">
        <div class="test-progress">
          <div class="progress-bar">
            <div class="progress-bar__fill" style="width:${pct}%;"></div>
          </div>
        </div>
        <div class="test-arena">
          <div class="gng-fixation">+</div>
        </div>
      </div>
    `;
    }

    _renderStimulus(trial) {
        const pct = (this._trialIndex / this._sequence.length) * 100;
        this._container.innerHTML = `
      <div class="test-screen">
        <div class="test-progress">
          <div class="progress-bar">
            <div class="progress-bar__fill" style="width:${pct}%;"></div>
          </div>
        </div>
        <div class="test-arena">
          <div class="gng-circle ${trial.isGo ? 'gng-circle--go' : 'gng-circle--nogo'}" id="gng-circle"></div>
        </div>
      </div>
    `;
    }

    _clearTimers() {
        clearTimeout(this._stimTimer);
        clearTimeout(this._respTimer);
        clearTimeout(this._isiTimer);
        clearTimeout(this._feedbackTimer);
        this._stimTimer     = null;
        this._respTimer     = null;
        this._isiTimer      = null;
        this._feedbackTimer = null;
    }
}