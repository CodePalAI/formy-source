import { GetPublicKeyCommand, KMSClient, SignCommand } from '@aws-sdk/client-kms';
import type { Environment, KeyPurpose, TrustBundle, TrustKey } from '../../core/trust.js';
import { computeKid, spkiToJwk } from '../../core/trust.js';
import type { JwsSigner } from '../../core/jws.js';

interface KeyConfig {
    purposes: KeyPurpose[];
    key_id: string;
    status: 'active' | 'retired' | 'revoked';
    created_month: string;
    retired_at?: string | null;
    revoked_at?: string | null;
}

export class KmsKeys {
    private healthCache?: { at: number; healthy: boolean };
    private constructor(
        private readonly client: KMSClient,
        private readonly environment: Environment,
        private readonly keys: (TrustKey & { keyId: string; status: KeyConfig['status'] })[],
        private readonly now: () => number,
    ) {}

    static async fromEnv(
        environment: Environment,
        client = new KMSClient({}),
        now: () => number = Date.now,
    ): Promise<KmsKeys> {
        const raw = process.env.PLANE_KEYS;
        if (!raw) throw new Error('PLANE_KEYS is required');
        const config = JSON.parse(raw) as Record<string, KeyConfig>;
        const keys: (TrustKey & { keyId: string; status: KeyConfig['status'] })[] = [];
        for (const entry of Object.values(config)) {
            const publicKey = await client.send(new GetPublicKeyCommand({ KeyId: entry.key_id }));
            if (!publicKey.PublicKey) throw new Error(`KMS key ${entry.key_id} has no public key`);
            const spki = new Uint8Array(publicKey.PublicKey);
            for (const purpose of entry.purposes) {
                if (entry.status === 'retired' && !entry.retired_at)
                    throw new Error('retired key missing retired_at');
                if (entry.status === 'revoked' && !entry.revoked_at)
                    throw new Error('revoked key missing revoked_at');
                keys.push({
                    kid: await computeKid(environment, purpose, entry.created_month, spki),
                    purposes: [purpose],
                    jwk: spkiToJwk(spki),
                    not_before: `${entry.created_month}-01T00:00:00.000Z`,
                    retired_at: entry.retired_at ?? null,
                    revoked_at: entry.revoked_at ?? null,
                    keyId: entry.key_id,
                    status: entry.status,
                });
            }
        }
        return new KmsKeys(client, environment, keys, now);
    }

    async signerFor(purpose: KeyPurpose): Promise<JwsSigner> {
        const active = this.keys.filter(
            (k) => k.status === 'active' && k.purposes.includes(purpose),
        );
        if (active.length === 0) throw new Error(`no active KMS key for ${purpose}`);
        // Verifiers reject a signature made before the key's not_before (the
        // first day of the month in its name). Signing earlier would create
        // evidence that can never be verified, so fail instead.
        const now = this.now();
        const key = active.find((k) => Date.parse(k.not_before) <= now);
        if (!key) {
            const validFrom = active.map((k) => k.not_before).sort()[0];
            throw new Error(`KMS key for ${purpose} is not valid until ${validFrom}`);
        }
        return {
            kid: key.kid,
            kind: 'digest',
            signDigest: async (sha384Digest: Uint8Array): Promise<Uint8Array> => {
                if (sha384Digest.byteLength !== 48)
                    throw new Error('KMS digest signer requires exactly 48 bytes');
                const output = await this.client.send(
                    new SignCommand({
                        KeyId: key.keyId,
                        Message: sha384Digest,
                        MessageType: 'DIGEST',
                        SigningAlgorithm: 'ECDSA_SHA_384',
                    }),
                );
                if (!output.Signature) throw new Error('KMS Sign returned no signature');
                return new Uint8Array(output.Signature);
            },
        };
    }

    async healthy(): Promise<boolean> {
        const now = Date.now();
        if (this.healthCache && now - this.healthCache.at < 5 * 60 * 1000)
            return this.healthCache.healthy;
        try {
            const fresh = await Promise.all(
                this.keys.map(async (key) => {
                    const out = await this.client.send(
                        new GetPublicKeyCommand({ KeyId: key.keyId }),
                    );
                    if (!out.PublicKey) return false;
                    return (
                        JSON.stringify(spkiToJwk(new Uint8Array(out.PublicKey))) ===
                        JSON.stringify(key.jwk)
                    );
                }),
            );
            this.healthCache = { at: now, healthy: fresh.every(Boolean) };
            return this.healthCache.healthy;
        } catch {
            this.healthCache = { at: now, healthy: false };
            return false;
        }
    }

    async publicBundle(): Promise<TrustBundle> {
        const issuedAt = this.keys
            .flatMap((key) => [key.not_before, key.retired_at, key.revoked_at])
            .filter((value): value is string => typeof value === 'string')
            .sort()
            .at(-1);
        return {
            type: 'formy.evidence.trust-bundle/v1',
            environment: this.environment,
            issued_at: issuedAt ?? '1970-01-01T00:00:00.000Z',
            keys: this.keys.map(({ keyId: _keyId, status: _status, ...key }) => key),
        };
    }
}
