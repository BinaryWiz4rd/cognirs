/**
 * Overview page describing the cognitive assessment battery, fNIRS integration,
 * and protocol workflow, with direct session launch.
 */

import { eventBus, EVENTS } from '../../core/EventBus.js';

const DOMAINS = [
    {
        name: 'Attention & Inhibitory Control',
        desc: 'Evaluates selective attention and interference control (Stroop), response inhibition (Go / No-Go), and sustained attention with cue-based responding (CPT-AX, 80 trials).',
        tasks: 'Stroop Color–Word, Go / No-Go, Continuous Performance (CPT-AX, 80 trials)',
    },
    {
        name: 'Working Memory',
        desc: 'Probes continuous updating and adaptive short-term serial recall across increasing cognitive load.',
        tasks: 'N-Back (1, 2, 3-Back), Digit Span (Forward & Backward)',
    },
    {
        name: 'Executive Function',
        desc: 'Measures visual scanning speed, cognitive set-shifting, rule learning with perseveration, and task-switching with rule interference.',
        tasks: 'Trail Making (Part A & B), Berg Card Sorting (BCST-64), Cued Task Switching',
    },
];

const PROTOCOL = [
    { num: '01', label: 'Setup',   desc: 'Enter participant metadata, group assignment, and select cognitive tasks' },
    { num: '02', label: 'Connect', desc: 'Link Cortivision LSL bridge, WebSerial COM port, or 50 Hz simulator' },
    { num: '03', label: 'Execute', desc: 'Run synchronized tasks with event-locked HbO / HbR acquisition' },
    { num: '04', label: 'Export',  desc: 'Download behavioral trial CSV, marker-aligned fNIRS CSV, or JSON' },
];

export function renderHomePage(mountEl) {
    mountEl.innerHTML = `
    <div class="anim-fade-in">
      <div class="home-hero">
        <h1 class="home-title">COGNIRS.</h1>
        <p class="home-lead">Cognitive assessment battery &amp; prefrontal fNIRS acquisition</p>
        <p class="home-desc">
          A research platform pairing standardized attention, working memory, and executive function paradigms
          with real-time prefrontal HbO / HbR recording via Cortivision LSL bridge, WebSerial, or the 50 Hz simulator.
        </p>
        <div class="home-cta">
          <button class="btn btn--primary btn--lg" id="home-start">Start new session</button>
        </div>
      </div>

      <h4>Cognitive domains</h4>
      <div class="home-domains">
        ${DOMAINS.map((d, i) => `
          <div class="card home-domain-card anim-slide-up anim-d${i + 1}">
            <h3>${d.name}</h3>
            <p>${d.desc}</p>
            <div class="home-domain-tasks">${d.tasks}</div>
          </div>
        `).join('')}
      </div>

      <h4>Protocol workflow</h4>
      <div class="protocol-steps">
        ${PROTOCOL.map((s, i) => `
          <div class="card card--flat protocol-step anim-slide-up anim-d${i + 1}">
            <span class="protocol-step__num">${s.num}</span>
            <span class="protocol-step__label">${s.label}</span>
            <span class="protocol-step__desc">${s.desc}</span>
          </div>
        `).join('')}
      </div>
    </div>
  `;

    document.getElementById('home-start')
        .addEventListener('click', () => eventBus.emit(EVENTS.NAVIGATE, 'setup'));
}