import {
    CopyObjectCommand,
    DeleteObjectCommand,
    GetObjectCommand,
    HeadObjectCommand,
    ListObjectVersionsCommand,
    PutObjectCommand,
    PutObjectLegalHoldCommand,
    S3Client,
} from '@aws-sdk/client-s3';
import { createHash } from 'node:crypto';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { Archive, ArchiveCopyResult, ArchiveHead } from '../../plane/ports.js';
import { ArchiveObjectMismatch, ArchivePreconditionFailed } from '../../plane/ports.js';

async function bytesFromBody(body: unknown): Promise<Uint8Array> {
    if (!body) throw new Error('empty S3 body');
    if (
        typeof (body as { transformToByteArray?: () => Promise<Uint8Array> })
            .transformToByteArray === 'function'
    )
        return (body as { transformToByteArray: () => Promise<Uint8Array> }).transformToByteArray();
    if (body instanceof Uint8Array) return body;
    throw new Error('unsupported S3 body');
}

export class S3Archive implements Archive {
    constructor(
        private readonly intakeBucket: string,
        private readonly archiveBucket: string,
        private readonly lockDays: number,
        private readonly archiveKmsKeyArn: string,
        private readonly client = new S3Client({ requestChecksumCalculation: 'WHEN_REQUIRED' }),
    ) {}

    async presignPut(args: {
        key: string;
        checksumSha256: string;
        contentType: string;
        expiresAt: string;
    }): Promise<{ url: string; headers: Record<string, string> }> {
        const command = new PutObjectCommand({
            Bucket: this.intakeBucket,
            Key: args.key,
            ChecksumSHA256: args.checksumSha256,
            ContentType: args.contentType,
        });
        return {
            url: await getSignedUrl(this.client, command, {
                expiresIn: Math.max(
                    1,
                    Math.floor((Date.parse(args.expiresAt) - Date.now()) / 1000),
                ),
                unhoistableHeaders: new Set(['x-amz-checksum-sha256']),
                signableHeaders: new Set(['x-amz-checksum-sha256', 'content-type']),
            }),
            headers: {
                'x-amz-checksum-sha256': args.checksumSha256,
                'content-type': args.contentType,
            },
        };
    }

    async presignGet(args: { key: string; expiresAt: string }): Promise<{ url: string }> {
        return {
            url: await getSignedUrl(
                this.client,
                new GetObjectCommand({ Bucket: this.archiveBucket, Key: args.key }),
                {
                    expiresIn: Math.max(
                        1,
                        Math.floor((Date.parse(args.expiresAt) - Date.now()) / 1000),
                    ),
                },
            ),
        };
    }

    async head(key: string): Promise<ArchiveHead> {
        const bucket = key.startsWith('intake/') ? this.intakeBucket : this.archiveBucket;
        const out = await this.client.send(
            new HeadObjectCommand({ Bucket: bucket, Key: key, ChecksumMode: 'ENABLED' }),
        );
        const head: ArchiveHead = {
            bytes: out.ContentLength ?? 0,
            checksumSha256: out.ChecksumSHA256 ?? '',
        };
        if (out.VersionId) head.versionId = out.VersionId;
        if (out.ObjectLockRetainUntilDate)
            head.retainUntil = out.ObjectLockRetainUntilDate.toISOString();
        return head;
    }

    async copyToArchive(args: {
        sourceKey: string;
        archiveKey: string;
        retainUntil: string;
        checksumSha256?: string;
    }): Promise<ArchiveCopyResult> {
        const existing = await this.client
            .send(
                new HeadObjectCommand({
                    Bucket: this.archiveBucket,
                    Key: args.archiveKey,
                    ChecksumMode: 'ENABLED',
                }),
            )
            .catch(() => undefined);
        if (existing?.VersionId) {
            if (args.checksumSha256 && existing.ChecksumSHA256 !== args.checksumSha256)
                throw new ArchiveObjectMismatch('archive object checksum mismatch');
            return {
                key: args.archiveKey,
                versionId: existing.VersionId,
                retainUntil: existing.ObjectLockRetainUntilDate?.toISOString() ?? args.retainUntil,
            };
        }
        const out = await this.client.send(
            new CopyObjectCommand({
                Bucket: this.archiveBucket,
                Key: args.archiveKey,
                CopySource: encodeURI(`${this.intakeBucket}/${args.sourceKey}`),
                ChecksumAlgorithm: 'SHA256',
                ServerSideEncryption: 'aws:kms',
                SSEKMSKeyId: this.archiveKmsKeyArn,
                BucketKeyEnabled: true,
                ObjectLockMode: 'COMPLIANCE',
                ObjectLockRetainUntilDate: new Date(args.retainUntil),
            }),
        );
        const copiedChecksum = out.CopyObjectResult?.ChecksumSHA256;
        if (args.checksumSha256 && copiedChecksum !== args.checksumSha256)
            throw new Error('archive checksum mismatch');
        return {
            key: args.archiveKey,
            versionId: out.VersionId ?? '',
            retainUntil: args.retainUntil,
        };
    }

