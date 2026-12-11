/**
 * Serializes completed cognitive sessions and synchronized fNIRS streams
 * into downloadable JSON and CSV files.
 */

import { toast } from '../ui/components/Toast.js';

/**
 * I came across an article about CSV Injection and added this
 * check as an extra precaution, especially for user-entered
 * text in the Notes section.
 * 
 * This is the article that inspired me:
 * https://medium.com/%40vulnerable19/csv-injection-d1507ff859cf
 *
 * The formula prefixes checked below are based on the examples
 * described in the OWASP Web Security Testing Guide.
 *
 * Reference: https://wstg.owasp.org/latest/11-Injection/12-CSV_Injection/
 */
const FORMULA_PREFIX = /^[\s\u0000-\u001f\u007f\u00a0\u200b\ufeff]*[=+\-@|\uff1d\uff0b\uff0d\uff20\uff5c]/;

// plain numbers (like "-0.123") can never be formulas and must stay numeric.
const PLAIN_NUMBER = /^[+-]?\d+(?:\.\d+)?$/;

export const SessionExporter = {

    toJSON(session) {
        if (!session) return;
        const shortId = _shortId(session.id);
        const indent  = (session.fnirs?.samples?.length ?? 0) > 20000 ? 0 : 2;
        const json    = JSON.stringify(session, null, indent);
        _download(`cognirs_session_${shortId}${_simSuffix(session)}.json`, [json], 'application/json;charset=utf-8');
    },

    toCSV(session) {
        if (!session) return;
        const shortId = _shortId(session.id);

        const chunks = [
            '\uFEFF',
            [
                'sessionId', 'participantId', 'group', 'sex', 'age', 'fnirsSimulated',
                'testId', 'testName', 'variant', 'nLevel', 'trialIndex',
                'correct', 'reactionTime_ms', 'timedOut',
                'errors',
                'isTarget', 'isGo', 'congruent',
                'span', 'hit', 'miss', 'falseAlarm',
                'commission', 'omission', 'correctRejection',
                'key', 'letter', 'response',
                'rule', 'lastRule', 'category', 'cardColor', 'cardShape', 'cardNumber',
                'perseverativeResponse', 'perseverativeError', 'uniqueError',
                'cue', 'isSwitch', 'stimulus',
                'condition', 'noGoType',
                'tmt_selfCorrectedErrors', 'tmt_uncorrectedErrors',
                'tmt_iirtvSd_ms', 'tmt_iirtvCv', 'tmt_connect2_ms', 'tmt_pathAreaPx2',
            ].join(',') + '\n',
        ];

        (session.tests ?? []).forEach((testEntry) => {
            const { testId, name, results = [] } = testEntry;
            results.forEach((r) => {
                const nLevel      = _resolveNLevel(testEntry, r);
                const variant     = _resolveVariant(testEntry, r, nLevel);
                const responseVal = Array.isArray(r.response)
                    ? r.response.join('-')
                    : (r.response ?? '');

                const row = [
                    session.id ?? '',
                    session.participant?.id ?? '',
                    session.participant?.group ?? '',
                    session.participant?.sex ?? '',
                    session.participant?.age ?? '',
                    _simFlag(session),
                    testId,
                    name,
                    variant,
                    nLevel,
                    r.trialIndex !== undefined && r.trialIndex !== null ? r.trialIndex : '',
                    _bool(r.correct),
                    typeof r.reactionTime === 'number' && Number.isFinite(r.reactionTime)
                        ? +r.reactionTime.toFixed(2)
                        : '',
                    _bool(r.timedOut),
                    r.errors ?? '',
                    _bool(r.isTarget),
                    _bool(r.isGo),
                    _bool(r.congruent),
                    r.span ?? '',
                    _bool(r.hit),
                    _bool(r.miss),
                    _bool(r.falseAlarm),
                    _bool(r.commission),
                    _bool(r.omission),
                    _bool(r.correctRejection),
                    r.key ?? '',
                    r.letter ?? '',
                    responseVal,
                    r.rule ?? '',
                    r.lastRule ?? '',
                    r.category ?? '',
                    r.cardColor ?? '',
                    r.cardShape ?? '',
                    r.cardNumber ?? '',
                    _bool(r.perseverativeResponse),
                    _bool(r.perseverativeError),
                    _bool(r.uniqueError),
                    r.cue ?? '',
                    _bool(r.isSwitch),
                    r.stimulus ?? '',
                    r.condition ?? '',
                    r.noGoType ?? '',
                    r.selfCorrectedErrors ?? '',
                    r.uncorrectedErrors ?? '',
                    _num(r.iirtv?.sdMs, 2),
                    _num(r.iirtv?.cv, 4),
                    _num(r.baseline?.connect2Ms, 2),
                    _num(r.path?.integratedAreaPx2, 1),
                ].map(_escapeCSV);

                chunks.push(row.join(',') + '\n');
            });
        });

        _download(
            `cognirs_behavioral_${shortId}${_simSuffix(session)}.csv`,
            chunks,
            'text/csv;charset=utf-8'
        );
    },

    toFNIRSCSV(session) {
        const samples = session?.fnirs?.samples ?? [];
        if (!samples.length) {
            toast('No fNIRS samples recorded in this session', 'warning');
            return;
        }

        const shortId   = _shortId(session.id);
        const simulated = _simFlag(session);
        const chunks    = ['\uFEFF', 'relativeTime_ms,deviceTimestamp_ms,channel,hbo,hbr,simulated\n'];

        const BATCH = 2000;
        for (let start = 0; start < samples.length; start += BATCH) {
            const end  = Math.min(start + BATCH, samples.length);
            const rows = new Array(end - start);
            for (let i = start; i < end; i++) {
                const s = samples[i];
                const t = typeof s.relativeTime === 'number'
                    ? s.relativeTime
                    : (typeof s.timestamp === 'number' ? s.timestamp : null);
                rows[i - start] = [
                    _num(t, 3),
                    s.deviceTimestamp ?? '',
                    s.channel ?? '',
                    _num(s.hbo, 6),
                    _num(s.hbr, 6),
                    simulated,
                ].map(_escapeCSV).join(',');
            }
            chunks.push(rows.join('\n') + '\n');
        }

        _download(
            `cognirs_fnirs_${shortId}${_simSuffix(session)}.csv`,
            chunks,
            'text/csv;charset=utf-8'
        );
    },

    toEventsCSV(session) {
        const markers = session?.fnirs?.markers ?? [];
        const events  = session?.events ?? [];
        if (!markers.length && !events.length) {
            toast('No event markers recorded in this session', 'warning');
            return;
        }

        const shortId = _shortId(session.id);
        const chunks  = ['\uFEFF', 'source,type,relativeTime_ms,label,payload_json\n'];

        markers.forEach((m) => {
            chunks.push([
                'fnirs_marker',
                m.type,
                _num(m.relativeTime, 3),
                m.payload?.label ?? '',
                JSON.stringify(m.payload ?? {}),
            ].map(_escapeCSV).join(',') + '\n');
        });

        events.forEach((e) => {
            const { type, atMs, wallTime, ...rest } = e;
            chunks.push([
                'session_event',
                type,
                _num(atMs, 3),
                '',
                JSON.stringify({ wallTime, ...rest }),
            ].map(_escapeCSV).join(',') + '\n');
        });

        _download(
            `cognirs_events_${shortId}${_simSuffix(session)}.csv`,
            chunks,
            'text/csv;charset=utf-8'
        );
    },
};

