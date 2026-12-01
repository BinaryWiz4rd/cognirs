import './styles/global.css';
import './styles/components.css';
import './styles/animations.css';
import './fonts.js';
import { renderHeader }    from './ui/components/Header.js';
import { renderStatusBar } from './ui/components/StatusBar.js';
import { initToasts }      from './ui/components/Toast.js';
import { initRouter }      from './router.js';
import { createLogger }    from './core/Logger.js';

const log = createLogger('App');

const teardowns = [];

function init() {
    log.info('COGNIRS initializing…');

    const headerMount    = document.getElementById('header-mount');
    const statusBarMount = document.getElementById('status-bar-mount');
    const toastMount     = document.getElementById('toast-mount');
    const pageMount      = document.getElementById('page-mount');

    if (headerMount)    renderHeader(headerMount);
    if (statusBarMount) renderStatusBar(statusBarMount);
    if (toastMount)     teardowns.push(initToasts(toastMount));
    if (pageMount)      teardowns.push(initRouter(pageMount));

    log.info('COGNIRS ready');
}

document.addEventListener('DOMContentLoaded', init);

if (import.meta.hot) {
    import.meta.hot.dispose(() => {
        document.removeEventListener('DOMContentLoaded', init);
        teardowns.splice(0).forEach((fn) => { if (typeof fn === 'function') fn(); });
    });
}