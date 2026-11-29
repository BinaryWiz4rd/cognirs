export class DataUtils {
    static mean(values) {
        const valid = (values ?? []).filter((v) => typeof v === 'number' && Number.isFinite(v));
        if (!valid.length) return null;
        return valid.reduce((sum, v) => sum + v, 0) / valid.length;
    }

    static std(values) {
        const valid = (values ?? []).filter((v) => typeof v === 'number' && Number.isFinite(v));
        if (valid.length < 2) return null;
        const avg = valid.reduce((sum, v) => sum + v, 0) / valid.length;
        const variance = valid.reduce((acc, v) => acc + (v - avg) ** 2, 0) / (valid.length - 1);
        return Math.sqrt(variance);
    }

    static median(values) {
        const valid = (values ?? [])
            .filter((v) => typeof v === 'number' && Number.isFinite(v))
            .sort((a, b) => a - b);
        if (!valid.length) return null;
        const mid = Math.floor(valid.length / 2);
        return valid.length % 2 === 0 ? (valid[mid - 1] + valid[mid]) / 2 : valid[mid];
    }

    static formatMs(value) {
        if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
        return `${Math.round(value)} ms`;
    }
}