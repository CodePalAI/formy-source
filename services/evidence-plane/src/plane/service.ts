import {
    EvidenceError,
    canonicalize,
    digestOf,
    isDigest,
    JWS_TYPES,
    merkleRoot,
    inclusionProof,
    signJws,
    TYPES,
    validateArchiveReceipt,
    validateCompletion,
    validateDelivery,
    validateInventoryRoot,
    validateLegacyRoot,
    validateManifest,
    parseCanonical,
    type Digest,
    type JsonValue,
} from '../core/index.js';
import { b64urlDecode, b64urlEncode, toHex } from '../core/encoding.js';
import { PlaneError } from './errors.js';
import type { PlanePorts, PlaneRole, StoreItem, StoreTransactWrite } from './ports.js';
import {
    ArchiveObjectMismatch,
    ArchivePreconditionFailed,
    StoreConditionFailed,
    StoreTransactionConflict,
} from './ports.js';
import {
    CONTROL_KEY,
    addDays,
    addSeconds,
    archiveKeyForObject,
    asInteger,
    asObject,
    asString,
    canonicalB64u,
    checksumHeaderFromDigest,
    compactDigestOfJws,
    dateOnly,
    digestBytes,
    digestCanonical,
    hexFromDigest,
    intakeKey,
    iso,
    nextDate,
    previousDate,
    rootHexDigest,
} from './util.js';

export type PlaneEnvironment = 'production' | 'staging' | 'development' | 'test';

export interface PlaneConfig {
    environment: PlaneEnvironment;
    lockDays: number;
    leaseSeconds: number;
    intakeUrlSeconds: number;
    selfPauseThreshold: number;
    selfPauseWindowSeconds: number;
}

const MAX_OBJECT_BYTES = 25 * 1024 * 1024;
const MAX_OBJECTS = 40;
const MAX_REQUEST_BYTES = 100 * 1024 * 1024;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const WORKSPACE_RE = /^[1-9][0-9]{0,18}$/u;
const RFC3339_UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u;

export class EvidencePlaneService {
    constructor(
        private readonly ports: PlanePorts,
        private readonly config: PlaneConfig,
    ) {}

    /** Writes what this invocation counted; the Lambda handler calls it once per event. */
    flushMetrics(): void {
        this.ports.metrics.flush();
    }

    private validateUuid(value: string, name: string): void {
        if (!UUID_RE.test(value)) throw new PlaneError('invalid_request', `${name} invalid uuid`);
    }

    private validateWorkspaceId(value: string): void {
        if (!WORKSPACE_RE.test(value))
            throw new PlaneError('invalid_request', 'workspace_id invalid');
    }

    private validateUtcTime(value: string, name: string): void {
        if (!RFC3339_UTC_RE.test(value) || new Date(value).toISOString() !== value)
            throw new PlaneError('invalid_request', `${name} invalid time`);
    }

    private assertClosedObject(
        value: Record<string, JsonValue>,
        keys: string[],
        name: string,
    ): void {
        for (const key of Object.keys(value))
            if (!keys.includes(key))
                throw new PlaneError('invalid_request', `${name} unexpected member ${key}`);
        for (const key of keys)
            if (!(key in value)) throw new PlaneError('invalid_request', `${name} missing ${key}`);
    }

    private async transactWriteWithRetry(ops: StoreTransactWrite[]): Promise<void> {
        for (let attempt = 0; attempt < 3; attempt++) {
            try {
                await this.ports.store.transactWrite(ops);
                return;
            } catch (error) {
                if (!(error instanceof StoreTransactionConflict) || attempt === 2)
                    throw error instanceof StoreTransactionConflict
                        ? new PlaneError('unavailable', 'store transaction conflict', {
                              retryable: true,
                          })
                        : error;
                await new Promise((resolve) => setTimeout(resolve, (attempt + 1) * 10));
            }
        }
    }

    async ensureControl(): Promise<StoreItem> {
        const existing = await this.ports.store.get(CONTROL_KEY);
        if (existing) return existing;
        const now = iso(this.ports.clock.now());
        const item: StoreItem = {
            ...CONTROL_KEY,
            state: 'running',
            epoch: 0,
            changed_at: now,
            changed_by: 'system',
            reason_code: null,
            version: 1,
        };
        try {
            await this.ports.store.put(item, { kind: 'notExists' });
            return item;
        } catch (error) {
            if (error instanceof StoreConditionFailed)
                return (await this.ports.store.get(CONTROL_KEY))!;
            throw error;
        }
    }

    private async withFailurePause<T>(kind: 'kms' | 'archive', fn: () => Promise<T>): Promise<T> {
        try {
            return await fn();
        } catch (error) {
            if (
                error instanceof PlaneError ||
                error instanceof StoreConditionFailed ||
                error instanceof ArchivePreconditionFailed
            )
                throw error;
            this.ports.metrics.count(kind === 'kms' ? 'KmsSignFailures' : 'ArchiveErrors');
            const now = this.ports.clock.now();
            const windowStart = now.getTime() - this.config.selfPauseWindowSeconds * 1000;
            await this.ports.store.put({
                pk: `FAILURE#${kind}`,
                sk: `${iso(now)}#${this.ports.ids.uuidv7()}`,
                at: iso(now),
                ttl: Math.floor(
                    addSeconds(now, this.config.selfPauseWindowSeconds).getTime() / 1000,
                ),
            });
            const recent = (await this.ports.store.query(`FAILURE#${kind}`)).filter(
                (item) => Date.parse(String(item.at)) >= windowStart,
            );
            const control = await this.ensureControl();
            if (recent.length >= this.config.selfPauseThreshold && control.state !== 'paused') {
                await this.pause(
                    {
                        actor: { id: 'system', role: 'system', display: 'plane' },
                        reason_code: kind === 'kms' ? 'plane_fault' : 'plane_fault',
                        note: `${kind} failures reached self-pause threshold`,
                    },
                    'system',
                );
            }
            throw error;
        }
    }

    private async requireRunning(epoch?: number): Promise<StoreItem> {
        const control = await this.ensureControl();
        if (control.state !== 'running')
            throw new PlaneError('paused', 'evidence plane is paused', { retryable: true });
        if (epoch !== undefined && control.epoch !== epoch) {
            this.ports.metrics.count('StaleEpochs');
            throw new PlaneError('stale_epoch', 'safety epoch changed', { retryable: true });
        }
        return control;
    }

    private async ensureNotDeletedByRequest(requestId: string): Promise<StoreItem> {
        return this.requestMeta(requestId);
    }

    private async requestMeta(requestId: string): Promise<StoreItem> {
        const item = await this.ports.store.get({ pk: `REQ#${requestId}`, sk: 'META' });
        if (!item) throw new PlaneError('not_found', 'request not found');
        if (typeof item.access_revoked_at === 'string')
            throw new PlaneError('deleted', 'request is deleted', { retryable: false });
        return item;
    }

    async lease(): Promise<JsonValue> {
        const control = await this.requireRunning();
        const now = this.ports.clock.now();
        const leaseId = this.ports.ids.uuidv7();
        const expires = addSeconds(now, this.config.leaseSeconds);
        await this.ports.store.put({
            pk: `LEASE#${leaseId}`,
            sk: 'LEASE',
            epoch: control.epoch,
            issued_at: iso(now),
            expires_at: iso(expires),
            ttl: Math.floor(expires.getTime() / 1000),
        });
        this.ports.metrics.count('Admissions');
        return {
            lease_id: leaseId,
            epoch: control.epoch as number,
            state: 'running',
            issued_at: iso(now),
            expires_at: iso(expires),
        };
    }

    async status(): Promise<JsonValue> {
        let table = true;
        let control: StoreItem;
        try {
            control = await this.ensureControl();
        } catch (error) {
            table = false;
            throw error;
        }
        const bundle = await this.ports.keys.publicBundle();
        const head = await this.ports.store.get({ pk: 'ROOT_HEAD', sk: 'HEAD' });
        const archive = await this.ports.archive.probe();
        const keys = await this.ports.keys.healthy();
        this.ports.metrics.gauge('PlaneStatePaused', control.state === 'paused' ? 1 : 0);
        return {
            environment: this.config.environment,
            state: control.state as string,
            epoch: control.epoch as number,
            changed_at: control.changed_at as string,
            reason_code: (control.reason_code as JsonValue) ?? null,
            keys: bundle.keys.map((key) => ({
                kid: key.kid,
                purposes: key.purposes,
                status: key.revoked_at ? 'revoked' : key.retired_at ? 'retired' : 'active',
            })),
            inventory: {
                last_root_date: (head?.date as JsonValue) ?? null,
                last_root_digest: (head?.jws_digest as JsonValue) ?? null,
            },
            checks: { table, archive, keys },
            time: iso(this.ports.clock.now()),
        };
    }