    async putIfAbsent(args: {
        key: string;
        body: Uint8Array;
        contentType: string;
        retainUntil?: string;
    }): Promise<ArchiveCopyResult> {
        const checksum = createHash('sha256').update(args.body).digest('base64');
        try {
            const out = await this.client.send(
                new PutObjectCommand({
                    Bucket: this.archiveBucket,
                    Key: args.key,
                    Body: args.body,
                    ContentType: args.contentType,
                    ChecksumSHA256: checksum,
                    IfNoneMatch: '*',
                    ServerSideEncryption: 'aws:kms',
                    SSEKMSKeyId: this.archiveKmsKeyArn,
                    BucketKeyEnabled: true,
                    ObjectLockMode: args.retainUntil ? 'COMPLIANCE' : undefined,
                    ObjectLockRetainUntilDate: args.retainUntil
                        ? new Date(args.retainUntil)
                        : undefined,
                }),
            );
            return {
                key: args.key,
                versionId: out.VersionId ?? '',
                retainUntil: args.retainUntil ?? '',
            };
        } catch (error) {
            if (
                typeof error === 'object' &&
                error &&
                '$metadata' in error &&
                (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode ===
                    412
            )
                throw new ArchivePreconditionFailed();
            throw error;
        }
    }

    async get(key: string): Promise<Uint8Array> {
        const out = await this.client.send(
            new GetObjectCommand({ Bucket: this.archiveBucket, Key: key }),
        );
        return bytesFromBody(out.Body);
    }

    async putLegalHold(key: string, versionId: string, on: boolean): Promise<void> {
        await this.client.send(
            new PutObjectLegalHoldCommand({
                Bucket: this.archiveBucket,
                Key: key,
                VersionId: versionId,
                LegalHold: { Status: on ? 'ON' : 'OFF' },
            }),
        );
    }

    async listVersions(
        key: string,
    ): Promise<{ key: string; versionId?: string; isDeleteMarker?: boolean }[]> {
        const out: { key: string; versionId?: string; isDeleteMarker?: boolean }[] = [];
        let KeyMarker: string | undefined;
        let VersionIdMarker: string | undefined;
        do {
            const page = await this.client.send(
                new ListObjectVersionsCommand({
                    Bucket: this.archiveBucket,
                    Prefix: key,
                    KeyMarker,
                    VersionIdMarker,
                }),
            );
            for (const version of page.Versions ?? [])
                if (version.Key === key) {
                    const item: { key: string; versionId?: string } = { key };
                    if (version.VersionId) item.versionId = version.VersionId;
                    out.push(item);
                }
            for (const marker of page.DeleteMarkers ?? [])
                if (marker.Key === key) {
                    const item: { key: string; versionId?: string; isDeleteMarker?: boolean } = {
                        key,
                        isDeleteMarker: true,
                    };
                    if (marker.VersionId) item.versionId = marker.VersionId;
                    out.push(item);
                }
            KeyMarker = page.NextKeyMarker;
            VersionIdMarker = page.NextVersionIdMarker;
        } while (KeyMarker || VersionIdMarker);
        return out;
    }

    async deleteVersion(key: string, versionId: string): Promise<void> {
        await this.client.send(
            new DeleteObjectCommand({ Bucket: this.archiveBucket, Key: key, VersionId: versionId }),
        );
    }

    async probe(): Promise<boolean> {
        try {
            await this.client.send(
                new HeadObjectCommand({ Bucket: this.archiveBucket, Key: 'health/probe' }),
            );
            return true;
        } catch (error) {
            return false;
        }
    }

    async deleteIntake(key: string): Promise<void> {
        await this.client.send(new DeleteObjectCommand({ Bucket: this.intakeBucket, Key: key }));
    }
}
