/**
 * Berg Card Sorting Test - Short Form (BCST-64).
 *
 * The test assesses executive functions, particularly cognitive flexibility,
 * rule learning and perseverative behaviour. The participant sorts 64 cards
 * onto four fixed reference cards. Each card differs in colour, shape and
 * number of symbols. The sorting rule is not disclosed, so the participant
 * must learn it from the feedback provided after each response. After ten
 * consecutive correct responses, the rule changes without notification.
 *
 * ---------------------------------------------------------------------------
 * REFERENCES
 * ---------------------------------------------------------------------------
 *
 * [1] Fox CJ, Mueller ST, Gray HM, Raber J, Piper BJ (2013). Evaluation of a
 *     Short-Form of the Berg Card Sorting Test. PLoS ONE 8(5): e63885.
 *     doi:10.1371/journal.pone.0063885
 *     Main scientific reference for the 64-trial version, procedure and
 *     performance measures. The study compared the short form with the
 *     original 128-trial version in 207 participants.
 *
 * [2] Mueller ST, Piper BJ (2014). The Psychology Experiment Building
 *     Language (PEBL) and PEBL Test Battery. J Neurosci Methods 222: 250–259.
 *     doi:10.1016/j.jneumeth.2013.10.024
 *     Describes the PEBL framework and its open-source test battery.
 *
 * [3] Mueller ST. PEBL Test Battery, `battery/bcst`:
 *     `cardsort.pbl`, `bcst-64.pbl`, parameter schemas and mouse instructions.
 *     Used as the main technical reference for the JavaScript implementation,
 *     including card generation, sorting rules and scoring.
 *     Mueller, S. T. (2011). PEBL's Berg Card Sorting Test (PBCST).
 *     http://pebl.sf.net
 *     https://github.com/stmueller/pebl
 * 
 *     But also: https://github.com/neurodebian/pebl-language
 *
 * [4] Mueller ST. PEBL Manual, version 2.4, "Berg's Card Sorting Test".
 *     Used as an additional reference for the task description.
 *
 * ---------------------------------------------------------------------------
 * PARAMETERS (DEFAULT_CONFIG)
 * ---------------------------------------------------------------------------
 *
 * trials         64
 *     Number of cards presented, following the short form described in [1].
 *
 * runLength      10
 *     Number of consecutive correct responses required to complete a
 *     category and trigger a change of sorting rule [1][3].
 *
 * maxCategories  9
 *     Maximum number of categories before the test stops [1][3].
 *     Within 64 trials, a maximum of six categories can be completed.
 *
 * useMouse       true
 *     Enables mouse-based card selection. Keyboard input (keys 1–4) is
 *     also available as an alternative.
 *
 * feedbackMs     500
 *     Duration of response feedback, following the PEBL implementation [3].
 *
 * seed           43
 *     Fixed random seed used to ensure reproducible card and rule sequences.
 *     This is a software-specific decision, not a parameter from [1].
 *
 * ---------------------------------------------------------------------------
 * TASK CONFIGURATION AND SCORING
 * ---------------------------------------------------------------------------
 *
 * - The deck contains 64 unique combinations of four colours, four shapes
 *   and four symbol counts (4 × 4 × 4) [3].
 * - Four fixed reference cards are used: red triangle, green star,
 *   yellow cross and blue circle [1][3].
 * - The sorting criteria are colour, shape and number. Their order is
 *   shuffled, with no identical rules occurring consecutively [3].
 * - The task is self-paced, with no response deadline.
 * - Feedback is displayed after every response using green/red indicators
 *   and check/cross symbols.
 *
 * The following performance measures are recorded:
 *
 * - Correct responses: cards sorted according to the current rule.
 * - Perseverative responses: responses that would have been correct
 *   under the previous rule, including responses also correct under
 *   the current rule.
 * - Perseverative errors: incorrect perseverative responses.
 * - Non-perseverative errors: incorrect responses that are not
 *   perseverative.
 * - Unique errors: incorrect responses that do not match any card
 *   attribute.
 * - Categories completed: number of successfully completed categories.
 * - Trials to first category: trial on which the first category is completed.
 * - Failure to maintain set: an error after at least five consecutive
 *   correct responses.
 * - Conceptual level responses: correct responses within sequences of
 *   at least three consecutive correct sorts.
 * - Learning to learn: mean change in error percentage between consecutive
 *   completed categories; negative values indicate improvement.
 *
 * Percentages are calculated relative to completed trials, following [1].
 * The perseverative-response definition follows Fox et al. [1] and is
 * broader than the traditional WCST manual criterion.
 *
 * ---------------------------------------------------------------------------
 * IMPLEMENTATION NOTES AND LIMITATIONS
 * ---------------------------------------------------------------------------
 *
 * The implementation uses inline SVG cards, a fixed random seed and
 * 500 ms of visual feedback. Both mouse and keyboard input are supported.
 *
 * Fox et al. [1] evaluated the short form in a non-clinical science-museum
 * sample. Their results support its use as a shorter version of the test,
 * but do not establish clinical validity for this implementation.
 * Because of that, the recorded results should be treated as descriptive
 * performance measures rather than diagnostic assessments.
 */

