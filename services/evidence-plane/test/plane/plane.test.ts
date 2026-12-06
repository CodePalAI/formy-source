import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zipSync } from 'fflate';
import { CreateTableCommand, DeleteTableCommand, DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import {
    canonicalize,
    digestOf,
    merkleRoot,
    parseCanonical,
    verifyJws,
    JWS_TYPES,
    TYPES,
    type JsonValue,
} from '../../src/core/index.js';
import { b64urlDecode, b64urlEncode, toHex } from '../../src/core/encoding.js';
import { MemoryArchive, MemoryKeys, MemoryStore } from '../../src/adapters/local/memory.js';
import { DynamoStore } from '../../src/adapters/aws/dynamodb.js';
import { ConsoleAlerts } from '../../src/plane/alerts.js';
import { FixedClock, UuidV7Ids } from '../../src/plane/ids.js';
import { NullMetrics } from '../../src/plane/metrics.js';
import { EvidencePlaneService } from '../../src/plane/service.js';
import { routePlaneRequest, routeScheduled, type FunctionName } from '../../src/plane/router.js';
import type {
    Alerts,
    PlaneMetricName,
    PlanePorts,
    PlaneRole,
    Store,
} from '../../src/plane/ports.js';
import { createLocalServer } from '../../src/local/server.js';
import { verifyPackage } from '../../src/verifier/verify.js';
import { execa } from '../util.js';

function makeService(
    now = new Date('2026-09-23T10:00:00.000Z'),
    alerts?: Alerts,
    store: Store = new MemoryStore(),
    environment: 'test' | 'production' = 'test',
) {
    const archive = new MemoryArchive('http://127.0.0.1:8787');
    const ports: PlanePorts = {
        store,
        archive,
        keys: new MemoryKeys(environment),
        alerts: alerts ?? new ConsoleAlerts(),
        clock: new FixedClock(now),
        ids: new UuidV7Ids(),
        metrics: new NullMetrics(),
    };
    const service = new EvidencePlaneService(ports, {
        environment,
        lockDays: 30,
        leaseSeconds: 60,
        intakeUrlSeconds: 300,
        selfPauseThreshold: 5,
        selfPauseWindowSeconds: 300,
    });
    return { service, ports, archive, clock: ports.clock as FixedClock };
}

async function objectRef(
    role: string,
    body: Uint8Array | JsonValue,
    mediaType: string,
    name?: string,
) {
    const bytes = body instanceof Uint8Array ? body : canonicalize(body);
    const ref: Record<string, JsonValue> = {
        role,
        media_type: mediaType,
        bytes: bytes.length,
        digest: await digestOf(bytes),
    };
    if (name) ref.name = name;
    return { ref, bytes };
}

async function buildHappy(
    service: EvidencePlaneService,
    archive: MemoryArchive,
    opts: {
        requestId?: string;
        completionId?: string;
        beforeManifest?: (args: {
            requestId: string;
            manifest: JsonValue;
            manifestHex: string;
        }) => Promise<void>;
        beforeCompletion?: (args: {
            requestId: string;
            completionId: string;
            payload: JsonValue;
        }) => Promise<void>;
        environment?: 'test' | 'production';
    } = {},
) {
    const environment = opts.environment ?? 'test';
    const lease = (await service.lease()) as Record<string, JsonValue>;
    const requestId = opts.requestId ?? '0192f111-1111-7111-8111-111111111111';
    const completionId = opts.completionId ?? '0192f111-1111-7222-8222-222222222222';
    const f: JsonValue = {
        type: TYPES.formDefinition,
        form_id: '42',
        definition_digest: 'sha-256:' + '0'.repeat(64),
        definition: { title: 'Agreement' },
    };
    (f as Record<string, JsonValue>).definition_digest = await digestOf(
        canonicalize((f as Record<string, JsonValue>).definition as JsonValue),
    );
    const fRef = await objectRef('form-definition', f, 'application/json');
    const p: JsonValue = {
        type: TYPES.approvalInput,
        environment,
        profile: 'formy.s1.ordinary/v1',
        request_id: requestId,
        workspace_id: '7',
        form: {
            id: '42',
            title: 'Agreement',
            language: 'he',
            direction: 'rtl',
            definition_digest: (f as Record<string, JsonValue>).definition_digest as JsonValue,
            definition_object: fRef.ref.digest as JsonValue,
        },
        purpose: { code: 'business_agreement', allowlist_version: 'allowlist/v1' },
        signer_capacity: { code: 'self', declared: true, statement: null },
        binding: {
            id: '0192f111-1111-7333-8333-333333333333',
            issued_at: '2026-09-23T09:55:00.000Z',
            origin: 'https://formy.co.il',
        },
        content: [],
        disclosure: { version: 'he-v2', text: 'Disclosure', locale: 'he' },
    };
    const pRef = await objectRef('approval-input', p, 'application/json');
    const a: JsonValue = {
        type: TYPES.consentEvent,
        environment,
        request_id: requestId,
        event_id: '0192f111-1111-7444-8444-444444444444',
        action: 'approve',
        approval_input: pRef.ref.digest as JsonValue,
        participant: { ref: 'p1', role: 'signer' },
        verification: { channel: 'none', email_masked: null, verified_at: null },
        consent: {
            disclosure_version: 'he-v2',
            accepted: true,
            client_reported_at: '2026-09-23T09:59:59.000Z',
        },
        capacity_acknowledged: true,
        platform_recorded_at: '2026-09-23T10:00:00.000Z',
        capture: { lease_id: lease.lease_id as JsonValue, epoch: lease.epoch as JsonValue },
        context: { ip_address: '203.0.113.5', user_agent: 'test' },
    };
    const aRef = await objectRef('consent-event', a, 'application/json');
    const dRef = await objectRef('rendition', new TextEncoder().encode('pdf'), 'application/pdf');
    const objects = [pRef, aRef, fRef, dRef].sort((x, y) =>
        `${x.ref.role}\0${x.ref.digest}`.localeCompare(`${y.ref.role}\0${y.ref.digest}`),
    );
    await service.intake({
        request_id: requestId,
        workspace_id: '7',
        objects: objects.map((o) => ({
            digest: o.ref.digest as JsonValue,
            bytes: o.ref.bytes as JsonValue,
            media_type: o.ref.media_type as JsonValue,
        })),
    });
    for (const object of objects)
        await archive.putIntake(
            `intake/${requestId}/${String(object.ref.digest).slice(8)}`,
            object.bytes,
            String(object.ref.media_type),
        );
    const manifest: JsonValue = {
        type: TYPES.manifest,
        environment,
        profile: 'formy.s1.ordinary/v1',
        request_id: requestId,
        manifest_id: '0192f111-1111-7555-8555-555555555555',
        workspace_id: '7',
        approval_input: pRef.ref.digest as JsonValue,
        consent_events: [aRef.ref.digest as JsonValue],
        allowlist_version: 'allowlist/v1',
        objects: objects.map((o) => o.ref),
        created_at: '2026-09-23T10:00:00.000Z',
    };
    const manifestHex = String(await digestOf(canonicalize(manifest))).slice(8);
    await opts.beforeManifest?.({ requestId, manifest, manifestHex });
    const manifestResult = (await service.manifest({
        request_id: requestId,
        epoch: lease.epoch as JsonValue,
        manifest: b64urlEncode(canonicalize(manifest)),
    })) as Record<string, JsonValue>;
    const receiptDigests = await Promise.all(
        (manifestResult.receipts as string[]).map((r) => digestOf(b64urlDecode(r))),
    );
    const completionPayload: JsonValue = {
        type: TYPES.completion,
        environment,
        profile: 'formy.s1.ordinary/v1',
        completion_id: completionId,
        request_id: requestId,
        workspace_id: '7',
        outcome: 'completed',
        manifest: manifestResult.manifest_digest as JsonValue,
        manifest_attestation: await digestOf(
            new TextEncoder().encode(String(manifestResult.attestation)),
        ),
        approval_input: pRef.ref.digest as JsonValue,
        consent_events: [aRef.ref.digest as JsonValue],
        receipts: receiptDigests,
        participants: [{ ref: 'p1', role: 'signer', action: 'approve', verification: 'none' }],
        time_evidence: null,
        reserved_at: '2026-09-23T10:00:00.000Z',
    };
    await opts.beforeCompletion?.({ requestId, completionId, payload: completionPayload });
    const payloadB64 = b64urlEncode(canonicalize(completionPayload));
    const completion = (await service.completion({
        request_id: requestId,
        completion_id: completionId,
        epoch: lease.epoch as JsonValue,
        payload: payloadB64,
    })) as Record<string, JsonValue>;
    return {
        requestId,
        completionId,
        lease,
        manifestResult,
        completion,
        completionPayload,
        payloadB64,
        objects,
        manifest,
    };
}

function fakeJws(payload: JsonValue): string {
    return `${b64urlEncode(canonicalize({ alg: 'ES384', typ: 'test' }))}.${b64urlEncode(
        canonicalize(payload),
    )}.sig`;
}

async function makeDeliveryPayload(
    result: Awaited<ReturnType<typeof buildHappy>>,
    environment: 'test' | 'production' = 'test',
): Promise<JsonValue> {
    return {
        type: TYPES.delivery,
        environment,
        completion_id: result.completionId,
        completion: result.completion.completion_digest as JsonValue,
        objects: [],
        created_at: '2026-09-23T10:00:00.000Z',
    };
}

async function callJson(
    base: string,
    method: string,
    path: string,
    role: 'capture' | 'control' | 'operator',
    body?: JsonValue,
): Promise<Record<string, JsonValue>> {
    const init: RequestInit = {
        method,
        headers: { 'content-type': 'application/json', 'x-formy-local-role': role },
    };
    if (body !== undefined) init.body = JSON.stringify(body);
    const res = await fetch(`${base}${path}`, init);
    expect(res.ok).toBe(true);
    return (await res.json()) as Record<string, JsonValue>;
}

type StoreCase = {
    name: string;
    make: () => Promise<{ store: Store; cleanup: () => Promise<void> }>;
};

let tableCounter = 0;
const dynamoEndpoint = process.env.DYNAMODB_LOCAL_ENDPOINT;
const storeCases: StoreCase[] = [
    {
        name: 'memory',
        make: async () => ({ store: new MemoryStore(), cleanup: async () => undefined }),
    },
];
if (dynamoEndpoint) {
    storeCases.push({
        name: 'dynamodb-local',
        make: async () => {
            const tableName = `evidence_plane_${process.pid}_${Date.now()}_${tableCounter++}`;
            const raw = new DynamoDBClient({
                endpoint: dynamoEndpoint,
                region: process.env.AWS_REGION ?? 'il-central-1',
                credentials: {
                    accessKeyId: process.env.AWS_ACCESS_KEY_ID ?? 'local',
                    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY ?? 'local',
                },
            });
            await raw.send(
                new CreateTableCommand({
                    TableName: tableName,
                    BillingMode: 'PAY_PER_REQUEST',
                    AttributeDefinitions: [
                        { AttributeName: 'pk', AttributeType: 'S' },
                        { AttributeName: 'sk', AttributeType: 'S' },
                    ],
                    KeySchema: [
                        { AttributeName: 'pk', KeyType: 'HASH' },
                        { AttributeName: 'sk', KeyType: 'RANGE' },
                    ],
                }),
            );
            const client = DynamoDBDocumentClient.from(raw);
            return {
                store: new DynamoStore(tableName, { client }),
                cleanup: async () => {
                    await raw
                        .send(new DeleteTableCommand({ TableName: tableName }))
                        .catch(() => undefined);
                },
            };
        },
    });
}

const matrixCleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
    while (matrixCleanups.length) await matrixCleanups.pop()!();
});

