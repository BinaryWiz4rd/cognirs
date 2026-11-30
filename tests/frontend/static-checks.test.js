import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

function walk(dir) {
    return readdirSync(dir).flatMap((name) => {
        const full = join(dir, name);
        return statSync(full).isDirectory() ? walk(full) : [full];
    });
}

const SOURCE_FILES = walk('src').filter((f) => f.endsWith('.js'));
const METHOD = /^ {4}(?:async |static |get |set )?([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{/gm;
const NOT_METHODS = new Set(['if', 'for', 'while', 'switch', 'catch', 'function']);

describe('static source checks', () => {
    it('has no duplicate class member definitions (the later one silently wins)', () => {
        const offenders = [];
        for (const file of SOURCE_FILES) {
            const text = readFileSync(file, 'utf8');
            const seen = new Map();
            for (const match of text.matchAll(METHOD)) {
                const name = match[1];
                if (NOT_METHODS.has(name)) continue;
                seen.set(name, (seen.get(name) ?? 0) + 1);
            }
            for (const [name, count] of seen) {
                if (count > 1) offenders.push(`${file}: ${name} x${count}`);
            }
        }
        expect(offenders).toEqual([]);
    });
});