    async intake(body: Record<string, JsonValue>): Promise<JsonValue> {
        const requestId = asString(body.request_id, 'request_id');
        this.validateUuid(requestId, 'request_id');
        const workspaceId = asString(body.workspace_id, 'workspace_id');
        this.validateWorkspaceId(workspaceId);
        const objects = Array.isArray(body.objects) ? body.objects : undefined;
        if (!objects) throw new PlaneError('invalid_request', 'objects must be an array');
        if (objects.length > MAX_OBJECTS)
            throw new PlaneError('invalid_request', 'too many objects');
        let total = 0;
        const uploads: JsonValue[] = [];
        const now = this.ports.clock.now();
        const expiresAt = iso(addSeconds(now, this.config.intakeUrlSeconds));
        const existingMeta = await this.ports.store.get({ pk: `REQ#${requestId}`, sk: 'META' });
        if (existingMeta) {
            if (existingMeta.workspace_id !== workspaceId)
                throw new PlaneError('conflict', 'request belongs to another workspace', {
                    retryable: false,
                });
            if (typeof existingMeta.access_revoked_at === 'string')
                throw new PlaneError('deleted', 'request is deleted', { retryable: false });
        } else {
            try {
                await this.ports.store.put(
                    {
                        pk: `REQ#${requestId}`,
                        sk: 'META',
                        workspace_id: workspaceId,
                        created_at: iso(now),
                        access_revoked_at: null,
                        delete_after: null,
                        deleted_at: null,
                        hold_ids: [],
                        completion_ids: [],
                    },
                    { kind: 'notExists' },
                );
            } catch (error) {
                if (!(error instanceof StoreConditionFailed)) throw error;
                const current = await this.ports.store.get({ pk: `REQ#${requestId}`, sk: 'META' });
                if (!current) throw error;
                if (current.workspace_id !== workspaceId)
                    throw new PlaneError('conflict', 'request belongs to another workspace', {
                        retryable: false,
                    });
                if (typeof current.access_revoked_at === 'string')
                    throw new PlaneError('deleted', 'request is deleted', { retryable: false });
            }
        }
        await this.ports.store
            .put(
                { pk: `WORKSPACE#${workspaceId}`, sk: `REQ#${requestId}`, created_at: iso(now) },
                { kind: 'notExists' },
            )
            .catch((error: unknown) => {
                if (!(error instanceof StoreConditionFailed)) throw error;
            });
        for (const value of objects) {
            const object = asObject(value, 'object');
            this.assertClosedObject(object, ['digest', 'bytes', 'media_type'], 'object');
            const digest = asString(object.digest, 'digest');
            if (!isDigest(digest)) throw new PlaneError('invalid_request', 'invalid digest');
            const bytes = asInteger(object.bytes, 'bytes');
            const mediaType = asString(object.media_type, 'media_type');
            if (bytes > MAX_OBJECT_BYTES)
                throw new PlaneError('invalid_request', 'object too large');
            total += bytes;
            if (total > MAX_REQUEST_BYTES)
                throw new PlaneError('invalid_request', 'request too large');
            const itemKey = { pk: `REQ#${requestId}`, sk: `OBJ#${hexFromDigest(digest)}` };
            const existing = await this.ports.store.get(itemKey);
            if (existing && (existing.bytes !== bytes || existing.media_type !== mediaType))
                throw new PlaneError('conflict', 'object digest already has different content', {
                    retryable: false,
                });
            if (existing?.state === 'adopted') {
                uploads.push({ digest, state: 'adopted' });
                continue;
            }
            await this.ports.store
                .put(
                    {
                        ...itemKey,
                        digest,
                        bytes,
                        media_type: mediaType,
                        state: 'intake',
                        created_at: iso(now),
                    },
                    { kind: 'notExists' },
                )
                .catch((error: unknown) => {
                    if (!(error instanceof StoreConditionFailed)) throw error;
                });
            const presigned = await this.ports.archive.presignPut({
                key: intakeKey(requestId, digest),
                checksumSha256: checksumHeaderFromDigest(digest),
                contentType: mediaType,
                expiresAt,
            });
            uploads.push({
                digest,
                method: 'PUT',
                url: presigned.url,
                headers: presigned.headers,
                expires_at: expiresAt,
            });
        }
        return { uploads };
    }

    private async activeHoldIdsFor(requestId: string, workspaceId?: string): Promise<string[]> {
        const requestHolds = await this.ports.store.query(
            `HOLDSCOPE#request#${requestId}`,
            'HOLD#',
        );
        const workspaceHolds = workspaceId
            ? await this.ports.store.query(`HOLDSCOPE#workspace#${workspaceId}`, 'HOLD#')
            : [];
        return [...requestHolds, ...workspaceHolds]
            .filter((hold) => hold.released_at === null)
            .map((hold) => hold.sk.slice(5));
    }

    private async recordArchivedArtifact(
        requestId: string,
        key: string,
        versionId: string,
        retainUntil: string,
    ): Promise<void> {
        const meta = await this.ports.store.get({ pk: `REQ#${requestId}`, sk: 'META' });
        const holdIds = await this.activeHoldIdsFor(
            requestId,
            meta?.workspace_id as string | undefined,
        );
        let legalHold = false;
        if (holdIds.length > 0 && versionId) {
            await this.withFailurePause('archive', () =>
                this.ports.archive.putLegalHold(key, versionId, true),
            );
            legalHold = true;
        }
        await this.ports.store
            .put(
                {
                    pk: `REQ#${requestId}`,
                    sk: `ARCHIVE#${key}`,
                    version_id: versionId,
                    retain_until: retainUntil,
                    legal_hold: legalHold,
                },
                { kind: 'notExists' },
            )
            .catch((error: unknown) => {
                if (!(error instanceof StoreConditionFailed)) throw error;
            });
        const metaAfter = await this.ports.store.get({ pk: `REQ#${requestId}`, sk: 'META' });
        const holdIdsAfter = await this.activeHoldIdsFor(
            requestId,
            metaAfter?.workspace_id as string | undefined,
        );
        if (!legalHold && holdIdsAfter.length > 0 && versionId) {
            await this.withFailurePause('archive', () =>
                this.ports.archive.putLegalHold(key, versionId, true),
            );
            await this.ports.store.update(
                { pk: `REQ#${requestId}`, sk: `ARCHIVE#${key}` },
                { legal_hold: true },
            );
        }
    }

    private async archivePutIfAbsentForRequest(args: {
        requestId: string;
        key: string;
        body: Uint8Array;
        contentType: string;
        retainUntil: string;
    }): Promise<string> {
        try {
            const out = await this.withFailurePause('archive', () =>
                this.ports.archive.putIfAbsent(args),
            );
            await this.recordArchivedArtifact(
                args.requestId,
                out.key,
                out.versionId,
                out.retainUntil,
            );
            return new TextDecoder().decode(args.body);
        } catch (error) {
            if (!(error instanceof ArchivePreconditionFailed)) throw error;
            return new TextDecoder().decode(await this.ports.archive.get(args.key));
        }
    }

    private async adoptManifestObjects(
        requestId: string,
        objects: JsonValue[],
        now: Date,
    ): Promise<JsonValue[]> {
        const receipts: JsonValue[] = [];
        const retainUntil = iso(addDays(now, this.config.lockDays));
        for (const value of objects) {
            const object = asObject(value, 'manifest object');
            const digest = asString(object.digest, 'digest');
            const bytes = asInteger(object.bytes, 'bytes');
            const mediaType = asString(object.media_type, 'media_type');
            const digestHex = hexFromDigest(digest);
            const key = { pk: `REQ#${requestId}`, sk: `OBJ#${digestHex}` };
            const item = await this.ports.store.get(key);
            if (item?.state === 'adopted' && typeof item.receipt_b64 === 'string') {
                receipts.push(
                    JSON.parse(
                        Buffer.from(item.receipt_b64, 'base64').toString('utf8'),
                    ) as JsonValue,
                );
                continue;
            }
            const sourceKey = intakeKey(requestId, digest);
            const head = await this.ports.archive.head(sourceKey).catch(() => {
                throw new PlaneError('not_ready', 'intake object is missing', { retryable: true });
            });
            if (head.bytes !== bytes || head.checksumSha256 !== checksumHeaderFromDigest(digest)) {
                this.ports.metrics.count('Conflicts');
                throw new PlaneError(
                    'object_mismatch',
                    'intake object differs from declared digest or size',
                    { retryable: false },
                );
            }
            const copied = await this.withFailurePause('archive', () =>
                this.ports.archive.copyToArchive({
                    sourceKey,
                    archiveKey: archiveKeyForObject(requestId, digest),
                    retainUntil,
                    checksumSha256: checksumHeaderFromDigest(digest),
                }),
            ).catch(async (error: unknown) => {
                if (error instanceof ArchiveObjectMismatch) {
                    await this.ports.alerts.publish('object_mismatch', { request_id: requestId });
                    throw new PlaneError('object_mismatch', 'archive object differs', {
                        retryable: false,
                    });
                }
                throw error;
            });
            await this.recordArchivedArtifact(
                requestId,
                copied.key,
                copied.versionId,
                copied.retainUntil,
            );
            const receipt: JsonValue = {
                type: TYPES.archiveReceipt,
                environment: this.config.environment,
                request_id: requestId,
                digest,
                bytes,
                media_type: mediaType,
                archive: {
                    region: 'il-central-1',
                    key: copied.key,
                    version_id: copied.versionId,
                    lock_mode: 'COMPLIANCE',
                    retain_until: copied.retainUntil,
                },
                stored_at: iso(now),
            };
            validateArchiveReceipt(receipt);
            const receiptDigest = await digestCanonical(receipt);
            const receiptKey = `receipts/${requestId}/${digestHex}.json`;
            await this.withFailurePause('archive', () =>
                this.ports.archive.putIfAbsent({
                    key: receiptKey,
                    body: canonicalize(receipt),
                    contentType: 'application/json',
                    retainUntil,
                }),
            )
                .then((out) =>
                    this.recordArchivedArtifact(requestId, out.key, out.versionId, out.retainUntil),
                )
                .catch((error: unknown) => {
                    if (!(error instanceof ArchivePreconditionFailed)) throw error;
                });
            await this.ports.store.update(key, {
                state: 'adopted',
                archive_key: copied.key,
                version_id: copied.versionId,
                retain_until: copied.retainUntil,
                receipt_digest: receiptDigest,
                receipt_b64: Buffer.from(JSON.stringify(receipt)).toString('base64'),
            });
            receipts.push(receipt);
        }
        return receipts;
    }

