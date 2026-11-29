import { eventBus, EVENTS } from '../../core/EventBus.js';
import { stateManager }     from '../../core/StateManager.js';

function navigateSafely(targetPage) {
    const { currentPage, fnirsStatus } = stateManager.getState();
    if (currentPage === targetPage) return;

    const isSessionActive = currentPage === 'test' || fnirsStatus === 'recording';
    if (isSessionActive) {
        const confirmed = window.confirm(
            'A session or fNIRS recording is currently in progress. Leaving this page will abort the active run. Continue?'
        );
        if (!confirmed) return;
    }

    eventBus.emit(EVENTS.NAVIGATE, targetPage);
}

export function renderHeader(mountEl) {
    mountEl.innerHTML = `
    <header class="app-header">
      <div class="app-header__brand" role="button" tabindex="0" id="header-logo">
        <span class="brand-logo">COGNIRS.</span>
        <span class="brand-divider"></span>
        <span class="brand-subtitle">cognition + fNIRS</span>
      </div>
      <nav class="app-header__nav" aria-label="Main navigation">
        <button class="btn btn--ghost nav-btn" data-page="home">Overview</button>
        <button class="btn btn--ghost nav-btn" data-page="setup">New session</button>
        <button class="btn btn--ghost nav-btn" data-page="results">Results</button>
      </nav>
    </header>
  `;

    mountEl.querySelectorAll('.nav-btn').forEach(btn => {
        btn.addEventListener('click', () => navigateSafely(btn.dataset.page));
    });

    const logo = document.getElementById('header-logo');
    const goHome = () => navigateSafely('home');
    logo.addEventListener('click', goHome);
    logo.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            goHome();
        }
    });
}