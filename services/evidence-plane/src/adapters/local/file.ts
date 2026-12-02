import { createHash, generateKeyPairSync, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { b64Encode } from '../../core/encoding.js';
import {
    computeKid,
    spkiToJwk,
    type Environment,
    type KeyPurpose,
    type TrustBundle,
} from '../../core/trust.js';
import { createSoftwareSigner, type JwsSigner } from '../../core/jws.js';
import type {
    Archive,
    ArchiveCopyResult,
    ArchiveHead,
    Store,
    StoreCondition,
    StoreItem,
    StoreKey,
    StoreQueryOptions,
    StoreTransactWrite,
} from '../../plane/ports.js';
import { ArchivePreconditionFailed, StoreConditionFailed } from '../../plane/ports.js';

const keyOf = (key: StoreKey): string => `${key.pk}\u0000${key.sk}`;
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

function match(item: StoreItem | undefined, condition?: StoreCondition): boolean {
    if (!condition) return true;
    if (condition.kind === 'exists') return item !== undefined;
    if (condition.kind === 'notExists') return item === undefined;
    if (condition.kind === 'equals')
        return item !== undefined && item[condition.field] === condition.value;
    if (condition.kind === 'notEquals')
        return item === undefined || item[condition.field] !== condition.value;
    if (condition.kind === 'and') return condition.conditions.every((c) => match(item, c));
    return condition.conditions.some((c) => match(item, c));
}

export class FileStore implements Store {
    private items = new Map<string, StoreItem>();
    private queue = Promise.resolve();

    private constructor(private readonly file: string) {}

    static async open(
        dataDir = process.env.PLANE_LOCAL_DATA_DIR ?? '.evidence-plane',
    ): Promise<FileStore> {
        await mkdir(dataDir, { recursive: true });
        const store = new FileStore(join(dataDir, 'store.json'));
        await store.load();
        return store;
    }

    private async load(): Promise<void> {
        try {
            const raw = JSON.parse(await readFile(this.file, 'utf8')) as StoreItem[];
            this.items = new Map(raw.map((item) => [keyOf(item), item]));
        } catch {
            this.items = new Map();
        }
    }

    private async persist(): Promise<void> {
        await mkdir(dirname(this.file), { recursive: true });
        const tmp = `${this.file}.writing`;
        await writeFile(tmp, JSON.stringify(Array.from(this.items.values())));
        await rename(tmp, this.file);
    }

    private async mutate<T>(fn: () => T | Promise<T>): Promise<T> {
        const run = this.queue.then(async () => {
            const out = await fn();
            await this.persist();
            return out;
        });
        this.queue = run.then(
            () => undefined,
            () => undefined,
        );
        return run;
    }

    async get(key: StoreKey): Promise<StoreItem | undefined> {
        return clone(this.items.get(keyOf(key)));
    }
    async put(item: StoreItem, condition?: StoreCondition): Promise<void> {
        await this.mutate(() => {
            const k = keyOf(item);
            if (!match(this.items.get(k), condition))
                throw new StoreConditionFailed('condition failed', 0);
            this.items.set(k, clone(item));
        });
    }
    async update(
        key: StoreKey,
        patch: Partial<StoreItem>,
        condition?: StoreCondition,
    ): Promise<StoreItem> {
        return this.mutate(() => {
            const k = keyOf(key);
            const existing = this.items.get(k);
            if (!match(existing, condition)) throw new StoreConditionFailed('condition failed', 0);
            const next = { ...(existing ?? key), ...patch, pk: key.pk, sk: key.sk } as StoreItem;
            this.items.set(k, clone(next));
            return clone(next);
        });
    }
    async delete(key: StoreKey, condition?: StoreCondition): Promise<void> {
        await this.mutate(() => {
            const k = keyOf(key);
            if (!match(this.items.get(k), condition))
                throw new StoreConditionFailed('condition failed', 0);
            this.items.delete(k);
        });
    }
    async transactWrite(ops: StoreTransactWrite[]): Promise<void> {
        await this.mutate(() => {
            const snap = new Map(this.items);
            const read = (key: StoreKey) => snap.get(keyOf(key));
            for (let index = 0; index < ops.length; index++) {
                const op = ops[index]!;
                const item = op.kind === 'put' ? read(op.item) : read(op.key);
                if (op.kind === 'check' && !match(item, op.condition))
                    throw new StoreConditionFailed('condition failed', index);
                if (op.kind !== 'check' && op.condition && !match(item, op.condition))
                    throw new StoreConditionFailed('condition failed', index);
            }
            for (const op of ops) {
                if (op.kind === 'check') continue;
                if (op.kind === 'put') snap.set(keyOf(op.item), clone(op.item));
                else if (op.kind === 'update')
                    snap.set(keyOf(op.key), {
                        ...(snap.get(keyOf(op.key)) ?? op.key),
                        ...op.patch,
                        pk: op.key.pk,
                        sk: op.key.sk,
                    } as StoreItem);
                else snap.delete(keyOf(op.key));
            }
            this.items = snap;
        });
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
            .sort((a, b) => cmp(a.sk, b.sk))
            .slice(0, opts.limit)
            .map(clone);
    }
}

interface Meta {
    key: string;
    versionId: string;
    retainUntil?: string;
    legalHold: boolean;
    contentType: string;
    bucket: 'intake' | 'archive';
}

export class FileArchive implements Archive {
    private meta = new Map<string, Meta>();
    private constructor(
        private readonly dataDir: string,
        private readonly baseUrl: string,
    ) {}
    static async open(
        dataDir = process.env.PLANE_LOCAL_DATA_DIR ?? '.evidence-plane',
    ): Promise<FileArchive> {
        await mkdir(join(dataDir, 'objects'), { recursive: true });
        const a = new FileArchive(
            dataDir,
            process.env.PLANE_LOCAL_BASE_URL ?? 'http://127.0.0.1:8787',
        );
        await a.load();
        return a;
    }
    private metaFile() {
        return join(this.dataDir, 'archive.json');
    }
    private path(bucket: 'intake' | 'archive', key: string) {
        return join(this.dataDir, 'objects', bucket, encodeURIComponent(key));
    }
    private async load() {
        try {
            const arr = JSON.parse(await readFile(this.metaFile(), 'utf8')) as Meta[];
            this.meta = new Map(arr.map((m) => [`${m.bucket}:${m.key}`, m]));
        } catch {
            this.meta = new Map();
        }
    }
    private async persist() {
        await mkdir(this.dataDir, { recursive: true });
        const tmp = `${this.metaFile()}.writing`;
        await writeFile(tmp, JSON.stringify(Array.from(this.meta.values())));
        await rename(tmp, this.metaFile());
    }
    async putIntake(
        key: string,
        body: Uint8Array,
        contentType: string,
        checksumSha256?: string,
    ): Promise<void> {
        if (
            checksumSha256 &&
            b64Encode(createHash('sha256').update(body).digest()) !== checksumSha256
        )
            throw new Error('checksum mismatch');
        await mkdir(dirname(this.path('intake', key)), { recursive: true });
        await writeFile(this.path('intake', key), body);
        this.meta.set(`intake:${key}`, {
            key,
            versionId: randomUUID(),
            legalHold: false,
            contentType,
            bucket: 'intake',
        });
        await this.persist();
    }
    async presignPut(args: {
        key: string;
        checksumSha256: string;
        contentType: string;
    }): Promise<{ url: string; headers: Record<string, string> }> {
        return {
            url: `${this.baseUrl}/_local/intake/${encodeURIComponent(args.key)}`,
            headers: {
                'x-amz-checksum-sha256': args.checksumSha256,
                'content-type': args.contentType,
            },
        };
    }
    async presignGet(args: { key: string }): Promise<{ url: string }> {
        return { url: `${this.baseUrl}/_local/archive/${encodeURIComponent(args.key)}` };
    }
    async head(key: string): Promise<ArchiveHead> {
        const bucket = key.startsWith('intake/') ? 'intake' : 'archive';
        const meta = this.meta.get(`${bucket}:${key}`);
        if (!meta) throw new Error('not found');
        const body = await readFile(this.path(bucket, key));
        const head: ArchiveHead = {
            bytes: body.byteLength,
            checksumSha256: b64Encode(createHash('sha256').update(body).digest()),
            versionId: meta.versionId,
            legalHold: meta.legalHold,
        };
        if (meta.retainUntil) head.retainUntil = meta.retainUntil;
        return head;
    }
    async copyToArchive(args: {
        sourceKey: string;
        archiveKey: string;
        retainUntil: string;
    }): Promise<ArchiveCopyResult> {
        const body = await readFile(this.path('intake', args.sourceKey));
        await mkdir(dirname(this.path('archive', args.archiveKey)), { recursive: true });
        await writeFile(this.path('archive', args.archiveKey), body);
        const meta: Meta = {
            key: args.archiveKey,
            versionId: randomUUID(),
            retainUntil: args.retainUntil,
            legalHold: false,
            contentType: 'application/octet-stream',
            bucket: 'archive',
        };
        this.meta.set(`archive:${args.archiveKey}`, meta);
        await this.persist();
        return { key: args.archiveKey, versionId: meta.versionId, retainUntil: args.retainUntil };
    }
    async putIfAbsent(args: {
        key: string;
        body: Uint8Array;
        contentType: string;
        retainUntil?: string;
    }): Promise<ArchiveCopyResult> {
        if (this.meta.has(`archive:${args.key}`)) throw new ArchivePreconditionFailed();
        await mkdir(dirname(this.path('archive', args.key)), { recursive: true });
        await writeFile(this.path('archive', args.key), args.body);
        const meta: Meta = {
            key: args.key,
            versionId: randomUUID(),
            legalHold: false,
            contentType: args.contentType,
            bucket: 'archive',
        };
        if (args.retainUntil) meta.retainUntil = args.retainUntil;
        this.meta.set(`archive:${args.key}`, meta);
        await this.persist();
        return { key: args.key, versionId: meta.versionId, retainUntil: args.retainUntil ?? '' };
    }
    async get(key: string): Promise<Uint8Array> {
        return new Uint8Array(
            await readFile(this.path(key.startsWith('intake/') ? 'intake' : 'archive', key)),
        );
    }
    async putLegalHold(key: string, versionId: string, on: boolean): Promise<void> {
        const meta = this.meta.get(`archive:${key}`);
        if (!meta || meta.versionId !== versionId) throw new Error('not found');
        meta.legalHold = on;
        await this.persist();
    }
    async listVersions(key: string): Promise<{ key: string; versionId?: string }[]> {
        const meta = this.meta.get(`archive:${key}`);
        return meta ? [{ key, versionId: meta.versionId }] : [];
    }
    async deleteVersion(key: string, versionId: string): Promise<void> {
        const meta = this.meta.get(`archive:${key}`);
        if (!meta || meta.versionId !== versionId) return;
        if (meta.legalHold) return;
        if (meta.retainUntil && Date.parse(meta.retainUntil) > Date.now()) return;
        await rm(this.path('archive', key), { force: true });
        this.meta.delete(`archive:${key}`);
        await this.persist();
    }
    async probe(): Promise<boolean> {
        return true;
    }
}

interface KeyFile {
    purpose: KeyPurpose;
    kid: string;
    pem: string;
    spki: number[];
    created: string;
}
export class FileKeys {
    private constructor(
        private readonly environment: Environment,
        private readonly file: string,
        private readonly keys: KeyFile[],
    ) {}
    static async open(
        environment: Environment,
        purposes: KeyPurpose[] = ['manifest', 'completion', 'inventory'],
        dataDir = process.env.PLANE_LOCAL_DATA_DIR ?? '.evidence-plane',
    ): Promise<FileKeys> {
        await mkdir(dataDir, { recursive: true });
        const file = join(dataDir, 'keys.json');
        try {
            return new FileKeys(
                environment,
                file,
                JSON.parse(await readFile(file, 'utf8')) as KeyFile[],
            );
        } catch {
            const keys = purposes.map((purpose) => {
                const pair = generateKeyPairSync('ec', {
                    namedCurve: 'secp384r1',
                    publicKeyEncoding: { type: 'spki', format: 'der' },
                    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
                });
                return {
                    purpose,
                    kid: '',
                    pem: pair.privateKey,
                    spki: Array.from(new Uint8Array(pair.publicKey)),
                    created: '2026-09',
                };
            });
            const fk = new FileKeys(environment, file, keys);
            await fk.persist();
            return fk;
        }
    }
    private async persist() {
        await writeFile(this.file, JSON.stringify(this.keys));
    }
    private async entry(purpose: KeyPurpose) {
        const entry = this.keys.find((k) => k.purpose === purpose);
        if (!entry) throw new Error(`no key for ${purpose}`);
        if (!entry.kid) {
            entry.kid = await computeKid(
                this.environment,
                purpose,
                entry.created,
                new Uint8Array(entry.spki),
            );
            await this.persist();
        }
        return entry;
    }
    async signerFor(purpose: KeyPurpose): Promise<JwsSigner> {
        const e = await this.entry(purpose);
        return createSoftwareSigner(e.kid, e.pem);
    }
    async publicBundle(): Promise<TrustBundle> {
        const issued_at =
            this.keys
                .map((k) => `${k.created}-01T00:00:00.000Z`)
                .sort()
                .at(-1) ?? '1970-01-01T00:00:00.000Z';
        return {
            type: 'formy.evidence.trust-bundle/v1',
            environment: this.environment,
            issued_at,
            keys: await Promise.all(
                this.keys.map(async (k) => ({
                    kid: (await this.entry(k.purpose)).kid,
                    purposes: [k.purpose],
                    jwk: spkiToJwk(new Uint8Array(k.spki)),
                    not_before: `${k.created}-01T00:00:00.000Z`,
                    retired_at: null,
                    revoked_at: null,
                })),
            ),
        };
    }
    async healthy(): Promise<boolean> {
        return true;
    }
}