    async manifest(body: Record<string, JsonValue>): Promise<JsonValue> {
        const requestId = asString(body.request_id, 'request_id');
        this.validateUuid(requestId, 'request_id');
        const epoch = asInteger(body.epoch, 'epoch');
        await this.requireRunning(epoch);
        const request = await this.requestMeta(requestId);
        const manifest = body.manifest;
        const manifestObject = this.parseRequestPayload(manifest);
        this.invalidRequestOnEvidenceError(() => validateManifest(manifestObject));
        const mo = manifestObject as Record<string, JsonValue>;
        if (mo.request_id !== requestId || mo.environment !== this.config.environment)
            throw new PlaneError('invalid_request', 'manifest mismatch');
        if (mo.workspace_id !== request.workspace_id)
            throw new PlaneError('invalid_request', 'manifest workspace mismatch');
        const manifestObjects = mo.objects as JsonValue[];
        const manifestDigests = new Set(
            manifestObjects.map((value) => asString(asObject(value, 'object').digest, 'digest')),
        );
        if (!manifestDigests.has(asString(mo.approval_input, 'approval_input')))
            throw new PlaneError('invalid_request', 'approval input is not in manifest objects');
        for (const digest of mo.consent_events as JsonValue[])
            if (!manifestDigests.has(asString(digest, 'consent_event')))
                throw new PlaneError('invalid_request', 'consent event is not in manifest objects');
        const manifestDigest = await digestCanonical(manifestObject);
        const manifestHex = hexFromDigest(manifestDigest);
        const existing = await this.ports.store.get({
            pk: `REQ#${requestId}`,
            sk: `MANIFEST#${manifestHex}`,
        });
        if (existing?.attestation)
            return {
                manifest_digest: manifestDigest,
                attestation: existing.attestation as string,
                receipts: existing.receipts as JsonValue,
            };
        const now = this.ports.clock.now();
        const receipts = await this.adoptManifestObjects(requestId, manifestObjects, now);
        const signer = await this.ports.keys.signerFor('manifest');
        let attestation = await this.withFailurePause('kms', () =>
            signJws({
                typ: JWS_TYPES.manifest,
                payload: manifestObject,
                signer,
                signedAt: iso(now),
            }),
        );
        let attestationDigest = await compactDigestOfJws(attestation);
        const retainUntil = iso(addDays(now, this.config.lockDays));
        const manifestJsonKey = `manifests/${requestId}/${manifestHex}.json`;
        await this.withFailurePause('archive', () =>
            this.ports.archive.putIfAbsent({
                key: manifestJsonKey,
                body: canonicalize(manifestObject),
                contentType: 'application/json',
                retainUntil,
            }),
        )
            .then((out) =>
                this.recordArchivedArtifact(requestId, out.key, out.versionId, out.retainUntil),
            )
            .catch((error: unknown) => {
                if (!(error instanceof ArchivePreconditionFailed)) throw error;
            });
        const manifestJwsKey = `manifests/${requestId}/${manifestHex}.jws`;
        try {
            const out = await this.withFailurePause('archive', () =>
                this.ports.archive.putIfAbsent({
                    key: manifestJwsKey,
                    body: new TextEncoder().encode(attestation),
                    contentType: 'application/jose',
                    retainUntil,
                }),
            );
            await this.recordArchivedArtifact(requestId, out.key, out.versionId, out.retainUntil);
        } catch (error) {
            if (!(error instanceof ArchivePreconditionFailed)) throw error;
            attestation = new TextDecoder().decode(await this.ports.archive.get(manifestJwsKey));
        }
        attestationDigest = await compactDigestOfJws(attestation);
        const receiptDigests = await Promise.all(
            receipts.map((receipt) => digestCanonical(receipt)),
        );
        const receiptPayloads = receipts.map((receipt) => canonicalB64u(receipt));
        await this.ports.store
            .put(
                {
                    pk: `REQ#${requestId}`,
                    sk: `MANIFEST#${manifestHex}`,
                    kid: signer.kid,
                    attestation_digest: attestationDigest,
                    attestation,
                    receipts: receiptPayloads,
                    receipt_digests: receiptDigests,
                    manifest: canonicalB64u(manifestObject),
                    workspace_id: mo.workspace_id,
                    approval_input: mo.approval_input,
                    consent_events: mo.consent_events,
                    created_at: iso(now),
                    archive_keys: [
                        `manifests/${requestId}/${manifestHex}.json`,
                        `manifests/${requestId}/${manifestHex}.jws`,
                    ],
                },
                { kind: 'notExists' },
            )
            .catch((error: unknown) => {
                if (!(error instanceof StoreConditionFailed)) throw error;
            });
        return { manifest_digest: manifestDigest, attestation, receipts: receiptPayloads };
    }

    private invalidRequestOnEvidenceError<T>(fn: () => T): T {
        try {
            return fn();
        } catch (error) {
            if (error instanceof EvidenceError)
                throw new PlaneError('invalid_request', error.message, { retryable: false });
            throw error;
        }
    }

    private parseRequestPayload(value: JsonValue | undefined): JsonValue {
        if (typeof value !== 'string')
            throw new PlaneError('invalid_request', 'payload must be base64url');
        try {
            return parseCanonical(b64urlDecode(value));
        } catch {
            throw new PlaneError('invalid_request', 'payload must decode to canonical JSON');
        }
    }

    async completion(body: Record<string, JsonValue>): Promise<JsonValue> {
        const requestId = asString(body.request_id, 'request_id');
        this.validateUuid(requestId, 'request_id');
        const completionId = asString(body.completion_id, 'completion_id');
        this.validateUuid(completionId, 'completion_id');
        const epoch = asInteger(body.epoch, 'epoch');
        const payload = this.parseRequestPayload(body.payload);
        this.invalidRequestOnEvidenceError(() => validateCompletion(payload));
        const co = payload as Record<string, JsonValue>;
        if (
            co.request_id !== requestId ||
            co.completion_id !== completionId ||
            co.environment !== this.config.environment
        )
            throw new PlaneError('invalid_request', 'completion mismatch');
        const payloadDigest = await digestCanonical(payload);
        const key = { pk: `COMPLETION#${completionId}`, sk: 'DECISION' };
        const existing = await this.ports.store.get(key);
        if (existing) {
            if (existing.payload_digest !== payloadDigest) {
                this.ports.metrics.count('Conflicts');
                throw new PlaneError('conflict', 'completion id already has different payload', {
                    retryable: false,
                });
            }
            await this.ensureNotDeletedByRequest(asString(existing.request_id, 'request_id'));
            if (existing.state !== 'published')
                return this.publishDecidedCompletion(existing, payload);
            return this.completionResult(existing);
        }
        await this.requireRunning(epoch);
        await this.requestMeta(requestId);
        const manifestHex = hexFromDigest(asString(co.manifest, 'manifest'));
        const manifestItemKey = { pk: `REQ#${requestId}`, sk: `MANIFEST#${manifestHex}` };
        const manifestItem = await this.ports.store.get(manifestItemKey);
        this.validateCompletionAgainstManifest(co, manifestItem);
        const decisionId = this.ports.ids.uuidv7();
        const now = this.ports.clock.now();
        const decidedAt = iso(now);
        const item: StoreItem = {
            ...key,
            request_id: requestId,
            payload_digest: payloadDigest,
            decision_id: decisionId,
            epoch,
            decided_at: decidedAt,
            state: 'decided',
            payload_b64: body.payload,
        };
        try {
            await this.transactWriteWithRetry([
                {
                    kind: 'check',
                    key: CONTROL_KEY,
                    condition: {
                        kind: 'and',
                        conditions: [
                            { kind: 'equals', field: 'state', value: 'running' },
                            { kind: 'equals', field: 'epoch', value: epoch },
                        ],
                    },
                },
                { kind: 'check', key: manifestItemKey, condition: { kind: 'exists' } },
                {
                    kind: 'check',
                    key: { pk: `REQ#${requestId}`, sk: 'META' },
                    condition: { kind: 'equals', field: 'access_revoked_at', value: null },
                },
                { kind: 'put', item, condition: { kind: 'notExists' } },
            ]);
        } catch (error) {
            if (error instanceof StoreConditionFailed) {
                if (error.index === 0) {
                    const control = await this.ensureControl();
                    if (control.state !== 'running')
                        throw new PlaneError('paused', 'evidence plane is paused', {
                            retryable: true,
                        });
                    throw new PlaneError('stale_epoch', 'safety epoch changed', {
                        retryable: true,
                    });
                }
                if (error.index === 1)
                    throw new PlaneError('not_ready', 'manifest is not attested', {
                        retryable: true,
                    });
                if (error.index === 2)
                    throw new PlaneError('deleted', 'request is deleted', { retryable: false });
                if (error.index === 3) {
                    const reread = await this.ports.store.get(key);
                    if (reread && reread.payload_digest === payloadDigest)
                        return this.completionResult(reread);
                    throw new PlaneError(
                        'conflict',
                        'completion id already has different payload',
                        { retryable: false },
                    );
                }
            }
            throw error;
        }
        const meta = await this.ports.store.get({ pk: `REQ#${requestId}`, sk: 'META' });
        const completionIds = new Set(
            ((meta?.completion_ids as string[] | undefined) ?? []) as string[],
        );
        completionIds.add(completionId);
        await this.ports.store.update(
            { pk: `REQ#${requestId}`, sk: 'META' },
            { completion_ids: Array.from(completionIds).sort() },
        );
        return this.publishDecidedCompletion(item, payload);
    }

