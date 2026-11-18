import { canonicalize } from './json.js';
import { EvidenceError, type JsonValue } from './errors.js';
function bufferSource(bytes: Uint8Array): ArrayBuffer {
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}
import { fromHex, toHex } from './encoding.js';

export type Digest = `sha-256:${string}`;

async function subtleDigest(name: 'SHA-256' | 'SHA-384', bytes: Uint8Array): Promise<Uint8Array> {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) throw new EvidenceError('crypto_unavailable', 'WebCrypto subtle is unavailable');
    return new Uint8Array(await subtle.digest(name, bufferSource(bytes)));
}
export const sha256 = (b: Uint8Array): Promise<Uint8Array> => subtleDigest('SHA-256', b);
export const sha384 = (b: Uint8Array): Promise<Uint8Array> => subtleDigest('SHA-384', b);
export async function digestOf(bytes: Uint8Array): Promise<Digest> {
    return `sha-256:${toHex(await sha256(bytes))}`;
}
export async function digestOfObject(v: JsonValue): Promise<Digest> {
    return digestOf(canonicalize(v));
}
export function isDigest(x: unknown): x is Digest {
    return typeof x === 'string' && /^sha-256:[0-9a-f]{64}$/u.test(x);
}
export function digestBytes(d: Digest): Uint8Array {
    if (!isDigest(d)) throw new EvidenceError('invalid_digest', 'invalid digest');
    return fromHex(d.slice(8));
}
