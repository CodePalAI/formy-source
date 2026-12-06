import type { APIGatewayProxyEvent, APIGatewayProxyResult, Context } from 'aws-lambda';
import { createServiceFromEnv } from '../plane/factory.js';
import { handleErrors, jsonResponse, requestFromApiGateway } from '../plane/http.js';
import { routePlaneRequest, routeScheduled, type FunctionName } from '../plane/router.js';

let servicePromise: ReturnType<typeof createServiceFromEnv> | undefined;
async function service() {
    try {
        servicePromise ??= createServiceFromEnv();
        return await servicePromise;
    } catch (error) {
        servicePromise = undefined;
        throw error;
    }
}

function accountFromContext(context?: Context): string | undefined {
    return /^arn:[^:]+:lambda:[^:]+:([0-9]{12}):function:/u.exec(
        context?.invokedFunctionArn ?? '',
    )?.[1];
}

export async function httpHandler(
    functionName: FunctionName,
    event: APIGatewayProxyEvent | Record<string, unknown>,
    context?: Context,
): Promise<APIGatewayProxyResult | unknown> {
    const plane = await service();
    // The alarms on Formy/EvidencePlane read these lines; without the flush
    // root-missing stayed in ALARM and the others could never fire.
    try {
        if ('action' in event) return await routeScheduled(plane, functionName, event);
        return await handleErrors(async () => {
            const response = await routePlaneRequest(
                plane,
                functionName,
                requestFromApiGateway(event as APIGatewayProxyEvent, accountFromContext(context)),
            );
            return jsonResponse(response);
        });
    } finally {
        plane.flushMetrics();
    }
}