    private validateCompletionAgainstManifest(
        co: Record<string, JsonValue>,
        manifestItem: StoreItem | undefined,
    ): void {
        if (!manifestItem?.attestation_digest)
            throw new PlaneError('not_ready', 'manifest is not attested', { retryable: true });
        if (co.manifest_attestation !== manifestItem.attestation_digest)
            throw new PlaneError('invalid_request', 'completion manifest attestation mismatch');
        if (co.workspace_id !== manifestItem.workspace_id)
            throw new PlaneError('invalid_request', 'completion workspace mismatch');
        if (co.approval_input !== manifestItem.approval_input)
            throw new PlaneError('invalid_request', 'completion approval input mismatch');
        const sameJson = (a: JsonValue, b: JsonValue): boolean =>
            JSON.stringify(a) === JSON.stringify(b);
        if (!sameJson(co.consent_events ?? [], (manifestItem.consent_events as JsonValue) ?? []))
            throw new PlaneError('invalid_request', 'completion consent events mismatch');
        const expectedReceipts = [...((manifestItem.receipt_digests as JsonValue[]) ?? [])].sort();
        const actualReceipts = [...((co.receipts as JsonValue[]) ?? [])].sort();
        if (!sameJson(actualReceipts, expectedReceipts))
            throw new PlaneError('invalid_request', 'completion receipts mismatch');
    }

    private async publishDecidedCompletion(
        item: StoreItem,
        payload: JsonValue,
    ): Promise<JsonValue> {
        const completionId = String(item.pk).slice('COMPLETION#'.length);
        const requestId = asString(item.request_id, 'request_id');
        await this.ensureNotDeletedByRequest(requestId);
        const signer = await this.ports.keys.signerFor('completion');
        const decidedAt = asString(item.decided_at, 'decided_at');
        const epoch = asInteger(item.epoch, 'epoch');
        const decisionId = asString(item.decision_id, 'decision_id');
        const completion = await this.withFailurePause('kms', () =>
            signJws({
                typ: JWS_TYPES.completion,
                payload,
                signer,
                signedAt: decidedAt,
                extraHeader: {
                    formy_decision_id: decisionId,
                    formy_epoch: epoch,
                    formy_decided_at: decidedAt,
                },
            }),
        );
        let completionToReturn = completion;
        let completionDigest = await compactDigestOfJws(completion);
        const retainUntil = iso(addDays(new Date(decidedAt), this.config.lockDays));
        const archiveKey = `completions/${completionId}.jws`;
        try {
            const out = await this.withFailurePause('archive', () =>
                this.ports.archive.putIfAbsent({
                    key: archiveKey,
                    body: new TextEncoder().encode(completion),
                    contentType: 'application/jose',
                    retainUntil,
                }),
            );
            await this.recordArchivedArtifact(requestId, out.key, out.versionId, out.retainUntil);
        } catch (error) {
            if (!(error instanceof ArchivePreconditionFailed)) throw error;
            completionToReturn = new TextDecoder().decode(await this.ports.archive.get(archiveKey));
            completionDigest = await compactDigestOfJws(completionToReturn);
        }
        const inventoryDate = await this.writeLeaf(
            completionId,
            completionDigest,
            this.ports.clock.now(),
        );
        const updated = await this.ports.store.update(
            { pk: `COMPLETION#${completionId}`, sk: 'DECISION' },
            {
                state: 'published',
                completion: completionToReturn,
                completion_digest: completionDigest,
                kid: signer.kid,
                inventory_date: inventoryDate,
            },
        );
        this.ports.metrics.count('Decisions');
        return this.completionResult(updated);
    }

    private async completionResult(item: StoreItem): Promise<JsonValue> {
        if (item.state !== 'published')
            return {
                state: item.state as string,
                decision_id: item.decision_id as string,
                epoch: item.epoch as number,
                decided_at: item.decided_at as string,
            };
        return {
            decision_id: item.decision_id as string,
            epoch: item.epoch as number,
            decided_at: item.decided_at as string,
            completion: item.completion as string,
            completion_digest: item.completion_digest as string,
            inventory_date: item.inventory_date as string,
        };
    }

    async getCompletion(completionId: string): Promise<JsonValue> {
        this.validateUuid(completionId, 'completion_id');
        const item = await this.ports.store.get({
            pk: `COMPLETION#${completionId}`,
            sk: 'DECISION',
        });
        if (!item) return { state: 'none' };
        await this.ensureNotDeletedByRequest(asString(item.request_id, 'request_id'));
        return {
            state: item.state as string,
            ...((await this.completionResult(item)) as Record<string, JsonValue>),
        };
    }

    private async writeLeaf(
        completionId: string,
        completionDigest: Digest,
        now: Date,
    ): Promise<string> {
        const existingProof = await this.ports.store.get({
            pk: `COMPLETION#${completionId}`,
            sk: 'PROOF',
        });
        if (existingProof?.date) return asString(existingProof.date, 'date');
        let day = dateOnly(now);
        while (await this.ports.store.get({ pk: `ROOT#${day}`, sk: 'ROOT' })) day = nextDate(day);
        const leaf: JsonValue = {
            type: TYPES.inventoryLeaf,
            completion_id: completionId,
            completion: completionDigest,
            nonce: this.ports.ids.nonceHex(),
        };
        try {
            await this.transactWriteWithRetry([
                {
                    kind: 'check',
                    key: { pk: `ROOT#${day}`, sk: 'ROOT' },
                    condition: { kind: 'notExists' },
                },
                {
                    kind: 'put',
                    item: {
                        pk: `INVENTORY#${day}`,
                        sk: `LEAF#${completionId}`,
                        nonce: leaf.nonce as string,
                        completion_digest: completionDigest,
                        leaf: canonicalB64u(leaf),
                        added_at: iso(now),
                    },
                    condition: { kind: 'notExists' },
                },
                {
                    kind: 'put',
                    item: { pk: `COMPLETION#${completionId}`, sk: 'PROOF', date: day },
                    condition: { kind: 'notExists' },
                },
                { kind: 'put', item: { pk: 'INVENTORY_DAYS', sk: day, date: day } },
            ]);
            return day;
        } catch (error) {
            if (error instanceof StoreConditionFailed) {
                const reread = await this.ports.store.get({
                    pk: `COMPLETION#${completionId}`,
                    sk: 'PROOF',
                });
                if (reread?.date) return asString(reread.date, 'date');
                if (error.index === 0)
                    return this.writeLeaf(
                        completionId,
                        completionDigest,
                        addDays(new Date(`${day}T00:00:00.000Z`), 1),
                    );
            }
            throw error;
        }
    }

    async delivery(body: Record<string, JsonValue>): Promise<JsonValue> {
        const completionId = asString(body.completion_id, 'completion_id');
        this.validateUuid(completionId, 'completion_id');
        const epoch = asInteger(body.epoch, 'epoch');
        await this.requireRunning(epoch);
        const decision = await this.ports.store.get({
            pk: `COMPLETION#${completionId}`,
            sk: 'DECISION',
        });
        if (!decision || decision.state !== 'published')
            throw new PlaneError('not_ready', 'completion is not published', { retryable: true });
        const requestId = asString(decision.request_id, 'request_id');
        await this.requestMeta(requestId);
        const payload = this.parseRequestPayload(body.delivery);
        this.invalidRequestOnEvidenceError(() => validateDelivery(payload));
        const delivery = payload as Record<string, JsonValue>;
        if (delivery.completion_id !== completionId)
            throw new PlaneError('invalid_request', 'delivery completion id mismatch');
        if (delivery.environment !== this.config.environment)
            throw new PlaneError('invalid_request', 'delivery environment mismatch');
        if ('request_id' in delivery && delivery.request_id !== requestId)
            throw new PlaneError('invalid_request', 'delivery request id mismatch');
        if (delivery.completion !== decision.completion_digest)
            throw new PlaneError('invalid_request', 'delivery completion digest mismatch');
        const deliveryDigest = await digestCanonical(payload);
        const deliveryHex = hexFromDigest(deliveryDigest);
        const existing = await this.ports.store.get({
            pk: `COMPLETION#${completionId}`,
            sk: `DELIVERY#${deliveryHex}`,
        });
        if (existing)
            return {
                attestation: existing.attestation as string,
                receipts: existing.receipts as JsonValue,
            };
        const now = this.ports.clock.now();
        const receipts = await this.adoptManifestObjects(
            requestId,
            delivery.objects as JsonValue[],
            now,
        );
        const signer = await this.ports.keys.signerFor('completion');
        let attestation = await this.withFailurePause('kms', () =>
            signJws({ typ: JWS_TYPES.delivery, payload, signer, signedAt: iso(now) }),
        );
        const key = `deliveries/${completionId}/${deliveryHex}.jws`;
        const retainUntil = iso(addDays(now, this.config.lockDays));
        try {
            const out = await this.withFailurePause('archive', () =>
                this.ports.archive.putIfAbsent({
                    key,
                    body: new TextEncoder().encode(attestation),
                    contentType: 'application/jose',
                    retainUntil,
                }),
            );
            await this.recordArchivedArtifact(requestId, out.key, out.versionId, out.retainUntil);
        } catch (error) {
            if (!(error instanceof ArchivePreconditionFailed)) throw error;
            attestation = new TextDecoder().decode(await this.ports.archive.get(key));
        }
        const receiptPayloads = receipts.map((receipt) => canonicalB64u(receipt));
        await this.ports.store
            .put(
                {
                    pk: `COMPLETION#${completionId}`,
                    sk: `DELIVERY#${deliveryHex}`,
                    attestation,
                    receipts: receiptPayloads,
                },
                { kind: 'notExists' },
            )
            .catch((error: unknown) => {
                if (!(error instanceof StoreConditionFailed)) throw error;
            });
        return { attestation, receipts: receiptPayloads };
    }

