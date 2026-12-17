// @vitest-environment jsdom
import { test } from 'vitest';
import { SessionExporter } from '../src/session/SessionExporter.js';

test('export of long recordings', () => {
    let size = 0;
    URL.createObjectURL = (blob) => { size = blob.size; return 'blob:x'; };
    URL.revokeObjectURL = () => {};
    HTMLAnchorElement.prototype.click = () => {};

    for (const minutes of [10, 30, 60]) {
        const n = minutes * 60 * 50;
        const samples = [];
        for (let i = 0; i < n; i++) {
            for (let ch = 0; ch < 8; ch++) {
                const t = i * 20 + 0.123;
                samples.push({ channel: ch, hbo: 0.5 + Math.random() * 0.1, hbr: 0.3 + Math.random() * 0.1,
                    timestamp: i * 20, deviceTimestamp: i * 20, receivedAt: t + 1000, relativeTime: t });
            }
        }
        const session = { id: 'bench-000', participant: { id: 'B' }, tests: [], events: [],
            fnirs: { source: { simulated: true }, samples, markers: [] } };
        const row = [minutes, samples.length];
        for (const fn of ['toFNIRSCSV', 'toJSON']) {
            const runs = [];
            for (let r = 0; r < 3; r++) {
                const t0 = performance.now();
                SessionExporter[fn](session);
                runs.push(performance.now() - t0);
            }
            runs.sort((a, b) => a - b);
            row.push((runs[1] / 1000).toFixed(2), (size / 1e6).toFixed(1));
        }
        console.log(row.join(' | '));
    }
}, 280000);
