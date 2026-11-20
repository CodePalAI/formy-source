import { EvidenceError } from './errors.js';

function readLen(der: Uint8Array, p: { i: number }): number {
    const b = der[p.i++];
    if (b === undefined) throw new EvidenceError('invalid_der', 'truncated length');
    if (b < 0x80) return b;
    const n = b & 0x7f;
    if (n === 0 || n > 2) throw new EvidenceError('invalid_der', 'invalid length form');
    if (p.i + n > der.length) throw new EvidenceError('invalid_der', 'truncated length');
    let len = 0;
    for (let j = 0; j < n; j++) len = (len << 8) | der[p.i++]!;
    if (len < 0x80) throw new EvidenceError('invalid_der', 'non-minimal length');
    return len;
}
function derIntToFixed(der: Uint8Array, p: { i: number }, size: number): Uint8Array {
    if (der[p.i++] !== 0x02) throw new EvidenceError('invalid_der', 'expected integer');
    const len = readLen(der, p);
    const start = p.i;
    p.i += len;
    if (len === 0 || p.i > der.length) throw new EvidenceError('invalid_der', 'bad integer length');
    let v = der.slice(start, start + len);
    if ((v[0]! & 0x80) !== 0) throw new EvidenceError('invalid_der', 'negative integer');
    if (v.length > 1 && v[0] === 0 && (v[1]! & 0x80) === 0)
        throw new EvidenceError('invalid_der', 'non-minimal integer');
    if (v[0] === 0) v = v.slice(1);
    if (v.length > size) throw new EvidenceError('invalid_der', 'integer too large');
    const out = new Uint8Array(size);
    out.set(v, size - v.length);
    return out;
}
export function derToJose(der: Uint8Array, size = 48): Uint8Array {
    const p = { i: 0 };
    if (der[p.i++] !== 0x30) throw new EvidenceError('invalid_der', 'expected sequence');
    const len = readLen(der, p);
    if (p.i + len !== der.length)
        throw new EvidenceError('invalid_der', 'sequence length mismatch');
    const r = derIntToFixed(der, p, size);
    const s = derIntToFixed(der, p, size);
    if (p.i !== der.length) throw new EvidenceError('invalid_der', 'trailing bytes');
    const out = new Uint8Array(size * 2);
    out.set(r);
    out.set(s, size);
    return out;
}
function fixedToDerInt(v: Uint8Array): Uint8Array {
    let i = 0;
    while (i < v.length - 1 && v[i] === 0) i++;
    let body = v.slice(i);
    if ((body[0]! & 0x80) !== 0) {
        const b = new Uint8Array(body.length + 1);
        b.set(body, 1);
        body = b;
    }
    return new Uint8Array([0x02, body.length, ...body]);
}
export function joseToDer(raw: Uint8Array): Uint8Array {
    if (raw.length % 2 !== 0 || raw.length === 0)
        throw new EvidenceError('invalid_signature', 'JOSE signature must be r||s');
    const size = raw.length / 2;
    const r = fixedToDerInt(raw.slice(0, size));
    const s = fixedToDerInt(raw.slice(size));
    const len = r.length + s.length;
    if (len < 128) return new Uint8Array([0x30, len, ...r, ...s]);
    return new Uint8Array([0x30, 0x81, len, ...r, ...s]);
}
