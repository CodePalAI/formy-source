import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { generateKeyPairSync } from 'node:crypto';
import { zipSync } from 'fflate';
import {
    b64Encode,
    b64urlDecode,
    b64urlEncode,
    canonicalize,
    complementS,
    createSoftwareSigner,
    derToJose,
    digestOf,
    digestOfObject,
    fromHex,
    JWS_TYPES,
    joseToDer,
    merkleRoot,
    inclusionProof,
    parseCanonical,
    parseJson,
    parseTrustBundle,
    signJws,
    spkiToJwk,
    computeKid,
    toHex,
    toLowS,
    validateEvidenceObject,
    verifyJws,
    type JsonValue,
    type TrustBundle,
} from '../core/index.js';

const ROOT = new URL('../..', import.meta.url).pathname;
const TV = `${ROOT}/test-vectors`;
const FIXED = '2026-09-23T05:53:23.940Z';
const UUID = {
    request: '01923f0a-1111-7333-8999-000000000001',
    event: '01923f0a-1111-7333-8999-000000000002',
    manifest: '01923f0a-1111-7333-8999-000000000003',
    completion: '01923f0a-1111-7333-8999-000000000004',
    package: '01923f0a-1111-7333-8999-000000000005',
    delivery: '01923f0a-1111-7333-8999-000000000006',
};
async function writeJson(path: string, v: unknown) {
    await mkdir(path.split('/').slice(0, -1).join('/'), { recursive: true });
    await writeFile(path, JSON.stringify(v, null, 2) + '\n');
}
async function writeBin(path: string, v: Uint8Array) {
    await mkdir(path.split('/').slice(0, -1).join('/'), { recursive: true });
    await writeFile(path, v);
}
function utf(s: string) {
    return new TextEncoder().encode(s);
}
function keyPair() {
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'secp384r1' });
    return {
        private_pkcs8_pem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
        public_spki_der_b64: b64Encode(
            new Uint8Array(publicKey.export({ type: 'spki', format: 'der' }) as Buffer),
        ),
        jwk: publicKey.export({ format: 'jwk' }),
    };
}
async function keys() {
    const file = `${TV}/keys/test-keys.json`;
    if (existsSync(file)) return JSON.parse(await readFile(file, 'utf8'));
    const defs = [
        { name: 'manifest', purpose: 'manifest', status: 'active' },
        { name: 'completion', purpose: 'completion', status: 'active' },
        { name: 'inventory', purpose: 'inventory', status: 'active' },
        { name: 'retired-completion', purpose: 'completion', status: 'retired' },
        { name: 'revoked-completion', purpose: 'completion', status: 'revoked' },
    ] as const;
    const out = [];
    for (const d of defs) {
        const kp = keyPair();
        const spki = new Uint8Array(Buffer.from(kp.public_spki_der_b64, 'base64'));
        out.push({
            label: `TEST ONLY ${d.name}`,
            environment: 'test',
            purpose: d.purpose,
            status: d.status,
            created_month: '2026-09',
            kid: await computeKid('test', d.purpose, '2026-09', spki),
            private_pkcs8_pem: kp.private_pkcs8_pem,
            jwk: spkiToJwk(spki),
            spki_der_b64: kp.public_spki_der_b64,
        });
    }
    await writeJson(file, out);
    return out;
}
async function bundleFromKeys(ks: any[]): Promise<TrustBundle> {
    return parseTrustBundle({
        type: 'formy.evidence.trust-bundle/v1',
        environment: 'test',
        issued_at: FIXED,
        keys: ks.map((k) => ({
            kid: k.kid,
            purposes: [k.purpose],
            jwk: k.jwk,
            not_before: '2026-09-01T00:00:00.000Z',
            retired_at: k.status === 'retired' ? '2026-09-22T00:00:00.000Z' : null,
            revoked_at: k.status === 'revoked' ? '2026-09-22T00:00:00.000Z' : null,
        })),
    } as never);
}
function derVectors() {
    const raw = new Uint8Array(96);
    raw[47] = 1;
    raw[95] = 2;
    return [{ name: 'minimal-rs', der_hex: toHex(joseToDer(raw)), jose_hex: toHex(raw) }];
}
async function canonicalVectors() {
    const validInputs = [
        '{}',
        '[]',
        '{"b":2,"a":1}',
        JSON.stringify({
            he: 'שלום',
            emoji: '😀',
            esc: '\b\t\n\f\r"\\/',
            del: '\u007f',
            ls: '\u2028',
            ps: '\u2029',
        }),
        '{"max":9007199254740991,"min":-9007199254740991}',
        '{"nested":[{"":""},[true,false,null]]}',
        '{"€":"Euro","\\r":"Carriage Return","דּ":"Hebrew Letter Dalet With Dagesh","1":"One"}',
    ];
    const valid = [];
    for (const input of validInputs) {
        const bytes = utf(input);
        const v = parseJson(bytes);
        const can = canonicalize(v);
        valid.push({
            name: `valid-${valid.length + 1}`,
            input_b64: b64Encode(bytes),
            canonical_b64: b64Encode(can),
            digest: await digestOf(can),
        });
    }
    const invalidRaw = [
        '1.5',
        '1e2',
        '1E2',
        '9007199254740992',
        '-9007199254740992',
        '{"a":1,"a":2}',
        '"\\ud800"',
        '"\\udc00"',
        '{"x":01}',
        '-',
        '+1',
        '{"a":1,}',
    ];
    const invalid = invalidRaw.map((s, i) => ({
        name: `invalid-${i + 1}`,
        input_b64: b64Encode(utf(s)),
        reason: 'invalid_json',
    }));
    invalid.push(
        {
            name: 'invalid-utf8',
            input_b64: b64Encode(new Uint8Array([0xff])),
            reason: 'invalid utf8',
        },
        {
            name: 'bom',
            input_b64: b64Encode(new Uint8Array([0xef, 0xbb, 0xbf, 0x7b, 0x7d])),
            reason: 'BOM',
        },
        { name: 'nan-token', input_b64: b64Encode(utf('NaN')), reason: 'invalid token' },
    );
    const strict = [
        {
            name: 'canonical-object',
            input_b64: b64Encode(canonicalize({ a: 1, b: 2 })),
            accept: true,
        },
        { name: 'whitespace-valid-json', input_b64: b64Encode(utf('{ "a" : 1 }')), accept: false },
    ];
    return { valid, invalid, strict };
}
async function merkleVectors() {
    const trees: any[] = [];
    for (let n = 0; n <= 9; n++) {
        const leaves = Array.from({ length: n }, (_, i) => utf(`leaf-${i}`));
        trees.push({
            name: `size-${n}`,
            leaves_b64: leaves.map(b64Encode),
            root_hex: toHex(await merkleRoot(leaves)),
            proofs: await Promise.all(
                leaves.map(async (_, i) => ({
                    leaf_index: i,
                    audit_path_hex: (await inclusionProof(leaves, i)).map(toHex),
                })),
            ),
        });
    }
    const refs = [
        '',
        '00',
        '10',
        '2021',
        '3031',
        '40414243',
        '5051525354555657',
        '606162636465666768696a6b6c6d6e6f',
    ].map((h, i) => (i === 0 ? new Uint8Array() : fromHex(h)));
    for (let n = 1; n <= 8; n++)
        trees.push({
            name: `rfc6962-reference-${n}`,
            source: 'RFC 6962 section 2.1 / RFC 9162 section 2.1; 8-leaf root is 5dc9da79a70659a9ad559cb701ded9a2ab9d823aad2f4960cfe370eff4604328',
            leaves_b64: refs.slice(0, n).map(b64Encode),
            root_hex: toHex(await merkleRoot(refs.slice(0, n))),
            proofs: await Promise.all(
                refs.slice(0, n).map(async (_, i) => ({
                    leaf_index: i,
                    audit_path_hex: (await inclusionProof(refs.slice(0, n), i)).map(toHex),
                })),
            ),
        });
    return trees;
}
async function base64Vectors() {
    return [
        { name: 'empty', bytes_b64: '', encoded: '', valid: true },
        { name: 'one', bytes_b64: b64Encode(new Uint8Array([255])), encoded: '_w', valid: true },
        { name: 'bad-pad', bytes_b64: '', encoded: '_w=', valid: false },
        { name: 'bad-length', bytes_b64: '', encoded: 'a', valid: false },
        { name: 'bad-trailing-bits', bytes_b64: '', encoded: 'AB', valid: false },
    ];
}
async function evidenceObjects() {
    const pdf = utf(
        '%PDF-1.4\n% tiny valid-enough test fixture\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n',
    );
    const png = new Uint8Array([
        137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6,
        0, 0, 0, 31, 21, 196, 137,
    ]);
    const attachment = utf('נספח בדיקה');
    const definition = {
        title: 'הסכם שירות',
        properties: [{ id: 'name', type: 'text', label: 'שם מלא' }],
        language: 'he',
        layout_rtl: true,
    } as JsonValue;
    const F = {
        type: 'formy.evidence.form-definition/v1',
        form_id: '42',
        definition_digest: await digestOfObject(definition),
        definition,
    };
    const Fd = await digestOfObject(F);
    const pdfd = await digestOf(pdf);
    const pngd = await digestOf(png);
    const attd = await digestOf(attachment);
    const P = {
        type: 'formy.evidence.approval-input/v1',
        environment: 'test',
        profile: 'formy.s1.ordinary/v1',
        request_id: UUID.request,
        workspace_id: '7',
        form: {
            id: '42',
            title: 'הסכם שירות',
            language: 'he',
            direction: 'rtl',
            definition_digest: F.definition_digest,
            definition_object: Fd,
        },
        purpose: { code: 'business_agreement', allowlist_version: 'allowlist/v1' },
        signer_capacity: { code: 'self', declared: true, statement: null },
        binding: {
            id: '01923f0a-1111-7333-8999-000000000007',
            issued_at: '2026-09-23T05:50:00.000Z',
            origin: 'https://formy.co.il',
        },
        content: [
            { kind: 'block', id: 'b1', block_type: 'nf-text', text: 'אני מאשר/ת את תנאי השירות' },
            { kind: 'field', id: 'f1', field_type: 'text', label: 'שם מלא', value: 'דנה כהן' },
            {
                kind: 'field',
                id: 'sig',
                field_type: 'signature',
                label: 'חתימה',
                value: { media_type: 'image/png', bytes: png.length, digest: pngd },
            },
            {
                kind: 'field',
                id: 'file',
                field_type: 'files',
                label: 'נספח',
                value: [
                    {
                        name: 'a.pdf',
                        media_type: 'application/pdf',
                        bytes: attachment.length,
                        digest: attd,
                    },
                ],
            },
        ],
        disclosure: { version: 'he-v2', text: 'חתימה אלקטרונית רגילה', locale: 'he' },
    };
    const Pd = await digestOfObject(P);
    const A = {
        type: 'formy.evidence.consent-event/v1',
        environment: 'test',
        request_id: UUID.request,
        event_id: UUID.event,
        action: 'approve',
        approval_input: Pd,
        participant: { ref: 'p1', role: 'signer' },
        verification: {
            channel: 'email_otp',
            email_masked: 'd***@example.com',
            verified_at: '2026-09-23T05:52:00.000Z',
        },
        consent: {
            disclosure_version: 'he-v2',
            accepted: true,
            client_reported_at: '2026-09-23T05:52:30.000Z',
        },
        capacity_acknowledged: true,
        platform_recorded_at: FIXED,
        capture: { lease_id: '01923f0a-1111-7333-8999-000000000008', epoch: 3 },
        context: { ip_address: '203.0.113.5', user_agent: 'Formy test' },
    };
    const Anone = {
        ...A,
        event_id: '01923f0a-1111-7333-8999-000000000011',
        verification: {
            channel: 'none',
            email_masked: null,
            verified_at: null,
        },
    };
    const Ad = await digestOfObject(A);
    const objects = [
        {
            role: 'approval-input',
            media_type: 'application/json',
            bytes: canonicalize(P).length,
            digest: Pd,
        },
        {
            role: 'consent-event',
            media_type: 'application/json',
            bytes: canonicalize(A).length,
            digest: Ad,
        },
        {
            role: 'form-definition',
            media_type: 'application/json',
            bytes: canonicalize(F).length,
            digest: Fd,
        },
        { role: 'rendition', media_type: 'application/pdf', bytes: pdf.length, digest: pdfd },
        { role: 'signature-image', media_type: 'image/png', bytes: png.length, digest: pngd },
        {
            role: 'attachment',
            media_type: 'application/pdf',
            bytes: attachment.length,
            digest: attd,
            name: 'נספח.pdf',
        },
    ].sort((a, b) => (a.role + '\0' + a.digest).localeCompare(b.role + '\0' + b.digest));
    const M = {
        type: 'formy.evidence.manifest/v1',
        environment: 'test',
        profile: 'formy.s1.ordinary/v1',
        request_id: UUID.request,
        manifest_id: UUID.manifest,
        workspace_id: '7',
        approval_input: Pd,
        consent_events: [Ad],
        allowlist_version: 'allowlist/v1',
        objects,
        created_at: FIXED,
    };
    return {
        F,
        P,
        A,
        Anone,
        M,
        pdf,
        png,
        attachment,
        digests: { F: Fd, P: Pd, A: Ad, pdf: pdfd, png: pngd, attachment: attd },
    };
}
async function packageFiles(ks: any[], bundle: TrustBundle, variant = 'valid') {
    const ev = await evidenceObjects();
    const signers = Object.fromEntries(
        await Promise.all(
            ks.map(async (k) => [k.label, await createSoftwareSigner(k.kid, k.private_pkcs8_pem)]),
        ),
    );
    const manifestSigner = signers['TEST ONLY manifest'];
    const compSigner =
        variant === 'revoked-key'
            ? signers['TEST ONLY revoked-completion']
            : signers['TEST ONLY completion'];
    const invSigner = signers['TEST ONLY inventory'];
    const S = await signJws({
        typ: JWS_TYPES.manifest,
        payload: ev.M as never,
        signer: manifestSigner,
        signedAt: FIXED,
    });
    const receipts = [] as any[];
    for (const o of ev.M.objects as any[]) {
        const R = {
            type: 'formy.evidence.archive-receipt/v1',
            environment: 'test',
            request_id: UUID.request,
            digest: o.digest,
            bytes: o.bytes,
            media_type: o.media_type,
            archive: {
                region: 'il-central-1',
                key: `objects/${UUID.request}/${o.digest.slice(8)}`,
                version_id: 'v1',
                lock_mode: 'COMPLIANCE',
                retain_until: '2026-10-23T05:53:30.000Z',
            },
            stored_at: FIXED,
        };
        receipts.push(R);
    }
    const receiptDigests = await Promise.all(receipts.map((r) => digestOfObject(r)));
    const C = {
        type: 'formy.evidence.completion/v1',
        environment: 'test',
        profile: 'formy.s1.ordinary/v1',
        completion_id: UUID.completion,
        request_id: UUID.request,
        workspace_id: '7',
        outcome: 'completed',
        manifest: await digestOfObject(ev.M),
        manifest_attestation: await digestOf(utf(S)),
        approval_input: ev.digests.P,
        consent_events: [ev.digests.A],
        receipts: receiptDigests,
        participants: [{ ref: 'p1', role: 'signer', action: 'approve', verification: 'email_otp' }],
        time_evidence: null,
        reserved_at: FIXED,
    };
    if (variant === 'wrong-env-key') (C as any).environment = 'staging';
    if (variant === 'c-from-another-package')
        (C as any).request_id = '01923f0a-1111-7333-8999-000000000099';
    const Cjws = await signJws({
        typ: JWS_TYPES.completion,
        payload: C as never,
        signer: compSigner,
        signedAt: FIXED,
        extraHeader: {
            formy_decision_id: '01923f0a-1111-7333-8999-000000000009',
            formy_epoch: 3,
            formy_decided_at: FIXED,
        },
    });
    const cert = utf('%PDF-1.4\n% completion certificate\n%%EOF\n');
    const delivery = {
        type: 'formy.evidence.delivery/v1',
        environment: 'test',
        completion_id: UUID.completion,
        completion: await digestOf(utf(Cjws)),
        objects: [
            {
                role: 'completion-certificate',
                media_type: 'application/pdf',
                bytes: cert.length,
                digest: await digestOf(cert),
            },
        ],
        created_at: FIXED,
    };
    const Djws = await signJws({
        typ: JWS_TYPES.delivery,
        payload: delivery as never,
        signer: compSigner,
        signedAt: FIXED,
    });
    const leaf = {
        type: 'formy.evidence.inventory-leaf/v1',
        // A leaf the plane signed into the root for a different completion ID.
        completion_id:
            variant === 'leaf-other-completion'
                ? '01923f0a-1111-7333-8999-000000000098'
                : UUID.completion,
        completion: await digestOf(utf(Cjws)),
        nonce: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    };
    const leafBytes = canonicalize(leaf as never);
    const rootBytes = await merkleRoot([leafBytes]);
    const rootObj = {
        type: 'formy.evidence.inventory-root/v1',
        environment: 'test',
        date: '2026-09-23',
        tree_size: 1,
        root: `sha-256:${toHex(rootBytes)}`,
        previous_root: null,
        published_at: FIXED,
    };
    const rootJws = await signJws({
        typ: JWS_TYPES.root,
        payload: rootObj as never,
        signer: invSigner,
        signedAt: FIXED,
    });
    const proof = {
        type: 'formy.evidence.inclusion-proof/v1',
        environment: 'test',
        // The proof file is unsigned; only the root carries the authoritative date.
        date: variant === 'proof-date-mismatch' ? '2026-09-24' : '2026-09-23',
        tree_size: 1,
        leaf_index: 0,
        leaf,
        audit_path: variant === 'bad-proof' ? ['00'.repeat(32)] : [],
    };
    const files: Record<string, Uint8Array> = {
        'README.txt': utf('Formy evidence test package\n'),
        'completion.jws': utf(Cjws),
        'manifest.jws': utf(S),
        'delivery.jws': utf(Djws),
        'certificate.pdf': cert,
        'inventory/proof.json': canonicalize(proof as never),
        'inventory/root.jws': utf(rootJws),
    };
    for (let i = 0; i < receipts.length; i++)
        files[`receipts/${receiptDigests[i]!.slice(8)}.json`] = canonicalize(receipts[i]);
    files[`objects/${ev.digests.P.slice(8)}.json`] = canonicalize(ev.P as never);
    files[`objects/${ev.digests.A.slice(8)}.json`] = canonicalize(ev.A as never);
    files[`objects/${ev.digests.F.slice(8)}.json`] = canonicalize(ev.F as never);
    files[`objects/${ev.digests.pdf.slice(8)}.pdf`] = ev.pdf;
    files[`objects/${ev.digests.png.slice(8)}.png`] = ev.png;
    files[`objects/${ev.digests.attachment.slice(8)}.pdf`] = ev.attachment;
    const index = {
        type: 'formy.evidence.package/v1',
        package_id: UUID.package,
        completion_id: UUID.completion,
        files: Object.entries(files).map(([path, bytes]) => ({
            path,
            digest: 'sha-256:' + '0'.repeat(64),
            bytes: bytes.length,
        })),
    };
    for (const fi of index.files as any[]) fi.digest = await digestOf(files[fi.path]!);
    files['package.json'] = canonicalize(index as never);
    if (variant === 'changed-object')
        files[`objects/${ev.digests.P.slice(8)}.json`] = utf('{"tampered":true}');
    if (variant === 'missing-object') delete files[`objects/${ev.digests.P.slice(8)}.json`];
    if (variant === 'manifest-digest-mismatch')
        files['manifest.jws'] = utf(S.slice(0, -1) + (S.endsWith('A') ? 'B' : 'A'));
    if (variant === 'manifest-only') delete files['completion.jws'];
    if (variant === 'unexpected-path') files['extra/file.txt'] = utf('bad');
    if (variant === 'path-traversal') files['../evil.txt'] = utf('bad');
    if (variant === 'oversized')
        files[`objects/${'a'.repeat(64)}.bin`] = new Uint8Array(31 * 1024 * 1024);
    if (variant === 'swapped-certificate')
        files['certificate.pdf'] = utf('%PDF-1.4\n% a different certificate\n%%EOF\n');
    if (variant === 'certificate-without-delivery') delete files['delivery.jws'];
    if (variant === 'delivery-without-certificate') delete files['certificate.pdf'];
    if (variant === 'root-without-proof') delete files['inventory/proof.json'];
    return files;
}
/**
 * Signs a hand-built header, so that vectors can carry headers signJws refuses
 * to produce: no low-S flag (the form before the rule), or a wrong flag.
 */
