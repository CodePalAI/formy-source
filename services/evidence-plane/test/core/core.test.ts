import { describe, expect, it } from 'vitest';
import {
    b64urlDecode,
    b64urlEncode,
    canonicalize,
    complementS,
    createSoftwareSigner,
    derToJose,
    digestOf,
    fromHex,
    inclusionProof,
    isLowS,
    joseToDer,
    merkleRoot,
    parseCanonical,
    parseJson,
    signJws,
    JWS_TYPES,
    parseTrustBundle,
    verifyJws,
} from '../../src/core/index.js';
import { readFile } from 'node:fs/promises';

describe('I-1 canonical JSON profile', () => {
    it('I-1 rejects non-canonical and duplicate/unsafe JSON', () => {
        expect(() => parseJson(new TextEncoder().encode('{"a":1,"a":2}'))).toThrow();
        expect(() => parseJson(new TextEncoder().encode('1.5'))).toThrow();
        expect(() => parseCanonical(new TextEncoder().encode('{ "a" : 1 }'))).toThrow();
        expect(new TextDecoder().decode(canonicalize({ b: 2, a: 1 }))).toBe('{"a":1,"b":2}');
    });
});

describe('strict encodings', () => {
    it('rejects invalid base64url trailing bits and DER roundtrips', () => {
        expect(b64urlEncode(new Uint8Array([255]))).toBe('_w');
        expect(() => b64urlDecode('_x')).toThrow();
        const raw = new Uint8Array(96);
        raw[47] = 1;
        raw[95] = 2;
        expect(derToJose(joseToDer(raw))).toEqual(raw);
    });
});

describe('I-10 and I-11 JWS', () => {
    it('I-10 gives digest signers exactly 48 bytes', async () => {
        let digestLength = 0;
        await expect(
            signJws({
                typ: JWS_TYPES.completion,
                payload: { ok: true },
                signedAt: '2026-09-23T05:53:23.940Z',
                signer: {
                    kid: 'kid',
                    async signDigest(d) {
                        digestLength = d.length;
                        throw new Error('stop');
                    },
                },
            }),
        ).rejects.toThrow('stop');
        expect(digestLength).toBe(48);
    });
    it('I-11 verifies valid vectors and rejects wrong purpose/headers', async () => {
        const bundle = parseTrustBundle(
            parseJson(await readFile('test-vectors/jws/trust-bundle.json')),
        );
        const valid = JSON.parse(await readFile('test-vectors/jws/valid.json', 'utf8'))[1];
        await expect(
            verifyJws(valid.jws, bundle, {
                expectedTyp: JWS_TYPES.completion,
                environment: 'test',
            }),
        ).resolves.toBeTruthy();
        const invalid = JSON.parse(await readFile('test-vectors/jws/invalid.json', 'utf8'));
        for (const v of invalid)
            await expect(verifyJws(v.jws, bundle, { environment: 'test' })).rejects.toThrow();
    });
    it('draws the low-S line at (n-1)/2 of P-384', () => {
        const half =
            '7fffffffffffffffffffffffffffffffffffffffffffffffe3b1a6c0fa1b96efac0d06d9245853bd76760cb5666294b9';
        const withS = (hex: string) => {
            const sig = new Uint8Array(96);
            sig.fill(7, 0, 48);
            sig.set(fromHex(hex), 48);
            return sig;
        };
        expect(isLowS(withS(half))).toBe(true);
        expect(isLowS(withS(half.slice(0, -1) + 'a'))).toBe(false);
        expect(isLowS(withS('0'.repeat(96)))).toBe(false);
        const high = complementS(withS(half));
        expect(isLowS(high)).toBe(false);
        expect(complementS(high)).toEqual(withS(half));
        expect(high.subarray(0, 48)).toEqual(withS(half).subarray(0, 48));
    });
    it('signs low-S with the flag, refuses its high-S twin and keeps unflagged signatures valid', async () => {
        const bundle = parseTrustBundle(
            parseJson(await readFile('test-vectors/jws/trust-bundle.json')),
        );
        const keys = JSON.parse(await readFile('test-vectors/keys/test-keys.json', 'utf8'));
        const key = keys.find((k: { label: string }) => k.label === 'TEST ONLY completion');
        const signer = await createSoftwareSigner(key.kid, key.private_pkcs8_pem);
        const opts = { expectedTyp: JWS_TYPES.completion, environment: 'test' } as const;
        const signedAt = '2026-09-23T05:53:23.940Z';
        for (let i = 0; i < 8; i++) {
            const jws = await signJws({
                typ: JWS_TYPES.completion,
                payload: { n: i },
                signer,
                signedAt,
            });
            const [h, p, s] = jws.split('.') as [string, string, string];
            const sig = b64urlDecode(s);
            expect(isLowS(sig)).toBe(true);
            expect((await verifyJws(jws, bundle, opts)).header.formy_low_s).toBe(true);
            await expect(
                verifyJws(`${h}.${p}.${b64urlEncode(complementS(sig))}`, bundle, opts),
            ).rejects.toThrow('high-S signature');
        }
        const valid = JSON.parse(await readFile('test-vectors/jws/valid.json', 'utf8'));
        for (const name of ['legacy-unflagged-low-s', 'legacy-unflagged-high-s']) {
            const v = valid.find((x: { name: string }) => x.name === name);
            expect(v).toBeTruthy();
            await expect(verifyJws(v.jws, bundle, opts)).resolves.toBeTruthy();
        }
        const invalid = JSON.parse(await readFile('test-vectors/jws/invalid.json', 'utf8'));
        for (const name of ['flagged-high-s', 'flag-not-true']) {
            const v = invalid.find((x: { name: string }) => x.name === name);
            await expect(verifyJws(v.jws, bundle, opts)).rejects.toThrow();
        }
        await expect(
            signJws({
                typ: JWS_TYPES.completion,
                payload: {},
                signer,
                signedAt,
                extraHeader: { formy_low_s: false },
            }),
        ).rejects.toThrow('extra header may not set formy_low_s');
    });
});

describe('I-12 Merkle', () => {
    it('I-12 verifies empty root and inclusion proof', async () => {
        expect(await digestOf(new Uint8Array())).toBe(
            'sha-256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        );
        const leaves = [new TextEncoder().encode('a'), new TextEncoder().encode('b')];
        const root = await merkleRoot(leaves);
        const proof = await inclusionProof(leaves, 0);
        expect(root.length).toBe(32);
        expect(proof.length).toBe(1);
    });
});
