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

    it('neutralises formulas hidden behind whitespace, newlines, non-string types and other prefixes', async () => {
        const s = session({
            participant: { id: ' =1+1', group: '\n=cmd|calc', sex: '|calc', age: '@SUM(A1)' },
            tests: [{
                testId: 'stroop', name: '+cmd',
                results: [{ trialIndex: 0, stimulus: { toString: () => '-2+3' }, key: '\t=1', letter: '\uff1d1+1', response: ['=a', 'b'] }],
            }],
        });
        SessionExporter.toCSV(s);
        const text = await readBlob(captured[0]);
        const row = text.split('\n').slice(1).join('\n');
        expect(row).toContain(`,' =1+1,`);
        expect(row).toContain(`"'\n=cmd|calc"`);
        expect(row).toContain(`'|calc`);
        expect(row).toContain(`'@SUM(A1)`);
        expect(row).toContain(`'+cmd`);
        expect(row).toContain(`'-2+3`);
        expect(row).toContain(`'\uff1d1+1`);
        expect(row).toContain(`'=a-b`);
    });

    it('keeps genuine negative numbers numeric', async () => {
        SessionExporter.toFNIRSCSV(session({ fnirs: { source: { simulated: false }, samples: [{ relativeTime: -1, channel: 0, hbo: -0.5, hbr: 0.3 }], markers: [] } }));
        const text = await readBlob(captured[0]);
        expect(text.trim().split('\n')[1]).toBe('-1.000,,0,-0.500000,0.300000,0');
    });

    it('escapes text fields in the fNIRS CSV (channel / device timestamp)', async () => {
        SessionExporter.toFNIRSCSV(session({ fnirs: { source: { simulated: false }, samples: [{ relativeTime: 1, deviceTimestamp: '=1+1', channel: '@evil,x', hbo: 1, hbr: 1 }], markers: [] } }));
        const text = await readBlob(captured[0]);
        expect(text).toContain(`'=1+1,"'@evil,x"`);
    });

    it('neutralises formulas in the events CSV', async () => {
        SessionExporter.toEventsCSV(session({
            fnirs: { markers: [{ type: '=BAD', relativeTime: 1, payload: { label: '+x' } }] },
            events: [{ type: '@evil', atMs: 2 }],
        }));
        const text = await readBlob(captured[0]);
        expect(text).toContain(`fnirs_marker,'=BAD,1.000,'+x,`);
        expect(text).toContain(`session_event,'@evil,2.000`);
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