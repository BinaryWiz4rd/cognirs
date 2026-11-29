import './styles/global.css';
import './styles/components.css';
import './styles/animations.css';
import { renderHeader }    from './ui/components/Header.js';
import { renderStatusBar } from './ui/components/StatusBar.js';
import { initToasts }      from './ui/components/Toast.js';
import { initRouter }      from './router.js';
import { createLogger }    from './core/Logger.js';

const log = createLogger('App');

function init() {
    log.info('COGNIRS initializing…');

    const headerMount    = document.getElementById('header-mount');
    const statusBarMount = document.getElementById('status-bar-mount');
    const toastMount     = document.getElementById('toast-mount');
    const pageMount      = document.getElementById('page-mount');

    if (headerMount)    renderHeader(headerMount);
    if (statusBarMount) renderStatusBar(statusBarMount);
    if (toastMount)     initToasts(toastMount);
    if (pageMount)      initRouter(pageMount);

    log.info('COGNIRS ready');
}

document.addEventListener('DOMContentLoaded', init);