async function signHeader(
    header: Record<string, JsonValue>,
    payload: JsonValue,
    signer: Awaited<ReturnType<typeof createSoftwareSigner>>,
    s: 'low' | 'high',
): Promise<string> {
    if (signer.kind !== 'input') throw new Error('software signer expected');
    const h = b64urlEncode(canonicalize(header));
    const p = b64urlEncode(canonicalize(payload));
    const low = toLowS(derToJose(await signer.signInput(utf(`${h}.${p}`)), 48));
    return `${h}.${p}.${b64urlEncode(s === 'high' ? complementS(low) : low)}`;
}
async function jwsVectors(ks: any[], bundle: TrustBundle) {
    const signers = Object.fromEntries(
        await Promise.all(
            ks.map(async (k) => [k.label, await createSoftwareSigner(k.kid, k.private_pkcs8_pem)]),
        ),
    );
    const payload = {
        type: 'formy.evidence.inventory-leaf/v1',
        completion_id: UUID.completion,
        completion: 'sha-256:' + '1'.repeat(64),
        nonce: '2'.repeat(64),
    };
    const valid = [] as any[];
    for (const [label, typ] of [
        ['manifest', JWS_TYPES.manifest],
        ['completion', JWS_TYPES.completion],
        ['delivery', JWS_TYPES.delivery],
        ['root', JWS_TYPES.root],
        ['legacy-root', JWS_TYPES.legacyRoot],
    ] as const) {
        const signer =
            typ === JWS_TYPES.manifest
                ? signers['TEST ONLY manifest']
                : typ === JWS_TYPES.root || typ === JWS_TYPES.legacyRoot
                  ? signers['TEST ONLY inventory']
                  : signers['TEST ONLY completion'];
        const jws = await signJws({ typ, payload: payload as never, signer, signedAt: FIXED });
        valid.push({
            name: label,
            jws,
            typ,
            kid: signer.kid,
            payload_b64: b64Encode(canonicalize(payload as never)),
        });
    }
    const completionSigner = signers['TEST ONLY completion'];
    const legacyHeader = {
        alg: 'ES384',
        kid: completionSigner.kid,
        typ: JWS_TYPES.completion,
        formy_signed_at: FIXED,
    };
    for (const s of ['low', 'high'] as const)
        valid.push({
            name: `legacy-unflagged-${s}-s`,
            jws: await signHeader(legacyHeader, payload as never, completionSigner, s),
            typ: JWS_TYPES.completion,
            kid: completionSigner.kid,
            payload_b64: b64Encode(canonicalize(payload as never)),
        });
    const good = valid[1]!.jws as string;
    const parts = good.split('.');
    const invalid = [
        { name: 'wrong-parts', jws: 'a.b', reason: 'not exactly 3 parts' },
        {
            name: 'forbidden-header',
            jws: await signJws({
                typ: JWS_TYPES.completion,
                payload: payload as never,
                signer: signers['TEST ONLY completion'],
                signedAt: FIXED,
                extraHeader: { jku: 'https://example.invalid/jwks' },
            }),
            reason: 'forbidden header',
        },
        {
            name: 'unknown-kid',
            jws: `${b64urlEncode(canonicalize({ alg: 'ES384', kid: 'missing', typ: JWS_TYPES.completion, formy_signed_at: FIXED }))}.${parts[1]}.${parts[2]}`,
            reason: 'unknown kid',
        },
        {
            name: 'bad-signature',
            jws: `${parts[0]}.${parts[1]}.${'A'.repeat(parts[2]!.length)}`,
            reason: 'bad signature',
        },
        {
            name: 'revoked-key',
            jws: await signJws({
                typ: JWS_TYPES.completion,
                payload: payload as never,
                signer: signers['TEST ONLY revoked-completion'],
                signedAt: FIXED,
            }),
            reason: 'revoked key',
        },
        {
            name: 'signed-before-not-before',
            jws: await signJws({
                typ: JWS_TYPES.completion,
                payload: payload as never,
                signer: signers['TEST ONLY completion'],
                signedAt: '2026-08-31T00:00:00.000Z',
            }),
            reason: 'before not_before',
        },
        {
            name: 'flagged-high-s',
            jws: await signHeader(
                { ...legacyHeader, formy_low_s: true },
                payload as never,
                completionSigner,
                'high',
            ),
            reason: 'claims low-S but s is high',
        },
        {
            name: 'flag-not-true',
            jws: await signHeader(
                { ...legacyHeader, formy_low_s: 'true' },
                payload as never,
                completionSigner,
                'low',
            ),
            reason: 'formy_low_s must be the boolean true',
        },
    ];
    return { valid, invalid };
}
async function generate() {
    // Keep the TEST ONLY keys, so the pinned test trust bundle survives a regeneration.
    const keyFile = `${TV}/keys/test-keys.json`;
    const savedKeys = existsSync(keyFile) ? await readFile(keyFile, 'utf8') : null;
    await rm(TV, { recursive: true, force: true });
    await mkdir(TV, { recursive: true });
    if (savedKeys !== null) {
        await mkdir(`${TV}/keys`, { recursive: true });
        await writeFile(keyFile, savedKeys);
    }
    const ks = await keys();
    const bundle = await bundleFromKeys(ks);
    await writeJson(`${TV}/jws/trust-bundle.json`, bundle);
    await mkdir(`${ROOT}/trust`, { recursive: true });
    await writeFile(`${ROOT}/trust/test.json`, canonicalize(bundle as never));
    const cv = await canonicalVectors();
    await writeJson(`${TV}/canonical/valid.json`, cv.valid);
    await writeJson(`${TV}/canonical/invalid.json`, cv.invalid);
    await writeJson(`${TV}/canonical/strict.json`, cv.strict);
    await writeJson(`${TV}/base64url.json`, await base64Vectors());
    await writeJson(`${TV}/ecdsa/der.json`, derVectors());
    await writeJson(`${TV}/merkle/trees.json`, await merkleVectors());
    const jw = await jwsVectors(ks, bundle);
    await writeJson(`${TV}/jws/valid.json`, jw.valid);
    await writeJson(`${TV}/jws/invalid.json`, jw.invalid);
    const ev = await evidenceObjects();
    const valids = [
        ev.F,
        ev.P,
        ev.A,
        ev.M,
        {
            type: 'formy.evidence.inventory-leaf/v1',
            completion_id: UUID.completion,
            completion: 'sha-256:' + '1'.repeat(64),
            nonce: '2'.repeat(64),
        },
        {
            type: 'formy.evidence.legacy-leaf/v1',
            submission_ref: '3'.repeat(64),
            evidence_digest: 'sha-256:' + '4'.repeat(64),
            seal_status: 'valid',
            nonce: '5'.repeat(64),
        },
    ];
    await writeJson(
        `${TV}/objects/valid.json`,
        valids.map((o: any, i) => ({
            name: `valid-${i}`,
            type: o.type,
            object_b64: b64Encode(canonicalize(o)),
        })),
    );
    const invalidConsentBase = {
        ...ev.A,
        event_id: '01923f0a-1111-7333-8999-000000000012',
    };
    await writeJson(`${TV}/objects/invalid.json`, [
        {
            name: 'bad-digest',
            type: 'formy.evidence.inventory-leaf/v1',
            object_b64: b64Encode(
                canonicalize({
                    type: 'formy.evidence.inventory-leaf/v1',
                    completion_id: UUID.completion,
                    completion: 'bad',
                    nonce: '2'.repeat(64),
                } as never),
            ),
            reason: 'bad digest',
        },
        {
            name: 'consent-email-otp-null-verified-at',
            type: 'formy.evidence.consent-event/v1',
            object_b64: b64Encode(
                canonicalize({
                    ...invalidConsentBase,
                    verification: {
                        channel: 'email_otp',
                        email_masked: 'd***@example.com',
                        verified_at: null,
                    },
                } as never),
            ),
            reason: 'email otp requires verified_at',
        },
        {
            name: 'consent-none-with-verified-at',
            type: 'formy.evidence.consent-event/v1',
            object_b64: b64Encode(
                canonicalize({
                    ...invalidConsentBase,
                    verification: {
                        channel: 'none',
                        email_masked: null,
                        verified_at: '2026-09-23T05:52:00.000Z',
                    },
                } as never),
            ),
            reason: 'none requires null verified_at',
        },
        {
            name: 'consent-missing-email-masked',
            type: 'formy.evidence.consent-event/v1',
            object_b64: b64Encode(
                canonicalize({
                    ...invalidConsentBase,
                    verification: {
                        channel: 'none',
                        verified_at: null,
                    },
                } as never),
            ),
            reason: 'email_masked required',
        },
    ]);
    const packages = [
        'valid',
        'changed-object',
        'missing-object',
        'manifest-digest-mismatch',
        'c-from-another-package',
        'wrong-env-key',
        'revoked-key',
        'path-traversal',
        'oversized',
        'unexpected-path',
        'manifest-only',
        'bad-proof',
        'swapped-certificate',
        'certificate-without-delivery',
        'delivery-without-certificate',
        'proof-date-mismatch',
        'leaf-other-completion',
        'root-without-proof',
    ];
    const deliveryVariants = [
        'swapped-certificate',
        'certificate-without-delivery',
        'delivery-without-certificate',
    ];
    const inventoryVariants = [
        'bad-proof',
        'proof-date-mismatch',
        'leaf-other-completion',
        'root-without-proof',
    ];
    const manifest = [];
    for (const p of packages) {
        const files = await packageFiles(ks, bundle, p);
        await writeBin(
            `${TV}/packages/${p}.zip`,
            zipSync(files, { mtime: new Date('1980-01-01T00:00:00.000Z'), level: 9 }),
        );
        manifest.push({
            name: p,
            file: `${p}.zip`,
            expected_verdict: p === 'valid' ? 'test_material' : 'failed',
            failing_check_id:
                p === 'valid'
                    ? null
                    : p === 'path-traversal' || p === 'unexpected-path' || p === 'oversized'
                      ? 'zip-safety'
                      : p === 'manifest-only'
                        ? 'verification-chain'
                        : inventoryVariants.includes(p)
                          ? 'inventory'
                          : deliveryVariants.includes(p)
                            ? 'delivery'
                            : 'verification-chain',
        });
    }
    await writeJson(`${TV}/packages/manifest.json`, manifest);
    await writeFile(
        `${TV}/README.md`,
        `# Formy evidence golden vectors\n\nGenerated from architecture.md section 13.1. Byte strings are standard padded base64. Canonical examples include RFC 8785 section 3.2.3 key sorting where compatible with the Formy integer-only profile. Merkle reference leaves cite RFC 6962/RFC 9162 section 2.1; the 8-leaf root is expected to be 5dc9da79a70659a9ad559cb701ded9a2ab9d823aad2f4960cfe370eff4604328. Test keys are TEST ONLY.\n`,
    );
}
async function check() {
    const bundle = parseTrustBundle(parseJson(await readFile(`${TV}/jws/trust-bundle.json`)));
    for (const v of JSON.parse(await readFile(`${TV}/canonical/valid.json`, 'utf8'))) {
        const can = canonicalize(parseJson(Buffer.from(v.input_b64, 'base64')));
        if (b64Encode(can) !== v.canonical_b64 || (await digestOf(can)) !== v.digest)
            throw new Error(`canonical ${v.name}`);
    }
    for (const v of JSON.parse(await readFile(`${TV}/canonical/invalid.json`, 'utf8'))) {
        try {
            parseJson(Buffer.from(v.input_b64, 'base64'));
            throw new Error(`accepted ${v.name}`);
        } catch {}
    }
    for (const v of JSON.parse(await readFile(`${TV}/jws/valid.json`, 'utf8')))
        await verifyJws(v.jws, bundle, { expectedTyp: v.typ, environment: 'test' });
    for (const v of JSON.parse(await readFile(`${TV}/jws/invalid.json`, 'utf8'))) {
        let ok = false;
        try {
            await verifyJws(v.jws, bundle, { environment: 'test' });
        } catch {
            ok = true;
        }
        if (!ok) throw new Error(`accepted invalid jws ${v.name}`);
    }
    for (const t of JSON.parse(await readFile(`${TV}/merkle/trees.json`, 'utf8'))) {
        const leaves = t.leaves_b64.map((b: string) => new Uint8Array(Buffer.from(b, 'base64')));
        if (toHex(await merkleRoot(leaves)) !== t.root_hex) throw new Error(`merkle ${t.name}`);
    }
    for (const v of JSON.parse(await readFile(`${TV}/objects/valid.json`, 'utf8')))
        validateEvidenceObject(parseCanonical(Buffer.from(v.object_b64, 'base64')));
    for (const v of JSON.parse(await readFile(`${TV}/objects/invalid.json`, 'utf8'))) {
        let ok = false;
        try {
            validateEvidenceObject(parseCanonical(Buffer.from(v.object_b64, 'base64')));
        } catch {
            ok = true;
        }
        if (!ok) throw new Error(`accepted object ${v.name}`);
    }
}
const cmd = process.argv[2];
if (cmd === 'generate')
    generate().catch((e) => {
        console.error(e);
        process.exit(1);
    });
else if (cmd === 'check')
    check().catch((e) => {
        console.error(e);
        process.exit(1);
    });
else {
    console.error('usage: vectors.ts generate|check');
    process.exit(2);
}
