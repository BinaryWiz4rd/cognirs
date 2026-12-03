// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { SessionExporter } from '../../src/session/SessionExporter.js';

function readBlob(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsText(blob);
    });
}

describe('SessionExporter', () => {
    let captured;

    beforeEach(() => {
        captured = [];
        URL.createObjectURL = vi.fn((blob) => { captured.push(blob); return 'blob:x'; });
        URL.revokeObjectURL = vi.fn();
        vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () {
            captured.push({ filename: this.download });
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    function session(overrides = {}) {
        return {
            id: 'abcdef12-0000',
            participant: { id: '=HYPERLINK("http://x")', group: 'adhd', sex: 'F', age: 20 },
            tests: [{
                testId: 'go-no-go', name: 'Go / No-Go Task',
                results: [
                    { trialIndex: 0, correct: true, reactionTime: 312.456, isGo: true },
                    { trialIndex: 1, correct: false, reactionTime: null, isGo: true, omission: true },
                ],
            }],
            fnirs: {
                source: { simulated: false, mode: 'cortivision' },
                samples: [{ relativeTime: 1.5, deviceTimestamp: 10, channel: 0, hbo: 0.5, hbr: 0.3 }],
                markers: [{ type: 'MANUAL', relativeTime: 5, payload: { label: 'SIGNAL_LOST' } }],
            },
            events: [{ type: 'TAB_HIDDEN', atMs: 7, wallTime: 'now' }],
            ...overrides,
        };
    }

    it('neutralises spreadsheet formula injection in participant fields', async () => {
        SessionExporter.toCSV(session());
        const text = await readBlob(captured[0]);
        expect(text).toContain(`"'=HYPERLINK(""http://x"")"`);
        expect(text).not.toMatch(/,=HYPERLINK/);
    });

    it('writes an empty reaction time for non-responses instead of -1', async () => {
        SessionExporter.toCSV(session());
        const text = await readBlob(captured[0]);
        const header = text.replace('\uFEFF', '').split('\n')[0].split(',');
        const rows = text.split('\n').slice(1).filter(Boolean);
        const rtIdx = header.indexOf('reactionTime_ms');
        expect(rows[1].split(',')[rtIdx]).toBe('');
        expect(text).not.toContain(',-1,');
    });

    it('keeps markers out of the fNIRS CSV and exports them in a separate events CSV', async () => {
        SessionExporter.toFNIRSCSV(session());
        const fnirs = await readBlob(captured[0]);
        expect(fnirs).not.toContain('# MARKER');
        expect(fnirs.split('\n')[0]).toContain('simulated');

        captured.length = 0;
        SessionExporter.toEventsCSV(session());
        const events = await readBlob(captured[0]);
        expect(events).toContain('fnirs_marker,MANUAL,5.000,SIGNAL_LOST');
        expect(events).toContain('session_event,TAB_HIDDEN,7.000');
    });

    it('labels simulated recordings in file names and columns', async () => {
        const sim = session({ fnirs: { source: { simulated: true }, samples: [{ relativeTime: 1, channel: 0, hbo: 1, hbr: 1 }], markers: [] } });
        SessionExporter.toFNIRSCSV(sim);
        const text = await readBlob(captured[0]);
        expect(captured[1].filename).toContain('_SIMULATED');
        expect(text.trim().split('\n')[1].endsWith(',1')).toBe(true);
    });

    it('streams a large fNIRS recording without losing rows', async () => {
        const samples = Array.from({ length: 50001 }, (_, i) => ({ relativeTime: i, channel: i % 8, hbo: 1, hbr: 1 }));
        SessionExporter.toFNIRSCSV(session({ fnirs: { source: { simulated: false }, samples, markers: [] } }));
        const text = await readBlob(captured[0]);
        expect(text.trim().split('\n').length).toBe(50002);
    });
});
