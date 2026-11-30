import { eventBus, EVENTS } from '../../core/EventBus.js';

const ALLOWED_TYPES = new Set(['info', 'success', 'warning', 'error']);

let disposeActive = null;

export function initToasts(mountEl) {
    if (disposeActive) disposeActive();

    mountEl.innerHTML = '<div class="toast-container" id="toast-container" aria-live="assertive"></div>';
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
        toast.setAttribute('role', 'alert');

        const dot = document.createElement('span');
        dot.className = 'toast__dot';

        const msg = document.createElement('span');
        msg.className = 'toast__msg';
        msg.textContent = String(message ?? '');

        toast.append(dot, msg);
        container.appendChild(toast);

        schedule(() => {
            toast.style.opacity = '0';
            toast.style.transform = 'translateY(-8px)';
            schedule(() => toast.remove(), 300);
        }, duration);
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