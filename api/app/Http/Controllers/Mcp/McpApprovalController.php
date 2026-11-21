<?php

namespace App\Http\Controllers\Mcp;

use App\Http\Controllers\Controller;
use App\Service\Mcp\Approvals\ApprovalService;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use JsonException;
use stdClass;

final class McpApprovalController extends Controller
{
    public function __construct(private readonly ApprovalService $approvals)
    {
    }

    public function bind(Request $request, string $approval): JsonResponse
    {
        $body = $this->body($request, ['handoff']);
        if (! is_string($body->handoff ?? null) || ! preg_match('/\A[a-f0-9]{64}\z/', $body->handoff)) {
            throw new OperationException(OperationFailure::InvalidInput);
        }

        return response()->json($this->approvals->bind($request, $approval, $body->handoff));
    }

    public function decision(Request $request, string $approval): JsonResponse
    {
        $body = $this->body($request, ['decision', 'decision_token', 'password', 'two_factor_code']);
        if (! in_array($body->decision ?? null, ['approve', 'deny'], true)
            || ! is_string($body->decision_token ?? null) || ! preg_match('/\A[a-f0-9]{64}\z/', $body->decision_token)
            || (isset($body->password) && (! is_string($body->password) || strlen($body->password) > 1024))
            || (isset($body->two_factor_code) && (! is_string($body->two_factor_code) || strlen($body->two_factor_code) > 8))) {
            throw new OperationException(OperationFailure::InvalidInput);
        }

        return response()->json($this->approvals->decide(
            $request,
            $approval,
            $body->decision,
            $body->decision_token,
            $body->password ?? null,
            $body->two_factor_code ?? null,
        ));
    }

    private function body(Request $request, array $keys): stdClass
    {
        try {
            $body = json_decode($request->getContent(), false, 8, JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            throw new OperationException(OperationFailure::InvalidInput);
        }
        if (! $body instanceof stdClass || array_diff(array_keys(get_object_vars($body)), $keys) !== []) {
            throw new OperationException(OperationFailure::InvalidInput);
        }

        return $body;
    }
}