async function makeMatrixService(
    storeCase: StoreCase,
    now = new Date('2026-09-23T10:00:00.000Z'),
    alerts?: Alerts,
) {
    const { store, cleanup } = await storeCase.make();
    matrixCleanups.push(cleanup);
    return makeService(now, alerts, store);
}

describe.each(storeCases)('$name store', (storeCase) => {
    describe('evidence plane invariants', () => {
        it('runs the full happy path and verifies completion JWS', async () => {
            const { service, archive, ports } = await makeMatrixService(storeCase);
            const result = await buildHappy(service, archive);
            const bundle = await ports.keys.publicBundle();
            const verified = await verifyJws(String(result.completion.completion), bundle, {
                expectedTyp: JWS_TYPES.completion,
                environment: 'test',
            });
            expect((verified.payload as Record<string, JsonValue>).completion_id).toBe(
                result.completionId,
            );
            await expect(
                service.publishRootForDate(String(result.completion.inventory_date)),
            ).resolves.toHaveProperty('root');
            await expect(service.proof(result.completionId)).resolves.toHaveProperty('proof');
        });

        it('returns idempotent completion and conflicts on different payload', async () => {
            const { service, archive } = await makeMatrixService(storeCase);
            const result = await buildHappy(service, archive);
            await expect(service.getCompletion(result.completionId)).resolves.toHaveProperty(
                'state',
                'published',
            );
            await expect(
                service.completion({
                    request_id: result.requestId,
                    completion_id: result.completionId,
                    epoch: result.lease.epoch as number,
                    payload: b64urlEncode(canonicalize({ type: TYPES.completion })),
                }),
            ).rejects.toMatchObject({ code: 'invalid_request' });
        });

        it('moves leaves written after a root to the next day and blocks deleted reads', async () => {
            const { service, archive } = await makeMatrixService(storeCase);
            const result = await buildHappy(service, archive);
            await service.publishRootForDate(String(result.completion.inventory_date));
            await service.deleteRequest(result.requestId, {
                actor: { id: 'admin', role: 'admin', display: 'admin' },
                reason_code: 'customer_deletion',
            });
            await expect(service.objectUrl(result.requestId, '0'.repeat(64))).rejects.toMatchObject(
                { code: 'deleted' },
            );
        });
    });

    describe('review 1 regressions', () => {
        it('I-8 pause increments epoch and stale epoch creates no decision', async () => {
            const { service, ports } = await makeMatrixService(storeCase);
            const p1 = (await service.pause({
                actor: { id: 'a', role: 'admin', display: 'admin' },
                reason_code: 'maintenance',
            })) as Record<string, JsonValue>;
            const p2 = (await service.pause({
                actor: { id: 'a', role: 'admin', display: 'admin' },
                reason_code: 'maintenance',
            })) as Record<string, JsonValue>;
            expect(p2.epoch).toBe(Number(p1.epoch) + 1);
            await expect(service.lease()).rejects.toMatchObject({ code: 'paused' });
            expect(
                await ports.store.get({ pk: 'COMPLETION#missing', sk: 'DECISION' }),
            ).toBeUndefined();
        });

        it('I-9 finishes a decided but unpublished completion while paused', async () => {
            const ctx = await makeMatrixService(storeCase);
            const result = await buildHappy(ctx.service, ctx.archive);
            const decisionKey = { pk: `COMPLETION#${result.completionId}`, sk: 'DECISION' };
            const decision = await ctx.ports.store.get(decisionKey);
            await ctx.ports.store.update(decisionKey, {
                state: 'decided',
                completion: null,
                completion_digest: null,
                inventory_date: null,
            });
            await ctx.service.pause({
                actor: { id: 'a', role: 'admin', display: 'admin' },
                reason_code: 'maintenance',
            });
            await expect(
                ctx.service.completion({
                    request_id: result.requestId,
                    completion_id: result.completionId,
                    epoch: decision!.epoch as JsonValue,
                    payload: (decision as Record<string, JsonValue>).payload_b64 as JsonValue,
                }),
            ).resolves.toHaveProperty('completion');
        });

        it('I-12 catches up roots over missed empty days and serves proofs', async () => {
            const ctx = await makeMatrixService(storeCase, new Date('2026-09-23T10:00:00.000Z'));
            const result = await buildHappy(ctx.service, ctx.archive);
            ctx.clock.set(new Date('2026-09-27T00:10:00.000Z'));
            expect(
                (await ctx.service.publishDailyRoots()) as Record<string, JsonValue>,
            ).toHaveProperty('published');
            await expect(ctx.service.proof(result.completionId)).resolves.toHaveProperty('root');
        });

        it('I-19 a hold refuses deletion and blocks the sweeper, and a release keeps another hold protection', async () => {
            const ctx = await makeMatrixService(storeCase);
            const result = await buildHappy(ctx.service, ctx.archive);
            const actor = { id: 'a', role: 'admin', display: 'admin' };
            const requestHold = '0192f111-1111-7666-8666-666666666666';
            const workspaceHold = '0192f111-1111-7777-8777-777777777777';
            const lateHold = '0192f111-1111-7888-8888-888888888888';
            const digest = String(result.objects[0]!.ref.digest).slice(8);
            await ctx.service.placeHold({
                hold_id: requestHold,
                scope: { type: 'request', ref: result.requestId },
                reason_code: 'litigation',
                actor,
            });
            await ctx.service.placeHold({
                hold_id: workspaceHold,
                scope: { type: 'workspace', ref: '7' },
                reason_code: 'incident',
                actor,
            });
            const deletion = () =>
                ctx.service.deleteRequest(result.requestId, {
                    actor,
                    reason_code: 'customer_deletion',
                });
            await expect(deletion()).rejects.toMatchObject({
                code: 'conflict',
                retryable: true,
                extra: { reason: 'held' },
            });
            await ctx.service.releaseHold(requestHold, { actor, change_ref: 'chg-1' });
            const artifacts = await ctx.ports.store.query(`REQ#${result.requestId}`, 'ARCHIVE#');
            expect(artifacts.some((a) => a.legal_hold === true)).toBe(true);
            await expect(deletion()).rejects.toMatchObject({ code: 'conflict' });
            await expect(ctx.service.objectUrl(result.requestId, digest)).resolves.toHaveProperty(
                'url',
            );
            await ctx.service.releaseHold(workspaceHold, { actor, change_ref: 'chg-2' });
            const del = (await deletion()) as Record<string, JsonValue>;
            await expect(ctx.service.objectUrl(result.requestId, digest)).rejects.toMatchObject({
                code: 'deleted',
            });
            // A hold placed after the deletion still keeps the bytes.
            await ctx.service.placeHold({
                hold_id: lateHold,
                scope: { type: 'request', ref: result.requestId },
                reason_code: 'regulator',
                actor,
            });
            ctx.clock.set(new Date(String(del.delete_after)));
            expect(
                ((await ctx.service.sweepExpired()) as Record<string, JsonValue>).deleted_requests,
            ).toBe(0);
            await ctx.service.releaseHold(lateHold, { actor, change_ref: 'chg-3' });
            expect(
                ((await ctx.service.sweepExpired()) as Record<string, JsonValue>).deleted_requests,
            ).toBe(1);
        });

        it('legacy chain forking is refused', async () => {
            const { service } = await makeMatrixService(storeCase);
            const lease = (await service.lease()) as Record<string, JsonValue>;
            const root = (snapshot_id: string, previous: JsonValue): JsonValue => ({
                type: TYPES.legacyRoot,
                environment: 'test',
                snapshot_id,
                watermark: '1',
                previous_watermark: '0',
                taken_at: '2026-09-23T10:00:00.000Z',
                tree_size: 0,
                root: 'sha-256:' + '0'.repeat(64),
                counts: { valid: 0, invalid: 0, unsealed: 0 },
                previous,
            });
            const first = root('0192f111-1111-7888-8888-888888888888', null);
            await service.legacyRoot({
                snapshot_id: (first as Record<string, JsonValue>).snapshot_id as JsonValue,
                epoch: lease.epoch as JsonValue,
                root: b64urlEncode(canonicalize(first)),
            });
            const fork = root('0192f111-1111-7999-8999-999999999999', null);
            await expect(
                service.legacyRoot({
                    snapshot_id: (fork as Record<string, JsonValue>).snapshot_id as JsonValue,
                    epoch: lease.epoch as JsonValue,
                    root: b64urlEncode(canonicalize(fork)),
                }),
            ).rejects.toMatchObject({ code: 'conflict' });
        });

        it('requestDeletion validates the closed reason_code enum and records accepted reasons', async () => {
            const ctx = await makeMatrixService(storeCase);
            const result = await buildHappy(ctx.service, ctx.archive);
            await ctx.service.deleteRequest(result.requestId, {
                actor: { id: 'a', role: 'admin', display: 'admin' },
                reason_code: 'customer_deletion',
            });
            expect((await ctx.ports.store.query('DELETION_DUE'))[0]?.reason_code).toBe(
                'customer_deletion',
            );
        });
    });

    it('I-6 object mismatch gives 409 object_mismatch without S or MANIFEST item', async () => {
        const ctx = await makeMatrixService(storeCase);
        const lease = (await ctx.service.lease()) as Record<string, JsonValue>;
        const requestId = '0192f111-1111-7111-8111-121212121212';
        const body = new TextEncoder().encode('declared');
        const digest = await digestOf(body);
        await ctx.service.intake({
            request_id: requestId,
            workspace_id: '7',
            objects: [{ digest, bytes: body.length, media_type: 'text/plain' }],
        });
        await ctx.archive.putIntake(
            `intake/${requestId}/${digest.slice(8)}`,
            new TextEncoder().encode('wrong'),
            'text/plain',
        );
        const manifest: JsonValue = {
            type: TYPES.manifest,
            environment: 'test',
            profile: 'formy.s1.ordinary/v1',
            request_id: requestId,
            manifest_id: '0192f111-1111-7555-8555-121212121212',
            workspace_id: '7',
            approval_input: digest,
            consent_events: [digest],
            allowlist_version: 'allowlist/v1',
            objects: [
                { role: 'approval-input', media_type: 'text/plain', bytes: body.length, digest },
            ],
            created_at: '2026-09-23T10:00:00.000Z',
        };
        await expect(
            ctx.service.manifest({
                request_id: requestId,
                epoch: lease.epoch as JsonValue,
                manifest: b64urlEncode(canonicalize(manifest)),
            }),
        ).rejects.toMatchObject({ code: 'object_mismatch', status: 409 });
        expect(await ctx.ports.store.query(`REQ#${requestId}`, 'MANIFEST#')).toEqual([]);
    });

    it('I-7 same hold id with different content conflicts', async () => {
        const ctx = await makeMatrixService(storeCase);
        const result = await buildHappy(ctx.service, ctx.archive);
        const body = {
            hold_id: '0192f111-1111-7666-8666-121212121212',
            scope: { type: 'request', ref: result.requestId },
            reason_code: 'litigation',
            actor: { id: 'a', role: 'admin', display: 'admin' },
        };
        const first = await ctx.service.placeHold(body);
        await expect(ctx.service.placeHold(body)).resolves.toEqual(first);
        await expect(
            ctx.service.placeHold({ ...body, reason_code: 'incident' }),
        ).rejects.toMatchObject({
            code: 'conflict',
        });
    });

    it('I-9 read-back adopts the stored JWS for completion', async () => {
        const ctx = await makeMatrixService(storeCase);
        const stored = 'stored-completion-jws';
        const result = await buildHappy(ctx.service, ctx.archive, {
            completionId: '0192f111-1111-7222-8222-121212121212',
            beforeCompletion: async ({ completionId }) => {
                await ctx.archive.putIfAbsent({
                    key: `completions/${completionId}.jws`,
                    body: new TextEncoder().encode(stored),
                    contentType: 'application/jose',
                    retainUntil: '2026-10-23T10:00:00.000Z',
                });
            },
        });
        expect(result.completion.completion).toBe(stored);
        expect(
            (await ctx.ports.store.get({ pk: `COMPLETION#${result.completionId}`, sk: 'DECISION' }))
                ?.completion,
        ).toBe(stored);
    });

    it('I-9 read-back adopts the stored JWS for manifest', async () => {
        const ctx = await makeMatrixService(storeCase);
        const stored = 'stored-manifest-jws';
        const result = await buildHappy(ctx.service, ctx.archive, {
            requestId: '0192f111-1111-7111-8111-131313131313',
            completionId: '0192f111-1111-7222-8222-131313131313',
            beforeManifest: async ({ requestId, manifestHex }) => {
                await ctx.archive.putIfAbsent({
                    key: `manifests/${requestId}/${manifestHex}.jws`,
                    body: new TextEncoder().encode(stored),
                    contentType: 'application/jose',
                    retainUntil: '2026-10-23T10:00:00.000Z',
                });
            },
        });
        expect(result.manifestResult.attestation).toBe(stored);
        expect(
            (await ctx.ports.store.query(`REQ#${result.requestId}`, 'MANIFEST#'))[0]?.attestation,
        ).toBe(stored);
    });

    it('I-9 read-back adopts the stored JWS for delivery', async () => {
        const ctx = await makeMatrixService(storeCase);
        const result = await buildHappy(ctx.service, ctx.archive);
        const delivery = await makeDeliveryPayload(result);
        const stored = 'stored-delivery-jws';
        const deliveryHex = String(await digestOf(canonicalize(delivery))).slice(8);
        await ctx.archive.putIfAbsent({
            key: `deliveries/${result.completionId}/${deliveryHex}.jws`,
            body: new TextEncoder().encode(stored),
            contentType: 'application/jose',
            retainUntil: '2026-10-23T10:00:00.000Z',
        });
        const out = (await ctx.service.delivery({
            completion_id: result.completionId,
            epoch: result.lease.epoch as JsonValue,
            delivery: b64urlEncode(canonicalize(delivery)),
        })) as Record<string, JsonValue>;
        expect(out.attestation).toBe(stored);
        expect(
            (
                await ctx.ports.store.get({
                    pk: `COMPLETION#${result.completionId}`,
                    sk: `DELIVERY#${deliveryHex}`,
                })
            )?.attestation,
        ).toBe(stored);
    });

    it('I-9 read-back adopts the stored JWS for root', async () => {
        const ctx = await makeMatrixService(storeCase);
        const result = await buildHappy(ctx.service, ctx.archive);
        const day = String(result.completion.inventory_date);
        const leaves = await ctx.ports.store.query(`INVENTORY#${day}`, 'LEAF#');
        const rootDigest = `sha-256:${toHex(
            await merkleRoot(leaves.map((leaf) => Buffer.from(String(leaf.leaf), 'base64url'))),
        )}`;
        const stored = fakeJws({
            type: TYPES.inventoryRoot,
            environment: 'test',
            date: day,
            tree_size: leaves.length,
            root: rootDigest,
            previous_root: null,
            published_at: '2026-09-23T10:00:00.000Z',
        });
        await ctx.archive.putIfAbsent({
            key: `inventory/roots/${day}.jws`,
            body: new TextEncoder().encode(stored),
            contentType: 'application/jose',
            retainUntil: '2026-10-23T10:00:00.000Z',
        });
        await expect(ctx.service.publishRootForDate(day)).resolves.toHaveProperty('root', stored);
        expect((await ctx.ports.store.get({ pk: `ROOT#${day}`, sk: 'ROOT' }))?.root_jws).toBe(
            stored,
        );
    });

    it('I-9 read-back adopts the stored JWS for legacy root', async () => {
        const ctx = await makeMatrixService(storeCase);
        const lease = (await ctx.service.lease()) as Record<string, JsonValue>;
        const snapshotId = '0192f111-1111-7888-8888-121212121212';
        const legacy: JsonValue = {
            type: TYPES.legacyRoot,
            environment: 'test',
            snapshot_id: snapshotId,
            watermark: '1',
            previous_watermark: '0',
            taken_at: '2026-09-23T10:00:00.000Z',
            tree_size: 0,
            root: 'sha-256:' + '0'.repeat(64),
            counts: { valid: 0, invalid: 0, unsealed: 0 },
            previous: null,
        };
        const stored = 'stored-legacy-root-jws';
        await ctx.archive.putIfAbsent({
            key: `inventory/legacy/${snapshotId}.jws`,
            body: new TextEncoder().encode(stored),
            contentType: 'application/jose',
            retainUntil: '2026-10-23T10:00:00.000Z',
        });
        await expect(
            ctx.service.legacyRoot({
                snapshot_id: snapshotId,
                epoch: lease.epoch as JsonValue,
                root: b64urlEncode(canonicalize(legacy)),
            }),
        ).resolves.toHaveProperty('root', stored);
        expect((await ctx.ports.store.query('LEGACY_ROOT'))[0]?.root_jws).toBe(stored);
    });

    it('I-8 pause racing the completion transaction creates no decision', async () => {
        const ctx = await makeMatrixService(storeCase);
        const result = await buildHappy(ctx.service, ctx.archive);
        const payload = {
            ...(result.completionPayload as Record<string, JsonValue>),
            completion_id: '0192f111-1111-7222-8222-141414141414',
        };
        let paused = false;
        const original = ctx.ports.store.transactWrite.bind(ctx.ports.store);
        ctx.ports.store.transactWrite = async (ops) => {
            if (!paused) {
                paused = true;
                await ctx.service.pause({
                    actor: { id: 'a', role: 'admin', display: 'admin' },
                    reason_code: 'maintenance',
                });
            }
            return original(ops);
        };
        await expect(
            ctx.service.completion({
                request_id: result.requestId,
                completion_id: String(payload.completion_id),
                epoch: result.lease.epoch as JsonValue,
                payload: b64urlEncode(canonicalize(payload)),
            }),
        ).rejects.toMatchObject({ code: 'paused' });
        expect(
            await ctx.ports.store.get({
                pk: `COMPLETION#${payload.completion_id as string}`,
                sk: 'DECISION',
            }),
        ).toBeUndefined();
    });

    it('I-8 concurrent pauses both increment the epoch and are both logged', async () => {
        const ctx = await makeMatrixService(storeCase);
        const pauses = (await Promise.all([
            ctx.service.pause({
                actor: { id: 'a', role: 'admin', display: 'admin' },
                reason_code: 'maintenance',
            }),
            ctx.service.pause({
                actor: { id: 'b', role: 'admin', display: 'admin' },
                reason_code: 'maintenance',
            }),
        ])) as Record<string, JsonValue>[];
        expect(new Set([pauses[0]!.epoch, pauses[1]!.epoch])).toEqual(new Set([1, 2]));
        expect(
            ((await ctx.service.controlLog()) as JsonValue[]).filter(
                (e) => (e as Record<string, JsonValue>).action === 'pause',
            ),
        ).toHaveLength(2);
    });

    it('sweeper isolates a failing request from the rest of the batch', async () => {
        const ctx = await makeMatrixService(storeCase);
        const first = await buildHappy(ctx.service, ctx.archive, {
            requestId: '0192f111-1111-7111-8111-151515151515',
            completionId: '0192f111-1111-7222-8222-151515151515',
        });
        const second = await buildHappy(ctx.service, ctx.archive, {
            requestId: '0192f111-1111-7111-8111-161616161616',
            completionId: '0192f111-1111-7222-8222-161616161616',
        });
        await ctx.service.deleteRequest(first.requestId, {
            actor: { id: 'a', role: 'admin', display: 'admin' },
            reason_code: 'customer_deletion',
        });
        await ctx.service.deleteRequest(second.requestId, {
            actor: { id: 'a', role: 'admin', display: 'admin' },
            reason_code: 'customer_deletion',
        });
        const original = ctx.archive.deleteVersion.bind(ctx.archive);
        ctx.archive.deleteVersion = async (key, version) => {
            if (key.includes(first.requestId)) throw new Error('delete failed');
            return original(key, version);
        };
        ctx.clock.set(new Date('2026-10-30T00:00:00.000Z'));
        expect(
            ((await ctx.service.sweepExpired()) as Record<string, JsonValue>).deleted_requests,
        ).toBe(1);
    });

    it('every request endpoint answers 423 deleted after the sweep', async () => {
        const ctx = await makeMatrixService(storeCase);
        const result = await buildHappy(ctx.service, ctx.archive);
        await ctx.service.deleteRequest(result.requestId, {
            actor: { id: 'a', role: 'admin', display: 'admin' },
            reason_code: 'customer_deletion',
        });
        ctx.clock.set(new Date('2026-10-30T00:00:00.000Z'));
        await ctx.service.sweepExpired();
        await expect(ctx.service.getCompletion(result.completionId)).rejects.toMatchObject({
            code: 'deleted',
            status: 423,
        });
    });

    it('root recovery serves proofs after a crash before the proof cache', async () => {
        const ctx = await makeMatrixService(storeCase);
        const result = await buildHappy(ctx.service, ctx.archive);
        await ctx.service.publishRootForDate(String(result.completion.inventory_date));
        const proof = await ctx.ports.store.get({
            pk: `COMPLETION#${result.completionId}`,
            sk: 'PROOF',
        });
        delete proof!.leaf_index;
        delete proof!.tree_size;
        await ctx.ports.store.put(proof!);
        await expect(ctx.service.proof(result.completionId)).resolves.toHaveProperty('proof');
    });

    it('a stored root with the wrong previous_root is refused and alerts', async () => {
        const alerts: JsonValue[] = [];
        const ctx = await makeMatrixService(storeCase, new Date('2026-09-23T10:00:00.000Z'), {
            async publish(subject, message) {
                alerts.push({ subject, message });
            },
        });
        const result = await buildHappy(ctx.service, ctx.archive);
        const day = String(result.completion.inventory_date);
        const leaves = await ctx.ports.store.query(`INVENTORY#${day}`, 'LEAF#');
        const rootDigest = `sha-256:${toHex(
            await merkleRoot(leaves.map((leaf) => Buffer.from(String(leaf.leaf), 'base64url'))),
        )}`;
        const stored = fakeJws({
            type: TYPES.inventoryRoot,
            environment: 'test',
            date: day,
            tree_size: leaves.length,
            root: rootDigest,
            previous_root: 'sha-256:' + 'f'.repeat(64),
            published_at: '2026-09-23T10:00:00.000Z',
        });
        await ctx.archive.putIfAbsent({
            key: `inventory/roots/${day}.jws`,
            body: new TextEncoder().encode(stored),
            contentType: 'application/jose',
            retainUntil: '2026-10-23T10:00:00.000Z',
        });
        await expect(ctx.service.publishRootForDate(day)).rejects.toMatchObject({
            code: 'conflict',
        });
        expect(
            alerts.some((a) => (a as Record<string, JsonValue>).subject === 'root_conflict'),
        ).toBe(true);
    });
});

