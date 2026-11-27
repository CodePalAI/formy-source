import { describe, expect, it, vi } from 'vitest';
import { httpHandler } from '../../src/lambda/shared.js';

describe('lambda handlers', () => {
    it('handles API Gateway and scheduled fixtures', async () => {
        process.env.PLANE_ENVIRONMENT = 'test';
        process.env.PLANE_KEY_ADAPTER = 'local';
        process.env.PLANE_STORE_ADAPTER = 'memory';
        process.env.PLANE_ARCHIVE_ADAPTER = 'memory';
        const response = await httpHandler('capture', {
            httpMethod: 'POST',
            path: '/leases',
            headers: {},
            queryStringParameters: null,
            body: '{}',
            isBase64Encoded: false,
            requestContext: {
                identity: {
                    userArn:
                        'arn:aws:sts::123456789012:assumed-role/formy-evidence-app-capture/test',
                },
            },
        } as never);
        expect((response as { statusCode: number }).statusCode).toBe(200);
        const scheduled = await httpHandler('inventory', { action: 'publish-daily-root' });
        expect(scheduled).toHaveProperty('published');
    });
});

import { parseRoleFromArn } from '../../src/plane/http.js';

describe('role and scheduled routing', () => {
    it('parses exact roles and rejects cross-account callers', () => {
        expect(
            parseRoleFromArn(
                'arn:aws:sts::123456789012:assumed-role/formy-evidence-app-capture/session',
                '123456789012',
            ),
        ).toBe('capture');
        expect(
            parseRoleFromArn(
                'arn:aws:sts::123456789012:assumed-role/not-formy-evidence-app-capture/session',
                '123456789012',
            ),
        ).toBe('system');
        expect(
            parseRoleFromArn(
                'arn:aws:sts::000000000000:assumed-role/formy-evidence-app-capture/session',
                '123456789012',
            ),
        ).toBe('system');
    });

    it('accepts scheduled events only on their owning functions', async () => {
        await expect(
            httpHandler('sweeper', { action: 'publish-daily-root' }),
        ).rejects.toMatchObject({ code: 'invalid_request' });
        await expect(httpHandler('capture', { action: 'sweep-expired' })).rejects.toMatchObject({
            code: 'invalid_request',
        });
    });
});

type EmfLine = {
    _aws: {
        CloudWatchMetrics: {
            Namespace: string;
            Dimensions: string[][];
            Metrics: { Name: string; Unit: string }[];
        }[];
    };
    [metric: string]: unknown;
};

function emfLines(lines: unknown[]): EmfLine[] {
    return lines.flatMap((line) => {
        try {
            const body = JSON.parse(String(line)) as EmfLine;
            return body && typeof body === 'object' && '_aws' in body ? [body] : [];
        } catch {
            return [];
        }
    });
}

describe('plane metrics reach CloudWatch', () => {
    it('writes what each invocation counted as one EMF line, in the namespace the alarms read', async () => {
        process.env.PLANE_ENVIRONMENT = 'test';
        process.env.PLANE_KEY_ADAPTER = 'local';
        process.env.PLANE_STORE_ADAPTER = 'memory';
        process.env.PLANE_ARCHIVE_ADAPTER = 'memory';
        vi.resetModules();
        const { httpHandler: handler } = await import('../../src/lambda/shared.js');
        const logged: unknown[] = [];
        const spy = vi.spyOn(console, 'log').mockImplementation((line: unknown) => {
            logged.push(line);
        });
        try {
            const run = (await handler('inventory', { action: 'publish-daily-root' })) as {
                published: string[];
            };
            expect(run.published.length).toBeGreaterThan(0);
            const [root] = emfLines(logged);
            expect(emfLines(logged)).toHaveLength(1);
            // root-missing alarms on RootPublished with no dimensions.
            expect(root!._aws.CloudWatchMetrics).toEqual([
                {
                    Namespace: 'Formy/EvidencePlane',
                    Dimensions: [[]],
                    Metrics: [{ Name: 'RootPublished', Unit: 'Count' }],
                },
            ]);
            expect(root!.RootPublished).toBe(run.published.length);

            // Nothing new to publish: nothing counted, so no line and no stale count.
            logged.length = 0;
            expect(await handler('inventory', { action: 'publish-daily-root' })).toEqual({
                published: [],
            });
            expect(emfLines(logged)).toHaveLength(0);

            logged.length = 0;
            const lease = await handler('capture', {
                httpMethod: 'POST',
                path: '/leases',
                headers: {},
                queryStringParameters: null,
                body: '{}',
                isBase64Encoded: false,
                requestContext: {
                    identity: {
                        userArn:
                            'arn:aws:sts::123456789012:assumed-role/formy-evidence-app-capture/test',
                    },
                },
            } as never);
            expect((lease as { statusCode: number }).statusCode).toBe(200);
            expect(emfLines(logged)).toEqual([expect.objectContaining({ Admissions: 1 })]);
        } finally {
            spy.mockRestore();
        }
    });
});
