<?php

use App\Exceptions\PlanLimitException;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Runtime\McpRuntimeFailure;
use App\Service\Mcp\Runtime\McpToolResponse;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\ErrorEnvelope;
use App\Service\Mcp\Schemas\SchemaValidator;
use App\Service\Mcp\Schemas\ViolationCode;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Contracts\Debug\ExceptionHandler;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Laravel\Mcp\Exceptions\JsonRpcException;
use Laravel\Mcp\Transport\JsonRpcRequest;
use Tests\TestCase;

uses(TestCase::class);

beforeEach(function () {
    $this->rpc = new JsonRpcRequest('call-17', 'tools/call', []);
});

it('preserves the actual result and matching structured and compatibility channels', function () {
    $result = (object) [
        'kind' => 'result',
        'data' => (object) [
            'text' => "\u{05ea}/value",
            'object' => new stdClass(),
            'list' => [],
            'null' => null,
            'empty' => '',
            'false' => false,
            'zero' => 0,
        ],
    ];
    $response = McpToolResponse::run($this->rpc, fn (): stdClass => $result)->toArray();

    expect($response['id'])->toBe('call-17')
        ->and($response['result']['isError'])->toBeFalse()
        ->and($response['result']['structuredContent'])->toBe($result)
        ->and(json_decode($response['result']['content'][0]['text'], false, 32, JSON_THROW_ON_ERROR))->toEqual($result);
});

it('maps every expected ledger failure to a closed value-free tool error', function (OperationFailure $failure) {
    $response = McpToolResponse::run($this->rpc, fn () => throw new OperationException($failure))->toArray();
    $error = $response['result']['structuredContent'];
    $code = $failure === OperationFailure::NotConfigured
        ? ErrorCode::OperationUnavailable
        : ErrorCode::from($failure->value);

    expect($response['id'])->toBe('call-17')
        ->and($response['result']['isError'])->toBeTrue()
        ->and($error)->toEqual(ErrorEnvelope::fromViolation(new ContractViolation($code)))
        ->and($error->retryable)->toBeFalse()
        ->and($error->issues)->toBe([])
        ->and((new SchemaValidator())->validate(ErrorEnvelope::schema(), $error))->toEqual($error)
        ->and(json_decode($response['result']['content'][0]['text'], false, 32, JSON_THROW_ON_ERROR))->toEqual($error);
})->with(array_values(array_filter(
    OperationFailure::cases(),
    fn (OperationFailure $failure): bool => ! in_array($failure, [OperationFailure::InternalFailure, OperationFailure::LeaseLost], true),
)));

it('does not recast runtime or invalid-output defects as successful tool processing', function (string $defect) {
    $error = match ($defect) {
        'output' => new ContractViolation(ErrorCode::InvalidOutput),
        'internal' => new OperationException(OperationFailure::InternalFailure),
        'lease' => new OperationException(OperationFailure::LeaseLost),
    };
    $handler = Mockery::mock(ExceptionHandler::class);
    $handler->shouldReceive('report')->once()->with($error);
    $this->app->instance(ExceptionHandler::class, $handler);

    try {
        McpToolResponse::run($this->rpc, fn () => throw $error);
        $this->fail('An internal failure must not produce a tool result.');
    } catch (JsonRpcException $exception) {
        expect($exception->getCode())->toBe(-32603)
            ->and($exception->getMessage())->toBe($defect === 'output'
                ? 'The operation did not produce a safe result.'
                : 'The operation could not be processed.');
    }
})->with(['output', 'internal', 'lease']);

it('retains bounded validation paths without request values', function () {
    $error = ContractViolation::at(ErrorCode::InvalidInput, '$.changes[0].field_id', ViolationCode::Constraint);
    $result = McpToolResponse::run($this->rpc, fn () => throw $error)->toArray()['result'];

    expect($result['isError'])->toBeTrue()
        ->and($result['structuredContent'])->toEqual(ErrorEnvelope::fromViolation($error));
});

it('preserves the existing read-runtime failure codes', function (McpRuntimeFailure $error, ErrorCode $code) {
    $result = McpToolResponse::run($this->rpc, fn () => throw $error)->toArray()['result'];
    expect($result['isError'])->toBeTrue()
        ->and($result['structuredContent'])->toEqual(ErrorEnvelope::fromViolation(new ContractViolation($code)));
})->with([
    [McpRuntimeFailure::notFound(), ErrorCode::NotFound],
    [McpRuntimeFailure::denied(), ErrorCode::Forbidden],
    [McpRuntimeFailure::entitlementRequired(), ErrorCode::EntitlementRequired],
    [McpRuntimeFailure::unavailable(), ErrorCode::OperationUnavailable],
]);

it('conceals native exception messages model identifiers and plan context', function (string $kind, ErrorCode $code) {
    $private = 'tool-response-private-sentinel';
    $error = match ($kind) {
        'model' => (new ModelNotFoundException())->setModel($private, [$private]),
        'authorization' => new AuthorizationException($private),
        'concealed' => (new AuthorizationException($private))->asNotFound(),
        'plan' => new PlanLimitException($private, $private, message: $private, context: ['private' => $private]),
    };
    $response = McpToolResponse::run($this->rpc, fn () => throw $error);
    expect($response->toArray()['result']['structuredContent'])->toEqual(ErrorEnvelope::fromViolation(new ContractViolation($code)))
        ->and($response->toJson())->not->toContain($private);
})->with([
    ['model', ErrorCode::NotFound],
    ['authorization', ErrorCode::Forbidden],
    ['concealed', ErrorCode::NotFound],
    ['plan', ErrorCode::EntitlementRequired],
]);

it('leaves real OAuth protocol and unknown failures on their original error channel', function (string $kind) {
    $error = match ($kind) {
        'oauth' => new McpOAuthException('invalid_token', 401),
        'protocol' => new JsonRpcException('Unknown tool.', -32602, $this->rpc->id),
        'unexpected' => new RuntimeException('tool-response-private-sentinel'),
    };
    try {
        McpToolResponse::run($this->rpc, fn () => throw $error);
        $this->fail('This failure must reach the existing private HTTP/protocol boundary.');
    } catch (Throwable $actual) {
        expect($actual)->toBe($error);
    }
})->with(['oauth', 'protocol', 'unexpected']);
