/**
 * Digit Span - forward and backward.
 *
 * This task measures short-term verbal memory (forward span) and verbal
 * working memory (backward span). Digits are presented one at a time and the
 * participant types the whole list back, either in the same order (forward)
 * or in reverse order (backward).
 *
 * List length is adjusted adaptively with a 1:2 staircase: one correct list
 * lengthens the next list by one digit, while two incorrect lists at the same
 * length are needed to shorten it by one digit. All trials are administered
 * (there is no discontinue rule), so the lengths that bound the participant's
 * span are sampled repeatedly.
 *
 * ---------------------------------------------------------------------------
 * REFERENCES
 * ---------------------------------------------------------------------------
 *
 * [1] Woods, D. L., Kishiyama, M. M., Yund, E. W., Herron, T. J., Edwards, B.,
 *     Poliva, O., Hink, R. F., & Reed, B. (2011). Improving digit span
 *     assessment of short-term verbal memory. Journal of Clinical and
 *     Experimental Neuropsychology, 33(1), 101–111.
 *     doi:10.1080/13803395.2010.493149
 *
 *     Main reference for the task design: randomized digit lists, 1:2
 *     staircase, 14 trials, start lengths and the scoring metrics (MS, ML,
 *     TE-ML). Normative values used by the session insights come from its
 *     Experiment 2 (N = 763).
 *
 * [2] Wells, E. L., Kofler, M. J., Soto, E. F., Schaefer, H. S., & Sarver, D. E.
 *     (2018). Assessing working memory in children with ADHD: Minor
 *     administration and scoring changes may improve digit span backward's
 *     construct validity. Research in Developmental Disabilities, 72, 166–178.
 *     doi:10.1016/j.ridd.2017.10.024
 *
 *     Supports administering every trial (ignoring the discontinue rule) and
 *     recording partial credit (digits recalled in the correct serial
 *     position) in addition to all-or-nothing scoring.
 *
 * [3] Piper, B. J., Mueller, S. T., Geerken, A. R., Dixon, K. L., Kroliczak, G.,
 *     Olsen, R. H. J., & Miller, J. K. (2015). Reliability and validity of
 *     neurobehavioral function on the Psychology Experiment Building Language
 *     test battery in young adults. PeerJ, 3, e1460.
 *     doi:10.7717/peerj.1460
 *
 *     Context for the presentation rate (one digit per second) and for
 *     interpreting repeated testing (intermediate test-retest reliability,
 *     r = .63, with a small practice effect, d ≈ .2).
 *
 * ---------------------------------------------------------------------------
 * PARAMETERS AND SCORING
 * ---------------------------------------------------------------------------
 *
 * - Digits: 1–9, presented at 1 digit/s. Digits are sampled without
 *   replacement up to a list length of 9; longer lists contain single
 *   duplications [1].
 * - Sequence constraint: successive digits should not form an ascending or
 *   descending run (e.g. 1–2, 2–1) or an ascending/descending odd or even
 *   pair (e.g. 1–3, 2–4), i.e. neighbouring digits differ by at least 3 [1].
 * - Cue: the response prompt follows the final digit after 1.0 s [1].
 * - Trials: 14 lists per variant [1].
 * - Start length: 3 digits (forward), 2 digits (backward) [1].
 * - Staircase (1:2): if correct then length + 1; two incorrect lists at the same
 *   length then length - 1 [1].
 * - Administration: all 14 trials are delivered, no discontinue rule [1][2].
 *
 * Performance is evaluated using:
 * - MS (mean span): the primary metric. Baseline = start length - 0.5
 *   (2.5 forward, 1.5 backward), plus the proportion of lists correctly
 *   reported at every list length presented [1]. It estimates the length at
 *   which 50% of lists are reported correctly and has sub-digit precision.
 * - ML (maximum length): the longest list correctly reported on any trial [1].
 * - TE-ML (two-error maximum length): the longest list correctly reported
 *   before two successive misses at the same length, as in the WMS-III [1].
 *   Reported for comparison with Wechsler norms only; it underestimates ML
 *   and has lower test-retest reliability than MS and ML.
 * - Digit accuracy (partial credit): digits recalled in the correct serial
 *   position / digits presented, over all trials [2].
 *
 * The two-error total-trials metric (TE-TT) is not computed, because this article
 * wrote that it is the least reliable and least valid metric [1].
 *
 * Normative values (Experiment 2, community adults) used for the insights [1]:
 * forward MS 6.52 ± 1.00 (5th percentile 5.08); backward MS 4.91 ± 1.06
 * (about 3.25 at the 5th percentile).
 *
 * ---------------------------------------------------------------------------
 * ADAPTATIONS AND IMPLEMENTATION NOTES
 * ---------------------------------------------------------------------------
 *
 * The original procedure was adapted to fit the Cognirs test battery:
 *
 * - Digits are shown on screen (700 ms on, 300 ms off) instead of being
 *   played as calibrated spoken digits over headphones.
 * - The participant types the answer and confirms it with Enter instead of
 *   answering aloud to an examiner; a list must be complete before it can be
 *   submitted, so the examiner "all correct" box is not used here.
 * - Digit lists come from a seeded generator, so a session is reproducible.
 *   If there is a need for retesting, use a different `seed`, because identical
 *   lists would add content learning to the practice effect described in [3].
 * - List length is limited to 2–18 digits (the article reports one outlier
 *   with a span of 13 digits).
 * - Partial credit is stored per trial (`digitsCorrect`) but the staircase
 *   itself uses all-or-nothing correctness, as in [1].
 * - No practice trials are included; the article does not describe any here.
 */

