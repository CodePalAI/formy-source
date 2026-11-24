import { ConsoleAlerts } from './alerts.js';
import { SystemClock, UuidV7Ids } from './ids.js';
import { EmfMetrics } from './metrics.js';
import type { PlanePorts } from './ports.js';
import { EvidencePlaneService, type PlaneConfig, type PlaneEnvironment } from './service.js';
import { FileArchive, FileKeys, FileStore } from '../adapters/local/file.js';
import { MemoryArchive, MemoryKeys, MemoryStore } from '../adapters/local/memory.js';
import { DynamoStore } from '../adapters/aws/dynamodb.js';
import { KmsKeys } from '../adapters/aws/kms.js';
import { S3Archive } from '../adapters/aws/s3.js';
import { SnsAlerts } from '../adapters/aws/sns.js';

const env = (name: string, fallback?: string): string => {
    const value = process.env[name] ?? fallback;
    if (value === undefined) throw new Error(`${name} is required`);
    return value;
};

const numberEnv = (name: string, fallback: number): number => Number(process.env[name] ?? fallback);

export async function createServiceFromEnv(): Promise<EvidencePlaneService> {
    const environment = env('PLANE_ENVIRONMENT', 'test') as PlaneEnvironment;
    const keyAdapter = env('PLANE_KEY_ADAPTER', 'local');
    const storeAdapter = env('PLANE_STORE_ADAPTER', 'memory');
    const archiveAdapter = env('PLANE_ARCHIVE_ADAPTER', 'memory');
    if (
        environment === 'production' &&
        [keyAdapter, storeAdapter, archiveAdapter].some(
            (v) => v === 'local' || v === 'memory' || v === 'file',
        )
    ) {
        throw new Error('production refuses local evidence-plane adapters');
    }
    const config: PlaneConfig = {
        environment,
        lockDays: numberEnv('PLANE_LOCK_DAYS', 30),
        leaseSeconds: numberEnv('PLANE_LEASE_SECONDS', 60),
        intakeUrlSeconds: numberEnv('PLANE_INTAKE_URL_SECONDS', 300),
        selfPauseThreshold: numberEnv('PLANE_SELF_PAUSE_THRESHOLD', 5),
        selfPauseWindowSeconds: numberEnv('PLANE_SELF_PAUSE_WINDOW_SECONDS', 300),
    };
    const ports: PlanePorts = {
        store:
            storeAdapter === 'dynamodb' ? new DynamoStore(env('PLANE_TABLE')) : new MemoryStore(),
        archive:
            archiveAdapter === 's3'
                ? new S3Archive(
                      env('PLANE_INTAKE_BUCKET'),
                      env('PLANE_ARCHIVE_BUCKET'),
                      config.lockDays,
                      env('PLANE_ARCHIVE_KMS_KEY_ARN'),
                  )
                : new MemoryArchive(),
        keys:
            keyAdapter === 'kms' ? await KmsKeys.fromEnv(environment) : new MemoryKeys(environment),
        alerts: process.env.PLANE_ALERT_TOPIC_ARN
            ? new SnsAlerts(process.env.PLANE_ALERT_TOPIC_ARN)
            : new ConsoleAlerts(),
        clock: new SystemClock(),
        ids: new UuidV7Ids(),
        metrics: new EmfMetrics(),
    };
    return new EvidencePlaneService(ports, config);
}
