import type { JsonValue, JwsSigner } from '../core/index.js';
import type { KeyPurpose, TrustBundle } from '../core/trust.js';

export type PlaneRole = 'capture' | 'control' | 'operator' | 'system';
export type PlaneState = 'running' | 'paused';
export type StoreValue = JsonValue | undefined;
export type StoreItem = Record<string, StoreValue> & { pk: string; sk: string };
export type StoreKey = { pk: string; sk: string };

export type StoreCondition =
    | { kind: 'exists' }
    | { kind: 'notExists' }
    | { kind: 'equals'; field: string; value: StoreValue }
    | { kind: 'notEquals'; field: string; value: StoreValue }
    | { kind: 'and'; conditions: StoreCondition[] }
    | { kind: 'or'; conditions: StoreCondition[] };

export type StoreTransactWrite =
    | { kind: 'check'; key: StoreKey; condition: StoreCondition }
    | { kind: 'put'; item: StoreItem; condition?: StoreCondition }
    | { kind: 'update'; key: StoreKey; patch: Partial<StoreItem>; condition?: StoreCondition }
    | { kind: 'delete'; key: StoreKey; condition?: StoreCondition };

export class StoreConditionFailed extends Error {
    readonly index?: number;
    readonly reasons?: string[];
    constructor(message = 'condition failed', index?: number, reasons?: string[]) {
        super(message);
        this.name = 'StoreConditionFailed';
        if (index !== undefined) this.index = index;
        if (reasons) this.reasons = reasons;
    }
}

export class StoreTransactionConflict extends Error {
    readonly reasons?: string[];
    constructor(message = 'transaction conflict', reasons?: string[]) {
        super(message);
        this.name = 'StoreTransactionConflict';
        if (reasons) this.reasons = reasons;
    }
}

export interface StoreQueryOptions {
    prefix?: string;
    skLte?: string;
    skGte?: string;
    limit?: number;
}

export interface Store {
    get(key: StoreKey): Promise<StoreItem | undefined>;
    put(item: StoreItem, condition?: StoreCondition): Promise<void>;
    update(
        key: StoreKey,
        patch: Partial<StoreItem>,
        condition?: StoreCondition,
    ): Promise<StoreItem>;
    delete(key: StoreKey, condition?: StoreCondition): Promise<void>;
    transactWrite(ops: StoreTransactWrite[]): Promise<void>;
    query(pk: string, options?: string | StoreQueryOptions): Promise<StoreItem[]>;
}

export interface ArchiveHead {
    bytes: number;
    checksumSha256: string;
    versionId?: string;
    retainUntil?: string;
    legalHold?: boolean;
}

export interface ArchiveCopyResult {
    key: string;
    versionId: string;
    retainUntil: string;
}

export class ArchivePreconditionFailed extends Error {
    constructor(message = 'archive precondition failed') {
        super(message);
        this.name = 'ArchivePreconditionFailed';
    }
}

export class ArchiveObjectMismatch extends Error {
    constructor(message = 'archive object mismatch') {
        super(message);
        this.name = 'ArchiveObjectMismatch';
    }
}

export interface ArchiveVersion {
    key: string;
    versionId?: string;
    isDeleteMarker?: boolean;
}

export interface Archive {
    presignPut(args: {
        key: string;
        checksumSha256: string;
        contentType: string;
        expiresAt: string;
    }): Promise<{ url: string; headers: Record<string, string> }>;
    presignGet(args: { key: string; expiresAt: string }): Promise<{ url: string }>;
    head(key: string): Promise<ArchiveHead>;
    copyToArchive(args: {
        sourceKey: string;
        archiveKey: string;
        retainUntil: string;
        checksumSha256?: string;
    }): Promise<ArchiveCopyResult>;
    putIfAbsent(args: {
        key: string;
        body: Uint8Array;
        contentType: string;
        retainUntil?: string;
    }): Promise<ArchiveCopyResult>;
    get(key: string): Promise<Uint8Array>;
    putLegalHold(key: string, versionId: string, on: boolean): Promise<void>;
    listVersions(key: string): Promise<ArchiveVersion[]>;
    deleteVersion(key: string, versionId: string): Promise<void>;
    probe(): Promise<boolean>;
    deleteIntake?(key: string): Promise<void>;
}

export interface Keys {
    signerFor(purpose: KeyPurpose): Promise<JwsSigner>;
    publicBundle(): Promise<TrustBundle>;
    healthy(): Promise<boolean>;
}

export interface Alerts {
    publish(subject: string, message: JsonValue): Promise<void>;
}

export interface Clock {
    now(): Date;
}

export interface Ids {
    uuidv7(): string;
    nonceHex(bytes?: number): string;
}

export interface Metrics {
    count(name: PlaneMetricName, value?: number): void;
    gauge(name: PlaneMetricName, value: number): void;
    flush(): void;
}

export type PlaneMetricName =
    | 'Admissions'
    | 'Decisions'
    | 'Conflicts'
    | 'StaleEpochs'
    | 'Pauses'
    | 'KmsSignFailures'
    | 'ArchiveErrors'
    | 'RootPublished'
    | 'PlaneStatePaused'
    | 'AlertFailures'
    | 'SweepFailures'
    | 'DeletionRequests';

export interface PlanePorts {
    store: Store;
    archive: Archive;
    keys: Keys;
    alerts: Alerts;
    clock: Clock;
    ids: Ids;
    metrics: Metrics;
}
