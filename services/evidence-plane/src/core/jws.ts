import { canonicalize, parseCanonical } from './json.js';
import { b64Decode, b64urlDecode, b64urlEncode } from './encoding.js';
import { sha384 } from './crypto.js';
import { derToJose, joseToDer } from './der.js';
import { EvidenceError, type JsonValue, utf8 } from './errors.js';
import {
    findKey,
    type Environment,
    type KeyPurpose,
    type TrustBundle,
    type TrustKey,
} from './trust.js';

export const JWS_TYPES = {
    manifest: 'formy-evidence-manifest+jws',
    completion: 'formy-evidence-completion+jws',
    delivery: 'formy-evidence-delivery+jws',
    root: 'formy-evidence-root+jws',
    legacyRoot: 'formy-evidence-legacy-root+jws',
} as const;
export type JwsTyp = (typeof JWS_TYPES)[keyof typeof JWS_TYPES];
export const TYP_PURPOSE: Record<JwsTyp, KeyPurpose> = {
    [JWS_TYPES.manifest]: 'manifest',
    [JWS_TYPES.completion]: 'completion',
    [JWS_TYPES.delivery]: 'completion',
    [JWS_TYPES.root]: 'inventory',
    [JWS_TYPES.legacyRoot]: 'inventory',
};
export type JwsSigner =
    | { kid: string; kind?: 'digest'; signDigest(sha384Digest: Uint8Array): Promise<Uint8Array> }
    | { kid: string; kind: 'input'; signInput(signingInput: Uint8Array): Promise<Uint8Array> };
export interface VerifyJwsOptions {
    expectedTyp?: JwsTyp;
    environment?: Environment | undefined;
}
const FORBIDDEN = new Set(['jku', 'x5u', 'x5c', 'jwk', 'crit', 'b64', 'zip']);
const RESERVED = new Set(['alg', 'kid', 'typ', 'formy_signed_at', 'formy_low_s']);
const P384_ORDER = BigInt(
    '0xffffffffffffffffffffffffffffffffffffffffffffffffc7634d81f4372ddf581a0db248b0a77aecec196accc52973',
);
const P384_HALF_ORDER = P384_ORDER >> 1n;

