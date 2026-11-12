import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { EvidenceError, parseCanonical, type JsonValue, utf8 } from '../core/index.js';
import { b64urlDecode } from '../core/encoding.js';
import { PlaneError, errorBody } from './errors.js';
import type { PlaneRole } from './ports.js';

export interface PlaneRequest {
    method: string;
    path: string;
    query: Record<string, string | undefined>;
    headers: Record<string, string | undefined>;
    role: PlaneRole;
    body: JsonValue | undefined;
    rawBody: Uint8Array;
}

export type PlaneResponse = {
    status: number;
    body?: JsonValue | string;
    headers?: Record<string, string>;
};

export function jsonResponse(response: PlaneResponse): APIGatewayProxyResult {
    const body =
        typeof response.body === 'string' ? response.body : JSON.stringify(response.body ?? {});
    return {
        statusCode: response.status,
        headers: { 'content-type': 'application/json', ...(response.headers ?? {}) },
        body,
    };
}

export function parseRoleFromArn(userArn?: string, expectedAccount?: string): PlaneRole {
    if (!userArn) return 'system';
    const match = /^arn:[^:]+:sts::([0-9]{12}):assumed-role\/([^/]+)\/[^/]+$/u.exec(userArn);
    if (!match) return 'system';
    const [, account, roleName] = match;
    if (expectedAccount && account !== expectedAccount) return 'system';
    if (roleName === 'formy-evidence-app-capture') return 'capture';
    if (roleName === 'formy-evidence-app-control') return 'control';
    if (roleName === 'formy-evidence-operator') return 'operator';
    return 'system';
}

export function roleFromHeader(value?: string): PlaneRole {
    if (value === 'capture' || value === 'control' || value === 'operator') return value;
    return 'system';
}

export function requestFromApiGateway(
    event: APIGatewayProxyEvent,
    expectedAccount?: string,
): PlaneRequest {
    const headers: Record<string, string | undefined> = {};
    for (const [k, v] of Object.entries(event.headers ?? {}))
        headers[k.toLowerCase()] = v ?? undefined;
    const bodyText = event.body ?? '';
    const rawBody = event.isBase64Encoded
        ? Uint8Array.from(Buffer.from(bodyText, 'base64'))
        : utf8.encode(bodyText);
    let body: JsonValue | undefined;
    if (rawBody.length > 0) {
        try {
            body = parseCanonical(rawBody);
        } catch {
            try {
                body = JSON.parse(bodyText) as JsonValue;
            } catch {
                throw new PlaneError('invalid_request', 'request body must be JSON');
            }
        }
    }
    return {
        method: event.httpMethod.toUpperCase(),
        path: event.path,
        query: event.queryStringParameters ?? {},
        headers,
        role: parseRoleFromArn(event.requestContext.identity.userArn ?? undefined, expectedAccount),
        body,
        rawBody,
    };
}

export function parseBase64urlCanonical(value: unknown): JsonValue {
    if (typeof value !== 'string')
        throw new PlaneError('invalid_request', 'expected base64url payload');
    try {
        return parseCanonical(b64urlDecode(value));
    } catch (error) {
        if (error instanceof EvidenceError) throw new PlaneError('invalid_request', error.message);
        throw error;
    }
}

export function parseBase64urlBytes(value: unknown): Uint8Array {
    if (typeof value !== 'string')
        throw new PlaneError('invalid_request', 'expected base64url payload');
    try {
        return b64urlDecode(value);
    } catch (error) {
        if (error instanceof EvidenceError) throw new PlaneError('invalid_request', error.message);
        throw error;
    }
}

export function bodyObject(body: JsonValue | undefined): Record<string, JsonValue> {
    if (!body || typeof body !== 'object' || Array.isArray(body))
        throw new PlaneError('invalid_request', 'request body must be an object');
    return body as Record<string, JsonValue>;
}

export function assertClosed(
    body: Record<string, JsonValue>,
    required: string[],
    optional: string[] = [],
): void {
    for (const key of Object.keys(body))
        if (![...required, ...optional].includes(key))
            throw new PlaneError('invalid_request', `unexpected member ${key}`);
    for (const key of required)
        if (!(key in body)) throw new PlaneError('invalid_request', `missing ${key}`);
}

export async function handleErrors(
    fn: () => Promise<APIGatewayProxyResult>,
): Promise<APIGatewayProxyResult> {
    try {
        return await fn();
    } catch (error) {
        if (error instanceof PlaneError)
            return jsonResponse({
                status: error.status,
                body: errorBody(error) as unknown as JsonValue,
            });
        console.error(error);
        const planeError = new PlaneError('internal', 'internal error');
        return jsonResponse({ status: 500, body: errorBody(planeError) as unknown as JsonValue });
    }
}
