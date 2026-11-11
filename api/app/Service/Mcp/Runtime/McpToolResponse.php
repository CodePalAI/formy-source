<?php

namespace App\Service\Mcp\Runtime;

use App\Exceptions\PlanLimitException;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\ErrorEnvelope;
use Closure;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Laravel\Mcp\Exceptions\JsonRpcException;
use Laravel\Mcp\Transport\JsonRpcRequest;
use Laravel\Mcp\Transport\JsonRpcResponse;
use stdClass;

final class McpToolResponse
{
    /** @param Closure(): stdClass $operation Returns a contract-validated application result. */
    public static function run(JsonRpcRequest $request, Closure $operation): JsonRpcResponse
    {
        try {
            return self::response($request, $operation(), false);
        } catch (ContractViolation $exception) {
            if ($exception->errorCode === ErrorCode::InvalidOutput) {
                report($exception);

                throw new JsonRpcException('The operation did not produce a safe result.', -32603, $request->id);
            }

            return self::response($request, ErrorEnvelope::fromViolation($exception), true);
        } catch (OperationException $exception) {
            if (in_array($exception->failure, [OperationFailure::InternalFailure, OperationFailure::LeaseLost], true)) {
                report($exception);

                throw new JsonRpcException('The operation could not be processed.', -32603, $request->id);
            }
            $code = $exception->failure === OperationFailure::NotConfigured
                ? ErrorCode::OperationUnavailable
                : ErrorCode::from($exception->failure->value);

            return self::error($request, $code);
        } catch (McpRuntimeFailure $exception) {
            return self::error($request, match ($exception->reason) {
                'not_found' => ErrorCode::NotFound,
                'access_denied' => ErrorCode::Forbidden,
                'entitlement_required' => ErrorCode::EntitlementRequired,
                'operation_unavailable' => ErrorCode::OperationUnavailable,
            });
        } catch (AuthorizationException $exception) {
            return self::error($request, $exception->status() === 404 ? ErrorCode::NotFound : ErrorCode::Forbidden);
        } catch (ModelNotFoundException) {
            return self::error($request, ErrorCode::NotFound);
        } catch (PlanLimitException) {
            return self::error($request, ErrorCode::EntitlementRequired);
        }
    }

    private static function error(JsonRpcRequest $request, ErrorCode $code): JsonRpcResponse
    {
        return self::response($request, ErrorEnvelope::fromViolation(new ContractViolation($code)), true);
    }

    private static function response(JsonRpcRequest $request, stdClass $result, bool $isError): JsonRpcResponse
    {
        return JsonRpcResponse::result($request->id, [
            'content' => [['type' => 'text', 'text' => json_encode($result, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)]],
            'structuredContent' => $result,
            'isError' => $isError,
        ]);
    }
}