function toBigInt(bytes: Uint8Array): bigint {
    let v = 0n;
    for (const b of bytes) v = (v << 8n) | BigInt(b);
    return v;
}
function scalarOf(jose: Uint8Array): bigint {
    if (jose.length !== 96)
        throw new EvidenceError('invalid_jws', 'ES384 signature must be 96 bytes');
    return toBigInt(jose.subarray(48));
}
/** Whether an ES384 r||s signature has s in [1, (n-1)/2], the one form a verifier accepts when the header claims low-S. */
export function isLowS(jose: Uint8Array): boolean {
    const s = scalarOf(jose);
    return s >= 1n && s <= P384_HALF_ORDER;
}
/** The other valid signature for the same input: r || (n - s). */
export function complementS(jose: Uint8Array): Uint8Array {
    let s = P384_ORDER - scalarOf(jose);
    const out = new Uint8Array(jose);
    for (let i = 95; i >= 48; i--) {
        out[i] = Number(s & 0xffn);
        s >>= 8n;
    }
    return out;
}
export function toLowS(jose: Uint8Array): Uint8Array {
    return isLowS(jose) ? jose : complementS(jose);
}
function bufferSource(bytes: Uint8Array): ArrayBuffer {
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function asObj(v: JsonValue): Record<string, JsonValue> {
    if (!v || typeof v !== 'object' || Array.isArray(v))
        throw new EvidenceError('invalid_jws', 'expected object');
    return v;
}
function pemToDer(pem: string): Uint8Array {
    const body = pem.replace(/-----BEGIN [^-]+-----|-----END [^-]+-----|\s+/gu, '');
    return b64Decode(body);
}
function p1363ToDer(raw: Uint8Array): Uint8Array {
    return joseToDer(raw);
}

export async function signJws(args: {
    typ: JwsTyp;
    payload: JsonValue;
    signer: JwsSigner;
    signedAt: string;
    extraHeader?: Record<string, JsonValue>;
}): Promise<string> {
    for (const name of Object.keys(args.extraHeader ?? {}))
        if (RESERVED.has(name))
            throw new EvidenceError('invalid_jws', `extra header may not set ${name}`);
    const header: Record<string, JsonValue> = {
        alg: 'ES384',
        kid: args.signer.kid,
        typ: args.typ,
        formy_signed_at: args.signedAt,
        formy_low_s: true,
        ...(args.extraHeader ?? {}),
    };
    const h = b64urlEncode(canonicalize(header));
    const p = b64urlEncode(canonicalize(args.payload));
    const input = utf8.encode(`${h}.${p}`);
    const der =
        args.signer.kind === 'input'
            ? await args.signer.signInput(input)
            : await args.signer.signDigest(await sha384(input));
    return `${h}.${p}.${b64urlEncode(toLowS(derToJose(der, 48)))}`;
}

export async function createSoftwareSigner(
    kid: string,
    privateKey: CryptoKey | string,
): Promise<JwsSigner> {
    const key =
        typeof privateKey === 'string'
            ? await crypto.subtle.importKey(
                  'pkcs8',
                  bufferSource(pemToDer(privateKey)),
                  { name: 'ECDSA', namedCurve: 'P-384' },
                  false,
                  ['sign'],
              )
            : privateKey;
    return {
        kid,
        kind: 'input',
        async signInput(input: Uint8Array): Promise<Uint8Array> {
            return p1363ToDer(
                new Uint8Array(
                    await crypto.subtle.sign(
                        { name: 'ECDSA', hash: 'SHA-384' },
                        key,
                        bufferSource(input),
                    ),
                ),
            );
        },
    };
}

async function importVerifyKey(key: TrustKey): Promise<CryptoKey> {
    return crypto.subtle.importKey(
        'jwk',
        { ...key.jwk, ext: true },
        { name: 'ECDSA', namedCurve: 'P-384' },
        false,
        ['verify'],
    );
}
function checkTime(key: TrustKey, signedAt: string): void {
    const t = Date.parse(signedAt);
    if (!Number.isFinite(t)) throw new EvidenceError('invalid_jws', 'invalid signing time');
    if (Date.parse(key.not_before) > t)
        throw new EvidenceError('invalid_jws', 'signed before key validity');
    if (key.retired_at !== null && Date.parse(key.retired_at) <= t)
        throw new EvidenceError('invalid_jws', 'signed after key retirement');
    if (key.revoked_at !== null && Date.parse(key.revoked_at) <= t)
        throw new EvidenceError('invalid_jws', 'signed after key revocation');
}
export async function verifyJws(
    compact: string,
    bundle: TrustBundle,
    opts: VerifyJwsOptions = {},
): Promise<{
    header: Record<string, JsonValue>;
    payload: JsonValue;
    payloadBytes: Uint8Array;
    key: TrustKey;
}> {
    const parts = compact.split('.');
    if (parts.length !== 3)
        throw new EvidenceError('invalid_jws', 'compact JWS must have exactly 3 parts');
    const [hb, pb, sb] = parts as [string, string, string];
    const headerBytes = b64urlDecode(hb);
    const payloadBytes = b64urlDecode(pb);
    const sig = b64urlDecode(sb);
    if (sig.length !== 96)
        throw new EvidenceError('invalid_jws', 'ES384 signature must be 96 bytes');
    const header = asObj(parseCanonical(headerBytes));
    const payload = parseCanonical(payloadBytes);
    for (const f of FORBIDDEN)
        if (Object.prototype.hasOwnProperty.call(header, f))
            throw new EvidenceError('invalid_jws', `forbidden header ${f}`);
    if (header.alg !== 'ES384') throw new EvidenceError('invalid_jws', 'alg must be ES384');
    if (
        typeof header.kid !== 'string' ||
        typeof header.typ !== 'string' ||
        typeof header.formy_signed_at !== 'string'
    )
        throw new EvidenceError('invalid_jws', 'missing kid typ or formy_signed_at');
    // Signatures made before the low-S rule carry no flag and stay valid in either form.
    if (Object.prototype.hasOwnProperty.call(header, 'formy_low_s')) {
        if (header.formy_low_s !== true)
            throw new EvidenceError('invalid_jws', 'formy_low_s must be true');
        if (!isLowS(sig)) throw new EvidenceError('invalid_jws', 'high-S signature');
    }
    if (opts.expectedTyp && header.typ !== opts.expectedTyp)
        throw new EvidenceError('invalid_jws', 'unexpected typ');
    if (!(header.typ in TYP_PURPOSE)) throw new EvidenceError('invalid_jws', 'unknown typ');
    const key = findKey(bundle, header.kid);
    if (!key) throw new EvidenceError('invalid_jws', 'unknown kid');
    const purpose = TYP_PURPOSE[header.typ as JwsTyp];
    if (!key.purposes.includes(purpose))
        throw new EvidenceError('invalid_jws', 'key purpose mismatch');
    checkTime(key, header.formy_signed_at);
    const po =
        payload && typeof payload === 'object' && !Array.isArray(payload)
            ? (payload as Record<string, JsonValue>)
            : undefined;
    if (opts.environment && bundle.environment !== opts.environment)
        throw new EvidenceError('invalid_jws', 'bundle environment mismatch');
    if (po?.environment && po.environment !== bundle.environment)
        throw new EvidenceError('invalid_jws', 'payload environment mismatch');
    const ok = await crypto.subtle.verify(
        { name: 'ECDSA', hash: 'SHA-384' },
        await importVerifyKey(key),
        bufferSource(sig),
        bufferSource(utf8.encode(`${hb}.${pb}`)),
    );
    if (!ok) throw new EvidenceError('invalid_jws', 'bad signature');
    return { header, payload, payloadBytes, key };
}