    async objectUrl(requestId: string, digestHex: string): Promise<JsonValue> {
        this.validateUuid(requestId, 'request_id');
        await this.requestMeta(requestId);
        const item = await this.ports.store.get({ pk: `REQ#${requestId}`, sk: `OBJ#${digestHex}` });
        if (!item || item.state !== 'adopted')
            throw new PlaneError('not_found', 'object not found');
        const expiresAt = iso(addSeconds(this.ports.clock.now(), 300));
        const signed = await this.ports.archive.presignGet({
            key: asString(item.archive_key, 'archive_key'),
            expiresAt,
        });
        return { url: signed.url, expires_at: expiresAt };
    }

    async publishDailyRoots(): Promise<JsonValue> {
        const target = previousDate(this.ports.clock.now());
        const head = await this.ports.store.get({ pk: 'ROOT_HEAD', sk: 'HEAD' });
        const sealing = await this.ports.store.query('ROOT_SEALING');
        let day: string;
        if (sealing.length > 0) day = asString(sealing[0]!.date, 'date');
        else if (head?.date) day = nextDate(asString(head.date, 'date'));
        else {
            const leaves = await this.ports.store.query('INVENTORY_DAYS');
            day = leaves[0]?.sk ?? target;
        }
        const published: string[] = [];
        while (day <= target) {
            await this.publishRootForDate(day);
            published.push(day);
            day = nextDate(day);
        }
        return { published };
    }

    async publishRootForDate(day: string): Promise<JsonValue> {
        let existing = await this.ports.store.get({ pk: `ROOT#${day}`, sk: 'ROOT' });
        const headBefore = await this.ports.store.get({ pk: 'ROOT_HEAD', sk: 'HEAD' });
        if (headBefore?.date && day <= asString(headBefore.date, 'date'))
            throw new PlaneError('conflict', 'root day is not after head', { retryable: false });
        if (
            headBefore?.date &&
            dateOnly(addDays(new Date(`${day}T00:00:00.000Z`), -1)) !== headBefore.date
        )
            throw new PlaneError('not_ready', 'previous root day is not published', {
                retryable: true,
            });
        if (existing?.state === 'published') {
            await this.rewriteProofIndexes(day);
            return { root: existing.root_jws as string };
        }
        const now = this.ports.clock.now();
        if (!existing) {
            try {
                await this.transactWriteWithRetry([
                    {
                        kind: 'put',
                        item: {
                            pk: `ROOT#${day}`,
                            sk: 'ROOT',
                            state: 'sealing',
                            sealed_at: iso(now),
                        },
                        condition: { kind: 'notExists' },
                    },
                    {
                        kind: 'put',
                        item: { pk: 'ROOT_SEALING', sk: day, date: day },
                        condition: { kind: 'notExists' },
                    },
                ]);
            } catch (error) {
                if (!(error instanceof StoreConditionFailed)) throw error;
            }
            existing = await this.ports.store.get({ pk: `ROOT#${day}`, sk: 'ROOT' });
        }
        const leaves = await this.ports.store.query(`INVENTORY#${day}`, 'LEAF#');
        const leafBytes = leaves.map((leaf) =>
            Buffer.from(asString(leaf.leaf, 'leaf'), 'base64url'),
        );
        const rootDigest = rootHexDigest(await merkleRoot(leafBytes));
        const head = await this.ports.store.get({ pk: 'ROOT_HEAD', sk: 'HEAD' });
        if (head?.date && day <= asString(head.date, 'date'))
            throw new PlaneError('conflict', 'root day is not after head', { retryable: false });
        if (head?.date && dateOnly(addDays(new Date(`${day}T00:00:00.000Z`), -1)) !== head.date)
            throw new PlaneError('not_ready', 'previous root day is not published', {
                retryable: true,
            });
        const nowIso = iso(this.ports.clock.now());
        const root: JsonValue = {
            type: TYPES.inventoryRoot,
            environment: this.config.environment,
            date: day,
            tree_size: leaves.length,
            root: rootDigest,
            previous_root: (head?.jws_digest as string | undefined) ?? null,
            published_at: nowIso,
        };
        this.invalidRequestOnEvidenceError(() => validateInventoryRoot(root));
        const signer = await this.ports.keys.signerFor('inventory');
        let jws = await this.withFailurePause('kms', () =>
            signJws({ typ: JWS_TYPES.root, payload: root, signer, signedAt: nowIso }),
        );
        const retainUntil = iso(addDays(this.ports.clock.now(), this.config.lockDays));
        const leavesKey = `inventory/leaves/${day}.json`;
        await this.withFailurePause('archive', () =>
            this.ports.archive.putIfAbsent({
                key: leavesKey,
                body: canonicalize(
                    leaves.map(
                        (leaf) =>
                            JSON.parse(
                                new TextDecoder().decode(
                                    Buffer.from(asString(leaf.leaf, 'leaf'), 'base64url'),
                                ),
                            ) as JsonValue,
                    ),
                ),
                contentType: 'application/json',
                retainUntil,
            }),
        ).catch((error: unknown) => {
            if (!(error instanceof ArchivePreconditionFailed)) throw error;
        });
        const rootKey = `inventory/roots/${day}.jws`;
        try {
            await this.withFailurePause('archive', () =>
                this.ports.archive.putIfAbsent({
                    key: rootKey,
                    body: new TextEncoder().encode(jws),
                    contentType: 'application/jose',
                    retainUntil,
                }),
            );
        } catch (error) {
            if (!(error instanceof ArchivePreconditionFailed)) throw error;
            jws = new TextDecoder().decode(await this.ports.archive.get(rootKey));
            const stored = parseCanonical(b64urlDecode(jws.split('.')[1] ?? '')) as Record<
                string,
                JsonValue
            >;
            if (
                stored.previous_root !== root.previous_root ||
                stored.root !== root.root ||
                stored.tree_size !== root.tree_size
            ) {
                await this.ports.alerts.publish('root_conflict', { date: day });
                throw new PlaneError('conflict', 'stored root does not match recomputed root', {
                    retryable: false,
                });
            }
        }
        const jwsDigest = await compactDigestOfJws(jws);
        const headCondition = head
            ? { kind: 'equals' as const, field: 'jws_digest', value: head.jws_digest }
            : { kind: 'notExists' as const };
        await this.transactWriteWithRetry([
            {
                kind: 'update',
                key: { pk: `ROOT#${day}`, sk: 'ROOT' },
                patch: {
                    state: 'published',
                    tree_size: leaves.length,
                    root_hex: hexFromDigest(rootDigest),
                    root_jws: jws,
                    jws_digest: jwsDigest,
                    previous_root: root.previous_root,
                    published_at: nowIso,
                },
                condition: { kind: 'equals', field: 'state', value: 'sealing' },
            },
            {
                kind: 'put',
                item: { pk: 'ROOT_HEAD', sk: 'HEAD', date: day, jws_digest: jwsDigest },
                condition: headCondition,
            },
            { kind: 'delete', key: { pk: 'ROOT_SEALING', sk: day } },
        ]);
        await this.rewriteProofIndexes(day);
        this.ports.metrics.count('RootPublished');
        return { root: jws, digest: jwsDigest };
    }

    private async rewriteProofIndexes(day: string): Promise<void> {
        const leaves = await this.ports.store.query(`INVENTORY#${day}`, 'LEAF#');
        for (let i = 0; i < leaves.length; i++)
            await this.ports.store.update(
                { pk: `COMPLETION#${leaves[i]!.sk.slice(5)}`, sk: 'PROOF' },
                { date: day, leaf_index: i, tree_size: leaves.length },
            );
    }

    async root(day: string): Promise<JsonValue> {
        const item = await this.ports.store.get({ pk: `ROOT#${day}`, sk: 'ROOT' });
        if (!item || item.state !== 'published')
            throw new PlaneError('not_found', 'root not found');
        return { root: item.root_jws as string };
    }

