import { sessionManager } from '../../session/SessionManager.js';

export function renderTestPage(mountEl) {
    mountEl.innerHTML = `<div class="test-runner"></div>`;

    return () => {
        if (typeof sessionManager.abort === 'function') {
            sessionManager.abort();
        }
    };
}