function _shortId(id) {
    return typeof id === 'string' && id.length ? id.slice(0, 8) : 'session';
}

function _num(val, decimals) {
    if (typeof val !== 'number' || !Number.isFinite(val)) return '';
    return val.toFixed(decimals);
}

function _simFlag(session) {
    const simulated = session?.fnirs?.source?.simulated;
    if (simulated === undefined || simulated === null) return '';
    return simulated ? 1 : 0;
}

function _simSuffix(session) {
    return session?.fnirs?.source?.simulated ? '_SIMULATED' : '';
}

function _resolveNLevel(testEntry, trial) {
    if (trial.n !== undefined && trial.n !== null) return trial.n;
    if (testEntry.n !== undefined && testEntry.n !== null) return testEntry.n;
    if (testEntry.config?.n !== undefined && testEntry.config?.n !== null) return testEntry.config.n;

    if (testEntry.testId === 'n-back' && typeof testEntry.name === 'string') {
        const match = testEntry.name.match(/^(\d+)\s*-\s*back/i);
        if (match) return parseInt(match[1], 10);
    }

    return '';
}

function _resolveVariant(testEntry, trial, nLevel) {
    if (trial.variant !== undefined && trial.variant !== null) return trial.variant;
    if (testEntry.variant !== undefined && testEntry.variant !== null) return testEntry.variant;
    if (testEntry.config?.variant !== undefined && testEntry.config?.variant !== null) {
        return testEntry.config.variant;
    }

    switch (testEntry.testId) {
        case 'n-back':
            return nLevel !== '' ? `${nLevel}-back` : '';
        case 'digit-span':
            if (typeof trial.isBack === 'boolean') return trial.isBack ? 'backward' : 'forward';
            if (/backward/i.test(testEntry.name ?? '')) return 'backward';
            if (/forward/i.test(testEntry.name ?? '')) return 'forward';
            return '';
        default:
            return '';
    }
}

function _bool(val) {
    if (val === undefined || val === null) return '';
    return val ? 1 : 0;
}

function _escapeCSV(val) {
    // its because real numbers are safe; everything else (strings, arrays, objects, etc)
    // is stringified first and then checked, so no type can bypass the guard (see the docstring above)
    const isRealNumber = typeof val === 'number' && Number.isFinite(val); 
    let str = String(val ?? '');
    if (!isRealNumber && !PLAIN_NUMBER.test(str) && FORMULA_PREFIX.test(str)) {
        str = `'${str}`;
    }
    if (/[",\n\r]/.test(str)) {
        return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
}

function _download(filename, blobParts, mimeType) {
    const blob = new Blob(blobParts, { type: mimeType });
    const url  = URL.createObjectURL(blob);
    const a    = Object.assign(document.createElement('a'), { href: url, download: filename });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}