import { BaseTask }     from './BaseTask.js';
import { SeededRandom } from '../utils/Random.js';

const DEFAULT_CONFIG = {
    trials:        64,
    runLength:     10,
    maxCategories: 9,
    useMouse:      true,
    feedbackMs:    500,
    seed:          43,
};

export const BCST_COLORS  = ['red', 'green', 'yellow', 'blue'];
export const BCST_SHAPES  = ['triangle', 'star', 'cross', 'circle'];
export const BCST_NUMBERS = [1, 2, 3, 4];
export const BCST_RULES   = ['color', 'shape', 'number'];

/** Canonical key cards (PEBL): pile i carries the i-th color, shape and number. */
export const BCST_KEY_CARDS = BCST_COLORS.map((color, i) => ({
    color,
    shape:  BCST_SHAPES[i],
    number: BCST_NUMBERS[i],
}));

const FULL_DECK = BCST_COLORS.flatMap((color) =>
    BCST_SHAPES.flatMap((shape) => BCST_NUMBERS.map((number) => ({ color, shape, number }))));

/** Deck of `trials` cards: the 64-card deck repeated as often as needed, shuffled as a whole. */
export function buildBcstDeck(rng, trials) {
    const repeats = Math.max(1, Math.ceil(trials / FULL_DECK.length));
    const pool    = Array.from({ length: repeats }, () => FULL_DECK).flat();
    return rng.shuffle(pool).slice(0, trials).map((card) => ({ ...card }));
}

/** Rule order with each rule three times and no rule immediately repeated. */
export function buildBcstRuleSequence(rng) {
    const base = [...BCST_RULES, ...BCST_RULES, ...BCST_RULES];
    for (let attempt = 0; attempt < 1000; attempt++) {
        const seq = rng.shuffle(base);
        if (seq.every((rule, i) => i === 0 || rule !== seq[i - 1])) return seq;
    }
    return base;
}

/** Scores one sort against the current and the previous rule. */
export function scoreBcstSort(card, pileIndex, rule, lastRule) {
    const key          = BCST_KEY_CARDS[pileIndex];
    const matchColor   = key.color  === card.color;
    const matchShape   = key.shape  === card.shape;
    const matchNumber  = key.number === card.number;
    const matches      = { color: matchColor, shape: matchShape, number: matchNumber };
    const correct      = matches[rule];
    const perseverativeResponse = lastRule ? matches[lastRule] : false;

    return {
        correct,
        perseverativeResponse,
        perseverativeError: perseverativeResponse && !correct,
        uniqueError:        !correct && !perseverativeResponse && !matchColor && !matchShape && !matchNumber,
        matchColor,
        matchShape,
        matchNumber,
    };
}

