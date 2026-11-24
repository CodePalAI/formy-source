import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execa } from '../util.js';

describe('browser verifier page', () => {
    it('builds offline without fetchable http URLs', async () => {
        const r = await execa('npm', ['run', 'build']);
        expect(r.code).toBe(0);
        const html = await readFile('dist/verifier/index.html', 'utf8');
        expect(html).not.toMatch(/https?:\/\//u);
        expect(html).toContain('Content-Security-Policy');
    });

    it.skipIf(!existsSync('dist/verifier/formy-verify.mjs'))(
        'built verifier CLI runs and prints usage',
        async () => {
            const built = await readFile('dist/verifier/formy-verify.mjs', 'utf8');
            expect(built.split('\n').filter((line) => line.startsWith('#!'))).toHaveLength(1);
            const r = await execa('node', ['dist/verifier/formy-verify.mjs']);
            expect(r.code).toBe(2);
            expect(r.stderr).toContain('usage: formy-verify <package.zip>');
        },
    );
});
