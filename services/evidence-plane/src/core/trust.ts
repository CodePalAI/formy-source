import { EvidenceError, type JsonValue } from './errors.js';
import { b64urlDecode, b64urlEncode, fromHex, toHex } from './encoding.js';
import { sha256 } from './crypto.js';

export type Environment = 'production' | 'staging' | 'development' | 'test';
export type KeyPurpose = 'manifest' | 'completion' | 'inventory';
export interface TrustKey {
    kid: string;
    purposes: KeyPurpose[];
    jwk: { kty: 'EC'; crv: 'P-384'; x: string; y: string };
    not_before: string;
    retired_at: string | null;
    revoked_at: string | null;
}
export interface TrustBundle {
    type: 'formy.evidence.trust-bundle/v1';
    environment: Environment;
    issued_at: string;
    keys: TrustKey[];
}
export const ENVIRONMENTS = ['production', 'staging', 'development', 'test'] as const;
export const PURPOSES = ['manifest', 'completion', 'inventory'] as const;
export const SPKI_P384_PREFIX_HEX = '3076301006072a8648ce3d020106052b81040022036200';

function obj(v: JsonValue): Record<string, JsonValue> {
    if (!v || typeof v !== 'object' || Array.isArray(v))
        throw new EvidenceError('invalid_schema', 'expected object');
    return v;
}
function str(o: Record<string, JsonValue>, k: string): string {
    if (typeof o[k] !== 'string') throw new EvidenceError('invalid_schema', `expected string ${k}`);
    return o[k];
}
export function parseTrustBundle(v: JsonValue): TrustBundle {
    const o = obj(v);
    if (str(o, 'type') !== 'formy.evidence.trust-bundle/v1')
        throw new EvidenceError('invalid_schema', 'bad trust bundle type');
    const environment = str(o, 'environment') as Environment;
    if (!ENVIRONMENTS.includes(environment))
        throw new EvidenceError('invalid_schema', 'bad environment');
    const keysV = o.keys;
    if (!Array.isArray(keysV)) throw new EvidenceError('invalid_schema', 'keys must be array');
    const keys = keysV.map((kv): TrustKey => {
        const ko = obj(kv);
        const jwko = obj(ko.jwk as JsonValue);
        const purposesV = ko.purposes;
        if (!Array.isArray(purposesV) || purposesV.length === 0)
            throw new EvidenceError('invalid_schema', 'bad purposes');
        const purposes = purposesV.map((p) => {
            if (typeof p !== 'string' || !PURPOSES.includes(p as KeyPurpose))
                throw new EvidenceError('invalid_schema', 'bad purpose');
            return p as KeyPurpose;
        });
        const k: TrustKey = {
            kid: str(ko, 'kid'),
            purposes,
            jwk: { kty: 'EC', crv: 'P-384', x: str(jwko, 'x'), y: str(jwko, 'y') },
            not_before: str(ko, 'not_before'),
            retired_at: ko.retired_at === null ? null : str(ko, 'retired_at'),
            revoked_at: ko.revoked_at === null ? null : str(ko, 'revoked_at'),
        };
        if (jwko.kty !== 'EC' || jwko.crv !== 'P-384')
            throw new EvidenceError('invalid_schema', 'bad jwk');
        b64urlDecode(k.jwk.x);
        b64urlDecode(k.jwk.y);
        return k;
    });
    return {
        type: 'formy.evidence.trust-bundle/v1',
        environment,
        issued_at: str(o, 'issued_at'),
        keys,
    };
}
export async function computeKid(
    environment: Environment,
    purpose: KeyPurpose,
    yyyyMm: string,
    spkiDer: Uint8Array,
): Promise<string> {
    return `fmy-${environment}-${purpose}-${yyyyMm}-${toHex(await sha256(spkiDer)).slice(0, 8)}`;
}
export function jwkToSpki(jwk: TrustKey['jwk']): Uint8Array {
    if (jwk.kty !== 'EC' || jwk.crv !== 'P-384')
        throw new EvidenceError('invalid_jwk', 'expected P-384 EC JWK');
    const x = b64urlDecode(jwk.x),
        y = b64urlDecode(jwk.y);
    if (x.length !== 48 || y.length !== 48)
        throw new EvidenceError('invalid_jwk', 'P-384 coordinates must be 48 bytes');
    const prefix = fromHex(SPKI_P384_PREFIX_HEX);
    const out = new Uint8Array(prefix.length + 1 + 96);
    out.set(prefix);
    out[prefix.length] = 4;
    out.set(x, prefix.length + 1);
    out.set(y, prefix.length + 49);
    return out;
}
export function spkiToJwk(spkiDer: Uint8Array): TrustKey['jwk'] {
    const prefix = fromHex(SPKI_P384_PREFIX_HEX);
    if (
        spkiDer.length !== prefix.length + 97 ||
        prefix.some((b, i) => b !== spkiDer[i]) ||
        spkiDer[prefix.length] !== 4
    )
        throw new EvidenceError('invalid_spki', 'expected P-384 SPKI');
    return {
        kty: 'EC',
        crv: 'P-384',
        x: b64urlEncode(spkiDer.slice(prefix.length + 1, prefix.length + 49)),
        y: b64urlEncode(spkiDer.slice(prefix.length + 49)),
    };
}
export function findKey(bundle: TrustBundle, kid: string): TrustKey | undefined {
    return bundle.keys.find((k) => k.kid === kid);
}
