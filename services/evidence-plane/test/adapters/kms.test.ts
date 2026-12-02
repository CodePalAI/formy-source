import { describe, expect, it } from 'vitest';
import { mockClient } from 'aws-sdk-client-mock';
import { GetPublicKeyCommand, KMSClient, SignCommand } from '@aws-sdk/client-kms';
import { KmsKeys } from '../../src/adapters/aws/kms.js';
import { fromHex } from '../../src/core/encoding.js';
import { SPKI_P384_PREFIX_HEX } from '../../src/core/trust.js';

const kms = mockClient(KMSClient);

describe('KMS key adapter', () => {
    it('calls Sign with a 48 byte DIGEST and ECDSA_SHA_384', async () => {
        kms.reset();
        const spki = new Uint8Array([
            ...fromHex(SPKI_P384_PREFIX_HEX),
            4,
            ...new Uint8Array(96).fill(1),
        ]);
        process.env.PLANE_KEYS = JSON.stringify({
            'manifest-2026-09': {
                purposes: ['manifest'],
                key_id: 'arn:test',
                status: 'active',
                created_month: '2026-09',
            },
        });
        kms.on(GetPublicKeyCommand).resolves({ PublicKey: spki });
        kms.on(SignCommand).resolves({ Signature: new Uint8Array([48, 0]) });
        const keys = await KmsKeys.fromEnv('test', new KMSClient({}));
        const signer = await keys.signerFor('manifest');
        if (signer.kind !== 'digest' && signer.kind !== undefined)
            throw new Error('expected digest signer');
        await signer.signDigest(new Uint8Array(48));
        const call = kms.commandCalls(SignCommand)[0]?.args[0].input;
        expect(call?.MessageType).toBe('DIGEST');
        expect(call?.SigningAlgorithm).toBe('ECDSA_SHA_384');
        expect(call?.Message?.byteLength).toBe(48);
        await expect(signer.signDigest(new Uint8Array(47))).rejects.toThrow(/48 bytes/);
    });

    it('refuses to sign before the key month begins, since verifiers would reject it', async () => {
        kms.reset();
        const spki = new Uint8Array([
            ...fromHex(SPKI_P384_PREFIX_HEX),
            4,
            ...new Uint8Array(96).fill(1),
        ]);
        process.env.PLANE_KEYS = JSON.stringify({
            'manifest-2026-10': {
                purposes: ['manifest'],
                key_id: 'arn:test',
                status: 'active',
                created_month: '2026-10',
            },
        });
        kms.on(GetPublicKeyCommand).resolves({ PublicKey: spki });
        kms.on(SignCommand).resolves({ Signature: new Uint8Array([48, 0]) });
        const early = await KmsKeys.fromEnv('test', new KMSClient({}), () =>
            Date.parse('2026-09-30T23:59:59.999Z'),
        );
        await expect(early.signerFor('manifest')).rejects.toThrow(
            'KMS key for manifest is not valid until 2026-10-01T00:00:00.000Z',
        );
        expect(kms.commandCalls(SignCommand)).toHaveLength(0);

        const onTime = await KmsKeys.fromEnv('test', new KMSClient({}), () =>
            Date.parse('2026-10-01T00:00:00.000Z'),
        );
        await expect(onTime.signerFor('manifest')).resolves.toMatchObject({ kind: 'digest' });
    });

    it('signs with a valid key while a future-month key overlaps it', async () => {
        kms.reset();
        const spki = new Uint8Array([
            ...fromHex(SPKI_P384_PREFIX_HEX),
            4,
            ...new Uint8Array(96).fill(1),
        ]);
        process.env.PLANE_KEYS = JSON.stringify({
            'manifest-2026-09': {
                purposes: ['manifest'],
                key_id: 'arn:current',
                status: 'active',
                created_month: '2026-09',
            },
            'manifest-2026-10': {
                purposes: ['manifest'],
                key_id: 'arn:next',
                status: 'active',
                created_month: '2026-10',
            },
        });
        kms.on(GetPublicKeyCommand).resolves({ PublicKey: spki });
        kms.on(SignCommand).resolves({ Signature: new Uint8Array([48, 0]) });
        const keys = await KmsKeys.fromEnv('test', new KMSClient({}), () =>
            Date.parse('2026-09-24T12:00:00.000Z'),
        );
        const signer = await keys.signerFor('manifest');
        if (signer.kind !== 'digest') throw new Error('expected digest signer');
        await signer.signDigest(new Uint8Array(48));
        expect(kms.commandCalls(SignCommand)[0]?.args[0].input.KeyId).toBe('arn:current');
    });
});
