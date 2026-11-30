/**
 * Session setup page: participant metadata, fNIRS acquisition source
 * (Cortivision LSL WebSocket bridge, 50 Hz simulator, or WebSerial COM),
 * and cognitive task battery selection.
 */

import { eventBus, EVENTS }          from '../../core/EventBus.js';
import { sessionManager }            from '../../session/SessionManager.js';
import { SETUP_BATTERY, createTask } from '../../tasks/taskRegistry.js';
import { fnirsDevice }               from '../../fnirs/FNIRSDevice.js';
import { stateManager }              from '../../core/StateManager.js';
import { toast }                     from '../components/Toast.js';

const GROUPS    = ['Attention & Inhibition', 'Working Memory', 'Executive Function'];
const DRAFT_KEY = 'cognirs_setup_draft';

function loadDraft() {
    try {
        return JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null') || {};
    } catch {
        return {};
    }
}

function saveDraft() {
    try {
        const draft = {
            id:       document.getElementById('p-id')?.value ?? '',
            age:      document.getElementById('p-age')?.value ?? '',
            group:    document.getElementById('p-group')?.value ?? 'control',
            sex:      document.getElementById('p-sex')?.value ?? '',
            notes:    document.getElementById('p-notes')?.value ?? '',
            selected: [...document.querySelectorAll('.test-checkbox:checked')].map(c => c.value),
        };
        sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch {
        // ignore storage quota errors
    }
}

function clearDraft() {
    try {
        sessionStorage.removeItem(DRAFT_KEY);
    } catch {
        // ignore storage errors
    }
}

export function renderSetupPage(mountEl) {
    const initialState = stateManager.getState();
    const initialMode  = initialState.fnirsMode ?? 'cortivision';
    const initialUrl   = initialState.fnirsUrl ?? 'ws://127.0.0.1:5732';

    const groupedHtml = GROUPS.map(group => {
        const tests = SETUP_BATTERY.filter(t => t.group === group);
        return `
      <div style="margin-bottom: var(--space-md);">
        <div class="setup-group-title">${group}</div>
        <div class="setup-test-list">
          ${tests.map(t => `
            <label class="setup-test-item">
              <input type="checkbox" class="test-checkbox" value="${t.id}" />
              <div>
                <span class="setup-test-item__label">${t.label}</span>
                <span class="setup-test-item__sub">${t.sub}</span>
              </div>
            </label>
          `).join('')}
        </div>
      </div>
    `;
    }).join('');

    mountEl.innerHTML = `
    <div class="anim-fade-in">
      <div style="margin-bottom: var(--space-lg);">
        <h2>New session</h2>
        <p style="font-size: 0.9rem; color: var(--color-text-muted); margin-top: 2px;">
          Configure participant details, fNIRS acquisition stream, and cognitive test battery
        </p>
      </div>

      <div class="setup-grid">

        <div class="setup-left">
          <div class="card">
            <h3 style="margin-bottom: var(--space-md);">Participant</h3>
            <div class="setup-form">
              <div class="setup-form-row">
                <div class="form-group">
                  <label class="form-label" for="p-id">Participant ID</label>
                  <input class="input setup-mono" id="p-id" type="text" placeholder="e.g. P001" autocomplete="off" />
                </div>

                <div class="form-group">
                  <label class="form-label" for="p-age">Age (6–99)</label>
                  <input class="input setup-mono" id="p-age" type="number" min="6" max="99" placeholder="Years" />
                </div>
              </div>

              <div class="setup-form-row">
                <div class="form-group">
                  <label class="form-label" for="p-group">Group</label>
                  <select class="select" id="p-group">
                    <option value="control">Neurotypical control</option>
                    <option value="adhd">ADHD</option>
                  </select>
                </div>

                <div class="form-group">
                  <label class="form-label" for="p-sex">Sex assigned at birth</label>
                  <select class="select" id="p-sex">
                    <option value="">Unspecified</option>
                    <option value="F">Female</option>
                    <option value="M">Male</option>
                  </select>
                </div>
              </div>

              <div class="form-group">
                <label class="form-label" for="p-notes">Notes (optional)</label>
                <input class="input" id="p-notes" type="text"
                  placeholder="Medication, comorbidities, observations…" />
              </div>
            </div>
          </div>

          <div class="card">
            <h3 style="margin-bottom: 4px;">fNIRS device</h3>
            <p style="font-size: 0.83rem; color: var(--color-text-muted); margin-bottom: var(--space-md);">
              Connect via Cortivision LSL bridge, WebSerial COM, or the 50 Hz simulator.
            </p>

            <div class="setup-form">
              <div class="form-group">
                <label class="form-label" for="fnirs-mode">Acquisition source</label>
                <select class="select" id="fnirs-mode">
                  <option value="cortivision" ${initialMode === 'cortivision' ? 'selected' : ''}>
                    Cortivision / LSL Bridge (WebSocket)
                  </option>
                  <option value="simulator" ${initialMode === 'simulator' ? 'selected' : ''}>
                    50 Hz Simulator (Offline)
                  </option>
                  <option value="serial" ${initialMode === 'serial' ? 'selected' : ''}>
                    WebSerial COM Port
                  </option>
                </select>
              </div>

              <div class="form-group" id="fnirs-url-group" style="${initialMode === 'cortivision' ? '' : 'display:none;'}">
                <label class="form-label" for="fnirs-url">LSL WebSocket bridge URL</label>
                <input class="input setup-mono" id="fnirs-url" type="text" value="${initialUrl}"
                  placeholder="ws://127.0.0.1:5732" autocomplete="off" />
              </div>
            </div>

            <div class="setup-fnirs-status">
              <div id="fnirs-badge"></div>
              <button type="button" class="btn btn--sm" id="setup-connect">Connect</button>
            </div>
          </div>
        </div>

        <div class="card">
          <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: var(--space-md);">
            <h3>Cognitive battery</h3>
            <div style="display: flex; gap: var(--space-xs);">
              <button type="button" class="btn btn--sm btn--ghost" id="select-all">Select all</button>
              <button type="button" class="btn btn--sm btn--ghost" id="select-none">Clear</button>
            </div>
          </div>

          <div id="test-list">
            ${groupedHtml}
          </div>

          <div class="setup-battery-footer">
            <span class="setup-battery-count" id="battery-count">0 of ${SETUP_BATTERY.length} selected</span>
            <button type="button" class="btn btn--primary btn--lg" id="setup-begin">Begin session</button>
          </div>
        </div>

      </div>
    </div>
  `;

    const draft = loadDraft();
    if (draft.id)    document.getElementById('p-id').value    = draft.id;
    if (draft.age)   document.getElementById('p-age').value   = draft.age;
    if (draft.group) document.getElementById('p-group').value = draft.group;
    if (draft.sex)   document.getElementById('p-sex').value   = draft.sex;
    if (draft.notes) document.getElementById('p-notes').value = draft.notes;
    if (Array.isArray(draft.selected)) {
        const selectedSet = new Set(draft.selected);
        document.querySelectorAll('.test-checkbox').forEach(cb => {
            cb.checked = selectedSet.has(cb.value);
        });
    }

    const modeSelect = document.getElementById('fnirs-mode');
    const urlGroup   = document.getElementById('fnirs-url-group');
    const urlInput   = document.getElementById('fnirs-url');
    const connectBtn = document.getElementById('setup-connect');
    const countEl    = document.getElementById('battery-count');

    let unsubState = null;
    let unsubNav   = null;

    const cleanup = () => {
        if (typeof unsubState === 'function') unsubState();
        if (typeof stateManager.unsubscribe === 'function') {
            stateManager.unsubscribe(updateFnirsUI);
        }
        if (typeof unsubNav === 'function') unsubNav();
        mountEl.removeEventListener('input', saveDraft);
        mountEl.removeEventListener('change', saveDraft);
        unsubState = null;
        unsubNav   = null;
    };

    const updateSelectedCount = () => {
        const count = document.querySelectorAll('.test-checkbox:checked').length;
        if (countEl) {
            countEl.textContent = `${count} of ${SETUP_BATTERY.length} selected`;
        }
    };

    const getConnectedLabel = (mode) => {
        if (fnirsDevice.isSimulated || mode === 'simulator') return 'Simulation mode (50 Hz)';
        if (mode === 'serial') return 'WebSerial COM connected';
        return 'Cortivision LSL connected';
    };

    const updateFnirsUI = () => {
        const badgeEl = document.getElementById('fnirs-badge');
        if (!badgeEl) {
            cleanup();
            return;
        }

        const { fnirsStatus, fnirsMode } = stateManager.getState();
        const isActive = fnirsStatus === 'connected' || fnirsStatus === 'recording';

        const map = {
            disconnected: ['badge--neutral', 'status-dot--offline', 'Not connected'],
            connecting:   ['badge--warning', 'status-dot--idle',    'Connecting…'],
            connected:    ['badge--success', 'status-dot--active',  getConnectedLabel(fnirsMode)],
            recording:    ['badge--success', 'status-dot--active',  'Recording active'],
            error:        ['badge--danger',  'status-dot--error',   'Connection error'],
        };

        const [cls, dotCls, label] = map[fnirsStatus] ?? map.disconnected;
        badgeEl.innerHTML = `<span class="badge ${cls}"><span class="status-dot ${dotCls}"></span>${label}</span>`;

        if (modeSelect) {
            modeSelect.value    = fnirsMode ?? 'cortivision';
            modeSelect.disabled = isActive || fnirsStatus === 'connecting';
        }
        if (urlGroup) {
            urlGroup.style.display = (fnirsMode ?? 'cortivision') === 'cortivision' ? '' : 'none';
        }
        if (urlInput) {
            urlInput.disabled = isActive || fnirsStatus === 'connecting';
        }
        if (connectBtn) {
            connectBtn.disabled    = fnirsStatus === 'connecting';
            connectBtn.textContent = isActive ? 'Disconnect' : 'Connect';
        }
    };

    updateFnirsUI();
    updateSelectedCount();

    unsubState = stateManager.subscribe(updateFnirsUI);
    unsubNav   = eventBus.on(EVENTS.NAVIGATE, (page) => {
        if (page !== 'setup') cleanup();
    });

    mountEl.addEventListener('input', saveDraft);
    mountEl.addEventListener('change', saveDraft);

    document.getElementById('test-list').addEventListener('change', updateSelectedCount);

    modeSelect.addEventListener('change', () => {
        const selectedMode = modeSelect.value;
        urlGroup.style.display = selectedMode === 'cortivision' ? '' : 'none';
        if (!fnirsDevice.isConnected) {
            fnirsDevice.setMode(selectedMode);
        }
    });

    urlInput.addEventListener('change', () => {
        const trimmed = urlInput.value.trim();
        if (trimmed && typeof stateManager.setState === 'function') {
            stateManager.setState({ fnirsUrl: trimmed });
        }
    });

    connectBtn.addEventListener('click', async () => {
        const { fnirsStatus } = stateManager.getState();
        const isActive = fnirsStatus === 'connected' || fnirsStatus === 'recording';

        if (isActive) {
            await fnirsDevice.disconnect();
            toast('fNIRS stream disconnected', 'info');
            return;
        }

        const selectedMode = modeSelect.value;
        const url          = urlInput.value.trim() || 'ws://127.0.0.1:5732';

        if (typeof stateManager.setState === 'function') {
            stateManager.setState({ fnirsUrl: url });
        }

        try {
            fnirsDevice.setMode(selectedMode);
            await fnirsDevice.connect({ url });
            const successMsg = fnirsDevice.isSimulated
                ? '50 Hz simulation stream active'
                : selectedMode === 'serial'
                    ? 'Connected to WebSerial fNIRS port'
                    : `Connected to Cortivision LSL bridge (${url})`;
            toast(successMsg, fnirsDevice.isSimulated ? 'warning' : 'success');
        } catch (err) {
            if (err?.name === 'ConnectionCancelledError') return;
            const errMsg = selectedMode === 'cortivision'
                ? `Could not connect to LSL bridge at ${url}`
                : err?.message || 'Could not start fNIRS stream';
            toast(errMsg, 'error');
        }
    });

    document.getElementById('select-all').addEventListener('click', () => {
        document.querySelectorAll('.test-checkbox').forEach(c => (c.checked = true));
        updateSelectedCount();
        saveDraft();
    });

    document.getElementById('select-none').addEventListener('click', () => {
        document.querySelectorAll('.test-checkbox').forEach(c => (c.checked = false));
        updateSelectedCount();
        saveDraft();
    });

    document.getElementById('setup-begin').addEventListener('click', () => {
        const id     = document.getElementById('p-id').value.trim();
        const ageRaw = document.getElementById('p-age').value.trim();
        const age    = Number(ageRaw);
        const group  = document.getElementById('p-group').value;
        const sex    = document.getElementById('p-sex').value;
        const notes  = document.getElementById('p-notes').value.trim();

        if (!id) {
            toast('Please enter a Participant ID', 'error');
            document.getElementById('p-id').focus();
            return;
        }
        if (!/^\d+$/.test(ageRaw) || !Number.isInteger(age) || age < 6 || age > 99) {
            toast('Please enter a valid age between 6 and 99', 'error');
            document.getElementById('p-age').focus();
            return;
        }

        const selected = [...document.querySelectorAll('.test-checkbox:checked')].map(c => c.value);
        if (!selected.length) {
            toast('Select at least one test', 'error');
            return;
        }

        const tests = SETUP_BATTERY
            .filter(t => selected.includes(t.id))
            .map(t => createTask(t.taskId, t.config));

        clearDraft();
        cleanup();
        eventBus.emit(EVENTS.NAVIGATE, 'test');

        const runnerContainer = mountEl.querySelector('.test-runner') ?? document.querySelector('.test-runner');
        if (!runnerContainer) {
            toast('Unable to initialize test runner container', 'error');
            return;
        }

        sessionManager.begin({
            participant: { id, age, group, sex, notes },
            tests,
            container: runnerContainer,
        });
    });

    return cleanup;
}