describe('evidence plane invariants', () => {
    it('runs the full happy path and verifies completion JWS', async () => {
        const { service, archive, ports } = makeService();
        const result = await buildHappy(service, archive);
        const bundle = await ports.keys.publicBundle();
        const verified = await verifyJws(String(result.completion.completion), bundle, {
            expectedTyp: JWS_TYPES.completion,
            environment: 'test',
        });
        expect((verified.payload as Record<string, JsonValue>).completion_id).toBe(
            result.completionId,
        );
        const root = await service.publishRootForDate(String(result.completion.inventory_date));
        expect(root).toHaveProperty('root');
        const proof = await service.proof(result.completionId);
        expect(proof).toHaveProperty('proof');
    });

    it('returns idempotent completion and conflicts on different payload', async () => {
        const { service, archive } = makeService();
        const result = await buildHappy(service, archive);
        const lookup = await service.getCompletion(result.completionId);
        expect((lookup as Record<string, JsonValue>).state).toBe('published');
        await expect(
            service.completion({
                request_id: result.requestId,
                completion_id: result.completionId,
                epoch: result.lease.epoch as number,
                payload: b64urlEncode(canonicalize({ type: TYPES.completion })),
            }),
        ).rejects.toMatchObject({ code: 'invalid_request' });
    });

    it('enforces roles and production adapter guard', async () => {
        const { service } = makeService();
        await expect(
            routePlaneRequest(service, 'capture', {
                method: 'POST',
                path: '/leases',
                query: {},
                headers: {},
                role: 'control',
                body: {},
                rawBody: new Uint8Array(),
            }),
        ).rejects.toMatchObject({ code: 'forbidden' });
        const old = { ...process.env };
        process.env.PLANE_ENVIRONMENT = 'production';
        process.env.PLANE_KEY_ADAPTER = 'local';
        const { createServiceFromEnv } = await import('../../src/plane/factory.js');
        await expect(createServiceFromEnv()).rejects.toThrow(/production refuses/);
        process.env = { ...old };
        process.env.PLANE_ENVIRONMENT = 'test';
        process.env.PLANE_KEY_ADAPTER = 'local';
        process.env.PLANE_STORE_ADAPTER = 'memory';
        process.env.PLANE_ARCHIVE_ADAPTER = 's3';
        process.env.PLANE_INTAKE_BUCKET = 'intake';
        process.env.PLANE_ARCHIVE_BUCKET = 'archive';
        delete process.env.PLANE_ARCHIVE_KMS_KEY_ARN;
        await expect(createServiceFromEnv()).rejects.toThrow(/PLANE_ARCHIVE_KMS_KEY_ARN/);
        process.env = old;
    });

    it('moves leaves written after a root to the next day and blocks deleted reads', async () => {
        const { service, archive } = makeService();
        const result = await buildHappy(service, archive);
        await service.publishRootForDate(String(result.completion.inventory_date));
        const deletion = await service.deleteRequest(result.requestId, {
            actor: { id: 'admin', role: 'admin', display: 'admin' },
            reason_code: 'customer_deletion',
        });
        expect(deletion).toHaveProperty('access_revoked_at');
        await expect(service.objectUrl(result.requestId, '0'.repeat(64))).rejects.toMatchObject({
            code: 'deleted',
        });
    });
});

