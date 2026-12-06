// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { SessionExporter } from '../../src/session/SessionExporter.js';

describe('SessionExporter CSV & fNIRS serialization', () => {
    let capturedBlob;

    beforeEach(() => {
        capturedBlob = null;
        URL.createObjectURL = vi.fn((blob) => {
            capturedBlob = blob;
            return 'blob:mock-url';
        });
        URL.revokeObjectURL = vi.fn();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('RFC-4180 escapes fields containing commas and quotes in behavioral CSV', async () => {
        const session = {
            id: '12345678-abcd-4ef0-9999-000000000000',
            participant: { id: 'P,001', group: 'adhd', sex: 'F', age: 12 },
            tests: [{
                testId: 'stroop',
                name: 'Stroop, "Color-Word"',
                config: {},
                results: [{ trialIndex: 0, correct: true, reactionTime: 412.345, timedOut: false }],
            }],
        };

        SessionExporter.toCSV(session);
        expect(capturedBlob).toBeTruthy();

        const text = await capturedBlob.text();
        expect(text).toContain('"P,001"');
        expect(text).toContain('"Stroop, ""Color-Word"""');
        expect(text).toContain('412.35');
    });

    it('writes fNIRS samples only (markers go to the events CSV) and handles null optical values without throwing', async () => {
        const session = {
            id: 'abcdef12-0000-4000-8000-000000000000',
            fnirs: {
                samples: [
                    { relativeTime: 100, deviceTimestamp: 1000, channel: 'CH1', hbo: 0.1234567, hbr: -0.05 },
                    { relativeTime: 300, deviceTimestamp: 1200, channel: 'CH1', hbo: null, hbr: NaN },
                ],
                markers: [
                    { relativeTime: 200, type: 'TRIAL_START', payload: { trial: 1 } },
                ],
            },
        };

        SessionExporter.toFNIRSCSV(session);
        expect(capturedBlob).toBeTruthy();

        const lines = (await capturedBlob.text()).trim().split('\n');
        expect(lines[0]).toContain('relativeTime_ms,deviceTimestamp_ms,channel,hbo,hbr');
        expect(lines[1]).toBe('100.000,1000,CH1,0.123457,-0.050000,');
        expect(lines[2]).toBe('300.000,1200,CH1,,,');
        expect(lines).toHaveLength(3);
    });
});
