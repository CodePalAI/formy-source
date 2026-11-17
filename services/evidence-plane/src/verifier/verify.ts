import { unzipSync } from 'fflate';
import {
    b64urlDecode,
    digestOf,
    fromHex,
    JWS_TYPES,
    parseCanonical,
    parseTrustBundle,
    type TrustBundle,
    validateApprovalInput,
    validateArchiveReceipt,
    validateCompletion,
    validateConsentEvent,
    validateDelivery,
    validateFormDefinition,
    validateInclusionProof,
    validateInventoryRoot,
    validateManifest,
    verifyInclusion,
    verifyJws,
    digestBytes,
    merkleRoot,
    canonicalize,
    type JsonValue,
} from '../core/index.js';

export interface VerificationCheck {
    id: string;
    ok: boolean;
    message_he: string;
    message_en: string;
    detail?: unknown;
}
export interface VerificationResult {
    ok: boolean;
    verdict: 'verified' | 'verified_unanchored' | 'failed' | 'test_material';
    environment?: string;
    completion_id?: string;
    request_id?: string;
    workspace_id?: string;
    profile?: string;
    form?: { id?: string; title?: string };
    recorded_at?: string;
    decided_at?: string;
    checks: VerificationCheck[];
    objects: {
        role: string;
        name?: string;
        media_type: string;
        bytes: number;
        digest: string;
        ok: boolean;
    }[];
    inventory: { present: boolean; verified: boolean; date?: string; tree_size?: number };
    delivery: { present: boolean; verified: boolean };
    warnings: string[];
}
export interface VerifyPackageOptions {
    bundles: TrustBundle[];
    expectEnvironment?: 'production' | 'staging' | 'development' | 'test' | undefined;
    now?: Date;
}
const okHe = 'התיעוד לא השתנה מאז ש-Formy חתמה עליו';
const okEn = 'The evidence has not changed since Formy sealed it';
function result(): VerificationResult {
    return {
        ok: false,
        verdict: 'failed',
        checks: [],
        objects: [],
        inventory: { present: false, verified: false },
        delivery: { present: false, verified: false },
        warnings: [],
    };
}
function add(
    r: VerificationResult,
    id: string,
    ok: boolean,
    en: string,
    he = ok ? okHe : 'בדיקה נכשלה',
    detail?: unknown,
): void {
    const c: VerificationCheck = { id, ok, message_he: he, message_en: en };
    if (detail !== undefined) c.detail = detail;
    r.checks.push(c);
}
function isSafePath(p: string): boolean {
    return !!p && !p.startsWith('/') && !p.includes('..') && !p.includes('\\') && !p.includes('\0');
}