/** Summary statistics for a finished (or partial) BCST run. */
export function summarizeBcst(results = []) {
    const trials = results.length;
    const empty  = {
        trials, errors: 0, perseverativeResponses: 0, perseverativeErrors: 0,
        nonPerseverativeErrors: 0, uniqueErrors: 0, categoriesCompleted: 0,
        categoriesExperienced: 0, trialsToFirstCategory: null, failureToMaintainSet: 0,
        conceptualLevelResponses: 0, learningToLearn: null,
    };
    if (!trials) return empty;

    const errors     = results.filter((r) => !r.correct).length;
    const persErrors = results.filter((r) => r.perseverativeError).length;
    const completed  = results.filter((r) => r.categoryComplete);
    const firstIdx   = results.findIndex((r) => r.categoryComplete);

    let conceptual = 0;
    results.forEach((r, i) => {
        const next = results[i + 1];
        const runEnds = !next || r.categoryComplete || !next.correct;
        if (r.correct && r.run >= 3 && runEnds) conceptual += r.run;
    });

    const perCategory = completed.map((c) => {
        const rows = results.filter((r) => r.category === c.category);
        return { trials: rows.length, errors: rows.filter((r) => !r.correct).length };
    }).filter((c) => c.trials >= 10);
    let learningToLearn = null;
    if (completed.length >= 3 && perCategory.length >= 2) {
        const pct   = perCategory.map((c) => (c.errors / c.trials) * 100);
        const diffs = pct.slice(1).map((v, i) => v - pct[i]);
        learningToLearn = diffs.reduce((a, b) => a + b, 0) / diffs.length;
    }

    return {
        trials,
        errors,
        perseverativeResponses:   results.filter((r) => r.perseverativeResponse).length,
        perseverativeErrors:      persErrors,
        nonPerseverativeErrors:   errors - persErrors,
        uniqueErrors:             results.filter((r) => r.uniqueError).length,
        categoriesCompleted:      completed.length,
        categoriesExperienced:    Math.max(...results.map((r) => r.category ?? 1)),
        trialsToFirstCategory:    firstIdx >= 0 ? firstIdx + 1 : null,
        failureToMaintainSet:     results.filter((r) => !r.correct && r.runBefore >= 5).length,
        conceptualLevelResponses: conceptual,
        learningToLearn,
    };
}

const CARD_POSITIONS = {
    1: [[50, 70]],
    2: [[50, 40], [50, 100]],
    3: [[50, 28], [50, 70], [50, 112]],
    4: [[32, 45], [68, 45], [32, 95], [68, 95]],
};

function symbolSvg(shape, cx, cy, r, fill) {
    switch (shape) {
        case 'circle':
            return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}"/>`;
        case 'triangle': {
            const pts = [
                [cx, cy - r], [cx + r * 1.1, cy + r * 0.9], [cx - r * 1.1, cy + r * 0.9],
            ];
            return `<polygon points="${pts.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ')}" fill="${fill}"/>`;
        }
        case 'cross': {
            const a   = r * 0.34;
            const pts = [
                [cx - a, cy - r], [cx + a, cy - r], [cx + a, cy - a], [cx + r, cy - a],
                [cx + r, cy + a], [cx + a, cy + a], [cx + a, cy + r], [cx - a, cy + r],
                [cx - a, cy + a], [cx - r, cy + a], [cx - r, cy - a], [cx - a, cy - a],
            ];
            return `<polygon points="${pts.map((p) => p.join(',')).join(' ')}" fill="${fill}"/>`;
        }
        default: {
            const R   = r * 1.12;
            const pts = Array.from({ length: 10 }, (_, i) => {
                const rad   = i % 2 === 0 ? R : R * 0.42;
                const angle = -Math.PI / 2 + (i * Math.PI) / 5;
                return `${(cx + rad * Math.cos(angle)).toFixed(1)},${(cy + rad * Math.sin(angle)).toFixed(1)}`;
            });
            return `<polygon points="${pts.join(' ')}" fill="${fill}"/>`;
        }
    }
}

/** Inline SVG face of a card (no external image assets, so the CSP stays strict). */
export function bcstCardSvg({ color, shape, number }) {
    const r    = number === 4 ? 14 : 17;
    const fill = `var(--bcst-${color})`;
    const body = CARD_POSITIONS[number].map(([x, y]) => symbolSvg(shape, x, y, r, fill)).join('');
    return `<svg class="bcst-svg" viewBox="0 0 100 140" aria-hidden="true" focusable="false">${body}</svg>`;
}

const KBD_STYLE = 'font-family:monospace;font-size:0.82rem;font-weight:600;padding:5px 10px;background:#fff;border:1.5px solid #a8c4ee;border-radius:5px;box-shadow:0 1px 0 #a8c4ee;';
const KBD_LABEL = 'font-size:0.82rem;color:#8aa4c0;';

export class BergCardSortingTask extends BaseTask {
    constructor(config = {}) {
        const cfg = { ...DEFAULT_CONFIG, ...config };
        super('bcst', `Berg Card Sorting Test (BCST-${cfg.trials})`, cfg);
        this._rng           = new SeededRandom(cfg.seed);
        this._deck          = [];
        this._rules         = [];
        this._ruleIdx       = 0;
        this._rule          = 'color';
        this._lastRule      = null;
        this._run           = 0;
        this._category      = 1;
        this._completed     = 0;
        this._card          = null;
        this._phase         = 'idle';
        this._feedbackTimer = null;
    }

