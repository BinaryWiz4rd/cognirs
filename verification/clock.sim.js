import { test } from 'vitest';
import { ClockMapper } from '../src/fnirs/ClockMapper.js';
import { SeededRandom } from '../src/utils/Random.js';

class MeanMapper extends ClockMapper {
    observe(d, a) {
        super.observe(d, a);
        this._offset = this._window.reduce((s, v) => s + v, 0) / this._window.length;
    }
}

const L0 = 5, DT = 20, N = 30000; // 10 minutes at 50 Hz
const SCENARIOS = [
    { id: 'S1', jitter: 10 },
    { id: 'S2', jitter: 30, burst: 0.02 },
    { id: 'S3', jitter: 10, ppm: 50 },
    { id: 'S4', jitter: 10, step: 5000 },
    { id: 'S5', jitter: 10, step: -5000 },
];

const stats = (errors) => {
    const a = errors.map(Math.abs).sort((x, y) => x - y);
    const q = (p) => a[Math.min(a.length - 1, Math.floor(p * a.length))];
    return [q(0.5), q(0.95), a[a.length - 1]].map((v) => v.toFixed(1)).join(' / ');
};

test('clock mapping', () => {
    for (const sc of SCENARIOS) {
        const rng = new SeededRandom(2026);
        const min = new ClockMapper(), mean = new MeanMapper();
        const err = { arrival: [], mean: [], min: [] };
        let prevArrival = 0, lastBad = null;
        for (let i = 0; i < N; i++) {
            const t = 1000 + i * DT;
            let dev = t * (1 + (sc.ppm ?? 0) * 1e-6) + 123456;
            if (sc.step && i * DT >= 60000) dev += sc.step;
            let delay = L0 - sc.jitter * Math.log(1 - rng.next());
            if (sc.burst && rng.next() < sc.burst) delay += 300 * rng.next();
            const arrival = Math.max(prevArrival, t + delay); // WebSocket keeps order
            prevArrival = arrival;
            min.observe(dev, arrival);
            mean.observe(dev, arrival);
            const e = min.map(dev, arrival) - t;
            err.min.push(e);
            err.mean.push(mean.map(dev, arrival) - t);
            err.arrival.push(arrival - t);
            if (sc.step && i * DT >= 60000 && Math.abs(e) > 10 && i * DT < 62000) lastBad = i * DT - 60000 + DT;
        }
        console.log(sc.id, '| arrival', stats(err.arrival), '| mean', stats(err.mean), '| min', stats(err.min),
            sc.step ? `| >10ms until ${lastBad} ms after step` : '');
    }
});