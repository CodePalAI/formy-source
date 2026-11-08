import { createHash, generateKeyPairSync, randomUUID } from 'node:crypto';
import type { JsonValue } from '../../core/index.js';
import {
    computeKid,
    type Environment,
    type KeyPurpose,
    type TrustBundle,
    spkiToJwk,
} from '../../core/trust.js';
import { createSoftwareSigner, type JwsSigner } from '../../core/jws.js';
import { b64Encode, toHex } from '../../core/encoding.js';
import type {
    Archive,
    ArchiveCopyResult,
    ArchiveHead,
    Keys,
    Store,
    StoreCondition,
    StoreItem,
    StoreKey,
    StoreQueryOptions,
    StoreTransactWrite,
} from '../../plane/ports.js';
import { ArchivePreconditionFailed, StoreConditionFailed } from '../../plane/ports.js';

const keyOf = (key: StoreKey): string => `${key.pk}\u0000${key.sk}`;

function cloneItem<T extends StoreItem | undefined>(item: T): T {
    return (item === undefined ? undefined : JSON.parse(JSON.stringify(item))) as T;
}

function matchCondition(item: StoreItem | undefined, condition?: StoreCondition): boolean {
    if (!condition) return true;
    switch (condition.kind) {
        case 'exists':
            return item !== undefined;
        case 'notExists':
            return item === undefined;
        case 'equals':
            return item !== undefined && item[condition.field] === condition.value;
        case 'notEquals':
            return item === undefined || item[condition.field] !== condition.value;
        case 'and':
            return condition.conditions.every((c) => matchCondition(item, c));
        case 'or':
            return condition.conditions.some((c) => matchCondition(item, c));
    }
}

export class MemoryStore implements Store {
    private items = new Map<string, StoreItem>();

    async get(key: StoreKey): Promise<StoreItem | undefined> {
        return cloneItem(this.items.get(keyOf(key)));
    }

    async put(item: StoreItem, condition?: StoreCondition): Promise<void> {
        const k = keyOf(item);
        if (!matchCondition(this.items.get(k), condition))
            throw new StoreConditionFailed('condition failed', 0);
        this.items.set(k, cloneItem(item));
    }

    async update(
        key: StoreKey,
        patch: Partial<StoreItem>,
        condition?: StoreCondition,
    ): Promise<StoreItem> {
        const k = keyOf(key);
        const existing = this.items.get(k);
        if (!matchCondition(existing, condition))
            throw new StoreConditionFailed('condition failed', 0);
        const next = { ...(existing ?? key), ...patch, pk: key.pk, sk: key.sk } as StoreItem;
        this.items.set(k, cloneItem(next));
        return cloneItem(next);
    }

    async delete(key: StoreKey, condition?: StoreCondition): Promise<void> {
        const k = keyOf(key);
        if (!matchCondition(this.items.get(k), condition))
            throw new StoreConditionFailed('condition failed', 0);
        this.items.delete(k);
    }

    async transactWrite(ops: StoreTransactWrite[]): Promise<void> {
        const snapshot = new Map(this.items);
        const read = (key: StoreKey): StoreItem | undefined => snapshot.get(keyOf(key));
        for (let index = 0; index < ops.length; index++) {
            const op = ops[index]!;
            const item = op.kind === 'put' ? read(op.item) : read(op.key);
            if (op.kind === 'check') {
                if (!matchCondition(item, op.condition))
                    throw new StoreConditionFailed('condition failed', index);
            } else if ('condition' in op && op.condition && !matchCondition(item, op.condition)) {
                throw new StoreConditionFailed('condition failed', index);
            }
        }
        for (const op of ops) {
            if (op.kind === 'check') continue;
            if (op.kind === 'put') snapshot.set(keyOf(op.item), cloneItem(op.item));
            else if (op.kind === 'update') {
                const existing = snapshot.get(keyOf(op.key));
                snapshot.set(keyOf(op.key), {
                    ...(existing ?? op.key),
                    ...op.patch,
                    pk: op.key.pk,
                    sk: op.key.sk,
                });
            } else snapshot.delete(keyOf(op.key));
        }
        this.items = snapshot;
    }

    async query(pk: string, options: string | StoreQueryOptions = ''): Promise<StoreItem[]> {
        const opts = typeof options === 'string' ? { prefix: options } : options;
        return Array.from(this.items.values())
            .filter(
                (item) =>
                    item.pk === pk &&
                    (!opts.prefix || item.sk.startsWith(opts.prefix)) &&
                    (!opts.skGte || item.sk >= opts.skGte) &&
                    (!opts.skLte || item.sk <= opts.skLte),
            )
            .sort((a, b) => (a.sk < b.sk ? -1 : a.sk > b.sk ? 1 : 0))
            .slice(0, opts.limit)
            .map((item) => cloneItem(item)!);
    }
}

interface ObjectRecord {
    body: Uint8Array;
    contentType: string;
    versionId: string;
    retainUntil?: string;
    legalHold: boolean;
}

export class MemoryArchive implements Archive {
    private intake = new Map<string, ObjectRecord>();
    private archive = new Map<string, ObjectRecord>();

    constructor(private readonly baseUrl = process.env.PLANE_LOCAL_BASE_URL ?? 'memory://plane') {}

    async putIntake(
        key: string,
        body: Uint8Array,
        contentType = 'application/octet-stream',
    ): Promise<void> {
        this.intake.set(key, {
            body: new Uint8Array(body),
            contentType,
            versionId: randomUUID(),
            legalHold: false,
        });
    }