    unmount() {
        this._phase = 'idle';
        clearTimeout(this._feedbackTimer);
        this._feedbackTimer = null;
        super.unmount();
    }

    _renderInstructions() {
        const mouse = this.config.useMouse;
        this._buildInstructionShell({
            title:    'Berg Card Sorting',
            subtitle: mouse
                ? 'Match each new card to one of the four key cards. <strong>Click the pile</strong> you think it belongs to.'
                : 'Match each new card to one of the four key cards. Press <strong>1–4</strong> to choose the pile.',
            bullets: [
                'Each card differs in color, shape and number',
                'The matching rule is never told to you — work it out from the feedback after every card',
                'The rule can change without warning; when it does, find the new rule as quickly as you can',
                'Green means correct, red means wrong',
                `${this.config.trials} cards · approximately 4 minutes`,
            ],
            keysHtml: mouse ? `
        <div style="display:flex;align-items:center;gap:10px;">
          <kbd style="${KBD_STYLE}">Click</kbd>
          <span style="${KBD_LABEL}">a key card to sort the new card</span>
        </div>
      ` : `
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <kbd style="${KBD_STYLE}">1–4</kbd>
          <span style="${KBD_LABEL}">choose the pile, left to right</span>
        </div>
      `,
            references: [
                'Fox, C. J., et al. (2013). <em>PLoS ONE</em>, <em>8</em>(5), e63885. https://doi.org/10.1371/journal.pone.0063885',
                'Mueller, S. T., &amp; Piper, B. J. (2014). <em>Journal of Neuroscience Methods</em>, <em>222</em>, 250–259. https://doi.org/10.1016/j.jneumeth.2013.10.024',
            ],
        });
    }

    _renderDemo() {
        this._buildDemoShell('Berg Card Sorting — live preview');
        const stage = document.getElementById('demo-stage');

        stage.innerHTML = `
      <div class="demo-bcst">
        <div class="demo-bcst__piles">
          ${BCST_KEY_CARDS.map((k, i) => `
            <div class="demo-bcst__pile" id="demo-bcst-pile-${i}">${bcstCardSvg(k)}</div>
          `).join('')}
        </div>
        <div class="demo-bcst__deck">
          <div class="demo-bcst__card" id="demo-bcst-card"></div>
        </div>
      </div>
    `;

        const steps = [
            { card: { color: 'green', shape: 'circle',   number: 3 }, pile: 3, ok: false },
            { card: { color: 'green', shape: 'triangle', number: 1 }, pile: 1, ok: true  },
            { card: { color: 'blue',  shape: 'cross',    number: 2 }, pile: 3, ok: true  },
        ];
        let cur = 0;
        const PERIOD = 2400;

        const runFrame = () => {
            const step = steps[cur % steps.length];
            const card = document.getElementById('demo-bcst-card');
            const pile = document.getElementById(`demo-bcst-pile-${step.pile}`);
            if (!card || !pile) return;

            card.innerHTML  = bcstCardSvg(step.card);
            card.className  = 'demo-bcst__card demo-bcst__card--in';

            this._demoTimeout(() => {
                pile.classList.add('demo-bcst__pile--hover');

                this._demoTimeout(() => {
                    pile.classList.remove('demo-bcst__pile--hover');
                    pile.classList.add(step.ok ? 'demo-bcst__pile--correct' : 'demo-bcst__pile--wrong');
                    card.className = 'demo-bcst__card demo-bcst__card--out';

                    this._demoTimeout(() => {
                        pile.className = 'demo-bcst__pile';
                        cur++;
                    }, 700);
                }, 500);
            }, 700);
        };

        runFrame();
        this._demoInterval(runFrame, PERIOD);
    }

    setup() {
        this._rng       = new SeededRandom(this.config.seed);
        this._deck      = buildBcstDeck(this._rng, this.config.trials);
        this._rules     = buildBcstRuleSequence(this._rng);
        this._ruleIdx   = 0;
        this._rule      = this._rules[0];
        this._lastRule  = null;
        this._run       = 0;
        this._category  = 1;
        this._completed = 0;
        this._card      = null;
        this._phase     = 'idle';

        this._renderArena();
        if (this.config.useMouse) {
            this._container.querySelector('#bcst-keys')?.addEventListener('click', (e) => {
                const btn = e.target.closest('[data-pile]');
                if (!btn) return;
                btn.blur();
                this._respond(Number(btn.dataset.pile));
            });
        } else {
            this._attachKey((e) => {
                const m = /^(?:Digit|Numpad)([1-4])$/.exec(e.code);
                if (!m) return;
                e.preventDefault();
                this._respond(Number(m[1]) - 1);
            });
        }
        this._nextTrial();
    }