    async proof(completionId: string): Promise<JsonValue> {
        this.validateUuid(completionId, 'completion_id');
        const decision = await this.ports.store.get({
            pk: `COMPLETION#${completionId}`,
            sk: 'DECISION',
        });
        if (decision)
            await this.ensureNotDeletedByRequest(asString(decision.request_id, 'request_id'));
        const proofIndex = await this.ports.store.get({
            pk: `COMPLETION#${completionId}`,
            sk: 'PROOF',
        });
        if (!proofIndex)
            throw new PlaneError('not_ready', 'root not built yet', { retryable: true });
        const day = asString(proofIndex.date, 'date');
        const root = await this.ports.store.get({ pk: `ROOT#${day}`, sk: 'ROOT' });
        if (!root || root.state !== 'published')
            throw new PlaneError('not_ready', 'root not built yet', { retryable: true });
        const leaves = await this.ports.store.query(`INVENTORY#${day}`, 'LEAF#');
        const index =
            proofIndex.leaf_index === undefined
                ? leaves.findIndex((leaf) => leaf.sk === `LEAF#${completionId}`)
                : asInteger(proofIndex.leaf_index, 'leaf_index');
        if (index < 0) throw new PlaneError('not_ready', 'root not built yet', { retryable: true });
        const leaf = JSON.parse(
            new TextDecoder().decode(
                Buffer.from(asString(leaves[index]!.leaf, 'leaf'), 'base64url'),
            ),
        ) as JsonValue;
        const audit = await inclusionProof(
            leaves.map((l) => Buffer.from(asString(l.leaf, 'leaf'), 'base64url')),
            index,
        );
        return {
            proof: {
                type: TYPES.inclusionProof,
                environment: this.config.environment,
                date: day,
                tree_size: leaves.length,
                leaf_index: index,
                leaf,
                audit_path: audit.map(toHex),
            },
            root: root.root_jws as string,
        };
    }

    async trustBundle(): Promise<JsonValue> {
        return (await this.ports.keys.publicBundle()) as unknown as JsonValue;
    }

    async legacyRoot(body: Record<string, JsonValue>): Promise<JsonValue> {
        const epoch = asInteger(body.epoch, 'epoch');
        await this.requireRunning(epoch);
        const root = this.parseRequestPayload(body.root);
        this.invalidRequestOnEvidenceError(() => validateLegacyRoot(root));
        const snapshotId = asString(body.snapshot_id, 'snapshot_id');
        this.validateUuid(snapshotId, 'snapshot_id');
        const ro = root as Record<string, JsonValue>;
        if (ro.snapshot_id !== snapshotId || ro.environment !== this.config.environment)
            throw new PlaneError('invalid_request', 'legacy root mismatch');
        const existingIndex = await this.ports.store.get({
            pk: 'LEGACY_BY_SNAPSHOT',
            sk: snapshotId,
        });
        if (existingIndex) {
            const existing = await this.ports.store.get({
                pk: 'LEGACY_ROOT',
                sk: asString(existingIndex.root_sk, 'root_sk'),
            });
            if (existing)
                return { root: existing.root_jws as string, digest: existing.jws_digest as string };
        }
        const head = await this.ports.store.get({ pk: 'LEGACY_HEAD', sk: 'HEAD' });
        const expectedPrevious = (head?.jws_digest as string | undefined) ?? null;
        if (ro.previous !== expectedPrevious)
            throw new PlaneError('conflict', 'legacy previous digest mismatch', {
                retryable: false,
            });
        const now = this.ports.clock.now();
        const signer = await this.ports.keys.signerFor('inventory');
        let jws = await this.withFailurePause('kms', () =>
            signJws({ typ: JWS_TYPES.legacyRoot, payload: root, signer, signedAt: iso(now) }),
        );
        const key = `inventory/legacy/${snapshotId}.jws`;
        const retainUntil = iso(addDays(now, this.config.lockDays));
        try {
            await this.withFailurePause('archive', () =>
                this.ports.archive.putIfAbsent({
                    key,
                    body: new TextEncoder().encode(jws),
                    contentType: 'application/jose',
                    retainUntil,
                }),
            );
        } catch (error) {
            if (!(error instanceof ArchivePreconditionFailed)) throw error;
            jws = new TextDecoder().decode(await this.ports.archive.get(key));
        }
        const digest = await compactDigestOfJws(jws);
        const rootSk = `${asString(ro.taken_at, 'taken_at')}#${snapshotId}`;
        const headCondition = head
            ? { kind: 'equals' as const, field: 'jws_digest', value: ro.previous }
            : { kind: 'notExists' as const };
        try {
            await this.transactWriteWithRetry([
                {
                    kind: 'put',
                    item: {
                        pk: 'LEGACY_ROOT',
                        sk: rootSk,
                        watermark: ro.watermark,
                        tree_size: ro.tree_size,
                        root_hex: hexFromDigest(asString(ro.root, 'root')),
                        root_jws: jws,
                        jws_digest: digest,
                        previous: ro.previous,
                    },
                    condition: { kind: 'notExists' },
                },
                {
                    kind: 'put',
                    item: { pk: 'LEGACY_BY_SNAPSHOT', sk: snapshotId, root_sk: rootSk },
                    condition: { kind: 'notExists' },
                },
                {
                    kind: 'put',
                    item: {
                        pk: 'LEGACY_HEAD',
                        sk: 'HEAD',
                        snapshot_id: snapshotId,
                        jws_digest: digest,
                    },
                    condition: headCondition,
                },
            ]);
        } catch (error) {
            if (error instanceof StoreConditionFailed)
                throw new PlaneError('conflict', 'legacy chain moved', { retryable: false });
            throw error;
        }
        return { root: jws, digest };
    }

    private actor(body: Record<string, JsonValue>): JsonValue {
        const actor = asObject(body.actor, 'actor');
        this.assertClosedObject(actor, ['id', 'role', 'display'], 'actor');
        const role = asString(actor.role, 'actor.role');
        if (!['owner', 'admin', 'emergency', 'system'].includes(role))
            throw new PlaneError('invalid_request', 'invalid actor role');
        asString(actor.id, 'actor.id');
        asString(actor.display, 'actor.display');
        return actor;
    }

    async pause(
        body: Record<string, JsonValue>,
        callerRole: PlaneRole = 'control',
    ): Promise<JsonValue> {
        const reason = asString(body.reason_code, 'reason_code');
        if (
            ![
                'incident',
                'suspected_key_compromise',
                'plane_fault',
                'legal_request',
                'maintenance',
                'drill',
                'other',
            ].includes(reason)
        )
            throw new PlaneError('invalid_request', 'invalid pause reason');
        const actor = this.actor(body);
        for (let attempt = 0; attempt < 10; attempt++) {
            const now = iso(this.ports.clock.now());
            const control = await this.ensureControl();
            const nextEpoch = Number(control.epoch) + 1;
            try {
                await this.ports.store.update(
                    CONTROL_KEY,
                    {
                        state: 'paused',
                        epoch: nextEpoch,
                        changed_at: now,
                        changed_by: JSON.stringify(actor),
                        reason_code: reason,
                        version: Number(control.version ?? 0) + 1,
                    },
                    { kind: 'equals', field: 'version', value: control.version },
                );
                await this.afterControlUpdate(async () => {
                    await this.writeControlLog(
                        'pause',
                        control.state as string,
                        'paused',
                        nextEpoch,
                        body,
                        callerRole,
                    );
                    await this.ports.alerts.publish('Evidence plane paused', {
                        actor,
                        reason_code: reason,
                        caller_role: callerRole,
                    });
                });
                this.ports.metrics.count('Pauses');
                this.ports.metrics.gauge('PlaneStatePaused', 1);
                return { state: 'paused', epoch: nextEpoch, changed_at: now };
            } catch (error) {
                if (!(error instanceof StoreConditionFailed)) throw error;
            }
        }
        throw new PlaneError('unavailable', 'control update contention', { retryable: true });
    }

    async resume(
        body: Record<string, JsonValue>,
        callerRole: PlaneRole = 'operator',
    ): Promise<JsonValue> {
        const actor = this.actor(body);
        if (!asString(body.change_ref, 'change_ref'))
            throw new PlaneError('invalid_request', 'change_ref required');
        if (!asString(body.remediation, 'remediation'))
            throw new PlaneError('invalid_request', 'remediation required');
        for (let attempt = 0; attempt < 10; attempt++) {
            const now = iso(this.ports.clock.now());
            const control = await this.ensureControl();
            if (control.state === 'running')
                return { state: 'running', epoch: control.epoch as number };
            const nextEpoch = Number(control.epoch) + 1;
            try {
                await this.ports.store.update(
                    CONTROL_KEY,
                    {
                        state: 'running',
                        epoch: nextEpoch,
                        changed_at: now,
                        changed_by: JSON.stringify(actor),
                        reason_code: null,
                        version: Number(control.version ?? 0) + 1,
                    },
                    { kind: 'equals', field: 'version', value: control.version },
                );
                await this.afterControlUpdate(async () => {
                    await this.writeControlLog(
                        'resume',
                        control.state as string,
                        'running',
                        nextEpoch,
                        body,
                        callerRole,
                    );
                    await this.ports.alerts.publish('Evidence plane resumed', {
                        actor,
                        change_ref: body.change_ref ?? null,
                        caller_role: callerRole,
                    });
                });
                this.ports.metrics.gauge('PlaneStatePaused', 0);
                return { state: 'running', epoch: nextEpoch };
            } catch (error) {
                if (!(error instanceof StoreConditionFailed)) throw error;
            }
        }
        throw new PlaneError('unavailable', 'control update contention', { retryable: true });
    }

