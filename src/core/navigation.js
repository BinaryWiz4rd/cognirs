import { eventBus, EVENTS } from './EventBus.js';
import { stateManager }     from './StateManager.js';

const LEAVE_RUN_MESSAGE =
    'A session or fNIRS recording is currently in progress. Leaving this page will abort the active run. Continue?';

export function requestNavigation(targetPage) {
    const { currentPage, fnirsStatus } = stateManager.getState();
    if (currentPage === targetPage) return false;

    const runInProgress = currentPage === 'test' || fnirsStatus === 'recording';
    if (runInProgress && targetPage !== 'test') {
        if (!window.confirm(LEAVE_RUN_MESSAGE)) return false;
    }

    eventBus.emit(EVENTS.NAVIGATE, targetPage);
    return true;
}