    _renderArena() {
        const keysMode = this.config.useMouse ? '' : ' bcst-arena--keys';
        this._container.innerHTML = `
      <div class="test-screen">
        <div class="test-progress">
          <div class="progress-bar">
            <div class="progress-bar__fill" style="width:0%;"></div>
          </div>
        </div>
        <div class="test-arena bcst-arena${keysMode}">
          <div class="bcst-keys" id="bcst-keys">
            ${BCST_KEY_CARDS.map((k, i) => `
              <button type="button" class="bcst-pile" data-pile="${i}" tabindex="-1" aria-label="Key card ${i + 1}">
                ${bcstCardSvg(k)}
                ${this.config.useMouse ? '' : `<span class="bcst-pile__idx">${i + 1}</span>`}
              </button>
            `).join('')}
          </div>
          <div class="bcst-deck">
            <div class="bcst-card bcst-card--hidden" id="bcst-card"></div>
          </div>
        </div>
      </div>
    `;
    }

    _nextTrial() {
        if (this._unmounted) return;
        if (this._trialIndex >= this.config.trials || this._completed >= this.config.maxCategories) {
            this._phase = 'idle';
            this._detachKey();
            this._done();
            return;
        }

        this._card = this._deck[this._trialIndex];

        const fill = this._container.querySelector('.progress-bar__fill');
        if (fill) fill.style.width = `${(this._trialIndex / this.config.trials) * 100}%`;

        this._container.querySelectorAll('.bcst-pile').forEach((el) => {
            el.classList.remove('bcst-pile--correct', 'bcst-pile--wrong');
        });

        const el = document.getElementById('bcst-card');
        if (el) {
            el.innerHTML = bcstCardSvg(this._card);
            el.classList.remove('bcst-card--hidden', 'bcst-card--deal');
            void el.offsetWidth;
            el.classList.add('bcst-card--deal');
        }

        this._phase = 'awaiting';
        this._startTrial({
            variant:    `bcst-${this.config.trials}`,
            rule:       this._rule,
            cardColor:  this._card.color,
            cardShape:  this._card.shape,
            cardNumber: this._card.number,
        });
    }

    _respond(pileIndex) {
        if (this._unmounted || this._phase !== 'awaiting') return;
        if (!Number.isInteger(pileIndex) || pileIndex < 0 || pileIndex >= BCST_KEY_CARDS.length) return;
        this._phase = 'feedback';

        const card      = this._card;
        const rule      = this._rule;
        const lastRule  = this._lastRule;
        const runBefore = this._run;
        const scored    = scoreBcstSort(card, pileIndex, rule, lastRule);

        this._run = scored.correct ? this._run + 1 : 0;
        const categoryComplete = scored.correct && this._run >= this.config.runLength;

        this._endTrial({
            variant:               `bcst-${this.config.trials}`,
            key:                   String(pileIndex + 1),
            correct:               scored.correct,
            rule,
            lastRule,
            category:              this._category,
            cardColor:             card.color,
            cardShape:             card.shape,
            cardNumber:            card.number,
            matchColor:            scored.matchColor,
            matchShape:            scored.matchShape,
            matchNumber:           scored.matchNumber,
            perseverativeResponse: scored.perseverativeResponse,
            perseverativeError:    scored.perseverativeError,
            uniqueError:           scored.uniqueError,
            runBefore,
            run:                   this._run,
            categoryComplete,
        });

        if (categoryComplete) {
            this._completed++;
            this._category++;
            this._lastRule = rule;
            this._ruleIdx++;
            this._rule     = this._rules[this._ruleIdx % this._rules.length];
            this._run      = 0;
        }

        const pile = this._container.querySelector(`.bcst-pile[data-pile="${pileIndex}"]`);
        pile?.classList.add(scored.correct ? 'bcst-pile--correct' : 'bcst-pile--wrong');
        document.getElementById('bcst-card')?.classList.add('bcst-card--hidden');

        this._feedbackTimer = setTimeout(() => this._nextTrial(), this.config.feedbackMs);
    }
}