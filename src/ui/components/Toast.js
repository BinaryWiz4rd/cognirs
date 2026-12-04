import { eventBus, EVENTS } from '../../core/EventBus.js';

const ALLOWED_TYPES = new Set(['info', 'success', 'warning', 'error']);

let disposeActive = null;

export function initToasts(mountEl) {
    if (disposeActive) disposeActive();

    mountEl.innerHTML = '<div class="toast-container" id="toast-container" aria-live="polite"></div>';
    const container = mountEl.querySelector('#toast-container');
    const timers    = new Set();

    const schedule = (fn, ms) => {
        const id = setTimeout(() => {
            timers.delete(id);
            fn();
        }, ms);
        timers.add(id);
    };

    const unsubscribe = eventBus.on(EVENTS.TOAST, ({ message, type = 'info', duration = 3500 }) => {
        if (!container.isConnected) return;

        const safeType = ALLOWED_TYPES.has(type) ? type : 'info';

        const toast = document.createElement('div');
        toast.className = `toast toast--${safeType} anim-slide-up`;
        toast.setAttribute('role', safeType === 'error' ? 'alert' : 'status');

        const msg = document.createElement('span');
        msg.className = 'toast__msg';
        msg.textContent = String(message ?? '');

        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'toast__close';
        close.setAttribute('aria-label', 'Dismiss notification');
        close.textContent = '\u00d7';

        toast.append(msg, close);
        container.appendChild(toast);

        let leaving = false;
        const dismiss = () => {
            if (leaving) return;
            leaving = true;
            toast.classList.add('is-leaving');
            schedule(() => toast.remove(), 200);
        };

        close.addEventListener('click', dismiss);
        schedule(dismiss, duration);
    });

    disposeActive = () => {
        unsubscribe();
        timers.forEach(clearTimeout);
        timers.clear();
        disposeActive = null;
    };

    return disposeActive;
}

export function toast(message, type = 'info', duration = 3500) {
    eventBus.emit(EVENTS.TOAST, { message, type, duration });
}