import { BaseTask }     from './BaseTask.js';
import { SeededRandom } from '../utils/Random.js';

const DEFAULT_CONFIG = {
    variant:         'forward', // 'forward' | 'backward'
    maxTrials:       14,        // article, Exp. 1: 14 lists per variant
    startSpan:       null,      // null = article default: 3 (forward) / 2 (backward)
    minSpan:         2,
    maxSpan:         18,        // 9 digits + single duplications
    digitDurationMs: 700,       // digit on screen
    digitIsiMs:      300,       // time from blank to 1 digit per second
    leadInMs:        500,       // empty card before the first digit
    responseCueMs:   1000,      // final digit till response prompt (article: 1.0 s)
    feedbackMs:      700,
    misses:          2,         // 1:2 staircase: misses at one length before a decrease
    seed:            61,
};

/** The start lengths are 3 digits forward and 2 digits for backward */
export function defaultStartSpan(variant) {
    return variant === 'backward' ? 2 : 3;
}

/**
 * Rules from the articles were applied here, so that we have random
 * digit lists, and the digits 1-9 are sampled without replacement
 * (with exeption of single duplications beyond 9 digits).
 * Also, we have no neighbouring digits that differ by less than 3
 * (no runs such as 1-2 or odd/even pairs such as 1-3 / 2-4).
 */
export function generateDigitList(length, rng) {
    const copies = length > 9 ? 2 : 1;
    const counts = {};
    for (let d = 1; d <= 9; d++) counts[d] = copies;

    const seq = [];
    let budget = 50000;

    const dfs = (prev) => {
        if (seq.length === length) return true;
        if (budget-- <= 0) return false;
        const options = rng.shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9])
            .filter((d) => counts[d] > 0 && (prev === null || Math.abs(d - prev) >= 3));
        for (const d of options) {
            counts[d]--;
            seq.push(d);
            if (dfs(d)) return true;
            seq.pop();
            counts[d]++;
        }
        return false;
    };

    if (dfs(null)) return seq;

    const fallback = [];
    for (let i = 0; i < length; i++) fallback.push(rng.nextInt(1, 9));
    return fallback;
}

/**
 * scoring helper shared by the registry and the insights parts
 * metrics are from Woods et al. (2011): MS, ML and TE-ML (+ partial credit)
 */