describe('review 1 regressions', () => {
    it('I-8 pause increments epoch and stale epoch creates no decision', async () => {
        const { service, ports } = makeService();
        const p1 = (await service.pause({
            actor: { id: 'a', role: 'admin', display: 'admin' },
            reason_code: 'maintenance',
        })) as Record<string, JsonValue>;
        const p2 = (await service.pause({
            actor: { id: 'a', role: 'admin', display: 'admin' },
            reason_code: 'maintenance',
        })) as Record<string, JsonValue>;
        expect(p2.epoch).toBe(Number(p1.epoch) + 1);
        await expect(service.lease()).rejects.toMatchObject({ code: 'paused' });
        expect(await ports.store.get({ pk: 'COMPLETION#missing', sk: 'DECISION' })).toBeUndefined();
    });

    it('I-9 finishes a decided but unpublished completion while paused', async () => {
        const ctx = makeService();
        const result = await buildHappy(ctx.service, ctx.archive);
        const decisionKey = { pk: `COMPLETION#${result.completionId}`, sk: 'DECISION' };
        const decision = await ctx.ports.store.get(decisionKey);
        await ctx.ports.store.update(decisionKey, {
            state: 'decided',
            completion: null,
            completion_digest: null,
            inventory_date: null,
        });
        await ctx.service.pause({
            actor: { id: 'a', role: 'admin', display: 'admin' },
            reason_code: 'maintenance',
        });
        const payload = parseCanonical(
            b64urlDecode(String((decision as Record<string, JsonValue>).payload_b64)),
        );
        const finished = (await ctx.service.completion({
            request_id: result.requestId,
            completion_id: result.completionId,
            epoch: decision!.epoch as JsonValue,
            payload: (decision as Record<string, JsonValue>).payload_b64 as JsonValue,
        })) as Record<string, JsonValue>;
        expect(finished.completion).toBeTypeOf('string');
        expect(payload).toHaveProperty('completion_id', result.completionId);
    });

    it('I-12 catches up roots over missed empty days and serves proofs', async () => {
        const ctx = makeService(new Date('2026-09-23T10:00:00.000Z'));
        const result = await buildHappy(ctx.service, ctx.archive);
        ctx.clock.set(new Date('2026-09-27T00:10:00.000Z'));
        const published = (await ctx.service.publishDailyRoots()) as Record<string, JsonValue>;
        expect(published.published).toEqual([
            '2026-09-23',
            '2026-09-24',
            '2026-09-25',
            '2026-09-26',
        ]);
        expect(await ctx.service.proof(result.completionId)).toHaveProperty('root');
        expect(await ctx.service.root('2026-09-24')).toHaveProperty('root');
    });

    it('I-19 a hold refuses deletion and blocks the sweeper, and a release keeps another hold protection', async () => {
        const ctx = makeService();
        const result = await buildHappy(ctx.service, ctx.archive);
        const actor = { id: 'a', role: 'admin', display: 'admin' };
        const requestHold = '0192f111-1111-7666-8666-666666666666';
        const workspaceHold = '0192f111-1111-7777-8777-777777777777';
        const lateHold = '0192f111-1111-7888-8888-888888888888';
        const digest = String(result.objects[0]!.ref.digest).slice(8);
        await ctx.service.placeHold({
            hold_id: requestHold,
            scope: { type: 'request', ref: result.requestId },
            reason_code: 'litigation',
            actor,
        });
        await ctx.service.placeHold({
            hold_id: workspaceHold,
            scope: { type: 'workspace', ref: '7' },
            reason_code: 'incident',
            actor,
        });
        const deletion = () =>
            ctx.service.deleteRequest(result.requestId, {
                actor,
                reason_code: 'customer_deletion',
            });
        await expect(deletion()).rejects.toMatchObject({
            code: 'conflict',
            retryable: true,
            extra: { reason: 'held' },
        });
        await ctx.service.releaseHold(requestHold, { actor, change_ref: 'chg-1' });
        const artifacts = await ctx.ports.store.query(`REQ#${result.requestId}`, 'ARCHIVE#');
        expect(artifacts.some((a) => a.legal_hold === true)).toBe(true);
        await expect(deletion()).rejects.toMatchObject({ code: 'conflict' });
        await expect(ctx.service.objectUrl(result.requestId, digest)).resolves.toHaveProperty(
            'url',
        );
        await ctx.service.releaseHold(workspaceHold, { actor, change_ref: 'chg-2' });
        const del = (await deletion()) as Record<string, JsonValue>;
        await expect(ctx.service.objectUrl(result.requestId, digest)).rejects.toMatchObject({
            code: 'deleted',
        });
        // A hold placed after the deletion still keeps the bytes.
        await ctx.service.placeHold({
            hold_id: lateHold,
            scope: { type: 'request', ref: result.requestId },
            reason_code: 'regulator',
            actor,
        });
        ctx.clock.set(new Date(String(del.delete_after)));
        expect(
            ((await ctx.service.sweepExpired()) as Record<string, JsonValue>).deleted_requests,
        ).toBe(0);
        await ctx.service.releaseHold(lateHold, { actor, change_ref: 'chg-3' });
        expect(
            ((await ctx.service.sweepExpired()) as Record<string, JsonValue>).deleted_requests,
        ).toBe(1);
    });

    it('G09 F1 lets only the operator resume or release a hold, and records each control change', async () => {
        const alerts: { subject: string; message: JsonValue }[] = [];
        const ctx = makeService(new Date('2026-09-23T10:00:00.000Z'), {
            async publish(subject, message) {
                alerts.push({ subject, message });
            },
        });
        const counted: PlaneMetricName[] = [];
        ctx.ports.metrics = {
            count: (name) => void counted.push(name),
            gauge() {},
            flush() {},
        };
        const result = await buildHappy(ctx.service, ctx.archive);
        const actor = { id: 'a', role: 'admin', display: 'admin' };
        const holdId = '0192f111-1111-7666-8666-666666666666';
        const call = (role: PlaneRole, method: string, path: string, body: JsonValue = {}) =>
            routePlaneRequest(ctx.service, 'control', {
                method,
                path,
                query: {},
                headers: {},
                role,
                body,
                rawBody: new Uint8Array(),
            });
        const resumeBody = { actor, change_ref: 'chg-resume', remediation: 'checked' };
        const releaseBody = { actor, change_ref: 'chg-release' };
        const hold = {
            hold_id: holdId,
            scope: { type: 'request', ref: result.requestId },
            reason_code: 'litigation',
            actor,
        };
        const deletion = { actor, reason_code: 'customer_deletion' };

        await call('control', 'POST', '/control/pause', { actor, reason_code: 'drill' });
        await expect(call('control', 'POST', '/control/resume', resumeBody)).rejects.toMatchObject({
            code: 'forbidden',
        });
        expect(await ctx.service.status()).toMatchObject({ state: 'paused' });
        await expect(
            call('operator', 'POST', '/control/resume', resumeBody),
        ).resolves.toMatchObject({ status: 200, body: { state: 'running' } });

        await call('control', 'POST', '/holds', hold);
        await call('control', 'POST', '/holds', hold);
        await expect(
            call('control', 'POST', `/holds/${holdId}/release`, releaseBody),
        ).rejects.toMatchObject({ code: 'forbidden' });
        await expect(
            call('control', 'POST', `/requests/${result.requestId}/deletion`, deletion),
        ).rejects.toMatchObject({ code: 'conflict', extra: { reason: 'held' } });
        expect(counted).not.toContain('DeletionRequests');
        const released = (await call('operator', 'POST', `/holds/${holdId}/release`, releaseBody))
            .body as Record<string, JsonValue>;
        expect(released).toMatchObject({ release_change_ref: 'chg-release' });
        expect(JSON.parse(String(released.released_by))).toEqual(actor);
        await call('operator', 'POST', `/holds/${holdId}/release`, releaseBody);
        await call('control', 'POST', `/requests/${result.requestId}/deletion`, deletion);
        await call('control', 'POST', `/requests/${result.requestId}/deletion`, deletion);
        expect(counted.filter((name) => name === 'DeletionRequests')).toHaveLength(1);

        const sent = alerts.filter((alert) => alert.subject.startsWith('Evidence '));
        expect(sent.map((alert) => alert.subject)).toEqual([
            'Evidence plane paused',
            'Evidence plane resumed',
            'Evidence hold placed',
            'Evidence hold released',
        ]);
        expect(sent[0]!.message).toMatchObject({ caller_role: 'control' });
        expect(sent[1]!.message).toMatchObject({
            change_ref: 'chg-resume',
            caller_role: 'operator',
        });
        expect(sent[2]!.message).toMatchObject({
            hold_id: holdId,
            scope_type: 'request',
            scope_ref: result.requestId,
            reason_code: 'litigation',
            caller_role: 'control',
        });
        expect(sent[3]!.message).toMatchObject({
            hold_id: holdId,
            change_ref: 'chg-release',
            caller_role: 'operator',
        });

        const log = (await call('control', 'GET', '/control/log')).body as Record<
            string,
            JsonValue
        >[];
        expect(log.map((entry) => [entry.action, entry.caller_role, entry.change_ref])).toEqual([
            ['pause', 'control', null],
            ['resume', 'operator', 'chg-resume'],
            ['hold_place', 'control', null],
            ['hold_release', 'operator', 'chg-release'],
            ['deletion', 'control', null],
        ]);
        expect(log[2]).toMatchObject({ reason_code: 'litigation', to_state: 'running' });
    });

    it('G09 F1 records a self-pause as the plane itself, which only the operator can resume', async () => {
        const ctx = makeService();
        await ctx.service.pause(
            {
                actor: { id: 'system', role: 'system', display: 'plane' },
                reason_code: 'plane_fault',
            },
            'system',
        );
        const log = (await ctx.service.controlLog()) as Record<string, JsonValue>[];
        expect(log.at(-1)).toMatchObject({ action: 'pause', caller_role: 'system' });
        await expect(
            routePlaneRequest(ctx.service, 'control', {
                method: 'POST',
                path: '/control/resume',
                query: {},
                headers: {},
                role: 'control',
                body: {
                    actor: { id: 'a', role: 'admin', display: 'admin' },
                    change_ref: 'chg-1',
                    remediation: 'checked',
                },
                rawBody: new Uint8Array(),
            }),
        ).rejects.toMatchObject({ code: 'forbidden' });
    });

    it('legacy chain forking is refused', async () => {
        const { service } = makeService();
        const lease = (await service.lease()) as Record<string, JsonValue>;
        const root = (snapshot_id: string, previous: JsonValue): JsonValue => ({
            type: TYPES.legacyRoot,
            environment: 'test',
            snapshot_id,
            watermark: '1',
            previous_watermark: '0',
            taken_at: '2026-09-23T10:00:00.000Z',
            tree_size: 0,
            root: 'sha-256:' + '0'.repeat(64),
            counts: { valid: 0, invalid: 0, unsealed: 0 },
            previous,
        });
        const first = root('0192f111-1111-7888-8888-888888888888', null);
        await service.legacyRoot({
            snapshot_id: (first as Record<string, JsonValue>).snapshot_id as JsonValue,
            epoch: lease.epoch as JsonValue,
            root: b64urlEncode(canonicalize(first)),
        });
        const fork = root('0192f111-1111-7999-8999-999999999999', null);
        await expect(
            service.legacyRoot({
                snapshot_id: (fork as Record<string, JsonValue>).snapshot_id as JsonValue,
                epoch: lease.epoch as JsonValue,
                root: b64urlEncode(canonicalize(fork)),
            }),
        ).rejects.toMatchObject({ code: 'conflict' });
    });

    it('requestDeletion validates the closed reason_code enum and records accepted reasons', async () => {
        const validReasons = [
            'customer_deletion',
            'workspace_deletion',
            'account_deletion',
            'retention',
            'legal',
        ];
        for (const reason of validReasons) {
            const ctx = makeService();
            const result = await buildHappy(ctx.service, ctx.archive);
            const deletion = (await ctx.service.deleteRequest(result.requestId, {
                actor: { id: 'a', role: 'admin', display: 'admin' },
                reason_code: reason,
            })) as Record<string, JsonValue>;
            expect(deletion.access_revoked_at).toBeTypeOf('string');
            const due = await ctx.ports.store.query('DELETION_DUE');
            expect(due[0]?.reason_code).toBe(reason);
            const logs = (await ctx.service.controlLog()) as JsonValue[];
            expect(
                logs.some(
                    (entry) =>
                        (entry as Record<string, JsonValue>).action === 'deletion' &&
                        (entry as Record<string, JsonValue>).reason_code === reason,
                ),
            ).toBe(true);
        }

        const ctx = makeService();
        const result = await buildHappy(ctx.service, ctx.archive);
        await expect(
            ctx.service.deleteRequest(result.requestId, {
                actor: { id: 'a', role: 'admin', display: 'admin' },
                reason_code: 'customer_request',
            }),
        ).rejects.toMatchObject({ code: 'invalid_request' });
    });

    it('I-19 every request or completion endpoint answers deleted after deletion', async () => {
        const ctx = makeService();
        const result = await buildHappy(ctx.service, ctx.archive);
        await ctx.service.deleteRequest(result.requestId, {
            actor: { id: 'a', role: 'admin', display: 'admin' },
            reason_code: 'customer_deletion',
        });
        await expect(
            ctx.service.intake({ request_id: result.requestId, workspace_id: '7', objects: [] }),
        ).rejects.toMatchObject({ code: 'deleted' });
        await expect(
            ctx.service.manifest({
                request_id: result.requestId,
                epoch: result.lease.epoch as JsonValue,
                manifest: b64urlEncode(canonicalize({})),
            }),
        ).rejects.toMatchObject({ code: 'deleted' });
        await expect(
            ctx.service.completion({
                request_id: result.requestId,
                completion_id: result.completionId,
                epoch: result.lease.epoch as JsonValue,
                payload: result.payloadB64,
            }),
        ).rejects.toMatchObject({ code: 'deleted' });
        await expect(ctx.service.getCompletion(result.completionId)).rejects.toMatchObject({
            code: 'deleted',
        });
        await expect(
            ctx.service.delivery({
                completion_id: result.completionId,
                epoch: result.lease.epoch as JsonValue,
                delivery: b64urlEncode(canonicalize({})),
            }),
        ).rejects.toMatchObject({ code: 'deleted' });
        await expect(ctx.service.objectUrl(result.requestId, '0'.repeat(64))).rejects.toMatchObject(
            { code: 'deleted' },
        );
        await expect(ctx.service.proof(result.completionId)).rejects.toMatchObject({
            code: 'deleted',
        });
    });

    it('root recovery derives proof indexes and refuses out-of-order roots', async () => {
        const ctx = makeService();
        const result = await buildHappy(ctx.service, ctx.archive);
        const day = String(result.completion.inventory_date);
        await ctx.service.publishRootForDate(day);
        await ctx.ports.store.update(
            { pk: `COMPLETION#${result.completionId}`, sk: 'PROOF' },
            { leaf_index: undefined },
        );
        await expect(ctx.service.proof(result.completionId)).resolves.toHaveProperty('root');
        await expect(ctx.service.publishRootForDate(day)).rejects.toMatchObject({
            code: 'conflict',
        });
    });

    it('sweeper reschedules future locks, alerts stale holds, deletes versions and minimizes items', async () => {
        const alerts: JsonValue[] = [];
        const ctx = makeService(new Date('2026-09-23T10:00:00.000Z'), {
            async publish(subject, message) {
                alerts.push({ subject, message });
            },
        });
        const result = await buildHappy(ctx.service, ctx.archive);
        await ctx.service.deleteRequest(result.requestId, {
            actor: { id: 'a', role: 'admin', display: 'admin' },
            reason_code: 'customer_deletion',
        });
        await ctx.ports.store.put({
            pk: `REQ#${result.requestId}`,
            sk: 'ARCHIVE#late',
            version_id: 'late-version',
            retain_until: '2026-10-30T00:00:00.000Z',
            legal_hold: false,
        });
        ctx.clock.set(new Date('2026-10-25T00:00:00.000Z'));
        expect(
            ((await ctx.service.sweepExpired()) as Record<string, JsonValue>).deleted_requests,
        ).toBe(0);
        expect((await ctx.ports.store.query('DELETION_DUE'))[0]?.sk).toContain('2026-10-30');
        await ctx.ports.store.delete({ pk: `REQ#${result.requestId}`, sk: 'ARCHIVE#late' });
        const artifacts = await ctx.ports.store.query(`REQ#${result.requestId}`, 'ARCHIVE#');
        await ctx.ports.store.update(
            { pk: artifacts[0]!.pk, sk: artifacts[0]!.sk },
            { legal_hold: true },
        );
        ctx.clock.set(new Date('2026-10-31T00:00:00.000Z'));
        expect(
            ((await ctx.service.sweepExpired()) as Record<string, JsonValue>).deleted_requests,
        ).toBe(0);
        expect(alerts).toContainEqual({
            subject: 'stale_legal_hold',
            message: { request_id: result.requestId },
        });
        await ctx.ports.store.update(
            { pk: artifacts[0]!.pk, sk: artifacts[0]!.sk },
            { legal_hold: false },
        );
        expect(
            ((await ctx.service.sweepExpired()) as Record<string, JsonValue>).deleted_requests,
        ).toBe(1);
        const decision = (await ctx.ports.store.get({
            pk: `COMPLETION#${result.completionId}`,
            sk: 'DECISION',
        })) as Record<string, JsonValue>;
        expect(decision.deleted).toBe(true);
        expect(decision.payload_b64).toBeUndefined();
        expect(decision.completion).toBeUndefined();
        const manifest = (await ctx.ports.store.query(`REQ#${result.requestId}`, 'MANIFEST#'))[0]!;
        expect(manifest.manifest).toBeUndefined();
        expect(
            await ctx.ports.store.query(`COMPLETION#${result.completionId}`, 'DELIVERY#'),
        ).toEqual([]);
        await expect(ctx.service.getCompletion(result.completionId)).rejects.toMatchObject({
            code: 'deleted',
        });
    });

    it('I-6 object mismatch gives 409 object_mismatch without S or MANIFEST item', async () => {
        const ctx = makeService();
        const lease = (await ctx.service.lease()) as Record<string, JsonValue>;
        const requestId = '0192f111-1111-7111-8111-121212121212';
        const body = new TextEncoder().encode('declared');
        const digest = await digestOf(body);
        await ctx.service.intake({
            request_id: requestId,
            workspace_id: '7',
            objects: [{ digest, bytes: body.length, media_type: 'text/plain' }],
        });
        await ctx.archive.putIntake(
            `intake/${requestId}/${digest.slice(8)}`,
            new TextEncoder().encode('wrong'),
            'text/plain',
        );
        const manifest: JsonValue = {
            type: TYPES.manifest,
            environment: 'test',
            profile: 'formy.s1.ordinary/v1',
            request_id: requestId,
            manifest_id: '0192f111-1111-7555-8555-121212121212',
            workspace_id: '7',
            approval_input: digest,
            consent_events: [digest],
            allowlist_version: 'allowlist/v1',
            objects: [
                { role: 'approval-input', media_type: 'text/plain', bytes: body.length, digest },
            ],
            created_at: '2026-09-23T10:00:00.000Z',
        };
        await expect(
            ctx.service.manifest({
                request_id: requestId,
                epoch: lease.epoch as JsonValue,
                manifest: b64urlEncode(canonicalize(manifest)),
            }),
        ).rejects.toMatchObject({ code: 'object_mismatch', status: 409 });
        expect(await ctx.ports.store.query(`REQ#${requestId}`, 'MANIFEST#')).toEqual([]);
    });

    it('I-7 same hold id with different content conflicts', async () => {
        const ctx = makeService();
        const result = await buildHappy(ctx.service, ctx.archive);
        const body = {
            hold_id: '0192f111-1111-7666-8666-121212121212',
            scope: { type: 'request', ref: result.requestId },
            reason_code: 'litigation',
            actor: { id: 'a', role: 'admin', display: 'admin' },
        };
        const first = await ctx.service.placeHold(body);
        await expect(ctx.service.placeHold(body)).resolves.toEqual(first);
        await expect(
            ctx.service.placeHold({ ...body, reason_code: 'incident' }),
        ).rejects.toMatchObject({ code: 'conflict' });
    });

    it('I-9 read-back adopts the stored JWS for completion', async () => {
        const ctx = makeService();
        const stored = 'stored-completion-jws';
        const result = await buildHappy(ctx.service, ctx.archive, {
            completionId: '0192f111-1111-7222-8222-121212121212',
            beforeCompletion: async ({ completionId }) => {
                await ctx.archive.putIfAbsent({
                    key: `completions/${completionId}.jws`,
                    body: new TextEncoder().encode(stored),
                    contentType: 'application/jose',
                    retainUntil: '2026-10-23T10:00:00.000Z',
                });
            },
        });
        expect(result.completion.completion).toBe(stored);
        expect(
            (await ctx.ports.store.get({ pk: `COMPLETION#${result.completionId}`, sk: 'DECISION' }))
                ?.completion,
        ).toBe(stored);
    });

    it('I-9 read-back adopts the stored JWS for manifest', async () => {
        const ctx = makeService();
        const stored = 'stored-manifest-jws';
        const result = await buildHappy(ctx.service, ctx.archive, {
            requestId: '0192f111-1111-7111-8111-131313131313',
            completionId: '0192f111-1111-7222-8222-131313131313',
            beforeManifest: async ({ requestId, manifestHex }) => {
                await ctx.archive.putIfAbsent({
                    key: `manifests/${requestId}/${manifestHex}.jws`,
                    body: new TextEncoder().encode(stored),
                    contentType: 'application/jose',
                    retainUntil: '2026-10-23T10:00:00.000Z',
                });
            },
        });
        expect(result.manifestResult.attestation).toBe(stored);
        expect(
            (await ctx.ports.store.query(`REQ#${result.requestId}`, 'MANIFEST#'))[0]?.attestation,
        ).toBe(stored);
    });

    it('I-9 read-back adopts the stored JWS for delivery', async () => {
        const ctx = makeService();
        const result = await buildHappy(ctx.service, ctx.archive);
        const delivery = await makeDeliveryPayload(result);
        const stored = 'stored-delivery-jws';
        const deliveryHex = String(await digestOf(canonicalize(delivery))).slice(8);
        await ctx.archive.putIfAbsent({
            key: `deliveries/${result.completionId}/${deliveryHex}.jws`,
            body: new TextEncoder().encode(stored),
            contentType: 'application/jose',
            retainUntil: '2026-10-23T10:00:00.000Z',
        });
        const out = (await ctx.service.delivery({
            completion_id: result.completionId,
            epoch: result.lease.epoch as JsonValue,
            delivery: b64urlEncode(canonicalize(delivery)),
        })) as Record<string, JsonValue>;
        expect(out.attestation).toBe(stored);
        expect(
            (
                await ctx.ports.store.get({
                    pk: `COMPLETION#${result.completionId}`,
                    sk: `DELIVERY#${deliveryHex}`,
                })
            )?.attestation,
        ).toBe(stored);
    });

    it('I-9 read-back adopts the stored JWS for root', async () => {
        const ctx = makeService();
        const result = await buildHappy(ctx.service, ctx.archive);
        const day = String(result.completion.inventory_date);
        const leaves = await ctx.ports.store.query(`INVENTORY#${day}`, 'LEAF#');
        const rootDigest = `sha-256:${toHex(
            await merkleRoot(leaves.map((leaf) => Buffer.from(String(leaf.leaf), 'base64url'))),
        )}`;
        const payload: JsonValue = {
            type: TYPES.inventoryRoot,
            environment: 'test',
            date: day,
            tree_size: leaves.length,
            root: rootDigest,
            previous_root: null,
            published_at: '2026-09-23T10:00:00.000Z',
        };
        const stored = fakeJws(payload);
        await ctx.archive.putIfAbsent({
            key: `inventory/roots/${day}.jws`,
            body: new TextEncoder().encode(stored),
            contentType: 'application/jose',
            retainUntil: '2026-10-23T10:00:00.000Z',
        });
        const out = (await ctx.service.publishRootForDate(day)) as Record<string, JsonValue>;
        expect(out.root).toBe(stored);
        expect((await ctx.ports.store.get({ pk: `ROOT#${day}`, sk: 'ROOT' }))?.root_jws).toBe(
            stored,
        );
    });

    it('I-9 read-back adopts the stored JWS for legacy root', async () => {
        const ctx = makeService();
        const lease = (await ctx.service.lease()) as Record<string, JsonValue>;
        const snapshotId = '0192f111-1111-7888-8888-121212121212';
        const legacy: JsonValue = {
            type: TYPES.legacyRoot,
            environment: 'test',
            snapshot_id: snapshotId,
            watermark: '1',
            previous_watermark: '0',
            taken_at: '2026-09-23T10:00:00.000Z',
            tree_size: 0,
            root: 'sha-256:' + '0'.repeat(64),
            counts: { valid: 0, invalid: 0, unsealed: 0 },
            previous: null,
        };
        const stored = 'stored-legacy-root-jws';
        await ctx.archive.putIfAbsent({
            key: `inventory/legacy/${snapshotId}.jws`,
            body: new TextEncoder().encode(stored),
            contentType: 'application/jose',
            retainUntil: '2026-10-23T10:00:00.000Z',
        });
        const out = (await ctx.service.legacyRoot({
            snapshot_id: snapshotId,
            epoch: lease.epoch as JsonValue,
            root: b64urlEncode(canonicalize(legacy)),
        })) as Record<string, JsonValue>;
        expect(out.root).toBe(stored);
        expect((await ctx.ports.store.query('LEGACY_ROOT'))[0]?.root_jws).toBe(stored);
    });

    it('I-8 pause racing the completion transaction creates no decision', async () => {
        const ctx = makeService();
        const result = await buildHappy(ctx.service, ctx.archive);
        const payload = {
            ...(result.completionPayload as Record<string, JsonValue>),
            completion_id: '0192f111-1111-7222-8222-141414141414',
        };
        let paused = false;
        const original = ctx.ports.store.transactWrite.bind(ctx.ports.store);
        ctx.ports.store.transactWrite = async (ops) => {
            if (!paused) {
                paused = true;
                await ctx.service.pause({
                    actor: { id: 'a', role: 'admin', display: 'admin' },
                    reason_code: 'maintenance',
                });
            }
            return original(ops);
        };
        await expect(
            ctx.service.completion({
                request_id: result.requestId,
                completion_id: String(payload.completion_id),
                epoch: result.lease.epoch as JsonValue,
                payload: b64urlEncode(canonicalize(payload)),
            }),
        ).rejects.toMatchObject({ code: 'paused' });
        expect(
            await ctx.ports.store.get({
                pk: `COMPLETION#${payload.completion_id as string}`,
                sk: 'DECISION',
            }),
        ).toBeUndefined();
    });

    it('I-8 concurrent pauses both increment the epoch and are both logged', async () => {
        const ctx = makeService();
        const pauses = (await Promise.all([
            ctx.service.pause({
                actor: { id: 'a', role: 'admin', display: 'admin' },
                reason_code: 'maintenance',
            }),
            ctx.service.pause({
                actor: { id: 'b', role: 'admin', display: 'admin' },
                reason_code: 'maintenance',
            }),
        ])) as Record<string, JsonValue>[];
        expect(new Set([pauses[0]!.epoch, pauses[1]!.epoch])).toEqual(new Set([1, 2]));
        expect(
            ((await ctx.service.controlLog()) as JsonValue[]).filter(
                (e) => (e as Record<string, JsonValue>).action === 'pause',
            ),
        ).toHaveLength(2);
    });

    it('cold start retries after a failed createServiceFromEnv', async () => {
        vi.resetModules();
        const ctx = makeService();
        let calls = 0;
        vi.doMock('../../src/plane/factory.js', () => ({
            createServiceFromEnv: async () => {
                calls++;
                if (calls === 1) throw new Error('boom');
                return ctx.service;
            },
        }));
        const { httpHandler } = await import('../../src/lambda/shared.js');
        await expect(httpHandler('capture', { action: 'publish-daily-root' })).rejects.toThrow(
            'boom',
        );
        await expect(
            httpHandler('inventory', { action: 'publish-daily-root' }),
        ).resolves.toHaveProperty('published');
        vi.doUnmock('../../src/plane/factory.js');
    });

    it('presigned intake PUT signs content-type and x-amz-checksum-sha256', async () => {
        const old = { ...process.env };
        process.env.AWS_ACCESS_KEY_ID = 'local';
        process.env.AWS_SECRET_ACCESS_KEY = 'local';
        process.env.AWS_REGION = 'il-central-1';
        const { S3Archive } = await import('../../src/adapters/aws/s3.js');
        const archive = new S3Archive(
            'intake',
            'archive',
            30,
            'arn:aws:kms:il-central-1:123456789012:key/archive',
        );
        const out = await archive.presignPut({
            key: 'intake/r/d',
            checksumSha256: 'abc',
            contentType: 'text/plain',
            expiresAt: '2026-09-23T10:05:00.000Z',
        });
        const url = new URL(out.url);
        expect(url.searchParams.get('X-Amz-SignedHeaders')).toContain('content-type');
        expect(url.searchParams.get('X-Amz-SignedHeaders')).toContain('x-amz-checksum-sha256');
        expect(url.searchParams.has('x-amz-checksum-sha256')).toBe(false);
        process.env = old;
    });

    it('sweeper isolates a failing request from the rest of the batch', async () => {
        const ctx = makeService();
        const first = await buildHappy(ctx.service, ctx.archive, {
            requestId: '0192f111-1111-7111-8111-151515151515',
            completionId: '0192f111-1111-7222-8222-151515151515',
        });
        const second = await buildHappy(ctx.service, ctx.archive, {
            requestId: '0192f111-1111-7111-8111-161616161616',
            completionId: '0192f111-1111-7222-8222-161616161616',
        });
        await ctx.service.deleteRequest(first.requestId, {
            actor: { id: 'a', role: 'admin', display: 'admin' },
            reason_code: 'customer_deletion',
        });
        await ctx.service.deleteRequest(second.requestId, {
            actor: { id: 'a', role: 'admin', display: 'admin' },
            reason_code: 'customer_deletion',
        });
        const original = ctx.archive.deleteVersion.bind(ctx.archive);
        ctx.archive.deleteVersion = async (key, version) => {
            if (key.includes(first.requestId)) throw new Error('delete failed');
            return original(key, version);
        };
        ctx.clock.set(new Date('2026-10-30T00:00:00.000Z'));
        expect(
            ((await ctx.service.sweepExpired()) as Record<string, JsonValue>).deleted_requests,
        ).toBe(1);
        expect(
            (await ctx.ports.store.get({ pk: `REQ#${second.requestId}`, sk: 'META' }))?.deleted_at,
        ).toBeTypeOf('string');
    });

    it('every request endpoint answers 423 deleted after the sweep', async () => {
        const ctx = makeService();
        const result = await buildHappy(ctx.service, ctx.archive);
        await ctx.service.deleteRequest(result.requestId, {
            actor: { id: 'a', role: 'admin', display: 'admin' },
            reason_code: 'customer_deletion',
        });
        ctx.clock.set(new Date('2026-10-30T00:00:00.000Z'));
        await ctx.service.sweepExpired();
        await expect(
            ctx.service.intake({ request_id: result.requestId, workspace_id: '7', objects: [] }),
        ).rejects.toMatchObject({ code: 'deleted', status: 423 });
        await expect(ctx.service.getCompletion(result.completionId)).rejects.toMatchObject({
            code: 'deleted',
            status: 423,
        });
        await expect(ctx.service.objectUrl(result.requestId, '0'.repeat(64))).rejects.toMatchObject(
            { code: 'deleted', status: 423 },
        );
    });

    it('root recovery serves proofs after a crash before the proof cache', async () => {
        const ctx = makeService();
        const result = await buildHappy(ctx.service, ctx.archive);
        await ctx.service.publishRootForDate(String(result.completion.inventory_date));
        await ctx.ports.store.update(
            { pk: `COMPLETION#${result.completionId}`, sk: 'PROOF' },
            { leaf_index: undefined, tree_size: undefined },
        );
        await expect(ctx.service.proof(result.completionId)).resolves.toHaveProperty('proof');
    });

    it('a stored root with the wrong previous_root is refused and alerts', async () => {
        const alerts: JsonValue[] = [];
        const ctx = makeService(new Date('2026-09-23T10:00:00.000Z'), {
            async publish(subject, message) {
                alerts.push({ subject, message });
            },
        });
        const result = await buildHappy(ctx.service, ctx.archive);
        const day = String(result.completion.inventory_date);
        const leaves = await ctx.ports.store.query(`INVENTORY#${day}`, 'LEAF#');
        const rootDigest = `sha-256:${toHex(
            await merkleRoot(leaves.map((leaf) => Buffer.from(String(leaf.leaf), 'base64url'))),
        )}`;
        const stored = fakeJws({
            type: TYPES.inventoryRoot,
            environment: 'test',
            date: day,
            tree_size: leaves.length,
            root: rootDigest,
            previous_root: 'sha-256:' + 'f'.repeat(64),
            published_at: '2026-09-23T10:00:00.000Z',
        });
        await ctx.archive.putIfAbsent({
            key: `inventory/roots/${day}.jws`,
            body: new TextEncoder().encode(stored),
            contentType: 'application/jose',
            retainUntil: '2026-10-23T10:00:00.000Z',
        });
        await expect(ctx.service.publishRootForDate(day)).rejects.toMatchObject({
            code: 'conflict',
        });
        expect(
            alerts.some((a) => (a as Record<string, JsonValue>).subject === 'root_conflict'),
        ).toBe(true);
    });

    it('hold crash recovery: a repeated place or release finishes the legal-hold changes', async () => {
        const ctx = makeService();
        const result = await buildHappy(ctx.service, ctx.archive);
        const calls: string[] = [];
        const original = ctx.archive.putLegalHold.bind(ctx.archive);
        let fail = true;
        ctx.archive.putLegalHold = async (key, version, on) => {
            calls.push(on ? 'ON' : 'OFF');
            if (fail) {
                fail = false;
                throw new Error('after dynamo');
            }
            return original(key, version, on);
        };
        const body = {
            hold_id: '0192f111-1111-7666-8666-171717171717',
            scope: { type: 'request', ref: result.requestId },
            reason_code: 'litigation',
            actor: { id: 'a', role: 'admin', display: 'admin' },
        };
        await expect(ctx.service.placeHold(body)).rejects.toThrow('after dynamo');
        await ctx.service.placeHold(body);
        const artifacts = await ctx.ports.store.query(`REQ#${result.requestId}`, 'ARCHIVE#');
        expect(artifacts.every((a) => a.legal_hold === true)).toBe(true);
        expect(calls).toContain('ON');
    });

    it('local server end to end over HTTP', async () => {
        const previousLocalBaseUrl = process.env.PLANE_LOCAL_BASE_URL;
        const server = await createLocalServer(0);
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        try {
            const address = server.address();
            if (!address || typeof address === 'string') throw new Error('no server address');
            const base = `http://127.0.0.1:${address.port}/v1`;
            process.env.PLANE_LOCAL_BASE_URL = `http://127.0.0.1:${address.port}`;
            const lease = await callJson(base, 'POST', '/leases', 'capture', {});
            const requestId = '0192f111-1111-7111-8111-181818181818';
            const completionId = '0192f111-1111-7222-8222-181818181818';
            const bytes = new TextEncoder().encode('approval');
            const digest = await digestOf(bytes);
            const intake = await callJson(base, 'POST', '/intake', 'capture', {
                request_id: requestId,
                workspace_id: '7',
                objects: [{ digest, bytes: bytes.length, media_type: 'text/plain' }],
            });
            const upload = ((intake.uploads as JsonValue[])[0] ?? {}) as Record<string, JsonValue>;
            const uploadUrl = new URL(String(upload.url));
            uploadUrl.port = String(address.port);
            await fetch(uploadUrl, {
                method: 'PUT',
                headers: upload.headers as Record<string, string>,
                body: bytes,
            });
            const manifest: JsonValue = {
                type: TYPES.manifest,
                environment: 'test',
                profile: 'formy.s1.ordinary/v1',
                request_id: requestId,
                manifest_id: '0192f111-1111-7555-8555-181818181818',
                workspace_id: '7',
                approval_input: digest,
                consent_events: [digest],
                allowlist_version: 'allowlist/v1',
                objects: [
                    {
                        role: 'approval-input',
                        media_type: 'text/plain',
                        bytes: bytes.length,
                        digest,
                    },
                ],
                created_at: '2026-09-23T10:00:00.000Z',
            };
            const manifestOut = await callJson(base, 'POST', '/manifests', 'capture', {
                request_id: requestId,
                epoch: lease.epoch as JsonValue,
                manifest: b64urlEncode(canonicalize(manifest)),
            });
            const receiptDigests = await Promise.all(
                (manifestOut.receipts as string[]).map((r) => digestOf(b64urlDecode(r))),
            );
            const completionPayload: JsonValue = {
                type: TYPES.completion,
                environment: 'test',
                profile: 'formy.s1.ordinary/v1',
                completion_id: completionId,
                request_id: requestId,
                workspace_id: '7',
                outcome: 'completed',
                manifest: manifestOut.manifest_digest as JsonValue,
                manifest_attestation: await digestOf(
                    new TextEncoder().encode(String(manifestOut.attestation)),
                ),
                approval_input: digest,
                consent_events: [digest],
                receipts: receiptDigests,
                participants: [],
                time_evidence: null,
                reserved_at: '2026-09-23T10:00:00.000Z',
            };
            const completion = await callJson(base, 'POST', '/completions', 'capture', {
                request_id: requestId,
                completion_id: completionId,
                epoch: lease.epoch as JsonValue,
                payload: b64urlEncode(canonicalize(completionPayload)),
            });
            const delivery: JsonValue = {
                type: TYPES.delivery,
                environment: 'test',
                completion_id: completionId,
                completion: completion.completion_digest as JsonValue,
                objects: [],
                created_at: '2026-09-23T10:00:00.000Z',
            };
            await callJson(base, 'POST', '/deliveries', 'capture', {
                completion_id: completionId,
                epoch: lease.epoch as JsonValue,
                delivery: b64urlEncode(canonicalize(delivery)),
            });
            await server.service.publishRootForDate(String(completion.inventory_date));
            await callJson(
                base,
                'GET',
                `/inventory/roots/${completion.inventory_date as string}`,
                'capture',
            );
            const proof = await callJson(
                base,
                'GET',
                `/inventory/proofs/${completionId}`,
                'capture',
            );
            expect(proof).toHaveProperty('proof');
        } finally {
            if (previousLocalBaseUrl === undefined) delete process.env.PLANE_LOCAL_BASE_URL;
            else process.env.PLANE_LOCAL_BASE_URL = previousLocalBaseUrl;
            await new Promise<void>((resolve) => server.close(() => resolve()));
        }
    });

    it('full happy-path package passes verifyPackage', async () => {
        const { files, bundle } = await happyPackageFiles('test');
        const verified = await verifyPackage(zipSync(files), {
            bundles: [bundle],
            expectEnvironment: 'test',
        });
        expect(verified.verdict).toBe('test_material');
        expect(verified.checks.every((check) => check.ok)).toBe(true);
    });

    it('calls an intact production package without its daily root verified but not anchored', async () => {
        const { files, bundle } = await happyPackageFiles('production');
        const verify = (f: Record<string, Uint8Array>) =>
            verifyPackage(zipSync(f), { bundles: [bundle], expectEnvironment: 'production' });
        const anchored = await verify(files);
        expect(anchored.verdict).toBe('verified');
        expect(anchored.ok).toBe(true);
        expect(anchored.warnings).not.toContain('not_anchored');

        const withoutRoot = { ...files };
        delete withoutRoot['inventory/proof.json'];
        delete withoutRoot['inventory/root.jws'];
        const unanchored = await verify(withoutRoot);
        expect(unanchored.verdict).toBe('verified_unanchored');
        expect(unanchored.ok).toBe(true);
        expect(unanchored.warnings).toContain('not_anchored');
        expect(unanchored.checks.every((check) => check.ok)).toBe(true);

        const proofOnly = { ...files };
        delete proofOnly['inventory/root.jws'];
        expect((await verify(proofOnly)).verdict).toBe('failed');

        const dir = mkdtempSync(join(tmpdir(), 'formy-unanchored-'));
        writeFileSync(join(dir, 'package.zip'), zipSync(withoutRoot));
        writeFileSync(join(dir, 'bundle.json'), canonicalize(bundle as never));
        const cli = (pkg: string) =>
            execa('node_modules/.bin/tsx', [
                'src/verifier/cli.ts',
                pkg,
                '--bundle',
                join(dir, 'bundle.json'),
                '--environment',
                'production',
            ]);
        const unanchoredRun = await cli(join(dir, 'package.zip'));
        expect(unanchoredRun.code).toBe(3);
        expect(unanchoredRun.stdout).toContain('Not yet anchored');
        writeFileSync(join(dir, 'anchored.zip'), zipSync(files));
        expect((await cli(join(dir, 'anchored.zip'))).code).toBe(0);
    });
});