    private async afterControlUpdate(fn: () => Promise<void>): Promise<void> {
        try {
            await fn();
        } catch (error) {
            this.ports.metrics.count('AlertFailures');
            console.error(error);
        }
    }

    // Holds don't change the plane state; the entry records who placed or released one.
    private async logHoldChange(
        action: 'hold_place' | 'hold_release',
        body: Record<string, JsonValue>,
        callerRole: PlaneRole,
    ): Promise<void> {
        const control = await this.ensureControl();
        const state = control.state as string;
        await this.writeControlLog(action, state, state, Number(control.epoch), body, callerRole);
    }

    private async writeControlLog(
        action: string,
        from: string,
        to: string,
        epoch: number,
        body: Record<string, JsonValue>,
        callerRole: PlaneRole | null = null,
    ): Promise<void> {
        const now = iso(this.ports.clock.now());
        await this.ports.store.put({
            pk: `CONTROL_LOG#${now.slice(0, 7)}`,
            sk: `${now}#${this.ports.ids.uuidv7()}`,
            action,
            actor: JSON.stringify(body.actor ?? null),
            caller_role: callerRole,
            change_ref: body.change_ref ?? null,
            from_state: from,
            to_state: to,
            epoch,
            reason_code: body.reason_code ?? null,
            note_digest: body.note
                ? await digestOf(new TextEncoder().encode(String(body.note)))
                : null,
        });
    }

