import { EvidenceError, type JsonValue } from './errors.js';
import { isDigest } from './crypto.js';

export const TYPES = {
    formDefinition: 'formy.evidence.form-definition/v1',
    approvalInput: 'formy.evidence.approval-input/v1',
    consentEvent: 'formy.evidence.consent-event/v1',
    manifest: 'formy.evidence.manifest/v1',
    archiveReceipt: 'formy.evidence.archive-receipt/v1',
    completion: 'formy.evidence.completion/v1',
    delivery: 'formy.evidence.delivery/v1',
    inventoryLeaf: 'formy.evidence.inventory-leaf/v1',
    inventoryRoot: 'formy.evidence.inventory-root/v1',
    inclusionProof: 'formy.evidence.inclusion-proof/v1',
    trustBundle: 'formy.evidence.trust-bundle/v1',
    legacyLeaf: 'formy.evidence.legacy-leaf/v1',
    legacyRoot: 'formy.evidence.legacy-root/v1',
    packageIndex: 'formy.evidence.package/v1',
} as const;
export type EvidenceType = (typeof TYPES)[keyof typeof TYPES];
const ENV = ['production', 'staging', 'development', 'test'];
const PROFILE = ['formy.s1.ordinary/v1', 'formy.s0.legacy'];
const ROLES = [
    'approval-input',
    'consent-event',
    'form-definition',
    'rendition',
    'signature-image',
    'attachment',
    'completion-certificate',
];
const CHANNELS = ['email_otp', 'none'];
const CAPACITY = ['self', 'parent_or_guardian', 'organization_representative'];
const PURPOSE = [
    'business_agreement',
    'consent_waiver',
    'employment',
    'health_intake',
    'private_registration',
    'operational_record',
    'residential_lease_brokerage',
    'tax_national_insurance_form',
    'medical_consent_formal',
    'finance_credit_insurance',
    'will',
    'notarial_affidavit',
    'real_estate_transfer',
    'enduring_power_of_attorney',
    'court_filing',
    'tax_invoice_bookkeeping',
    'personal_status',
    'witness_or_in_person',
    'general',
];
const KINDS = ['block', 'field'];
const UUID7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const RFC3339MS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u;
const DATE = /^\d{4}-\d{2}-\d{2}$/u;
const DEC = /^(0|[1-9][0-9]*)$/u;
const HEX64 = /^[0-9a-f]{64}$/u;
function fail(m: string): never {
    throw new EvidenceError('invalid_schema', m);
}
function o(v: JsonValue | undefined): Record<string, JsonValue | undefined> {
    if (!v || typeof v !== 'object' || Array.isArray(v)) fail('expected object');
    return v;
}
function closed(x: Record<string, JsonValue | undefined>, keys: string[]): void {
    for (const k of Object.keys(x)) if (!keys.includes(k)) fail(`unexpected member ${k}`);
    for (const k of keys) if (!(k in x)) fail(`missing ${k}`);
}
function optClosed(
    x: Record<string, JsonValue | undefined>,
    req: string[],
    opt: string[] = [],
): void {
    for (const k of Object.keys(x))
        if (![...req, ...opt].includes(k)) fail(`unexpected member ${k}`);
    for (const k of req) if (!(k in x)) fail(`missing ${k}`);
}
function s(x: Record<string, JsonValue | undefined>, k: string): string {
    if (typeof x[k] !== 'string') fail(`${k} must be string`);
    return x[k];
}
function n(x: Record<string, JsonValue | undefined>, k: string): number {
    if (!Number.isSafeInteger(x[k] as number) || (x[k] as number) < 0)
        fail(`${k} must be non-negative integer`);
    return x[k] as number;
}
function arr(x: Record<string, JsonValue | undefined>, k: string): JsonValue[] {
    if (!Array.isArray(x[k])) fail(`${k} must be array`);
    return x[k] as JsonValue[];
}
function dig(v: JsonValue | undefined, name = 'digest'): void {
    if (!isDigest(v)) fail(`${name} invalid digest`);
}
function uuid(v: JsonValue | undefined, name = 'uuid'): void {
    if (typeof v !== 'string' || !UUID7.test(v)) fail(`${name} invalid uuidv7`);
}
function dt(v: JsonValue | undefined, name = 'time'): void {
    if (typeof v !== 'string' || !RFC3339MS.test(v) || new Date(v).toISOString() !== v)
        fail(`${name} invalid time`);
}
function date(v: JsonValue | undefined): void {
    if (typeof v !== 'string' || !DATE.test(v) || Number.isNaN(Date.parse(`${v}T00:00:00.000Z`)))
        fail('invalid date');
}
function dec(v: JsonValue | undefined, name = 'id'): void {
    if (typeof v !== 'string' || !DEC.test(v)) fail(`${name} invalid decimal id`);
}
function en(v: JsonValue | undefined, vals: string[], name = 'enum'): void {
    if (typeof v !== 'string' || !vals.includes(v)) fail(`${name} invalid`);
}
function media(v: JsonValue | undefined): void {
    if (typeof v !== 'string' || !/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/u.test(v))
        fail('invalid media type');
}
function objRef(v: JsonValue | undefined, allowName = true): void {
    const x = o(v);
    optClosed(x, ['role', 'media_type', 'bytes', 'digest'], allowName ? ['name'] : []);
    en(x.role, ROLES, 'role');
    media(x.media_type);
    n(x, 'bytes');
    dig(x.digest);
    if ('name' in x && typeof x.name !== 'string') fail('name string');
}
export function validateFormDefinition(v: JsonValue | undefined): { type: string } {
    const x = o(v);
    closed(x, ['type', 'form_id', 'definition_digest', 'definition']);
    if (x.type !== TYPES.formDefinition) fail('bad type');
    dec(x.form_id, 'form_id');
    dig(x.definition_digest);
    o(x.definition);
    return { type: x.type as string };
}
export function validateApprovalInput(v: JsonValue | undefined): { type: string } {
    const x = o(v);
    closed(x, [
        'type',
        'environment',
        'profile',
        'request_id',
        'workspace_id',
        'form',
        'purpose',
        'signer_capacity',
        'binding',
        'content',
        'disclosure',
    ]);
    if (x.type !== TYPES.approvalInput) fail('bad type');
    en(x.environment, ENV, 'environment');
    en(x.profile, PROFILE, 'profile');
    uuid(x.request_id, 'request_id');
    dec(x.workspace_id, 'workspace_id');
    const f = o(x.form);
    closed(f, ['id', 'title', 'language', 'direction', 'definition_digest', 'definition_object']);
    dec(f.id, 'form.id');
    dig(f.definition_digest);
    dig(f.definition_object);
    const p = o(x.purpose);
    closed(p, ['code', 'allowlist_version']);
    en(p.code, PURPOSE, 'purpose');
    const c = o(x.signer_capacity);
    closed(c, ['code', 'declared', 'statement']);
    en(c.code, CAPACITY, 'capacity');
    if (typeof c.declared !== 'boolean') fail('declared bool');
    if (c.statement !== null && typeof c.statement !== 'string') fail('statement');
    const b = o(x.binding);
    closed(b, ['id', 'issued_at', 'origin']);
    uuid(b.id, 'binding.id');
    dt(b.issued_at, 'binding.issued_at');
    const content = arr(x, 'content');
    for (const it of content) {
        const ci = o(it);
        optClosed(ci, ['kind', 'id'], ['block_type', 'text', 'field_type', 'label', 'value']);
        en(ci.kind, KINDS, 'content.kind');
    }
    const d = o(x.disclosure);
    closed(d, ['version', 'text', 'locale']);
    return { type: x.type as string };
}
export function validateConsentEvent(v: JsonValue | undefined): { type: string } {
    const x = o(v);
    closed(x, [
        'type',
        'environment',
        'request_id',
        'event_id',
        'action',
        'approval_input',
        'participant',
        'verification',
        'consent',
        'capacity_acknowledged',
        'platform_recorded_at',
        'capture',
        'context',
    ]);
    if (x.type !== TYPES.consentEvent) fail('bad type');
    en(x.environment, ENV, 'environment');
    uuid(x.request_id);
    uuid(x.event_id);
    if (x.action !== 'approve') fail('bad action');
    dig(x.approval_input);
    const ve = o(x.verification);
    closed(ve, ['channel', 'email_masked', 'verified_at']);
    en(ve.channel, CHANNELS, 'channel');
    if (ve.channel === 'none') {
        if (ve.email_masked !== null) fail('email_masked null for none');
        if (ve.verified_at !== null) fail('verified_at null for none');
    } else {
        if (typeof ve.email_masked !== 'string') fail('email_masked string');
        dt(ve.verified_at);
    }
    dt(x.platform_recorded_at);
    return { type: x.type as string };
}
export function validateManifest(v: JsonValue | undefined): { type: string } {
    const x = o(v);
    closed(x, [
        'type',
        'environment',
        'profile',
        'request_id',
        'manifest_id',
        'workspace_id',
        'approval_input',
        'consent_events',
        'allowlist_version',
        'objects',
        'created_at',
    ]);
    if (x.type !== TYPES.manifest) fail('bad type');
    en(x.environment, ENV);
    en(x.profile, PROFILE);
    uuid(x.request_id);
    uuid(x.manifest_id);
    dec(x.workspace_id);
    dig(x.approval_input);
    const ces = arr(x, 'consent_events');
    if (ces.length === 0) fail('consent_events non-empty');
    ces.forEach((v) => dig(v));
    const objs = arr(x, 'objects');
    let prev = '';
    const seen = new Set<string>();
    for (const ov of objs) {
        objRef(ov);
        const oo = o(ov);
        const key = `${oo.role as string}\0${oo.digest as string}`;
        if (seen.has(key)) fail('duplicate object');
        if (prev && prev > key) fail('objects not sorted');
        prev = key;
        seen.add(key);
    }
    dt(x.created_at);
    return { type: x.type as string };
}
export function validateArchiveReceipt(v: JsonValue | undefined): { type: string } {
    const x = o(v);
    closed(x, [
        'type',
        'environment',
        'request_id',
        'digest',
        'bytes',
        'media_type',
        'archive',
        'stored_at',
    ]);
    if (x.type !== TYPES.archiveReceipt) fail('bad type');
    en(x.environment, ENV);
    uuid(x.request_id);
    dig(x.digest);
    n(x, 'bytes');
    media(x.media_type);
    const a = o(x.archive);
    closed(a, ['region', 'key', 'version_id', 'lock_mode', 'retain_until']);
    if (a.region !== 'il-central-1' || a.lock_mode !== 'COMPLIANCE') fail('bad archive lock');
    dt(a.retain_until);
    dt(x.stored_at);
    return { type: x.type as string };
}
export function validateCompletion(v: JsonValue | undefined): { type: string } {
    const x = o(v);
    closed(x, [
        'type',
        'environment',
        'profile',
        'completion_id',
        'request_id',
        'workspace_id',
        'outcome',
        'manifest',
        'manifest_attestation',
        'approval_input',
        'consent_events',
        'receipts',
        'participants',
        'time_evidence',
        'reserved_at',
    ]);
    if (x.type !== TYPES.completion) fail('bad type');
    en(x.environment, ENV);
    en(x.profile, PROFILE);
    uuid(x.completion_id);
    uuid(x.request_id);
    dec(x.workspace_id);
    if (x.outcome !== 'completed') fail('bad outcome');
    ['manifest', 'manifest_attestation', 'approval_input'].forEach((k) => dig(x[k], k));
    arr(x, 'consent_events').forEach((v) => dig(v));
    arr(x, 'receipts').forEach((v) => dig(v));
    if (x.time_evidence !== null) fail('time_evidence null in S1');
    dt(x.reserved_at);
    return { type: x.type as string };
}
export function validateDelivery(v: JsonValue | undefined): { type: string } {
    const x = o(v);
    closed(x, ['type', 'environment', 'completion_id', 'completion', 'objects', 'created_at']);
    if (x.type !== TYPES.delivery) fail('bad type');
    en(x.environment, ENV);
    uuid(x.completion_id);
    dig(x.completion);
    arr(x, 'objects').forEach((v) => objRef(v, false));
    dt(x.created_at);
    return { type: x.type as string };
}
export function validateInventoryLeaf(v: JsonValue | undefined): { type: string } {
    const x = o(v);
    closed(x, ['type', 'completion_id', 'completion', 'nonce']);
    if (x.type !== TYPES.inventoryLeaf) fail('bad type');
    uuid(x.completion_id);
    dig(x.completion);
    if (typeof x.nonce !== 'string' || !HEX64.test(x.nonce)) fail('bad nonce');
    return { type: x.type as string };
}
export function validateInventoryRoot(v: JsonValue | undefined): { type: string } {
    const x = o(v);
    closed(x, [
        'type',
        'environment',
        'date',
        'tree_size',
        'root',
        'previous_root',
        'published_at',
    ]);
    if (x.type !== TYPES.inventoryRoot) fail('bad type');
    en(x.environment, ENV);
    date(x.date);
    n(x, 'tree_size');
    dig(x.root);
    if (x.previous_root !== null) dig(x.previous_root);
    dt(x.published_at);
    return { type: x.type as string };
}
export function validateInclusionProof(v: JsonValue | undefined): { type: string } {
    const x = o(v);
    closed(x, ['type', 'environment', 'date', 'tree_size', 'leaf_index', 'leaf', 'audit_path']);
    if (x.type !== TYPES.inclusionProof) fail('bad type');
    en(x.environment, ENV);
    date(x.date);
    n(x, 'tree_size');
    n(x, 'leaf_index');
    validateInventoryLeaf(x.leaf);
    arr(x, 'audit_path').forEach((h) => {
        if (typeof h !== 'string' || !HEX64.test(h)) fail('bad audit path');
    });
    return { type: x.type as string };
}
export function validateTrustBundle(v: JsonValue | undefined): { type: string } {
    const x = o(v);
    if (x.type !== TYPES.trustBundle) fail('bad type');
    return { type: x.type as string };
}
export function validateLegacyLeaf(v: JsonValue | undefined): { type: string } {
    const x = o(v);
    closed(x, ['type', 'submission_ref', 'evidence_digest', 'seal_status', 'nonce']);
    if (x.type !== TYPES.legacyLeaf) fail('bad type');
    if (typeof x.submission_ref !== 'string' || !HEX64.test(x.submission_ref)) fail('bad ref');
    dig(x.evidence_digest);
    en(x.seal_status, ['valid', 'invalid', 'unsealed']);
    if (typeof x.nonce !== 'string' || !HEX64.test(x.nonce)) fail('bad nonce');
    return { type: x.type as string };
}
export function validateLegacyRoot(v: JsonValue | undefined): { type: string } {
    const x = o(v);
    closed(x, [
        'type',
        'environment',
        'snapshot_id',
        'watermark',
        'previous_watermark',
        'taken_at',
        'tree_size',
        'root',
        'counts',
        'previous',
    ]);
    if (x.type !== TYPES.legacyRoot) fail('bad type');
    en(x.environment, ENV);
    uuid(x.snapshot_id);
    dec(x.watermark);
    dec(x.previous_watermark);
    dt(x.taken_at);
    n(x, 'tree_size');
    dig(x.root);
    if (x.previous !== null) dig(x.previous);
    return { type: x.type as string };
}
export function validatePackageIndex(v: JsonValue | undefined): { type: string } {
    const x = o(v);
    closed(x, ['type', 'package_id', 'completion_id', 'files']);
    if (x.type !== TYPES.packageIndex) fail('bad type');
    uuid(x.package_id);
    uuid(x.completion_id);
    arr(x, 'files').forEach((fv) => {
        const f = o(fv);
        closed(f, ['path', 'digest', 'bytes']);
        if (typeof f.path !== 'string') fail('bad path');
        dig(f.digest);
        n(f, 'bytes');
    });
    return { type: x.type as string };
}
const validators: Record<string, (v: JsonValue | undefined) => { type: string }> = {
    [TYPES.formDefinition]: validateFormDefinition,
    [TYPES.approvalInput]: validateApprovalInput,
    [TYPES.consentEvent]: validateConsentEvent,
    [TYPES.manifest]: validateManifest,
    [TYPES.archiveReceipt]: validateArchiveReceipt,
    [TYPES.completion]: validateCompletion,
    [TYPES.delivery]: validateDelivery,
    [TYPES.inventoryLeaf]: validateInventoryLeaf,
    [TYPES.inventoryRoot]: validateInventoryRoot,
    [TYPES.inclusionProof]: validateInclusionProof,
    [TYPES.trustBundle]: validateTrustBundle,
    [TYPES.legacyLeaf]: validateLegacyLeaf,
    [TYPES.legacyRoot]: validateLegacyRoot,
    [TYPES.packageIndex]: validatePackageIndex,
};
export function validateEvidenceObject(v: JsonValue | undefined): { type: string } {
    const x = o(v);
    if (typeof x.type !== 'string' || !validators[x.type]) fail('unknown type');
    return validators[x.type]!(v);
}
