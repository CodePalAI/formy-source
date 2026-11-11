import type { JsonValue } from '../core/index.js';
import { PlaneError } from './errors.js';
import { assertClosed, bodyObject, type PlaneRequest, type PlaneResponse } from './http.js';
import type { PlaneRole } from './ports.js';
import { EvidencePlaneService } from './service.js';

export type FunctionName = 'capture' | 'control' | 'inventory' | 'sweeper';

function ensureRole(role: PlaneRole, allowed: PlaneRole[]): void {
    if (role === 'operator') return;
    if (!allowed.includes(role))
        throw new PlaneError('forbidden', 'caller role is not allowed for this path', {
            retryable: false,
        });
}

// G09 review F1: resuming the plane and releasing a hold reduce protection, so they
// need the operator role (an IAM Identity Center session with Touch ID), not
// application credentials. The app can still pause, place holds and request
// deletions.
function ensureOperator(role: PlaneRole): void {
    if (role !== 'operator')
        throw new PlaneError('forbidden', 'only the operator role may do this', {
            retryable: false,
        });
}

function notFound(): never {
    throw new PlaneError('not_found', 'path not found', { retryable: false });
}

function owns(functionName: FunctionName, path: string, scheduled = false): boolean {
    if (scheduled) return functionName === 'inventory' || functionName === 'sweeper';
    if (path === '/inventory/legacy-roots') return functionName === 'inventory';
    if (
        path.startsWith('/control/') ||
        path === '/holds' ||
        path.startsWith('/holds/') ||
        /^\/requests\/[^/]+\/deletion$/u.test(path)
    )
        return functionName === 'control';
    return functionName === 'capture';
}

export async function routePlaneRequest(
    service: EvidencePlaneService,
    functionName: FunctionName,
    request: PlaneRequest,
): Promise<PlaneResponse> {
    if (!owns(functionName, request.path)) notFound();
    const body = () => bodyObject(request.body);
    if (request.method === 'GET' && request.path === '/status') {
        ensureRole(request.role, ['capture', 'control']);
        return { status: 200, body: await service.status() };
    }
    if (functionName === 'capture') return routeCapture(service, request, body);
    if (functionName === 'control') return routeControl(service, request, body);
    if (functionName === 'inventory') return routeInventory(service, request, body);
    notFound();
}

async function routeCapture(
    service: EvidencePlaneService,
    request: PlaneRequest,
    body: () => Record<string, JsonValue>,
): Promise<PlaneResponse> {
    ensureRole(request.role, ['capture']);
    if (request.method === 'POST' && request.path === '/leases')
        return { status: 200, body: await service.lease() };
    if (request.method === 'POST' && request.path === '/intake') {
        const b = body();
        assertClosed(b, ['request_id', 'workspace_id', 'objects']);
        return { status: 200, body: await service.intake(b) };
    }
    if (request.method === 'POST' && request.path === '/manifests') {
        const b = body();
        assertClosed(b, ['request_id', 'epoch', 'manifest']);
        return { status: 200, body: await service.manifest(b) };
    }
    if (request.method === 'POST' && request.path === '/completions') {
        const b = body();
        assertClosed(b, ['request_id', 'completion_id', 'epoch', 'payload']);
        return { status: 200, body: await service.completion(b) };
    }
    const completionMatch = /^\/completions\/([^/]+)$/u.exec(request.path);
    if (request.method === 'GET' && completionMatch)
        return { status: 200, body: await service.getCompletion(completionMatch[1]!) };
    if (request.method === 'POST' && request.path === '/deliveries') {
        const b = body();
        assertClosed(b, ['completion_id', 'epoch', 'delivery']);
        return { status: 200, body: await service.delivery(b) };
    }
    const objectMatch = /^\/objects\/([^/]+)\/([0-9a-f]{64})$/u.exec(request.path);
    if (request.method === 'GET' && objectMatch)
        return { status: 200, body: await service.objectUrl(objectMatch[1]!, objectMatch[2]!) };
    const rootMatch = /^\/inventory\/roots\/(\d{4}-\d{2}-\d{2})$/u.exec(request.path);
    if (request.method === 'GET' && rootMatch)
        return { status: 200, body: await service.root(rootMatch[1]!) };
    const proofMatch = /^\/inventory\/proofs\/([^/]+)$/u.exec(request.path);
    if (request.method === 'GET' && proofMatch)
        return { status: 200, body: await service.proof(proofMatch[1]!) };
    if (request.method === 'GET' && request.path === '/trust-bundle')
        return { status: 200, body: await service.trustBundle() };
    notFound();
}

async function routeControl(
    service: EvidencePlaneService,
    request: PlaneRequest,
    body: () => Record<string, JsonValue>,
): Promise<PlaneResponse> {
    ensureRole(request.role, ['control']);
    if (request.method === 'POST' && request.path === '/control/pause') {
        const b = body();
        assertClosed(b, ['actor', 'reason_code'], ['note']);
        return { status: 200, body: await service.pause(b, request.role) };
    }
    if (request.method === 'POST' && request.path === '/control/resume') {
        ensureOperator(request.role);
        const b = body();
        assertClosed(b, ['actor', 'change_ref', 'remediation'], ['readiness']);
        return { status: 200, body: await service.resume(b, request.role) };
    }
    if (request.method === 'GET' && request.path === '/control/log')
        return { status: 200, body: await service.controlLog(request.query.since) };
    if (request.method === 'POST' && request.path === '/holds') {
        const b = body();
        assertClosed(b, ['hold_id', 'scope', 'reason_code', 'actor'], ['note']);
        return { status: 200, body: await service.placeHold(b, request.role) };
    }
    if (request.method === 'GET' && request.path === '/holds')
        return { status: 200, body: await service.holds() };
    const release = /^\/holds\/([^/]+)\/release$/u.exec(request.path);
    if (request.method === 'POST' && release) {
        ensureOperator(request.role);
        const b = body();
        assertClosed(b, ['actor', 'change_ref']);
        return { status: 200, body: await service.releaseHold(release[1]!, b, request.role) };
    }
    const deletion = /^\/requests\/([^/]+)\/deletion$/u.exec(request.path);
    if (request.method === 'POST' && deletion) {
        const b = body();
        assertClosed(b, ['actor', 'reason_code']);
        return { status: 200, body: await service.deleteRequest(deletion[1]!, b, request.role) };
    }
    notFound();
}

async function routeInventory(
    service: EvidencePlaneService,
    request: PlaneRequest,
    body: () => Record<string, JsonValue>,
): Promise<PlaneResponse> {
    ensureRole(request.role, ['capture']);
    if (request.method === 'POST' && request.path === '/inventory/legacy-roots') {
        const b = body();
        assertClosed(b, ['snapshot_id', 'epoch', 'root']);
        return { status: 200, body: await service.legacyRoot(b) };
    }
    notFound();
}

export async function routeScheduled(
    service: EvidencePlaneService,
    functionName: FunctionName,
    event: Record<string, unknown>,
): Promise<JsonValue> {
    if (event.action === 'publish-daily-root' && functionName === 'inventory')
        return service.publishDailyRoots();
    if (event.action === 'sweep-expired' && functionName === 'sweeper')
        return service.sweepExpired();
    throw new PlaneError('invalid_request', 'unknown scheduled action');
}
