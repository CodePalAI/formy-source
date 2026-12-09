export type PlaneErrorCode =
    | 'invalid_request'
    | 'forbidden'
    | 'not_found'
    | 'stale_epoch'
    | 'conflict'
    | 'object_mismatch'
    | 'not_ready'
    | 'paused'
    | 'deleted'
    | 'throttled'
    | 'internal'
    | 'unavailable';

const STATUS: Record<PlaneErrorCode, number> = {
    invalid_request: 400,
    forbidden: 403,
    not_found: 404,
    stale_epoch: 409,
    conflict: 409,
    object_mismatch: 409,
    not_ready: 422,
    paused: 423,
    deleted: 423,
    throttled: 429,
    internal: 500,
    unavailable: 503,
};

export class PlaneError extends Error {
    readonly code: PlaneErrorCode;
    readonly status: number;
    readonly retryable: boolean;
    readonly extra: Record<string, unknown>;

    constructor(
        code: PlaneErrorCode,
        message: string,
        opts: { status?: number; retryable?: boolean; extra?: Record<string, unknown> } = {},
    ) {
        super(message);
        this.name = 'PlaneError';
        this.code = code;
        this.status = opts.status ?? STATUS[code];
        this.retryable =
            opts.retryable ??
            ['stale_epoch', 'throttled', 'internal', 'unavailable'].includes(code);
        this.extra = opts.extra ?? {};
    }
}

export function errorBody(error: PlaneError): { error: Record<string, unknown> } {
    return {
        error: {
            code: error.code,
            message: error.message,
            retryable: error.retryable,
            ...error.extra,
        },
    };
}