// The happy path packed the way the app packs it, root and proof included.
async function happyPackageFiles(environment: 'test' | 'production') {
    const ctx = makeService(undefined, undefined, undefined, environment);
    const result = await buildHappy(ctx.service, ctx.archive, { environment });
    const delivery = await makeDeliveryPayload(result, environment);
    const deliveryOut = (await ctx.service.delivery({
        completion_id: result.completionId,
        epoch: result.lease.epoch as JsonValue,
        delivery: b64urlEncode(canonicalize(delivery)),
    })) as Record<string, JsonValue>;
    const proofOut = (await ctx.service
        .publishRootForDate(String(result.completion.inventory_date))
        .then(() => ctx.service.proof(result.completionId))) as Record<string, JsonValue>;
    const files: Record<string, Uint8Array> = {
        'README.txt': new TextEncoder().encode('Protected evidence'),
        'package.json': canonicalize({
            type: TYPES.packageIndex,
            package_id: '0192f111-1111-7999-8999-181818181818',
            completion_id: result.completionId,
            files: [],
        }),
        'completion.jws': new TextEncoder().encode(String(result.completion.completion)),
        'manifest.jws': new TextEncoder().encode(String(result.manifestResult.attestation)),
        'delivery.jws': new TextEncoder().encode(String(deliveryOut.attestation)),
        'inventory/proof.json': canonicalize((proofOut.proof as JsonValue) ?? {}),
        'inventory/root.jws': new TextEncoder().encode(String(proofOut.root)),
    };
    for (const receipt of result.manifestResult.receipts as string[]) {
        const bytes = b64urlDecode(receipt);
        files[`receipts/${String(await digestOf(bytes)).slice(8)}.json`] = bytes;
    }
    for (const object of result.objects) {
        files[`objects/${String(object.ref.digest).slice(8)}.json`] =
            object.bytes instanceof Uint8Array ? object.bytes : canonicalize(object.bytes);
    }
    return { files, bundle: await ctx.ports.keys.publicBundle() };
}

