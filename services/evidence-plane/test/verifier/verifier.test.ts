import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { parseJson, parseTrustBundle } from '../../src/core/index.js';
import { verifyPackage } from '../../src/verifier/verify.js';
import { execa } from '../util.js';

describe('offline verifier packages', () => {
    it('I-13 matches package manifest expected verdicts', async () => {
        const bundle = parseTrustBundle(
            parseJson(await readFile('test-vectors/jws/trust-bundle.json')),
        );
        const manifest = JSON.parse(await readFile('test-vectors/packages/manifest.json', 'utf8'));
        for (const p of manifest) {
            const res = await verifyPackage(await readFile(`test-vectors/packages/${p.file}`), {
                bundles: [bundle],
                expectEnvironment: 'production',
            });
            expect(res.verdict, p.name).toBe(p.expected_verdict);
            if (p.failing_check_id)
                expect(
                    res.checks.some((c) => c.id === p.failing_check_id && !c.ok),
                    p.name,
                ).toBe(true);
        }
    });
    it('CLI exits 1 for test material and emits JSON', async () => {
        const r = await execa('node_modules/.bin/tsx', [
            'src/verifier/cli.ts',
            'test-vectors/packages/valid.zip',
            '--json',
            '--bundle',
            'test-vectors/jws/trust-bundle.json',
            '--environment',
            'production',
        ]);
        expect(r.code).toBe(1);
        expect(JSON.parse(r.stdout).verdict).toBe('test_material');
    });
});
