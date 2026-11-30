import { eventBus, EVENTS } from './core/EventBus.js';
import { stateManager }     from './core/StateManager.js';
import { sessionManager }   from './session/SessionManager.js';
import { renderHomePage }   from './ui/pages/HomePage.js';
import { renderSetupPage }  from './ui/pages/SetupPage.js';
import { renderResultsPage }from './ui/pages/ResultsPage.js';

const ROUTES = {
    home:    renderHomePage,
    setup:   renderSetupPage,
    results: renderResultsPage,
    test:    (el) => { el.innerHTML = '<div class="test-runner anim-fade-in"></div>'; },
};

let activeTeardown = null;

export function initRouter(mountEl) {
    if (activeTeardown) activeTeardown();

    let pageCleanup = null;

    const runPageCleanup = () => {
        if (typeof pageCleanup === 'function') {
            try { pageCleanup(); } catch (err) { console.error('[Router] page cleanup failed', err); }
        }
        pageCleanup = null;
    };

    const navigate = (page) => {
        if (page !== 'test' && sessionManager.isActive()) {
            sessionManager.abort();
        }

        runPageCleanup();

        stateManager.setState({ currentPage: page });
        const renderer = ROUTES[page] ?? ROUTES.home;
        mountEl.innerHTML = '';
        const cleanup = renderer(mountEl);
        pageCleanup = typeof cleanup === 'function' ? cleanup : null;
    };

    const offNavigate = eventBus.on(EVENTS.NAVIGATE, (page) => navigate(page));
    const offEnded    = eventBus.on(EVENTS.SESSION_ENDED, () => navigate('results'));

    navigate('home');

    activeTeardown = () => {
        offNavigate();
        offEnded();
        runPageCleanup();
        activeTeardown = null;
    };

    return activeTeardown;
}