// Each function's role in iam.tf must allow every S3 request its archive calls
// make. The memory archive never authorizes anything, so only this test sees
// the gap: S3 also checks s3:PutObjectRetention on a write that carries Object
// Lock headers, and on 2026-10-01 the inventory role lacked it, so no daily
// root could be stored.
type S3Resource = 'archive-object' | 'archive-bucket' | 'intake-object';
type S3Need = { action: string; resource: S3Resource; legalHold?: 'ON' | 'OFF' };
type S3Grant = { actions: string[]; resources: S3Resource[]; legalHold?: string[] };

// What S3Archive sends for each port method, as IAM actions.
function s3NeedsFor(method: string, args: unknown[]): S3Need[] {
    const archiveObject = (action: string): S3Need => ({ action, resource: 'archive-object' });
    switch (method) {
        case 'presignPut':
            return [{ action: 's3:PutObject', resource: 'intake-object' }];
        case 'presignGet':
        case 'get':
        case 'probe':
            return [archiveObject('s3:GetObject')];
        case 'head':
            // HeadObject; the retention header comes back only with GetObjectRetention.
            return String(args[0]).startsWith('intake/')
                ? [{ action: 's3:GetObject', resource: 'intake-object' }]
                : [archiveObject('s3:GetObject'), archiveObject('s3:GetObjectRetention')];
        case 'copyToArchive':
            // HeadObject on the target, then CopyObject with Object Lock headers.
            return [
                archiveObject('s3:GetObject'),
                archiveObject('s3:GetObjectRetention'),
                { action: 's3:GetObject', resource: 'intake-object' },
                archiveObject('s3:PutObject'),
                archiveObject('s3:PutObjectRetention'),
            ];
        case 'putIfAbsent':
            return (args[0] as { retainUntil?: string }).retainUntil
                ? [archiveObject('s3:PutObject'), archiveObject('s3:PutObjectRetention')]
                : [archiveObject('s3:PutObject')];
        case 'putLegalHold':
            return [
                { ...archiveObject('s3:PutObjectLegalHold'), legalHold: args[2] ? 'ON' : 'OFF' },
            ];
        case 'listVersions':
            return [{ action: 's3:ListBucketVersions', resource: 'archive-bucket' }];
        case 'deleteVersion':
            return [archiveObject('s3:DeleteObjectVersion')];
        case 'deleteIntake':
            return [{ action: 's3:DeleteObject', resource: 'intake-object' }];
        default:
            return [];
    }
}

