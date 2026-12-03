/**
- Renders per-test result cards with all relevant outcome metrics.
- Delegates per-task labels and metric calculations to TASK_REGISTRY.
 */

import { eventBus, EVENTS } from '../../core/EventBus.js';
import { stateManager }     from '../../core/StateManager.js';
import { SessionExporter }  from '../../session/SessionExporter.js';
import { TASK_REGISTRY }    from '../../tasks/taskRegistry.js';

const SEX_LABELS   = { F: 'Female', M: 'Male' };
const GROUP_LABELS = { adhd: 'ADHD', control: 'Neurotypical control' };

const HTML_ESCAPE_MAP = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
};

function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch]);
}

export function renderResultsPage(mountEl) {
    const { session } = stateManager.getState();

    if (!session?.tests?.length) {
        mountEl.innerHTML = `
      <div class="anim-fade-in">
        <h2>Results</h2>
        <div class="card" style="margin-top:var(--space-lg);text-align:center;padding:var(--space-2xl);">
          <p style="color:var(--color-text-muted);margin-bottom:var(--space-md);">
            No session data available. Complete a session first.
          </p>
          <button class="btn btn--primary" id="results-empty-start">Start new session</button>
        </div>
      </div>
    `;
        mountEl.querySelector('#results-empty-start')
            ?.addEventListener('click', () => eventBus.emit(EVENTS.NAVIGATE, 'setup'));
        return;
    }

    const { participant, fnirs, tests } = session;
    const sampleCount = fnirs?.samples?.length ?? 0;
    const eventCount  = (fnirs?.markers?.length ?? 0) + (session.events?.length ?? 0);

    const scoredResults = tests
        .flatMap(t => t.results ?? [])
        .filter(r => r.correct !== undefined && !r.falseStart);
    const overallAcc = scoredResults.length
        ? Math.round(scoredResults.filter(r => r.correct).length / scoredResults.length * 100)
        : '—';

    mountEl.innerHTML = `
    <div class="anim-fade-in">

      <div class="results-header">
        <div>
          <h2>Session Results</h2>
          <div class="results-participant-info">
            <span class="badge badge--neutral">ID: ${escapeHtml(participant.id)}</span>
            ${participant.age !== undefined && participant.age !== null && participant.age !== '' ? `<span class="badge badge--neutral">Age: ${escapeHtml(participant.age)}</span>` : ''}
            ${participant.sex ? `<span class="badge badge--neutral">${escapeHtml(SEX_LABELS[participant.sex] ?? participant.sex)}</span>` : ''}
            ${participant.group ? `<span class="badge ${participant.group === 'adhd' ? 'badge--warning' : 'badge--info'}">${escapeHtml(GROUP_LABELS[participant.group] ?? participant.group)}</span>` : ''}
            ${fnirs?.source?.simulated ? '<span class="badge badge--danger">Simulated fNIRS</span>' : ''}
          </div>
          ${!session.participantRedacted ? `
            <p style="font-size:0.8rem; color:var(--color-text-muted); margin-top:var(--space-xs);">
              Demographics and raw fNIRS samples stay available in this tab until you reload or close it - export all files you need before refreshing.
            </p>
          ` : ''}
        </div>
        <div class="results-export export-menu" id="export-menu">
          <button class="btn btn--sm btn--primary export-menu__trigger" id="exp-trigger"
                  type="button" aria-haspopup="menu" aria-expanded="false" aria-controls="export-menu-list">
            Export
            <svg class="export-menu__chevron" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
              <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </button>
          <div class="export-menu__list" id="export-menu-list" role="menu" aria-label="Export options">
            <button class="export-menu__item" id="exp-json" type="button" role="menuitem">Export JSON</button>
            <button class="export-menu__item" id="exp-csv" type="button" role="menuitem">Export Behavioral CSV</button>
            <button class="export-menu__item" id="exp-fnirs" type="button" role="menuitem" ${sampleCount === 0 ? 'disabled' : ''}>Export fNIRS CSV</button>
            <button class="export-menu__item" id="exp-events" type="button" role="menuitem" ${eventCount === 0 ? 'disabled' : ''}>Export Events CSV</button>
          </div>
        </div>
      </div>

      <div class="grid-3" style="margin:var(--space-xl) 0 var(--space-lg);">
        <div class="card stat-block">
          <span class="stat-block__value">${tests.length}</span>
          <span class="stat-block__label">Tests completed</span>
        </div>
        <div class="card stat-block">
          <span class="stat-block__value">${overallAcc}${typeof overallAcc === 'number' ? '%' : ''}</span>
          <span class="stat-block__label">Pooled accuracy (${scoredResults.length} scored trials)</span>
        </div>
        <div class="card stat-block">
          <span class="stat-block__value">${sampleCount.toLocaleString()}</span>
          <span class="stat-block__label">fNIRS samples</span>
        </div>
      </div>

      ${tests.map(({ testId, name, results = [] }, i) => {
        const entry       = TASK_REGISTRY[testId];
        const label       = name || entry?.label || testId;
        const metrics     = entry ? entry.buildMetrics(results) : [];
        const totalTrials = results.length;
        const scoredCount = results.filter(r => r.correct !== undefined && !r.falseStart).length;
        const trialBadge  = scoredCount < totalTrials
            ? `${scoredCount} scored / ${totalTrials} trials`
            : `${scoredCount} trials`;

        return `
          <div class="card results-test-card anim-slide-up anim-d${Math.min(i + 1, 5)}" style="margin-bottom:var(--space-md);">
            <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:var(--space-lg);">
              <div>
                <span class="results-test-label">${escapeHtml(label)}</span>
                <span class="badge badge--neutral" style="margin-left:var(--space-sm);">${trialBadge}</span>
              </div>
            </div>
            <div class="results-metrics-grid">
              ${metrics.map(m => `
                <div class="results-metric">
                  <span class="results-metric__value">${escapeHtml(m.value)}</span>
                  <span class="results-metric__label">${escapeHtml(m.label)}</span>
                  ${m.note ? `<span class="results-metric__note">${escapeHtml(m.note)}</span>` : ''}
                </div>
              `).join('')}
            </div>
          </div>
        `;
    }).join('')}

      <div class="card" style="margin-top:var(--space-md);">
        <h3 style="margin-bottom:var(--space-lg);">fNIRS Recording</h3>
        <div class="results-metrics-grid">
          <div class="stat-block">
            <span class="stat-block__value">${sampleCount.toLocaleString()}</span>
            <span class="stat-block__label">Samples</span>
          </div>
          <div class="stat-block">
            <span class="stat-block__value">${fnirs?.markers?.length ?? 0}</span>
            <span class="stat-block__label">Event markers</span>
          </div>
          <div class="stat-block">
            <span class="stat-block__value">${typeof fnirs?.duration === 'number' ? (fnirs.duration / 1000).toFixed(1) + ' s' : '—'}</span>
            <span class="stat-block__label">Duration</span>
          </div>
          <div class="stat-block">
            <span class="stat-block__value">${fnirs?.quality?.gapCount ?? '—'}</span>
            <span class="stat-block__label">Signal gaps</span>
          </div>
        </div>
      </div>

    </div>
  `;

    const hasVolatileData = !session.participantRedacted;

    const onBeforeUnload = (e) => {
        if (!hasVolatileData) return;
        e.preventDefault();
        e.returnValue = 'Demographics and raw fNIRS samples will be lost if you reload. Export your files first.';
    };

    let onDocumentClick = null;

    const cleanup = () => {
        window.removeEventListener('beforeunload', onBeforeUnload);
        if (onDocumentClick) document.removeEventListener('click', onDocumentClick);
        unsubNav();
    };

    const unsubNav = eventBus.on(EVENTS.NAVIGATE, (page) => {
        if (page !== 'results') cleanup();
    });

    if (hasVolatileData) {
        window.addEventListener('beforeunload', onBeforeUnload);
    }

    const exportMenu    = mountEl.querySelector('#export-menu');
    const exportTrigger = mountEl.querySelector('#exp-trigger');
    const setMenuOpen = (open) => {
        exportMenu?.classList.toggle('is-open', open);
        exportTrigger?.setAttribute('aria-expanded', String(open));
    };
    exportTrigger?.addEventListener('click', () => {
        setMenuOpen(!exportMenu.classList.contains('is-open'));
    });
    exportMenu?.addEventListener('click', (e) => {
        if (e.target.closest('.export-menu__item')) {
            setMenuOpen(false);
            document.activeElement?.blur?.();
        }
    });
    exportMenu?.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            setMenuOpen(false);
            exportTrigger?.focus();
        }
    });
    onDocumentClick = (e) => {
        if (exportMenu && !exportMenu.contains(e.target)) setMenuOpen(false);
    };
    document.addEventListener('click', onDocumentClick);

    mountEl.querySelector('#exp-json')?.addEventListener('click', () => SessionExporter.toJSON(session));
    mountEl.querySelector('#exp-csv')?.addEventListener('click', () => SessionExporter.toCSV(session));
    if (sampleCount > 0) {
        mountEl.querySelector('#exp-fnirs')?.addEventListener('click', () => SessionExporter.toFNIRSCSV(session));
    }
    if (eventCount > 0) {
        mountEl.querySelector('#exp-events')?.addEventListener('click', () => SessionExporter.toEventsCSV(session));
    }

    return cleanup;
}