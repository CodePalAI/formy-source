<?php

use App\Models\Mcp\McpAccessToken;
use App\Service\Mcp\Operations\OperationLimits;
use App\Service\Mcp\Operations\OperationPayloads;
use Laravel\Passport\Passport;
use Tests\Helpers\McpOffsetAccessToken;
use Tests\Helpers\McpOperations;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    McpOperations::configure();
    McpOperations::schema();
});

it('normalizes an offset-aware source expiry before persistence and literal-Z approval binding', function () {
    $fixture = McpOperations::fixture();
    $expiry = McpAccessToken::findOrFail($fixture['context']->tokenId)->expires_at->toImmutable()->utc();
    $original = Passport::token()::class;
    Passport::useTokenModel(McpOffsetAccessToken::class);
    try {
        $started = McpOperations::start($fixture);
        $operation = McpOperations::operation($started);
        expect($operation->expires_at->getTimestamp())->toBe($expiry->getTimestamp())
            ->and($operation->approval->expires_at->getTimestamp())->toBeLessThanOrEqual($expiry->getTimestamp())
            ->and($operation->binding_hash)->toBe(app(OperationPayloads::class)->digest((object) [
                'identity' => (object) $fixture['context']->identifiers(),
                'authority' => $fixture['context']->authorityFingerprint(),
                'operation' => $operation->operation_type,
                'version' => $operation->operation_version,
                'schema_version' => $operation->schema_version,
                'proposal_hash' => $operation->proposal_hash,
                'expires_at' => $expiry->format('Y-m-d\TH:i:s\Z'),
            ], app(OperationLimits::class)->get('request_bytes')));
    } finally {
        Passport::useTokenModel($original);
    }
});