// Reads one function's policy document from iam.tf. Relies on `terraform fmt`
// layout, which preflight enforces: top-level blocks close with "}" in column
// one and statements close with "}" indented by two spaces.
function iamS3Grants(functionName: FunctionName): S3Grant[] {
    const hcl = readFileSync(
        new URL('../../../../infra/evidence-plane/modules/plane/iam.tf', import.meta.url),
        'utf8',
    );
    const header = `data "aws_iam_policy_document" "${functionName}" {\n`;
    const start = hcl.indexOf(header);
    if (start < 0) throw new Error(`iam.tf has no ${functionName} policy document`);
    const document = hcl.slice(start + header.length, hcl.indexOf('\n}\n', start));
    return document
        .split('\n  statement {\n')
        .slice(1)
        .map((chunk) => {
            const statement = chunk.slice(0, chunk.indexOf('\n  }'));
            const actions = [
                ...(statement.match(/\bactions\s*=\s*\[([^\]]*)\]/)?.[1] ?? '').matchAll(
                    /"([^"]+)"/g,
                ),
            ].map((match) => match[1]!);
            const resources: S3Resource[] = [];
            if (statement.includes('${aws_s3_bucket.archive.arn}/*'))
                resources.push('archive-object');
            if (/\[aws_s3_bucket\.archive\.arn\]/.test(statement)) resources.push('archive-bucket');
            if (statement.includes('${aws_s3_bucket.intake.arn}/*'))
                resources.push('intake-object');
            const legalHold = statement.match(
                /"s3:object-lock-legal-hold"[^}]*?values\s*=\s*\[([^\]]*)\]/,
            )?.[1];
            const grant: S3Grant = { actions, resources };
            if (legalHold !== undefined)
                grant.legalHold = [...legalHold.matchAll(/"([^"]+)"/g)].map((match) => match[1]!);
            return grant;
        });
}