export function summarizeDigitSpan(results = []) {
    const trials = results.filter((r) => r && Number.isFinite(r.span));
    const n = trials.length;
    const empty = {
        trials: 0, correct: 0, ms: null, ml: 0, teMl: 0, digitAccuracy: null, startSpan: null,
    };
    if (!n) return empty;

    const correctSpans = trials.filter((r) => r.correct).map((r) => r.span);
    const ml = correctSpans.length ? Math.max(...correctSpans) : 0;

    const startSpan = trials[0].span;
    const byLength = new Map();
    trials.forEach((r) => {
        const e = byLength.get(r.span) ?? { n: 0, hits: 0 };
        e.n++;
        if (r.correct) e.hits++;
        byLength.set(r.span, e);
    });
    let ms = startSpan - 0.5;
    byLength.forEach((e) => { ms += e.hits / e.n; });

    let stop = n;
    for (let i = 0; i < n - 1; i++) {
        if (!trials[i].correct && !trials[i + 1].correct && trials[i].span === trials[i + 1].span) {
            stop = i;
            break;
        }
    }
    const before = trials.slice(0, stop).filter((r) => r.correct).map((r) => r.span);
    const teMl = stop === n ? ml : (before.length ? Math.max(...before) : 0);

    const presented = trials.reduce((s, r) => s + r.span, 0);
    const inPosition = trials.reduce(
        (s, r) => s + (Number.isFinite(r.digitsCorrect) ? r.digitsCorrect : (r.correct ? r.span : 0)), 0);

    return {
        trials: n,
        correct: trials.filter((r) => r.correct).length,
        ms, ml, teMl,
        digitAccuracy: presented > 0 ? inPosition / presented : null,
        startSpan,
    };
}

export class DigitSpanTask extends BaseTask {
    constructor(config = {}) {
        const cfg = { ...DEFAULT_CONFIG, ...config };
        if (cfg.startSpan === null || cfg.startSpan === undefined) {
            cfg.startSpan = defaultStartSpan(cfg.variant);
        }
        super('digit-span', `Digit Span (${cfg.variant})`, cfg);
        this._rng        = new SeededRandom(cfg.seed);
        this._span       = cfg.startSpan;
        this._missCount  = 0;
        this._sequence   = [];
        this._response   = [];
        this._timers     = [];
        this._digitIndex = 0;
        this._phase      = 'idle';
    }

