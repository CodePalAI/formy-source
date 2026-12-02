import {
    canonicalize,
    digestOf,
    digestOfObject,
    parseCanonical,
    type Digest,
    type JsonValue,
} from '../core/index.js';
import { b64Encode, b64urlEncode, fromHex, toHex } from '../core/encoding.js';
import { PlaneError } from './errors.js';

export const ENV_REGION = 'il-central-1';
export const CONTROL_KEY = { pk: 'CONTROL', sk: 'STATE' } as const;

export function iso(date: Date): string {
    return date.toISOString();
}

export function dateOnly(date: Date): string {
    return date.toISOString().slice(0, 10);
}

export function addSeconds(date: Date, seconds: number): Date {
    return new Date(date.getTime() + seconds * 1000);
}

export function addDays(date: Date, days: number): Date {
    return new Date(date.getTime() + days * 86400_000);
}

export function nextDate(date: string): string {
    return dateOnly(addDays(new Date(`${date}T00:00:00.000Z`), 1));
}

export function previousDate(date: Date): string {
    return dateOnly(
        addDays(
            new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())),
            -1,
        ),
    );
}

export function hexFromDigest(digest: string): string {
    if (!/^sha-256:[0-9a-f]{64}$/u.test(digest))
        throw new PlaneError('invalid_request', 'invalid digest');
    return digest.slice(8);
}

export function checksumHeaderFromDigest(digest: string): string {
    return b64Encode(fromHex(hexFromDigest(digest)));
}

export function archiveKeyForObject(requestId: string, digest: string): string {
    return `objects/${requestId}/${hexFromDigest(digest)}`;
}

export function intakeKey(requestId: string, digest: string): string {
    return `intake/${requestId}/${hexFromDigest(digest)}`;
}

export function canonicalB64u(value: JsonValue): string {
    return b64urlEncode(canonicalize(value));
}

export async function digestCanonical(value: JsonValue): Promise<Digest> {
    return digestOfObject(value);
}

export async function digestBytes(bytes: Uint8Array): Promise<Digest> {
    return digestOf(bytes);
}

export function parseCanonicalBytes(bytes: Uint8Array): JsonValue {
    return parseCanonical(bytes);
}

export function asString(value: JsonValue | undefined, name: string): string {
    if (typeof value !== 'string')
        throw new PlaneError('invalid_request', `${name} must be string`);
    return value;
}

export function asInteger(value: JsonValue | undefined, name: string): number {
    if (!Number.isSafeInteger(value as number))
        throw new PlaneError('invalid_request', `${name} must be integer`);
    return value as number;
}

export function asObject(value: JsonValue | undefined, name: string): Record<string, JsonValue> {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        throw new PlaneError('invalid_request', `${name} must be object`);
    return value as Record<string, JsonValue>;
}

export function compactDigestOfJws(compact: string): Promise<Digest> {
    return digestOf(new TextEncoder().encode(compact));
}

export function rootHexDigest(root: Uint8Array): Digest {
    return `sha-256:${toHex(root)}`;
}
