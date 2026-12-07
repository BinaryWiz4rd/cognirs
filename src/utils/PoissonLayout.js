/**
 * This is for the Trail Making Task.
 * Poisson-step trail layout on a square grid (Linari et al., 2022; Juantorena et al., 2026).
 */

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function pointSegDist(p, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    if (len2 === 0) return dist(p, a);
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
    return dist(p, { x: a.x + t * dx, y: a.y + t * dy });
}

const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

function segmentsIntersect(a, b, c, d) {
    const d1 = cross(a, b, c);
    const d2 = cross(a, b, d);
    const d3 = cross(c, d, a);
    const d4 = cross(c, d, b);
    return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0)) && d1 !== 0 && d2 !== 0 && d3 !== 0 && d4 !== 0;
}

export function segSegDist(a, b, c, d) {
    if (segmentsIntersect(a, b, c, d)) return 0;
    return Math.min(pointSegDist(a, c, d), pointSegDist(b, c, d), pointSegDist(c, a, b), pointSegDist(d, a, b));
}

export function convexHullArea(points) {
    if (points.length < 3) return 0;
    const pts = [...points].sort((p, q) => p.x - q.x || p.y - q.y);
    const half = (list) => {
        const h = [];
        for (const p of list) {
            while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop();
            h.push(p);
        }
        h.pop();
        return h;
    };
    const hull = [...half(pts), ...half([...pts].reverse())];
    let area = 0;
    for (let i = 0; i < hull.length; i++) {
        const p = hull[i];
        const q = hull[(i + 1) % hull.length];
        area += p.x * q.y - q.x * p.y;
    }
    return Math.abs(area) / 2;
}

function stepAccepted(pts, cand) {
    const i    = pts.length;
    const prev = pts[i - 1];
    for (let j = 0; j < i - 2; j++) {
        if (segSegDist(prev, cand, pts[j], pts[j + 1]) < cand.clearance) return false;
    }
    if (i >= 2) {
        if (pointSegDist(cand, pts[i - 2], prev) < cand.clearance) return false;
        if (pointSegDist(pts[i - 2], prev, cand) < cand.clearance) return false;
    }
    for (let k = 0; k < i - 2; k++) {
        if (pointSegDist(pts[k], prev, cand) < cand.clearance) return false;
    }
    return true;
}

export function generatePoissonLayout(rng, {
    count,
    grid            = 30,
    mu              = 5,
    minCoverage     = 0.40,
    minCellDistance = 4,
    clearance       = 2,
    maxAttempts     = 4000,
} = {}) {
    const enforceCoverage = count >= 10;
    let best = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        const pts = [{ x: rng.nextInt(0, grid - 1), y: rng.nextInt(0, grid - 1) }];
        let ok = true;

        for (let i = 1; i < count && ok; i++) {
            let placed = false;
            for (let tries = 0; tries < 60 && !placed; tries++) {
                const prev = pts[i - 1];
                const cand = {
                    x: prev.x + (rng.next() < 0.5 ? -1 : 1) * rng.poisson(mu),
                    y: prev.y + (rng.next() < 0.5 ? -1 : 1) * rng.poisson(mu),
                    clearance,
                };
                if (cand.x < 0 || cand.y < 0 || cand.x >= grid || cand.y >= grid) continue;
                if (pts.some((p) => dist(p, cand) < minCellDistance)) continue;
                if (!stepAccepted(pts, cand)) continue;
                pts.push({ x: cand.x, y: cand.y });
                placed = true;
            }
            ok = placed;
        }
        if (!ok) continue;

        const coverage = convexHullArea(pts) / (grid * grid);
        if (!best || coverage > best.coverage) best = { cells: pts, coverage, attempts: attempt };
        if (!enforceCoverage || coverage >= minCoverage) {
            return { cells: pts, coverage, attempts: attempt, grid, mu, coverageMet: true };
        }
    }
    return best
        ? { ...best, grid, mu, coverageMet: false }
        : { cells: [], coverage: 0, attempts: maxAttempts, grid, mu, coverageMet: false };
}