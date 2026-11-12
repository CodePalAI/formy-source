import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { FileArchive, FileKeys, FileStore } from '../adapters/local/file.js';
import { MemoryArchive, MemoryKeys, MemoryStore } from '../adapters/local/memory.js';
import { ConsoleAlerts } from '../plane/alerts.js';
import { SystemClock, UuidV7Ids } from '../plane/ids.js';
import { roleFromHeader, type PlaneRequest, jsonResponse } from '../plane/http.js';
import { NullMetrics } from '../plane/metrics.js';
import { EvidencePlaneService } from '../plane/service.js';
import { routePlaneRequest, type FunctionName } from '../plane/router.js';
import { PlaneError, errorBody } from '../plane/errors.js';
import type { JsonValue } from '../core/index.js';

const host = '127.0.0.1';

function collect(req: IncomingMessage): Promise<Uint8Array> {
    return new Promise((resolve, reject) => {
        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => chunks.push(chunk));
        req.on('end', () => resolve(Buffer.concat(chunks)));
        req.on('error', reject);
    });
}

function functionFor(path: string): FunctionName {
    if (path === '/inventory/legacy-roots') return 'inventory';
    if (
        path.startsWith('/control/') ||
        path === '/holds' ||
        path.startsWith('/holds/') ||
        /^\/requests\/[^/]+\/deletion$/u.test(path)
    )
        return 'control';
    return 'capture';
}

function send(
    res: ServerResponse,
    status: number,
    body: unknown,
    headers: Record<string, string> = {},
): void {
    res.writeHead(status, { 'content-type': 'application/json', ...headers });
    res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

export async function createLocalServer(
    port = Number(process.env.PORT ?? process.env.PLANE_LOCAL_PORT ?? 8787),
) {
    process.env.PLANE_LOCAL_BASE_URL = `http://${host}:${port}`;
    const useFile =
        process.env.PLANE_STORE_ADAPTER === 'file' ||
        process.env.PLANE_ARCHIVE_ADAPTER === 'file' ||
        process.env.PLANE_KEY_ADAPTER === 'file';
    const archive = useFile
        ? await FileArchive.open()
        : new MemoryArchive(process.env.PLANE_LOCAL_BASE_URL);
    const service = new EvidencePlaneService(
        {
            store: useFile ? await FileStore.open() : new MemoryStore(),
            archive,
            keys: useFile
                ? await FileKeys.open((process.env.PLANE_ENVIRONMENT as 'test') ?? 'test')
                : new MemoryKeys((process.env.PLANE_ENVIRONMENT as 'test') ?? 'test'),
            alerts: new ConsoleAlerts(),
            clock: new SystemClock(),
            ids: new UuidV7Ids(),
            metrics: new NullMetrics(),
        },
        {
            environment: (process.env.PLANE_ENVIRONMENT as 'test') ?? 'test',
            lockDays: Number(process.env.PLANE_LOCK_DAYS ?? 30),
            leaseSeconds: Number(process.env.PLANE_LEASE_SECONDS ?? 60),
            intakeUrlSeconds: Number(process.env.PLANE_INTAKE_URL_SECONDS ?? 300),
            selfPauseThreshold: 5,
            selfPauseWindowSeconds: 300,
        },
    );

    const server = createServer(async (req, res) => {
        try {
            const url = new URL(req.url ?? '/', `http://${req.headers.host ?? `${host}:${port}`}`);
            if (
                url.pathname.startsWith('/_intake/') ||
                url.pathname.startsWith('/_local/intake/')
            ) {
                const prefix = url.pathname.startsWith('/_intake/')
                    ? '/_intake/'
                    : '/_local/intake/';
                const key = decodeURIComponent(url.pathname.slice(prefix.length));
                await archive.putIntake(
                    key,
                    await collect(req),
                    String(req.headers['content-type'] ?? 'application/octet-stream'),
                    typeof (archive as { putIntake?: unknown }).putIntake === 'function'
                        ? String(req.headers['x-amz-checksum-sha256'] ?? '')
                        : undefined,
                );
                send(res, 200, { ok: true });
                return;
            }
            if (
                url.pathname.startsWith('/_archive/') ||
                url.pathname.startsWith('/_local/archive/')
            ) {
                const prefix = url.pathname.startsWith('/_archive/')
                    ? '/_archive/'
                    : '/_local/archive/';
                const key = decodeURIComponent(url.pathname.slice(prefix.length));
                const body = await archive.get(key);
                res.writeHead(200, { 'content-type': 'application/octet-stream' });
                res.end(body);
                return;
            }
            if (!url.pathname.startsWith('/v1'))
                throw new PlaneError('not_found', 'local path must start with /v1', {
                    retryable: false,
                });
            const rawBody = await collect(req);
            const headers: Record<string, string | undefined> = {};
            for (const [key, value] of Object.entries(req.headers))
                headers[key.toLowerCase()] = Array.isArray(value) ? value.join(',') : value;
            const body = rawBody.length
                ? (JSON.parse(new TextDecoder().decode(rawBody)) as JsonValue)
                : undefined;
            const request: PlaneRequest = {
                method: req.method ?? 'GET',
                path: url.pathname.slice(3) || '/',
                query: Object.fromEntries(url.searchParams.entries()),
                headers,
                role: roleFromHeader(headers['x-formy-local-role']),
                body,
                rawBody,
            };
            const response = await routePlaneRequest(service, functionFor(request.path), request);
            const gw = jsonResponse(response);
            send(res, gw.statusCode, gw.body, (gw.headers ?? {}) as Record<string, string>);
        } catch (error) {
            if (error instanceof PlaneError) send(res, error.status, errorBody(error));
            else {
                console.error(error);
                send(res, 500, errorBody(new PlaneError('internal', 'internal error')));
            }
        }
    });
    return Object.assign(server, { service });
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const port = Number(process.env.PORT ?? process.env.PLANE_LOCAL_PORT ?? 8787);
    const server = await createLocalServer(port);
    server.listen(port, host, () => {
        console.log(`Formy evidence plane local server listening at http://${host}:${port}/v1`);
        console.log('Use x-formy-local-role: capture|control|operator');
    });
}
