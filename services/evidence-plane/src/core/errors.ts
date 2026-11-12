export type JsonValue = null | boolean | number | string | JsonValue[] | { [k: string]: JsonValue };

export class EvidenceError extends Error {
    readonly code: string;
    readonly detail?: unknown;
    constructor(code: string, message: string, detail?: unknown) {
        super(message);
        this.name = 'EvidenceError';
        this.code = code;
        if (detail !== undefined) this.detail = detail;
    }
}

export const utf8 = new TextEncoder();
export function decodeUtf8(bytes: Uint8Array): string {
    try {
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch (e) {
        throw new EvidenceError('invalid_json', 'invalid UTF-8', e);
    }
}

export function concatBytes(parts: Uint8Array[]): Uint8Array {
    const total = parts.reduce((n, p) => n + p.length, 0);
    const out = new Uint8Array(total);
    let at = 0;
    for (const p of parts) {
        out.set(p, at);
        at += p.length;
    }
    return out;
}