    async presignPut(args: {
        key: string;
        checksumSha256: string;
        contentType: string;
        expiresAt: string;
    }): Promise<{ url: string; headers: Record<string, string> }> {
        return {
            url: `${this.baseUrl}/_intake/${encodeURIComponent(args.key)}`,
            headers: {
                'x-amz-checksum-sha256': args.checksumSha256,
                'content-type': args.contentType,
            },
        };
    }

    async presignGet(args: { key: string }): Promise<{ url: string }> {
        return { url: `${this.baseUrl}/_archive/${encodeURIComponent(args.key)}` };
    }

    async head(key: string): Promise<ArchiveHead> {
        const item = this.intake.get(key) ?? this.archive.get(key);
        if (!item) throw new Error('object not found');
        const head: ArchiveHead = {
            bytes: item.body.byteLength,
            checksumSha256: b64Encode(createHash('sha256').update(item.body).digest()),
            versionId: item.versionId,
            legalHold: item.legalHold,
        };
        if (item.retainUntil) head.retainUntil = item.retainUntil;
        return head;
    }

    async copyToArchive(args: {
        sourceKey: string;
        archiveKey: string;
        retainUntil: string;
        checksumSha256?: string;
    }): Promise<ArchiveCopyResult> {
        const src = this.intake.get(args.sourceKey);
        if (!src) throw new Error('intake object not found');
        const rec: ObjectRecord = {
            body: new Uint8Array(src.body),
            contentType: src.contentType,
            versionId: randomUUID(),
            retainUntil: args.retainUntil,
            legalHold: false,
        };
        this.archive.set(args.archiveKey, rec);
        return { key: args.archiveKey, versionId: rec.versionId, retainUntil: args.retainUntil };
    }

    async putIfAbsent(args: {
        key: string;
        body: Uint8Array;
        contentType: string;
        retainUntil?: string;
    }): Promise<ArchiveCopyResult> {
        if (this.archive.has(args.key)) throw new ArchivePreconditionFailed();
        const rec: ObjectRecord = {
            body: new Uint8Array(args.body),
            contentType: args.contentType,
            versionId: randomUUID(),
            legalHold: false,
        };
        if (args.retainUntil) rec.retainUntil = args.retainUntil;
        this.archive.set(args.key, rec);
        return { key: args.key, versionId: rec.versionId, retainUntil: args.retainUntil ?? '' };
    }

    async get(key: string): Promise<Uint8Array> {
        const item = this.intake.get(key) ?? this.archive.get(key);
        if (!item) throw new Error('object not found');
        return new Uint8Array(item.body);
    }

    async putLegalHold(key: string, versionId: string, on: boolean): Promise<void> {
        const item = this.archive.get(key);
        if (!item || item.versionId !== versionId) throw new Error('object version not found');
        item.legalHold = on;
    }

    async listVersions(key: string): Promise<{ key: string; versionId?: string }[]> {
        const item = this.archive.get(key);
        return item ? [{ key, versionId: item.versionId }] : [];
    }

    async deleteVersion(key: string, versionId: string): Promise<void> {
        const item = this.archive.get(key);
        if (item && item.versionId === versionId && !item.legalHold) this.archive.delete(key);
    }

    async probe(): Promise<boolean> {
        return true;
    }

    async deleteIntake(key: string): Promise<void> {
        this.intake.delete(key);
    }
}

export class MemoryKeys implements Keys {
    private readonly keys = new Map<
        KeyPurpose,
        { kid: string; pem: string; spki: Uint8Array; created: string }
    >();

    constructor(
        private readonly environment: Environment = 'test',
        purposes: KeyPurpose[] = ['manifest', 'completion', 'inventory'],
        createdMonth = '2026-09',
    ) {
        for (const purpose of purposes) {
            const pair = generateKeyPairSync('ec', {
                namedCurve: 'secp384r1',
                publicKeyEncoding: { type: 'spki', format: 'der' },
                privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
            });
            this.keys.set(purpose, {
                kid: '',
                pem: pair.privateKey,
                spki: new Uint8Array(pair.publicKey),
                created: createdMonth,
            });
        }
    }

    private async entry(
        purpose: KeyPurpose,
    ): Promise<{ kid: string; pem: string; spki: Uint8Array; created: string }> {
        const entry = this.keys.get(purpose);
        if (!entry) throw new Error(`no key for ${purpose}`);
        if (!entry.kid)
            entry.kid = await computeKid(this.environment, purpose, entry.created, entry.spki);
        return entry;
    }

    async signerFor(purpose: KeyPurpose): Promise<JwsSigner> {
        const entry = await this.entry(purpose);
        return createSoftwareSigner(entry.kid, entry.pem);
    }

    async healthy(): Promise<boolean> {
        return true;
    }

    async publicBundle(): Promise<TrustBundle> {
        const issuedAt =
            Array.from(this.keys.values())
                .map((key) => `${key.created}-01T00:00:00.000Z`)
                .sort()
                .at(-1) ?? '1970-01-01T00:00:00.000Z';
        const keys = await Promise.all(
            Array.from(this.keys.entries()).map(async ([purpose]) => {
                const entry = await this.entry(purpose);
                return {
                    kid: entry.kid,
                    purposes: [purpose],
                    jwk: spkiToJwk(entry.spki),
                    not_before: `${entry.created}-01T00:00:00.000Z`,
                    retired_at: null,
                    revoked_at: null,
                };
            }),
        );
        return {
            type: 'formy.evidence.trust-bundle/v1',
            environment: this.environment,
            issued_at: issuedAt,
            keys,
        };
    }
}

export function jsonClone<T extends JsonValue>(value: T): T {
    return JSON.parse(JSON.stringify(value)) as T;
}
