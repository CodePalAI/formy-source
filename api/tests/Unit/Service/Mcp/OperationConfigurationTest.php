<?php

use App\Service\Mcp\Runtime\McpOperationConfiguration;
use Illuminate\Config\Repository;

function mcpOperationConfigurationFixture(mixed $modules = [], mixed $admission = false): McpOperationConfiguration
{
    return new McpOperationConfiguration(new Repository([
        'mcp' => ['formy' => ['operations' => ['modules' => $modules, 'admission_enabled' => $admission]]],
    ]));
}

it('keeps operation installation and new admission independently disabled by default', function () {
    $configuration = mcpOperationConfigurationFixture();
    expect($configuration->modules())->toBe([])
        ->and($configuration->admissionsEnabled())->toBeFalse();
});

it('normalizes only a complete explicit list of supported native modules', function () {
    $configuration = mcpOperationConfigurationFixture('["submission_exports","draft_authoring","form_lifecycle"]');
    expect($configuration->modules())->toBe(['draft_authoring', 'form_lifecycle', 'submission_exports'])
        ->and($configuration->admissionsEnabled())->toBeFalse();
});

it('accepts the explicit cancellation module only alongside an originating module', function (mixed $modules, array $expected) {
    expect(mcpOperationConfigurationFixture($modules)->modules())->toBe($expected);
})->with([
    'all origins' => [
        '["submission_exports","draft_authoring","cancellation","form_lifecycle"]',
        ['cancellation', 'draft_authoring', 'form_lifecycle', 'submission_exports'],
    ],
    'exports only' => [['submission_exports', 'cancellation'], ['cancellation', 'submission_exports']],
    'drafts only' => [['draft_authoring', 'cancellation'], ['cancellation', 'draft_authoring']],
    'lifecycle only' => [['form_lifecycle', 'cancellation'], ['cancellation', 'form_lifecycle']],
]);

it('rejects malformed ambiguous or unsupported native module selections', function (mixed $value) {
    expect(fn () => mcpOperationConfigurationFixture($value)->modules())->toThrow(InvalidArgumentException::class);
})->with([
    'invalid json' => ['{'],
    'json object' => ['{}'],
    'json null' => ['null'],
    'boolean' => [true],
    'integer' => [1],
    'null' => [null],
    'associative list' => [['module' => 'draft_authoring']],
    'duplicate' => [['draft_authoring', 'draft_authoring']],
    'unknown module' => [['unreviewed_operation']],
    'nonstring module' => [[1]],
    'cancellation without origins' => [['cancellation']],
    'duplicate cancellation' => [['submission_exports', 'cancellation', 'cancellation']],
    'too many modules' => [['draft_authoring', 'form_lifecycle', 'submission_exports', 'cancellation', 'extra']],
    'oversized encoding' => [str_repeat(' ', 257).'[]'],
]);

it('never coerces an admission flag or enables admission without modules', function (mixed $value) {
    expect(fn () => mcpOperationConfigurationFixture(['submission_exports'], $value)->admissionsEnabled())
        ->toThrow(InvalidArgumentException::class);
})->with(['string true' => ['true'], 'string false' => ['false'], 'integer' => [1], 'null' => [null]]);

it('requires a real selected module before accepting new operation calls', function () {
    expect(fn () => mcpOperationConfigurationFixture([], true)->admissionsEnabled())->toThrow(InvalidArgumentException::class)
        ->and(mcpOperationConfigurationFixture(['submission_exports'], true)->admissionsEnabled())->toBeTrue();
});
