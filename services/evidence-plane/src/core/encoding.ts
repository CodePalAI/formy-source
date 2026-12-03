import { EvidenceError } from './errors.js';

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function encodeAlphabet(bytes: Uint8Array, alphabet: string, pad: boolean): string {
    let out = '';
    for (let i = 0; i < bytes.length; i += 3) {
        const a = bytes[i]!;
        const b = i + 1 < bytes.length ? bytes[i + 1]! : 0;
        const c = i + 2 < bytes.length ? bytes[i + 2]! : 0;
        out += alphabet[a >> 2];
        out += alphabet[((a & 3) << 4) | (b >> 4)];
        out += i + 1 < bytes.length ? alphabet[((b & 15) << 2) | (c >> 6)] : pad ? '=' : '';
        out += i + 2 < bytes.length ? alphabet[c & 63] : pad ? '=' : '';
    }
    return out;
}

function decodeAlphabet(text: string, alphabet: string, padded: boolean): Uint8Array {
    if (padded) {
        if (text.length % 4 !== 0)
            throw new EvidenceError(
                'invalid_base64',
                'padded base64 length must be divisible by 4',
            );
        const firstPad = text.indexOf('=');
        if (firstPad !== -1 && !/^=+$/.test(text.slice(firstPad)))
            throw new EvidenceError('invalid_base64', 'padding must be terminal');
        if ((text.match(/=/g)?.length ?? 0) > 2)
            throw new EvidenceError('invalid_base64', 'too much padding');
    } else {
        if (text.includes('='))
            throw new EvidenceError('invalid_base64url', 'base64url must be unpadded');
        if (text.length % 4 === 1)
            throw new EvidenceError('invalid_base64url', 'invalid base64url length');
    }
    const clean = padded ? text.replace(/=+$/, '') : text;
    const values: number[] = [];
    for (const ch of clean) {
        const v = alphabet.indexOf(ch);
        if (v < 0)
            throw new EvidenceError(
                padded ? 'invalid_base64' : 'invalid_base64url',
                'invalid alphabet',
            );
        values.push(v);
    }
    const outLen = Math.floor((values.length * 6) / 8);
    const out = new Uint8Array(outLen);
    let buffer = 0,
        bits = 0,
        at = 0;
    for (const v of values) {
        buffer = (buffer << 6) | v;
        bits += 6;
        while (bits >= 8) {
            bits -= 8;
            out[at++] = (buffer >> bits) & 255;
        }
    }
    if (bits > 0 && (buffer & ((1 << bits) - 1)) !== 0)
        throw new EvidenceError(
            padded ? 'invalid_base64' : 'invalid_base64url',
            'non-zero trailing bits',
        );
    return out;
}

export const b64urlEncode = (bytes: Uint8Array): string => encodeAlphabet(bytes, B64URL, false);
export const b64urlDecode = (text: string): Uint8Array => decodeAlphabet(text, B64URL, false);
export const b64Encode = (bytes: Uint8Array): string => encodeAlphabet(bytes, B64, true);
export const b64Decode = (text: string): Uint8Array => decodeAlphabet(text, B64, true);

export function toHex(bytes: Uint8Array): string {
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
export function fromHex(hex: string): Uint8Array {
    if (!/^(?:[0-9a-f]{2})*$/u.test(hex))
        throw new EvidenceError('invalid_hex', 'hex must be lowercase even length');
    const out = new Uint8Array(hex.length / 2);
    for (let i = 0; i < out.length; i++) out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    return out;
}
