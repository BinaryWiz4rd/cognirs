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

function readCsp() {
    const html = readFileSync('index.html', 'utf8');
    const match = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(html);
    expect(match, 'index.html must declare a Content-Security-Policy').not.toBeNull();
    return Object.fromEntries(
        match[1].split(';').map((d) => d.trim()).filter(Boolean).map((d) => {
            const [name, ...sources] = d.split(/\s+/);
            return [name, sources];
        })
    );
}

describe('content security policy', () => {
    it('forbids inline and eval scripts and external script sources', () => {
        const csp = readCsp();
        expect(csp['default-src']).toEqual(["'self'"]);
        expect(csp['script-src']).toEqual(["'self'"]);
        expect(csp['object-src']).toEqual(["'none'"]);
    });

    it('allows a bridge on another lab PC (the Setup page accepts any ws:// or wss:// URL)', () => {
        const csp = readCsp();
        expect(csp['connect-src']).toContain('ws:');
        expect(csp['connect-src']).toContain('wss:');
    });

    it('contains no http(s) resource references outside the policy itself', () => {
        const html = readFileSync('index.html', 'utf8').replace(/content="[^"]*"/g, '');
        expect(html.match(/https?:\/\//g) ?? []).toEqual([]);
    });
});

describe('self-hosted fonts', () => {
    const fontsModule = readFileSync('src/fonts.js', 'utf8');
    const imports = [...fontsModule.matchAll(/import '([^']+\.css)'/g)].map((m) => m[1]);
    const pkg = JSON.parse(readFileSync('package.json', 'utf8'));

    it('imports stylesheets that exist and are declared as runtime dependencies', () => {
        expect(imports.length).toBeGreaterThan(0);
        imports.forEach((spec) => {
            const pkgName = spec.split('/').slice(0, 2).join('/');
            expect(pkg.dependencies[pkgName], `${pkgName} must be a dependency`).toBeDefined();
            expect(() => statSync(join('node_modules', spec)), `${spec} must exist`).not.toThrow();
        });
    });

    it('covers every font family the stylesheets reference', () => {
        const families = new Set();
        for (const file of walk('src').filter((f) => f.endsWith('.css'))) {
            for (const m of readFileSync(file, 'utf8').matchAll(/--font-[a-z]+:\s*'([^']+)'/g)) families.add(m[1]);
        }
        const packageFor = { 'DM Sans': 'dm-sans', 'DM Mono': 'dm-mono', 'Press Start 2P': 'press-start-2p' };
        expect(families.size).toBeGreaterThan(0);
        families.forEach((family) => {
            expect(packageFor[family], `unknown font family ${family}`).toBeDefined();
            expect(imports.some((spec) => spec.includes(`@fontsource/${packageFor[family]}/`))).toBe(true);
        });
    });
});