    async controlLog(since?: string): Promise<JsonValue> {
        if (since) this.validateUtcTime(since, 'since');
        const start = since ? new Date(since) : addDays(this.ports.clock.now(), -93);
        const logs: StoreItem[] = [];
        for (
            let at = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1));
            at <= this.ports.clock.now();
            at = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1))
        ) {
            logs.push(
                ...(await this.ports.store.query(`CONTROL_LOG#${at.toISOString().slice(0, 7)}`)),
            );
        }
        return logs
            .filter((item) => !since || item.sk >= since)
            .map((item) => ({
                at: String(item.sk).split('#')[0] ?? '',
                action: (item.action as JsonValue) ?? null,
                actor: (item.actor as JsonValue) ?? null,
                caller_role: (item.caller_role as JsonValue) ?? null,
                change_ref: (item.change_ref as JsonValue) ?? null,
                from_state: (item.from_state as JsonValue) ?? null,
                to_state: (item.to_state as JsonValue) ?? null,
                epoch: (item.epoch as JsonValue) ?? null,
                reason_code: (item.reason_code as JsonValue) ?? null,
                note_digest: (item.note_digest as JsonValue) ?? null,
            }));
    }

    async placeHold(
        body: Record<string, JsonValue>,
        callerRole: PlaneRole = 'control',
    ): Promise<JsonValue> {
        const holdId = asString(body.hold_id, 'hold_id');
        this.validateUuid(holdId, 'hold_id');
        const scope = asObject(body.scope, 'scope');
        this.assertClosedObject(scope, ['type', 'ref'], 'scope');
        const scopeType = asString(scope.type, 'scope.type');
        if (!['request', 'workspace'].includes(scopeType))
            throw new PlaneError('invalid_request', 'invalid hold scope');
        const scopeRef = asString(scope.ref, 'scope.ref');
        if (scopeType === 'request') this.validateUuid(scopeRef, 'scope.ref');
        else this.validateWorkspaceId(scopeRef);
        const reason = asString(body.reason_code, 'reason_code');
        if (!['litigation', 'regulator', 'incident', 'customer_request', 'other'].includes(reason))
            throw new PlaneError('invalid_request', 'invalid hold reason');
        const actor = this.actor(body);
        const existing = await this.ports.store.get({ pk: `HOLD#${holdId}`, sk: 'HOLD' });
        if (existing) {
            if (
                existing.scope_type !== scopeType ||
                existing.scope_ref !== scopeRef ||
                existing.reason_code !== reason
            )
                throw new PlaneError('conflict', 'hold id already has different content', {
                    retryable: false,
                });
            await this.applyLegalHoldsForScope(scopeType, scopeRef);
            return this.holdJson(existing);
        }
        const now = iso(this.ports.clock.now());
        const item: StoreItem = {
            pk: `HOLD#${holdId}`,
            sk: 'HOLD',
            scope_type: scopeType,
            scope_ref: scopeRef,
            reason_code: reason,
            placed_by: JSON.stringify(actor),
            placed_at: now,
            released_at: null,
            released_by: null,
            release_change_ref: null,
        };
        await this.transactWriteWithRetry([
            { kind: 'put', item, condition: { kind: 'notExists' } },
            {
                kind: 'put',
                item: {
                    pk: 'HOLDS',
                    sk: `${now}#${holdId}`,
                    hold_id: holdId,
                    scope_type: scopeType,
                    scope_ref: scopeRef,
                    released_at: null,
                },
                condition: { kind: 'notExists' },
            },
            {
                kind: 'put',
                item: {
                    pk: `HOLDSCOPE#${scopeType}#${scopeRef}`,
                    sk: `HOLD#${holdId}`,
                    released_at: null,
                },
                condition: { kind: 'notExists' },
            },
        ]);
        await this.afterControlUpdate(async () => {
            await this.logHoldChange(
                'hold_place',
                { actor, reason_code: reason, note: holdId },
                callerRole,
            );
            await this.ports.alerts.publish('Evidence hold placed', {
                hold_id: holdId,
                scope_type: scopeType,
                scope_ref: scopeRef,
                reason_code: reason,
                actor,
                caller_role: callerRole,
            });
        });
        await this.applyLegalHoldsForScope(scopeType, scopeRef);
        return this.holdJson(item);
    }

    private async applyLegalHoldsForScope(scopeType: string, scopeRef: string): Promise<void> {
        for (const requestId of await this.requestsForScope(scopeType, scopeRef)) {
            for (const artifact of await this.ports.store.query(`REQ#${requestId}`, 'ARCHIVE#')) {
                if (artifact.legal_hold === true) continue;
                const key = artifact.sk.slice('ARCHIVE#'.length);
                const versionId = asString(artifact.version_id, 'version_id');
                await this.withFailurePause('archive', () =>
                    this.ports.archive.putLegalHold(key, versionId, true),
                );
                await this.ports.store.update(
                    { pk: artifact.pk, sk: artifact.sk },
                    { legal_hold: true },
                );
            }
        }
    }

    async releaseHold(
        holdId: string,
        body: Record<string, JsonValue>,
        callerRole: PlaneRole = 'operator',
    ): Promise<JsonValue> {
        this.validateUuid(holdId, 'hold_id');
        const changeRef = asString(body.change_ref, 'change_ref');
        if (!changeRef) throw new PlaneError('invalid_request', 'change_ref required');
        const actor = this.actor(body);
        const item = await this.ports.store.get({ pk: `HOLD#${holdId}`, sk: 'HOLD' });
        if (!item) throw new PlaneError('not_found', 'hold not found');
        const scopeType = asString(item.scope_type, 'scope_type');
        const scopeRef = asString(item.scope_ref, 'scope_ref');
        if (item.released_at) {
            await this.liftLegalHoldsForScope(scopeType, scopeRef);
            return this.holdJson(item);
        }
        const now = iso(this.ports.clock.now());
        let released = true;
        await this.transactWriteWithRetry([
            {
                kind: 'update',
                key: { pk: `HOLD#${holdId}`, sk: 'HOLD' },
                patch: {
                    released_at: now,
                    released_by: JSON.stringify(actor),
                    release_change_ref: changeRef,
                },
                condition: { kind: 'equals', field: 'released_at', value: null },
            },
            {
                kind: 'update',
                key: { pk: `HOLDSCOPE#${scopeType}#${scopeRef}`, sk: `HOLD#${holdId}` },
                patch: { released_at: now },
                condition: { kind: 'equals', field: 'released_at', value: null },
            },
            {
                kind: 'update',
                key: { pk: 'HOLDS', sk: `${asString(item.placed_at, 'placed_at')}#${holdId}` },
                patch: { released_at: now },
                condition: { kind: 'equals', field: 'released_at', value: null },
            },
        ]).catch(async (error: unknown) => {
            if (!(error instanceof StoreConditionFailed)) throw error;
            released = false;
        });
        const updated = (await this.ports.store.get({ pk: `HOLD#${holdId}`, sk: 'HOLD' }))!;
        if (released)
            await this.afterControlUpdate(async () => {
                await this.logHoldChange(
                    'hold_release',
                    { actor, change_ref: changeRef, note: holdId },
                    callerRole,
                );
                await this.ports.alerts.publish('Evidence hold released', {
                    hold_id: holdId,
                    scope_type: scopeType,
                    scope_ref: scopeRef,
                    change_ref: changeRef,
                    actor,
                    caller_role: callerRole,
                });
            });
        await this.liftLegalHoldsForScope(scopeType, scopeRef);
        return this.holdJson(updated);
    }

    private async liftLegalHoldsForScope(scopeType: string, scopeRef: string): Promise<void> {
        for (const requestId of await this.requestsForScope(scopeType, scopeRef)) {
            const meta = await this.ports.store.get({ pk: `REQ#${requestId}`, sk: 'META' });
            const active = await this.activeHoldIdsFor(
                requestId,
                meta?.workspace_id as string | undefined,
            );
            if (active.length > 0) continue;
            for (const artifact of await this.ports.store.query(`REQ#${requestId}`, 'ARCHIVE#')) {
                const key = artifact.sk.slice('ARCHIVE#'.length);
                const versionId = asString(artifact.version_id, 'version_id');
                await this.withFailurePause('archive', () =>
                    this.ports.archive.putLegalHold(key, versionId, false),
                );
                await this.ports.store.update(
                    { pk: artifact.pk, sk: artifact.sk },
                    { legal_hold: false },
                );
            }
        }
    }

    async holds(): Promise<JsonValue> {
        const indexes = await this.ports.store.query('HOLDS');
        const holds: JsonValue[] = [];
        for (const index of indexes) {
            const hold = await this.ports.store.get({
                pk: `HOLD#${index.hold_id as string}`,
                sk: 'HOLD',
            });
            if (hold) holds.push(this.holdJson(hold));
        }
        return holds;
    }

    private holdJson(item: StoreItem): JsonValue {
        return {
            id: String(item.pk).slice(5),
            scope_type: item.scope_type as string,
            scope_ref: item.scope_ref as string,
            reason_code: item.reason_code as string,
            placed_by: item.placed_by as string,
            placed_at: item.placed_at as string,
            released_at: (item.released_at as JsonValue) ?? null,
            released_by: (item.released_by as JsonValue) ?? null,
            release_change_ref: (item.release_change_ref as JsonValue) ?? null,
        };
    }

    private async requestsForScope(scopeType: string, scopeRef: string): Promise<string[]> {
        if (scopeType === 'request') return [scopeRef];
        if (scopeType === 'workspace')
            return (await this.ports.store.query(`WORKSPACE#${scopeRef}`, 'REQ#')).map((item) =>
                item.sk.slice(4),
            );
        throw new PlaneError('invalid_request', 'invalid hold scope');
    }

    async deleteRequest(
        requestId: string,
        body: Record<string, JsonValue>,
        callerRole: PlaneRole = 'control',
    ): Promise<JsonValue> {
        this.validateUuid(requestId, 'request_id');
        const reason = asString(body.reason_code, 'reason_code');
        if (
            ![
                'customer_deletion',
                'workspace_deletion',
                'account_deletion',
                'retention',
                'legal',
            ].includes(reason)
        )
            throw new PlaneError('invalid_request', 'invalid deletion reason');
        const actor = this.actor(body);
        const meta = await this.ports.store.get({ pk: `REQ#${requestId}`, sk: 'META' });
        if (!meta) throw new PlaneError('not_found', 'request not found');
        if (meta.access_revoked_at)
            return {
                access_revoked_at: meta.access_revoked_at as string,
                delete_after: meta.delete_after as string,
            };
        // A held request stays readable. The app keeps the deletion waiting and sends
        // it again once the hold is released (G09 review F1).
        const held = await this.activeHoldIdsFor(
            requestId,
            meta.workspace_id as string | undefined,
        );
        if (held.length > 0)
            throw new PlaneError('conflict', 'request is under a legal hold', {
                retryable: true,
                extra: { reason: 'held' },
            });
        const now = iso(this.ports.clock.now());
        const artifacts = await this.ports.store.query(`REQ#${requestId}`, 'ARCHIVE#');
        const retainUntil = artifacts
            .map((o) =>
                typeof o.retain_until === 'string' ? Date.parse(o.retain_until) : Date.parse(now),
            )
            .filter(Number.isFinite);
        const deleteAfter = iso(new Date(Math.max(Date.parse(now), ...retainUntil)));
        try {
            await this.transactWriteWithRetry([
                {
                    kind: 'update',
                    key: { pk: `REQ#${requestId}`, sk: 'META' },
                    patch: {
                        access_revoked_at: now,
                        delete_after: deleteAfter,
                        deletion_actor: JSON.stringify(actor),
                        deletion_reason_code: reason,
                    },
                    condition: { kind: 'equals', field: 'access_revoked_at', value: null },
                },
                {
                    kind: 'put',
                    item: {
                        pk: 'DELETION_DUE',
                        sk: `${deleteAfter}#${requestId}`,
                        request_id: requestId,
                        delete_after: deleteAfter,
                        reason_code: reason,
                    },
                    condition: { kind: 'notExists' },
                },
            ]);
        } catch (error) {
            if (!(error instanceof StoreConditionFailed)) throw error;
            const current = await this.ports.store.get({ pk: `REQ#${requestId}`, sk: 'META' });
            if (current?.access_revoked_at)
                return {
                    access_revoked_at: current.access_revoked_at as string,
                    delete_after: current.delete_after as string,
                };
            throw error;
        }
        this.ports.metrics.count('DeletionRequests');
        await this.writeControlLog(
            'deletion',
            'running',
            'running',
            Number((await this.ensureControl()).epoch),
            {
                actor,
                reason_code: reason,
                note: requestId,
            },
            callerRole,
        );
        return { access_revoked_at: now, delete_after: deleteAfter };
    }

    async sweepExpired(): Promise<JsonValue> {
        const now = this.ports.clock.now();
        this.ports.metrics.gauge(
            'PlaneStatePaused',
            (await this.ensureControl()).state === 'paused' ? 1 : 0,
        );
        let deletedRequests = 0;
        const due = await this.ports.store.query('DELETION_DUE', { skLte: `${iso(now)}~` });
        for (const dueItem of due) {
            try {
                const requestId = asString(dueItem.request_id, 'request_id');
                const meta = await this.ports.store.get({ pk: `REQ#${requestId}`, sk: 'META' });
                if (!meta || meta.deleted_at) continue;
                const artifacts = await this.ports.store.query(`REQ#${requestId}`, 'ARCHIVE#');
                const maxRetain = artifacts
                    .map((a) => Date.parse(String(a.retain_until ?? iso(now))))
                    .filter(Number.isFinite)
                    .reduce((max, value) => Math.max(max, value), Date.parse(iso(now)));
                if (maxRetain > now.getTime()) {
                    const next = iso(new Date(maxRetain));
                    await this.transactWriteWithRetry([
                        { kind: 'delete', key: { pk: 'DELETION_DUE', sk: dueItem.sk } },
                        {
                            kind: 'put',
                            item: {
                                pk: 'DELETION_DUE',
                                sk: `${next}#${requestId}`,
                                request_id: requestId,
                                delete_after: next,
                                reason_code: dueItem.reason_code,
                            },
                            condition: { kind: 'notExists' },
                        },
                    ]);
                    continue;
                }
                const active = await this.activeHoldIdsFor(
                    requestId,
                    meta.workspace_id as string | undefined,
                );
                if (active.length > 0) continue;
                if (artifacts.some((artifact) => artifact.legal_hold === true)) {
                    await this.ports.alerts.publish('stale_legal_hold', { request_id: requestId });
                    continue;
                }
                for (const artifact of artifacts) {
                    const key = artifact.sk.slice('ARCHIVE#'.length);
                    for (const version of await this.ports.archive.listVersions(key))
                        if (version.versionId)
                            await this.ports.archive.deleteVersion(key, version.versionId);
                }
                await this.minimizeDeletedRequest(requestId, iso(now));
                await this.transactWriteWithRetry([
                    {
                        kind: 'update',
                        key: { pk: `REQ#${requestId}`, sk: 'META' },
                        patch: { deleted_at: iso(now) },
                    },
                    { kind: 'delete', key: { pk: 'DELETION_DUE', sk: dueItem.sk } },
                ]);
                deletedRequests++;
            } catch (error) {
                this.ports.metrics.count('SweepFailures');
                await this.ports.alerts.publish('sweep_failed', {
                    request_id: dueItem.request_id ?? null,
                    error: error instanceof Error ? error.message : String(error),
                });
            }
        }
        return { deleted_requests: deletedRequests };
    }

    private async minimizeDeletedRequest(requestId: string, deletedAt: string): Promise<void> {
        const requestItems = await this.ports.store.query(`REQ#${requestId}`);
        const strip = async (item: StoreItem, fields: string[]) => {
            const next = { ...item };
            for (const field of fields) delete next[field];
            await this.ports.store.put(next);
        };
        for (const item of requestItems) {
            if (item.sk.startsWith('MANIFEST#'))
                await strip(item, [
                    'manifest',
                    'attestation',
                    'receipts',
                    'receipt_digests',
                    'approval_input',
                    'consent_events',
                ]);
            else if (item.sk.startsWith('OBJ#'))
                await strip(item, ['receipt_b64', 'media_type', 'bytes']);
        }
        for (const completionId of ((
            await this.ports.store.get({
                pk: `REQ#${requestId}`,
                sk: 'META',
            })
        )?.completion_ids as string[] | undefined) ?? []) {
            const items = await this.ports.store.query(`COMPLETION#${completionId}`);
            for (const item of items) {
                if (item.sk === 'DECISION') {
                    const next: StoreItem = {
                        pk: item.pk,
                        sk: item.sk,
                        request_id: item.request_id,
                        state: item.state,
                        completion_digest: item.completion_digest,
                        deleted: true,
                    };
                    await this.ports.store.put(next);
                } else if (item.sk.startsWith('DELIVERY#')) {
                    await this.ports.store.delete({ pk: item.pk, sk: item.sk });
                }
            }
        }
        await this.ports.store.update(
            { pk: `REQ#${requestId}`, sk: 'META' },
            { deleted_at: deletedAt },
        );
    }
}
