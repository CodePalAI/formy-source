import {
    CopyObjectCommand,
    HeadObjectCommand,
    ListObjectVersionsCommand,
    PutObjectCommand,
    S3Client,
} from '@aws-sdk/client-s3';
import { mockClient } from 'aws-sdk-client-mock';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { S3Archive } from '../../src/adapters/aws/s3.js';
import { ArchiveObjectMismatch } from '../../src/plane/ports.js';

describe('S3 archive adapter invariants', () => {
    it('puts object-lock objects with checksum and IfNoneMatch', async () => {
        const s3 = mockClient(S3Client);
        s3.on(PutObjectCommand).resolves({ VersionId: 'v1' });
        const archive = new S3Archive(
            'intake',
            'archive',
            30,
            'arn:aws:kms:il-central-1:123456789012:key/archive',
        );
        await archive.putIfAbsent({
            key: 'k',
            body: new TextEncoder().encode('body'),
            contentType: 'text/plain',
            retainUntil: '2026-10-23T00:00:00.000Z',
        });
        const input = s3.commandCalls(PutObjectCommand)[0]?.args[0].input;
        expect(input?.ChecksumSHA256).toBe(createHash('sha256').update('body').digest('base64'));
        expect(input?.IfNoneMatch).toBe('*');
        expect(input?.ObjectLockMode).toBe('COMPLIANCE');
        expect(input?.ServerSideEncryption).toBe('aws:kms');
        expect(input?.SSEKMSKeyId).toBe('arn:aws:kms:il-central-1:123456789012:key/archive');
        expect(input?.BucketKeyEnabled).toBe(true);
    });

    it('copy reads CopyObjectResult checksum and short-circuits matching existing versions', async () => {
        const s3 = mockClient(S3Client);
        const archive = new S3Archive(
            'intake',
            'archive',
            30,
            'arn:aws:kms:il-central-1:123456789012:key/archive',
        );
        s3.on(HeadObjectCommand).resolvesOnce({ VersionId: 'v-existing', ChecksumSHA256: 'good' });
        await expect(
            archive.copyToArchive({
                sourceKey: 'source',
                archiveKey: 'dest',
                retainUntil: '2026-10-23T00:00:00.000Z',
                checksumSha256: 'good',
            }),
        ).resolves.toMatchObject({ versionId: 'v-existing' });
        expect(s3.commandCalls(CopyObjectCommand)).toHaveLength(0);

        s3.resetHistory();
        s3.on(HeadObjectCommand).rejectsOnce(
            Object.assign(new Error('missing'), { $metadata: { httpStatusCode: 404 } }),
        );
        s3.on(CopyObjectCommand).resolvesOnce({
            VersionId: 'v2',
            CopyObjectResult: { ChecksumSHA256: 'good' },
        });
        await expect(
            archive.copyToArchive({
                sourceKey: 'source',
                archiveKey: 'dest',
                retainUntil: '2026-10-23T00:00:00.000Z',
                checksumSha256: 'good',
            }),
        ).resolves.toMatchObject({ versionId: 'v2' });
        const copyInput = s3.commandCalls(CopyObjectCommand)[0]?.args[0].input;
        expect(copyInput?.ServerSideEncryption).toBe('aws:kms');
        expect(copyInput?.SSEKMSKeyId).toBe('arn:aws:kms:il-central-1:123456789012:key/archive');
        expect(copyInput?.BucketKeyEnabled).toBe(true);

        s3.resetHistory();
        s3.on(HeadObjectCommand).resolvesOnce({ VersionId: 'v-bad', ChecksumSHA256: 'bad' });
        await expect(
            archive.copyToArchive({
                sourceKey: 'source',
                archiveKey: 'dest',
                retainUntil: '2026-10-23T00:00:00.000Z',
                checksumSha256: 'good',
            }),
        ).rejects.toBeInstanceOf(ArchiveObjectMismatch);
    });

    it('lists versions with pagination, exact-key filtering, and sentinel probe semantics', async () => {
        const s3 = mockClient(S3Client);
        const archive = new S3Archive(
            'intake',
            'archive',
            30,
            'arn:aws:kms:il-central-1:123456789012:key/archive',
        );
        s3.on(ListObjectVersionsCommand)
            .resolvesOnce({
                Versions: [
                    { Key: 'k', VersionId: 'v1' },
                    { Key: 'k-other', VersionId: 'skip' },
                ],
                NextKeyMarker: 'k',
                NextVersionIdMarker: 'v1',
            })
            .resolvesOnce({ DeleteMarkers: [{ Key: 'k', VersionId: 'd1' }] });
        await expect(archive.listVersions('k')).resolves.toEqual([
            { key: 'k', versionId: 'v1' },
            { key: 'k', versionId: 'd1', isDeleteMarker: true },
        ]);

        s3.reset();
        s3.on(HeadObjectCommand).resolvesOnce({});
        await expect(archive.probe()).resolves.toBe(true);
        expect(s3.commandCalls(HeadObjectCommand)[0]?.args[0].input).toEqual({
            Bucket: 'archive',
            Key: 'health/probe',
        });
        s3.reset();
        s3.on(HeadObjectCommand).rejectsOnce(
            Object.assign(new Error('denied'), { $metadata: { httpStatusCode: 403 } }),
        );
        await expect(archive.probe()).resolves.toBe(false);
    });
});
