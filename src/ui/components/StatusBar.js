export function renderStatusBar(mountEl) {
    if (mountEl) {
        mountEl.innerHTML = '';
    }
    return () => {};
}