    unmount() {
        this._phase = 'idle';
        this._clearTimers();
        super.unmount();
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

    _renderInstructions() {
        const isBack = this.config.variant === 'backward';
        this._buildInstructionShell({
            title: `Digit Span — ${isBack ? 'Backward' : 'Forward'}`,
            subtitle: isBack
                ? 'Digits appear one at a time. Type them back in <strong>reverse order</strong>, then press Enter.'
                : 'Digits appear one at a time. Type them back in the <strong>same order</strong>, then press Enter.',
            bullets: [
                'Digits appear one at a time, about one per second — watch each one carefully',
                'After the last digit, type the <strong>whole list</strong> with the number keys',
                isBack
                    ? 'Reverse the order: if you saw 4 – 7 – 2, type 2 7 4'
                    : 'Same order: if you saw 4 – 7 – 2, type 4 7 2',
                'The list gets longer after a correct answer and shorter after two misses at the same length',
                `${this.config.maxTrials} lists · approximately 3 minutes`,
            ],
            keysHtml: `
        <div class="ds-legend">
          <div class="ds-legend__item"><kbd class="ds-kbd">1–9</kbd><span>type digits</span></div>
          <div class="ds-legend__item"><kbd class="ds-kbd">Enter</kbd><span>confirm answer</span></div>
          <div class="ds-legend__item"><kbd class="ds-kbd">⌫</kbd><span>delete last</span></div>
        </div>
      `,
            references: [
                'Woods, D. L., et al. (2011). <em>Journal of Clinical and Experimental Neuropsychology</em>, <em>33</em>(1), 101–111. https://doi.org/10.1080/13803395.2010.493149',
            ],
        });
    }

    _renderDemo() {
        const isBack     = this.config.variant === 'backward';
        const demoDigits = [4, 7, 2];
        const demoAnswer = isBack ? [...demoDigits].reverse() : [...demoDigits];

        this._buildDemoShell(`Digit Span ${isBack ? 'Backward' : 'Forward'} — live preview`);
        const stage = document.getElementById('demo-stage');

        stage.innerHTML = `
      <div class="demo-ds">
        <div class="demo-ds__phase" id="demo-ds-phase">Watch</div>
        <div class="demo-ds__card" id="demo-ds-card">
          <span class="demo-ds__num" id="demo-ds-num"></span>
        </div>
        <div class="demo-ds__resp" id="demo-ds-resp">
          ${demoAnswer.map(() => '<div class="demo-ds__box"></div>').join('')}
        </div>
        <div class="demo-ds__keys">
          <div class="demo-ds__key" id="demo-ds-key-digits"><kbd class="ds-kbd">1–9</kbd><span>type digits</span></div>
          <div class="demo-ds__key" id="demo-ds-key-enter"><kbd class="ds-kbd">Enter</kbd><span>confirm answer</span></div>
        </div>
      </div>
    `;

        stage.insertAdjacentHTML('afterend', `
        <div class="ds-note-row">
          <span class="ds-pill">Adaptive</span>
          <span>${this.config.maxTrials} lists · +1 digit after a correct list, −1 after two misses at the same length.</span>
        </div>`);

        const SOA    = this.config.digitDurationMs + this.config.digitIsiMs;
        const LEAD   = 400;
        const T_RESP = LEAD + demoDigits.length * SOA + 400;
        const T_ENTER = T_RESP + demoAnswer.length * 350 + 600;
        const PERIOD  = T_ENTER + 1500;

        const runCycle = () => {
            const card  = document.getElementById('demo-ds-card');
            const num   = document.getElementById('demo-ds-num');
            const resp  = document.getElementById('demo-ds-resp');
            const phase = document.getElementById('demo-ds-phase');
            if (!card || !num || !resp || !phase) return;
            const boxes = [...resp.querySelectorAll('.demo-ds__box')];

            num.textContent = '';
            card.className  = 'demo-ds__card';
            resp.classList.remove('demo-ds__resp--show', 'demo-ds__resp--correct');
            boxes.forEach((b) => { b.textContent = ''; b.classList.remove('demo-ds__box--filled'); });
            ['digits', 'enter'].forEach((k) => document.getElementById(`demo-ds-key-${k}`)?.classList.remove('demo-ds__key--hit'));
            phase.textContent = 'Watch';

            demoDigits.forEach((d, i) => {
                this._demoTimeout(() => {
                    num.textContent = d;
                    card.classList.add('demo-ds__card--show');
                }, LEAD + i * SOA);
                this._demoTimeout(() => {
                    num.textContent = '';
                    card.classList.remove('demo-ds__card--show');
                }, LEAD + i * SOA + this.config.digitDurationMs);
            });

            this._demoTimeout(() => {
                phase.textContent = isBack ? 'Type in reverse' : 'Type in order';
                resp.classList.add('demo-ds__resp--show');
                document.getElementById('demo-ds-key-digits')?.classList.add('demo-ds__key--hit');
            }, T_RESP);

            boxes.forEach((box, i) => {
                this._demoTimeout(() => {
                    box.textContent = demoAnswer[i];
                    box.classList.add('demo-ds__box--filled');
                }, T_RESP + 250 + i * 350);
            });

            this._demoTimeout(() => {
                document.getElementById('demo-ds-key-digits')?.classList.remove('demo-ds__key--hit');
                document.getElementById('demo-ds-key-enter')?.classList.add('demo-ds__key--hit');
                resp.classList.add('demo-ds__resp--correct');
                phase.textContent = 'Correct';
            }, T_ENTER);
        };

        runCycle();
        this._demoInterval(runCycle, PERIOD);
    }

    setup() {
        this._span      = this.config.startSpan;
        this._missCount = 0;
        this._phase     = 'idle';
        this._clearTimers();
        this._nextTrial();
    }

    _nextTrial() {
        if (this._unmounted) return;
        if (this._trialIndex >= this.config.maxTrials) {
            this._phase = 'idle';
            this._detachKey();
            this._done();
            return;
        }

        this._sequence   = generateDigitList(this._span, this._rng);
        this._response   = [];
        this._digitIndex = 0;
        this._phase      = 'presentation';

        this._renderScreen(`
          <div class="digit-card" id="digit-card">
            <span class="digit-num" id="digit-num"></span>
          </div>`);

        this._later(() => this._showDigit(), this.config.leadInMs);
    }

    _showDigit() {
        if (this._phase !== 'presentation') return;

        const card  = document.getElementById('digit-card');
        const numEl = document.getElementById('digit-num');
        if (!card || !numEl) return;

        numEl.textContent = this._sequence[this._digitIndex];
        card.classList.add('digit-card--show');

        this._later(() => {
            if (this._phase !== 'presentation') return;
            card.classList.remove('digit-card--show');
            numEl.textContent = '';
            this._digitIndex++;

            if (this._digitIndex >= this._sequence.length) {
                this._later(() => this._startResponsePhase(), this.config.responseCueMs);
            } else {
                this._later(() => this._showDigit(), this.config.digitIsiMs);
            }
        }, this.config.digitDurationMs);
    }

    _renderScreen(arenaHtml) {
        const pct = (this._trialIndex / this.config.maxTrials) * 100;
        this._container.innerHTML = `
      <div class="test-screen">
        <div class="test-progress">
          <div class="progress-bar">
            <div class="progress-bar__fill" style="width:${pct}%;"></div>
          </div>
        </div>
        <div class="test-arena">
          ${arenaHtml}
        </div>
      </div>
    `;
    }

    _startResponsePhase() {
        if (this._phase !== 'presentation') return;
        this._phase    = 'response';
        this._response = [];
        const span     = this._sequence.length;
        const isBack   = this.config.variant === 'backward';

        this._startTrial({ span, isBackward: isBack });

        this._renderScreen(`
          <div class="digit-response-area">
            <div class="digit-response-boxes" id="digit-boxes">
              ${Array.from({ length: span }, (_, i) => `
                <div class="digit-resp-box" id="drb-${i}">_</div>
              `).join('')}
            </div>
          </div>`);

        this._attachKey(this._makeResponseKeyHandler());
    }

    _makeResponseKeyHandler() {
        return (e) => {
            if (this._phase !== 'response' || e.repeat) return;

            if (e.key >= '1' && e.key <= '9') {
                e.preventDefault();
                if (this._response.length < this._sequence.length) {
                    this._response.push(parseInt(e.key, 10));
                    this._updateResponseBoxes();
                }
                return;
            }

            if (e.code === 'Backspace') {
                e.preventDefault();
                this._response.pop();
                this._updateResponseBoxes();
                return;
            }

            if (
                (e.code === 'Enter' || e.code === 'NumpadEnter') &&
                this._response.length === this._sequence.length
            ) {
                e.preventDefault();
                this._detachKey();
                this._scoreResponse();
            }
        };
    }

    _updateResponseBoxes() {
        this._sequence.forEach((_, i) => {
            const box = document.getElementById(`drb-${i}`);
            if (!box) return;
            box.textContent = this._response[i] !== undefined ? this._response[i] : '_';
            box.classList.toggle('digit-resp-box--filled', this._response[i] !== undefined);
        });
    }

    _scoreResponse() {
        this._phase  = 'feedback';
        const isBack = this.config.variant === 'backward';
        const target = isBack ? [...this._sequence].reverse() : [...this._sequence];
        const digitsCorrect = target.filter((d, i) => d === this._response[i]).length;
        const correct       = digitsCorrect === target.length;

        this._endTrial({
            correct,
            span:     this._sequence.length,
            sequence: [...this._sequence],
            response: [...this._response],
            digitsCorrect,
            isBack,
        });

        // its the 1:2 staircase, so that we have:
        // +1 after a correct list
        // -1 after two misses at one length
        if (correct) {
            this._missCount = 0;
            if (this._span < this.config.maxSpan) this._span++;
        } else {
            this._missCount++;
            if (this._missCount >= this.config.misses) {
                this._missCount = 0;
                if (this._span > this.config.minSpan) this._span--;
            }
        }

        document.querySelectorAll('.digit-resp-box').forEach((b) => {
            b.classList.add(correct ? 'digit-resp-box--correct' : 'digit-resp-box--wrong');
        });

        this._later(() => this._nextTrial(), this.config.feedbackMs);
    }
}