describe('archive IAM conformance', () => {
    it('gives every function role the S3 permissions its archive calls need', async () => {
        let current: FunctionName = 'capture';
        const needs = new Map<FunctionName, S3Need[]>();
        const memory = new MemoryArchive('http://127.0.0.1:8787');
        const archive = new Proxy(memory, {
            get(target, property, receiver) {
                const value = Reflect.get(target, property, receiver) as unknown;
                if (typeof value !== 'function') return value;
                return (...args: unknown[]) => {
                    const list = needs.get(current) ?? [];
                    list.push(...s3NeedsFor(String(property), args));
                    needs.set(current, list);
                    return (value as (...a: unknown[]) => unknown).apply(target, args);
                };
            },
        });
        const clock = new FixedClock(new Date('2026-09-23T10:00:00.000Z'));
        const service = new EvidencePlaneService(
            {
                store: new MemoryStore(),
                archive,
                keys: new MemoryKeys('test'),
                alerts: new ConsoleAlerts(),
                clock,
                ids: new UuidV7Ids(),
                metrics: new NullMetrics(),
            },
            {
                environment: 'test',
                lockDays: 30,
                leaseSeconds: 60,
                intakeUrlSeconds: 300,
                selfPauseThreshold: 5,
                selfPauseWindowSeconds: 300,
            },
        );
        // Which function runs a call follows router.ts: control owns holds and
        // deletion, inventory the daily root and legacy roots, sweeper the sweep,
        // and capture everything else.
        const as = <T>(functionName: FunctionName, run: () => Promise<T>): Promise<T> => {
            current = functionName;
            return run();
        };
        const actor = { id: 'a', role: 'admin', display: 'admin' };
        const workspaceHold = '0192f111-1111-7666-8666-666666666666';
        const requestHold = '0192f111-1111-7777-8777-777777777777';

        // A workspace hold first, so capture archives under a legal hold.
        await as('control', () =>
            service.placeHold({
                hold_id: workspaceHold,
                scope: { type: 'workspace', ref: '7' },
                reason_code: 'litigation',
                actor,
            }),
        );
        const result = await as('capture', () => buildHappy(service, archive));
        await as('capture', () => service.status());
        await as('capture', () =>
            service.objectUrl(result.requestId, String(result.objects[0]!.ref.digest).slice(8)),
        );
        // A request hold over artifacts already archived.
        await as('control', () =>
            service.placeHold({
                hold_id: requestHold,
                scope: { type: 'request', ref: result.requestId },
                reason_code: 'incident',
                actor,
            }),
        );
        clock.set(new Date('2026-09-24T00:10:00.000Z'));
        await as('inventory', () =>
            routeScheduled(service, 'inventory', { action: 'publish-daily-root' }),
        );
        const lease = (await as('capture', () => service.lease())) as Record<string, JsonValue>;
        const legacy: JsonValue = {
            type: TYPES.legacyRoot,
            environment: 'test',
            snapshot_id: '0192f111-1111-7888-8888-888888888888',
            watermark: '1',
            previous_watermark: '0',
            taken_at: '2026-09-24T00:00:00.000Z',
            tree_size: 0,
            root: 'sha-256:' + '0'.repeat(64),
            counts: { valid: 0, invalid: 0, unsealed: 0 },
            previous: null,
        };
        await as('inventory', () =>
            service.legacyRoot({
                snapshot_id: (legacy as Record<string, JsonValue>).snapshot_id as JsonValue,
                epoch: lease.epoch as JsonValue,
                root: b64urlEncode(canonicalize(legacy)),
            }),
        );
        await as('capture', () => service.proof(result.completionId));
        for (const holdId of [workspaceHold, requestHold])
            await as('control', () => service.releaseHold(holdId, { actor, change_ref: 'chg-1' }));
        await as('control', () =>
            service.deleteRequest(result.requestId, { actor, reason_code: 'customer_deletion' }),
        );
        clock.set(new Date('2026-12-31T00:00:00.000Z'));
        await as('sweeper', () => routeScheduled(service, 'sweeper', { action: 'sweep-expired' }));

        expect([...needs.keys()].sort()).toEqual(['capture', 'control', 'inventory', 'sweeper']);
        expect(needs.get('inventory')).toContainEqual({
            action: 's3:PutObjectRetention',
            resource: 'archive-object',
        });
        expect(needs.get('capture')).toContainEqual({
            action: 's3:PutObjectLegalHold',
            resource: 'archive-object',
            legalHold: 'ON',
        });
        expect(needs.get('sweeper')).toContainEqual({
            action: 's3:DeleteObjectVersion',
            resource: 'archive-object',
        });
        const missing = new Set<string>();
        for (const [functionName, list] of needs) {
            const grants = iamS3Grants(functionName);
            for (const need of list) {
                const allowed = grants.some(
                    (grant) =>
                        grant.actions.includes(need.action) &&
                        grant.resources.includes(need.resource) &&
                        (grant.legalHold === undefined ||
                            (need.legalHold !== undefined &&
                                grant.legalHold.includes(need.legalHold))),
                );
                if (!allowed)
                    missing.add(
                        `${functionName}: ${need.action} on ${need.resource}` +
                            (need.legalHold ? ` (legal hold ${need.legalHold})` : ''),
                    );
            }
        }
        expect([...missing]).toEqual([]);
    });
});
