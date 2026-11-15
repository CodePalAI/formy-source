import { KMSClient, GetPublicKeyCommand } from '@aws-sdk/client-kms';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import {
    canonicalize,
    computeKid,
    spkiToJwk,
    type Environment,
    type KeyPurpose,
} from '../core/index.js';

export interface KmsLike {
    send(
        cmd: GetPublicKeyCommand,
    ): Promise<{ PublicKey?: Uint8Array; KeySpec?: string; KeyUsage?: string }>;
}
export async function buildTrustBundle(args: {
    environment: Environment;
    keysFile: string;
    at?: string | undefined;
    kms?: KmsLike;
    outDir?: string;
}): Promise<object> {
    const raw = JSON.parse(await readFile(args.keysFile, 'utf8')) as Record<
        string,
        {
            purposes: KeyPurpose[];
            key_id: string;
            status: 'active' | 'retired' | 'revoked';
            created_month: string;
        }
    >;
    const kms = args.kms ?? new KMSClient({});
    const keys = [];
    for (const [name, k] of Object.entries(raw).sort(([a], [b]) => a.localeCompare(b))) {
        if ((k.status === 'retired' || k.status === 'revoked') && !args.at)
            throw new Error('--at required for retired/revoked keys');
        const pub = await kms.send(new GetPublicKeyCommand({ KeyId: k.key_id }));
        if (pub.KeySpec !== 'ECC_NIST_P384' || pub.KeyUsage !== 'SIGN_VERIFY' || !pub.PublicKey)
            throw new Error(`bad KMS key ${name}`);
        for (const purpose of k.purposes)
            keys.push({
                kid: await computeKid(args.environment, purpose, k.created_month, pub.PublicKey),
                purposes: [purpose],
                jwk: spkiToJwk(pub.PublicKey),
                not_before: `${k.created_month}-01T00:00:00.000Z`,
                retired_at: k.status === 'retired' ? args.at! : null,
                revoked_at: k.status === 'revoked' ? args.at! : null,
            });
    }
    // The same rule the plane uses for GET /v1/trust-bundle, so the pinned file
    // is byte-identical to what the plane serves and rebuilding with unchanged
    // keys produces no diff.
    const issued =
        keys
            .flatMap((key) => [key.not_before, key.retired_at, key.revoked_at])
            .filter((value): value is string => typeof value === 'string')
            .sort()
            .at(-1) ?? '1970-01-01T00:00:00.000Z';
    const bundle = {
        type: 'formy.evidence.trust-bundle/v1',
        environment: args.environment,
        issued_at: issued,
        keys,
    };
    const outDir = args.outDir ?? 'trust';
    await mkdir(outDir, { recursive: true });
    await writeFile(`${outDir}/${args.environment}.json`, canonicalize(bundle as never));
    return bundle;
}
async function main() {
    const a = process.argv.slice(2);
    let environment: Environment | undefined, keysFile: string | undefined, at: string | undefined;
    for (let i = 0; i < a.length; i++) {
        if (a[i] === '--environment') environment = a[++i] as Environment;
        else if (a[i] === '--keys-file') keysFile = a[++i];
        else if (a[i] === '--at') at = a[++i];
    }
    if (!environment || !keysFile)
        throw new Error('usage: --environment <env> --keys-file <json> [--at time]');
    await buildTrustBundle({ environment, keysFile, at });
}
if (import.meta.url === `file://${process.argv[1]}`)
    main().catch((e) => {
        console.error(e);
        process.exit(1);
    });
