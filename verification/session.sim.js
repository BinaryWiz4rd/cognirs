// @vitest-environment jsdom
import { test } from 'vitest';
import { eventBus, EVENTS } from '../src/core/EventBus.js';
import { fnirsDevice } from '../src/fnirs/FNIRSDevice.js';
import { sessionManager } from '../src/session/SessionManager.js';
import { GoNoGoTask } from '../src/tasks/GoNoGoTask.js';
import { SeededRandom } from '../src/utils/Random.js';

test('complete session', async () => {
    fnirsDevice.setMode('simulator');
    await fnirsDevice.connect();
    await new Promise((r) => setTimeout(r, 200));

    const rng = new SeededRandom(7);
    const injected = [], heard = [], batches = [];
    eventBus.on(EVENTS.FNIRS_DATA, () => batches.push(performance.now()));
    const task = new GoNoGoTask({ trials: 20, practiceTrials: 0 });
    const container = document.body.appendChild(document.createElement('div'));
    const done = new Promise((r) => eventBus.on(EVENTS.SESSION_ENDED, r));

    sessionManager.begin({ participant: { id: 'SIM', age: 25, group: 'control' }, tests: [task], container });
    eventBus.on(EVENTS.TEST_TRIAL_START, () => {
        heard.push(performance.now());
        const latency = 250 + rng.next() * 350;
        injected.push(latency);
        setTimeout(() => document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' })), latency);
    });
    container.querySelector('#instr-demo-btn').click();
    document.getElementById('demo-begin-btn').click();

    const session = await done;
    const { fnirs } = session;
    const results = session.tests[0].results;
    const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
    const sd = (a) => Math.sqrt(a.reduce((s, v) => s + (v - mean(a)) ** 2, 0) / (a.length - 1));
    const f = (v) => v.toFixed(2);

    const starts = fnirs.markers.filter((m) => m.type === 'TRIAL_START');
    const times = [...new Set(fnirs.samples.map((s) => s.relativeTime))];
    const gaps = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b);
    const rtDiff = results.map((r, i) => r.reactionTime - injected[i]).filter(Number.isFinite);
    const stamp = starts.map((m, i) => Math.abs(m.relativeTime - (heard[i] - fnirs.startPerfTime)));
    const before = starts.map((m) => m.relativeTime - Math.max(...times.filter((t) => t <= m.relativeTime)));
    const after = starts.map((m) => Math.min(...times.filter((t) => t >= m.relativeTime)) - m.relativeTime);
    const count = (type) => fnirs.markers.filter((m) => m.type === type).length;

    console.log({
        durationS: f(fnirs.duration / 1000), samples: fnirs.samples.length, batches: times.length,
        rateHz: fnirs.quality.effectiveRateHz, gaps: fnirs.quality.gapCount,
        interval: `${f(mean(gaps))} ± ${f(sd(gaps))}; p99 ${f(gaps[Math.floor(gaps.length * 0.99)])}; max ${f(gaps.at(-1))}`,
        markers: [count('TEST_START'), count('TEST_END'), count('TRIAL_START'), count('TRIAL_END')].join(' '),
        indicesOk: results.every((r, i) => r.trialIndex === i), trials: results.length, responses: rtDiff.length,
        stampMax: Math.max(...stamp).toFixed(3),
        rt: `${f(mean(rtDiff))} ± ${f(sd(rtDiff))}; ${f(Math.min(...rtDiff))} to ${f(Math.max(...rtDiff))}`,
        before: `${f(mean(before))} / ${f(Math.max(...before))}`, after: `${f(mean(after))} / ${f(Math.max(...after))}`,
    });
    await fnirsDevice.disconnect();
}, 120000);