function u16(b: Uint8Array, o: number): number {
    return b[o]! | (b[o + 1]! << 8);
}
function u32(b: Uint8Array, o: number): number {
    return (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0;
}
function inspectZipEntries(
    zip: Uint8Array,
): { name: string; compressed: number; uncompressed: number }[] {
    let eocd = -1;
    const min = Math.max(0, zip.length - 66000);
    for (let i = zip.length - 22; i >= min; i--)
        if (u32(zip, i) === 0x06054b50) {
            eocd = i;
            break;
        }
    if (eocd < 0) throw new Error('missing ZIP central directory');
    const count = u16(zip, eocd + 10);
    const cdOffset = u32(zip, eocd + 16);
    const out: { name: string; compressed: number; uncompressed: number }[] = [];
    let p = cdOffset;
    for (let i = 0; i < count; i++) {
        if (u32(zip, p) !== 0x02014b50) throw new Error('bad ZIP central directory');
        const compressed = u32(zip, p + 20),
            uncompressed = u32(zip, p + 24);
        if (compressed === 0xffffffff || uncompressed === 0xffffffff)
            throw new Error('ZIP64 not supported');
        const nl = u16(zip, p + 28),
            el = u16(zip, p + 30),
            cl = u16(zip, p + 32);
        const name = new TextDecoder('utf-8', { fatal: true }).decode(
            zip.slice(p + 46, p + 46 + nl),
        );
        out.push({ name, compressed, uncompressed });
        p += 46 + nl + el + cl;
    }
    return out;
}

function allowedPath(p: string): boolean {
    return (
        p === 'README.txt' ||
        p === 'package.json' ||
        p === 'completion.jws' ||
        p === 'manifest.jws' ||
        p === 'delivery.jws' ||
        p === 'certificate.pdf' ||
        p === 'inventory/proof.json' ||
        p === 'inventory/root.jws' ||
        /^receipts\/[0-9a-f]{64}\.json$/u.test(p) ||
        /^objects\/[0-9a-f]{64}\.[A-Za-z0-9]+$/u.test(p)
    );
}
function bundleFor(bundles: TrustBundle[], env: string | undefined): TrustBundle | undefined {
    return bundles.find((b) => !env || b.environment === env) ?? bundles[0];
}
function jwsEnvOpt(expect: VerifyPackageOptions['expectEnvironment'], actual: string | undefined) {
    return expect === 'production' && actual !== 'production' ? undefined : expect;
}
async function digestMatch(bytes: Uint8Array, expected: string): Promise<boolean> {
    return (await digestOf(bytes)) === expected;
}
function payloadPart(jws: string): Uint8Array {
    const p = jws.split('.')[1];
    if (!p) throw new Error('bad jws');
    return b64urlDecode(p);
}

export async function verifyPackage(
    zipBytes: Uint8Array,
    opts: VerifyPackageOptions,
): Promise<VerificationResult> {
    const r = result();
    let files: Record<string, Uint8Array>;
    try {
        const central = inspectZipEntries(zipBytes);
        const seenCentral = new Set<string>();
        for (const e of central) {
            if (seenCentral.has(e.name)) throw new Error(`duplicate ${e.name}`);
            seenCentral.add(e.name);
            if (e.uncompressed > 0 && e.uncompressed / Math.max(e.compressed, 1) > 100)
                throw new Error(`excessive compression ratio ${e.name}`);
        }
        files = unzipSync(zipBytes);
        const names = Object.keys(files).sort();
        add(r, 'zip-open', true, 'ZIP can be opened', 'אפשר לפתוח את קובץ ה-ZIP');
        const seen = new Set<string>();
        let total = 0;
        for (const name of names) {
            const bytes = files[name]!;
            total += bytes.length;
            if (seen.has(name)) throw new Error(`duplicate ${name}`);
            seen.add(name);
            if (!isSafePath(name)) throw new Error(`unsafe path ${name}`);
            if (!allowedPath(name)) throw new Error(`unexpected path ${name}`);
            if (bytes.length > 30 * 1024 * 1024) throw new Error(`oversized entry ${name}`);
        }
        if (names.length > 200) throw new Error('too many entries');
        if (total > 200 * 1024 * 1024) throw new Error('package too large');
        add(r, 'zip-safety', true, 'ZIP paths and sizes are safe', 'נתיבי וגודלי ZIP בטוחים');
    } catch (e) {
        add(
            r,
            'zip-safety',
            false,
            'ZIP is unsafe or unreadable',
            'קובץ ZIP לא תקין או לא בטוח',
            String(e),
        );
        return r;
    }
    try {
        const completionBytes = files['completion.jws'];
        if (!completionBytes) throw new Error('missing completion.jws');
        const completionCompact = new TextDecoder().decode(completionBytes);
        const earlyPayload = parseCanonical(payloadPart(completionCompact));
        const earlyObj = earlyPayload as Record<string, JsonValue>;
        const env = typeof earlyObj.environment === 'string' ? earlyObj.environment : undefined;
        if (env) r.environment = env;
        const bundle = bundleFor(opts.bundles, env);
        if (!bundle)
            throw new Error(
                env === 'production'
                    ? 'no production keys pinned in this build'
                    : 'no trust bundle',
            );
        const cv = await verifyJws(completionCompact, bundle, {
            expectedTyp: JWS_TYPES.completion,
            environment: jwsEnvOpt(opts.expectEnvironment, env),
        });
        validateCompletion(cv.payload);
        const C = cv.payload as Record<string, JsonValue>;
        r.completion_id = C.completion_id as string;
        r.request_id = C.request_id as string;
        r.workspace_id = C.workspace_id as string;
        r.profile = C.profile as string;
        if (typeof cv.header.formy_decided_at === 'string')
            r.decided_at = cv.header.formy_decided_at;
        add(
            r,
            'C-signature',
            true,
            'Completion certificate signature is valid',
            'חתימת אישור ההשלמה תקינה',
        );
        const manifestJwsBytes = files['manifest.jws'];
        if (!manifestJwsBytes) throw new Error('missing manifest.jws');
        const manifestCompact = new TextDecoder().decode(manifestJwsBytes);
        const mv = await verifyJws(manifestCompact, bundle, {
            expectedTyp: JWS_TYPES.manifest,
            environment: jwsEnvOpt(opts.expectEnvironment, env),
        });
        validateManifest(mv.payload);
        const M = mv.payload as Record<string, JsonValue>;
        add(
            r,
            'M-S-signature',
            true,
            'Manifest attestation signature is valid',
            'חתימת רשימת הראיות תקינה',
        );
        add(
            r,
            'C-manifest-attestation',
            await digestMatch(manifestJwsBytes, C.manifest_attestation as string),
            'Completion commits to the manifest signature',
        );
        add(
            r,
            'C-manifest-digest',
            await digestMatch(mv.payloadBytes, C.manifest as string),
            'Completion commits to the manifest payload',
        );
        if (
            C.environment !== M.environment ||
            C.request_id !== M.request_id ||
            C.workspace_id !== M.workspace_id
        )
            throw new Error('environment/request/workspace mismatch');
        add(r, 'environment-consistent', true, 'Environment is consistent');
        const objects = M.objects as Record<string, JsonValue>[];
        for (const obj of objects) {
            const digest = obj.digest as string;
            const hex = digest.slice(8);
            const found = Object.entries(files).find(([p]) => p.startsWith(`objects/${hex}.`));
            const ok =
                !!found && found[1].length === obj.bytes && (await digestMatch(found[1], digest));
            r.objects.push({
                role: obj.role as string,
                ...(typeof obj.name === 'string' ? { name: obj.name } : {}),
                media_type: obj.media_type as string,
                bytes: obj.bytes as number,
                digest,
                ok,
            });
            add(
                r,
                `object-${obj.role as string}-${hex.slice(0, 8)}`,
                ok,
                `Object ${obj.role as string} is present with matching digest`,
            );
        }
        const Pentry = objects.find((o) => o.role === 'approval-input');
        const Aentry = objects.find((o) => o.role === 'consent-event');
        const Fentry = objects.find((o) => o.role === 'form-definition');
        if (!Pentry || !Aentry || !Fentry) throw new Error('missing core objects');
        const getObjBytes = (d: string): Uint8Array =>
            Object.entries(files).find(([p]) => p.startsWith(`objects/${d.slice(8)}.`))?.[1] ??
            new Uint8Array();
        const Pbytes = getObjBytes(Pentry.digest as string),
            Abytes = getObjBytes(Aentry.digest as string),
            Fbytes = getObjBytes(Fentry.digest as string);
        const P = parseCanonical(Pbytes) as Record<string, JsonValue>;
        const A = parseCanonical(Abytes) as Record<string, JsonValue>;
        const F = parseCanonical(Fbytes) as Record<string, JsonValue>;
        validateApprovalInput(P);
        validateConsentEvent(A);
        validateFormDefinition(F);
        r.form = {
            id: (P.form as Record<string, JsonValue>).id as string,
            title: (P.form as Record<string, JsonValue>).title as string,
        };
        r.recorded_at = A.platform_recorded_at as string;
        add(
            r,
            'P-A-digests',
            A.approval_input === Pentry.digest &&
                C.approval_input === Pentry.digest &&
                M.approval_input === Pentry.digest,
            'Approval input and consent event are bound',
        );
        add(
            r,
            'P-F-digests',
            (P.form as Record<string, JsonValue>).definition_object === Fentry.digest &&
                (await digestMatch(
                    canonicalize((F as Record<string, JsonValue>).definition as JsonValue),
                    (F as Record<string, JsonValue>).definition_digest as string,
                )),
            'Form definition is bound to the approval input',
        );
        const receiptDigests = new Set(C.receipts as string[]);
        let receiptOk = true;
        for (const rd of receiptDigests) {
            const rb = files[`receipts/${rd.slice(8)}.json`];
            if (!rb || (await digestOf(rb)) !== rd) {
                receiptOk = false;
                continue;
            }
            const R = parseCanonical(rb) as Record<string, JsonValue>;
            validateArchiveReceipt(R);
            if (R.environment !== C.environment) receiptOk = false;
        }
        add(
            r,
            'receipts',
            receiptOk && receiptDigests.size === (C.receipts as string[]).length,
            'Archive receipts match completion and object lock requirements',
        );
        const completionDigest = await digestOf(completionBytes);
        const certificateBytes = files['certificate.pdf'];
        if (files['delivery.jws']) {
            r.delivery.present = true;
            const dv = await verifyJws(new TextDecoder().decode(files['delivery.jws']), bundle, {
                expectedTyp: JWS_TYPES.delivery,
                environment: jwsEnvOpt(opts.expectEnvironment, env),
            });
            validateDelivery(dv.payload);
            const D = dv.payload as Record<string, JsonValue>;
            const problems: string[] = [];
            if (D.completion !== completionDigest) problems.push('completion digest');
            if (D.completion_id !== C.completion_id) problems.push('completion_id');
            if (D.environment !== C.environment) problems.push('environment');
            // Every object the signed delivery names must be in the package with exactly the
            // signed bytes. The certificate lives at certificate.pdf; anything else under objects/.
            const refs = D.objects as Record<string, JsonValue>[];
            const certificateRefs = refs.filter((o) => o.role === 'completion-certificate');
            if (certificateRefs.length > 1) problems.push('more than one certificate');
            if (certificateBytes && certificateRefs.length === 0)
                problems.push('certificate.pdf is not in the delivery');
            for (const ref of refs) {
                const digest = ref.digest as string;
                const isCertificate = ref.role === 'completion-certificate';
                const bytes = isCertificate
                    ? certificateBytes
                    : Object.entries(files).find(([p]) =>
                          p.startsWith(`objects/${digest.slice(8)}.`),
                      )?.[1];
                const ok =
                    !!bytes &&
                    bytes.length === ref.bytes &&
                    (!isCertificate || ref.media_type === 'application/pdf') &&
                    (await digestMatch(bytes, digest));
                if (!ok) problems.push(`${ref.role as string} ${digest.slice(8, 16)}`);
            }
            r.delivery.verified = problems.length === 0;
            add(
                r,
                'delivery',
                r.delivery.verified,
                'Delivery manifest and certificate are bound',
                r.delivery.verified ? okHe : 'אישור ההשלמה אינו תואם לרשימת המסירה החתומה',
                r.delivery.verified ? undefined : problems,
            );
        } else if (certificateBytes) {
            add(
                r,
                'delivery',
                false,
                'The completion certificate is not covered by a signed delivery manifest',
                'אישור ההשלמה אינו מכוסה ברשימת מסירה חתומה',
            );
        }
        const proofBytes = files['inventory/proof.json'];
        const rootBytes = files['inventory/root.jws'];
        if (proofBytes || rootBytes) {
            r.inventory.present = true;
            const problems: string[] = [];
            if (!proofBytes || !rootBytes) problems.push('proof and root must both be present');
            else {
                const proof = parseCanonical(proofBytes) as Record<string, JsonValue>;
                validateInclusionProof(proof);
                const rv = await verifyJws(new TextDecoder().decode(rootBytes), bundle, {
                    expectedTyp: JWS_TYPES.root,
                    environment: jwsEnvOpt(opts.expectEnvironment, env),
                });
                validateInventoryRoot(rv.payload);
                // Only the root is signed. The proof's own date, size and environment are
                // unauthenticated copies, so they must equal the root's before anything is shown.
                const root = rv.payload as Record<string, JsonValue>;
                const leaf = proof.leaf as Record<string, JsonValue>;
                if (proof.date !== root.date) problems.push('date');
                if (proof.tree_size !== root.tree_size) problems.push('tree_size');
                if (proof.environment !== root.environment) problems.push('proof environment');
                if (root.environment !== C.environment) problems.push('root environment');
                if (leaf.completion !== completionDigest) problems.push('leaf completion');
                if (leaf.completion_id !== C.completion_id) problems.push('leaf completion_id');
                if (
                    problems.length === 0 &&
                    !(await verifyInclusion(
                        canonicalize(leaf as JsonValue),
                        proof.leaf_index as number,
                        root.tree_size as number,
                        (proof.audit_path as string[]).map(fromHex),
                        digestBytes(root.root as `sha-256:${string}`),
                    ))
                )
                    problems.push('inclusion');
                if (problems.length === 0) {
                    r.inventory.date = root.date as string;
                    r.inventory.tree_size = root.tree_size as number;
                }
            }
            r.inventory.verified = problems.length === 0;
            add(
                r,
                'inventory',
                r.inventory.verified,
                'Daily inventory inclusion proof matches the signed root',
                r.inventory.verified ? okHe : 'הוכחת ההכללה אינה תואמת לשורש היומי החתום',
                r.inventory.verified ? undefined : problems,
            );
        }
        if (r.environment !== 'production') r.verdict = 'test_material';
        else if (!r.inventory.present) {
            // Nothing ties the completion to a published daily root: the package was
            // taken before that day's root, or someone removed the proof and the root.
            r.verdict = 'verified_unanchored';
            r.warnings.push('not_anchored');
        } else r.verdict = 'verified';
        r.ok = r.checks.every((c) => c.ok);
    } catch (e) {
        add(
            r,
            'verification-chain',
            false,
            'Verification chain failed',
            'שרשרת האימות נכשלה',
            String(e),
        );
    }
    if (!r.ok) r.verdict = 'failed';
    return r;
}
