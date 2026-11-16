<?php

use App\Service\Mcp\Approvals\ApprovalPreviewContracts;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Schemas\Authoring\AuthoringPreviewContract;
use App\Service\Mcp\Schemas\AuthoringSchemas;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ContractLimits;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Mcp\Schemas\SchemaValidator;
use Illuminate\Http\Request;
use Tests\TestCase;

uses(TestCase::class);

function mcpAuthoringPreviewFixture(): array
{
    $proposal = new SemanticProposal(
        1,
        [(object) ['type' => 'form', 'id' => 42, 'workspace_id' => 12, 'revision' => 7]],
        [(object) ['form_id' => 42, 'field_ids' => ['field-1', 'field-2']]],
        [],
        [],
        null,
        null,
        (object) ['form_fields_delta' => 0],
        (object) ['schema_test_fixture' => true],
        [],
    );
    $preview = (object) [
        'kind' => 'form_authoring', 'version' => 1,
        'operation_type' => 'forms.fields.draft', 'operation_version' => 1,
        'target' => (object) [
            'workspace_id' => 12, 'form_id' => 42, 'expected_revision' => 7,
            'title' => 'Schema fixture', 'visibility' => 'draft',
        ],
        'affected_field_ids' => ['field-1'],
        'referenced_field_ids' => ['field-1', 'field-2'],
        'changes' => [(object) [
            'kind' => 'field_updated', 'field_id' => 'field-1', 'setting' => null,
            'facts' => [(object) [
                'name' => 'name',
                'before' => (object) ['kind' => 'text', 'text' => 'Before'],
                'after' => (object) ['kind' => 'text', 'text' => 'After'],
            ]],
        ]],
        'counts' => (object) ['changes' => 1, 'affected_fields' => 1, 'settings' => 0],
        'consequences' => [],
        'cost' => (object) ['kind' => 'not_applicable'],
        'quota' => [],
        'effect' => 'not_executed',
    ];

    $proposal->changes->preview = json_decode(JsonValue::canonical($preview), flags: JSON_THROW_ON_ERROR);

    return [$proposal, $preview];
}

beforeEach(function () {
    $this->previews = new ApprovalPreviewContracts();
    foreach (AuthoringSchemas::OPERATIONS as $operation) {
        $this->previews->register(new AuthoringPreviewContract($operation));
    }
});

it('deep copies a closed preview bound to the actual immutable proposal', function () {
    [$proposal, $preview] = mcpAuthoringPreviewFixture();
    $validated = $this->previews->validate('forms.fields.draft', 1, $proposal, $preview);
    expect($validated)->toEqual($preview)->not->toBe($preview);
    $preview->changes[0]->facts[0]->after->text = 'Mutated after validation';
    expect($validated->changes[0]->facts[0]->after->text)->toBe('After');
});

it('exposes only the exact registered preview identity for readiness checks', function () {
    $registry = new ApprovalPreviewContracts();
    $contract = new AuthoringPreviewContract('forms.fields.draft');
    expect($registry->has('forms.fields.draft', 1))->toBeFalse()
        ->and(fn () => $registry->forOperation('forms.fields.draft', 1))->toThrow(OperationException::class);
    $registry->register($contract);
    expect($registry->has('forms.fields.draft', 1))->toBeTrue()
        ->and($registry->forOperation('forms.fields.draft', 1))->toBe($contract)
        ->and($registry->has('forms.fields.draft', 2))->toBeFalse()
        ->and($registry->has('forms.settings.draft', 1))->toBeFalse()
        ->and(fn () => $registry->forOperation('forms.fields.draft', 2))->toThrow(OperationException::class)
        ->and(fn () => $registry->register($contract))->toThrow(InvalidArgumentException::class);
});

it('does not enable unknown operations or versions through a generic preview fallback', function () {
    [$proposal, $preview] = mcpAuthoringPreviewFixture();
    foreach ([['sending.dispatch', 1], ['forms.fields.draft', 2]] as [$operation, $version]) {
        try {
            $this->previews->validate($operation, $version, $proposal, $preview);
            test()->fail('The unregistered preview contract must be rejected.');
        } catch (OperationException $exception) {
            expect($exception->failure)->toBe(OperationFailure::NotConfigured);
        }
    }
    expect(fn () => (new ApprovalPreviewContracts())->validate('forms.fields.draft', 1, $proposal, $preview))
        ->toThrow(OperationException::class);
});

it('rejects malformed or misleading previews with value-free errors', function (Closure $change) {
    [$proposal, $preview] = mcpAuthoringPreviewFixture();
    $change($preview);
    $proposal->changes->preview = json_decode(JsonValue::canonical($preview), flags: JSON_THROW_ON_ERROR);
    try {
        $this->previews->validate('forms.fields.draft', 1, $proposal, $preview);
        test()->fail('The malformed preview must not be returned.');
    } catch (OperationException $exception) {
        expect($exception->failure)->toBe(OperationFailure::InternalFailure)
            ->and($exception->getPrevious())->toBeNull()
            ->and($exception->toMcpResponse(Request::create('/mcp/approvals/fixture/bind'))->getContent())
            ->not->toContain('synthetic-private-preview');
    }
})->with([
    'unknown kind' => [static fn ($p) => $p->kind = 'synthetic-private-preview'],
    'unknown version' => [static fn ($p) => $p->version = 2],
    'float version' => [static fn ($p) => $p->version = 1.0],
    'wrong operation' => [static fn ($p) => $p->operation_type = 'forms.logic.draft'],
    'executed lie' => [static fn ($p) => $p->effect = 'executed'],
    'unknown root key' => [static fn ($p) => $p->raw_model = 'synthetic-private-preview'],
    'unknown target key' => [static fn ($p) => $p->target->password = 'synthetic-private-preview'],
    'wrong form' => [static fn ($p) => $p->target->form_id = 43],
    'wrong workspace' => [static fn ($p) => $p->target->workspace_id = 13],
    'stale revision' => [static fn ($p) => $p->target->expected_revision = 8],
    'out of scope field' => [static fn ($p) => $p->referenced_field_ids[] = 'not-granted'],
    'omitted reference' => [static fn ($p) => $p->referenced_field_ids = ['field-1']],
    'duplicate reference' => [static fn ($p) => $p->referenced_field_ids[] = 'field-1'],
    'false affected count' => [static fn ($p) => $p->counts->affected_fields = 2],
    'false change count' => [static fn ($p) => $p->counts->changes = 0],
    'false settings count' => [static fn ($p) => $p->counts->settings = 1],
    'omitted affected ID' => [static fn ($p) => $p->affected_field_ids = []],
    'unknown setting' => [static fn ($p) => $p->changes[0]->setting = 'set_privacy.password'],
    'wrong family kind' => [static fn ($p) => $p->changes[0]->kind = 'logic_changed'],
    'null field' => [static fn ($p) => $p->changes[0]->field_id = null],
    'unknown value type' => [static fn ($p) => $p->changes[0]->facts[0]->after = (object) ['kind' => 'json', 'value' => (object) []]],
    'unknown fact value key' => [static fn ($p) => $p->changes[0]->facts[0]->after->token = 'synthetic-private-preview'],
    'wrong boolean type' => [static fn ($p) => $p->changes[0]->facts[0]->after = (object) ['kind' => 'boolean', 'value' => 'false']],
    'unchanged fact' => [static fn ($p) => $p->changes[0]->facts[0]->after = (object) ['kind' => 'text', 'text' => 'Before']],
    'duplicate fact' => [static fn ($p) => $p->changes[0]->facts[] = clone $p->changes[0]->facts[0]],
    'false no op' => [static fn ($p) => $p->consequences = ['no_change']],
    'unreported live change' => [static fn ($p) => $p->target->visibility = 'public'],
    'invented monetary cost' => [static fn ($p) => $p->cost = (object) ['amount_minor' => 0, 'currency' => 'USD']],
    'invented quota consumption' => [static fn ($p) => $p->quota = [(object) ['resource' => 'form_fields', 'delta' => 1]]],
    'overlong title' => [static fn ($p) => $p->target->title = str_repeat('a', 256)],
]);

it('distinguishes absent null empty text and empty lists without coercion', function (stdClass $value) {
    $actual = (new SchemaValidator())->validate(AuthoringSchemas::previewValue(), $value);
    expect($actual)->toEqual($value);
})->with([
    [(object) ['kind' => 'absent']],
    [(object) ['kind' => 'null']],
    [(object) ['kind' => 'text', 'text' => '']],
    [(object) ['kind' => 'boolean', 'value' => false]],
    [(object) ['kind' => 'integer', 'value' => 0]],
    [(object) ['kind' => 'decimal', 'value' => '-0.000000']],
    [(object) ['kind' => 'references', 'values' => []]],
    [(object) ['kind' => 'options', 'values' => []]],
]);

it('shares exact composite field and decimal bounds instead of guessing them', function () {
    $validator = new SchemaValidator();
    $schema = AuthoringSchemas::previewValue();
    $id = str_repeat('a', 100).'::'.str_repeat('b', 100);
    expect($validator->validate($schema, (object) ['kind' => 'references', 'values' => [$id]])->values)->toBe([$id]);
    foreach ([
        (object) ['kind' => 'references', 'values' => [$id.'x']],
        (object) ['kind' => 'references', 'values' => ["field-1\n"]],
        (object) ['kind' => 'decimal', 'value' => '1000000000000000000'],
        (object) ['kind' => 'decimal', 'value' => '1.0000001'],
        (object) ['kind' => 'decimal', 'value' => '1e3'],
        (object) ['kind' => 'decimal', 'value' => '+1'],
    ] as $invalid) {
        expect(fn () => $validator->validate($schema, $invalid))->toThrow(ContractViolation::class);
    }
});

it('represents a no-op explicitly without fake changes or quota use', function () {
    [$proposal, $preview] = mcpAuthoringPreviewFixture();
    $preview->affected_field_ids = [];
    $preview->changes = [];
    $preview->counts = (object) ['changes' => 0, 'affected_fields' => 0, 'settings' => 0];
    $preview->consequences = ['no_change'];
    $proposal->changes->preview = json_decode(JsonValue::canonical($preview), flags: JSON_THROW_ON_ERROR);
    expect($this->previews->validate('forms.fields.draft', 1, $proposal, $preview))->toEqual($preview);
});

it('preserves untrusted literal content as text rather than rendering or rewriting it', function () {
    [$proposal, $preview] = mcpAuthoringPreviewFixture();
    $value = '<img src="https://untrusted.example.test/pixel" onerror="alert(1)"> [link](https://untrusted.example.test)';
    $preview->changes[0]->facts[0]->after->text = $value;
    $proposal->changes->preview = json_decode(JsonValue::canonical($preview), flags: JSON_THROW_ON_ERROR);
    expect($this->previews->validate('forms.fields.draft', 1, $proposal, $preview)->changes[0]->facts[0]->after->text)->toBe($value);
});

it('enforces the aggregate byte budget without silently truncating an approval', function () {
    [$proposal, $preview] = mcpAuthoringPreviewFixture();
    $preview->changes[0]->facts = array_map(static fn ($index) => (object) [
        'name' => 'property'.$index,
        'before' => (object) ['kind' => 'absent'],
        'after' => (object) ['kind' => 'text', 'text' => str_repeat('x', 10000)],
    ], range(1, 7));
    expect(fn () => $this->previews->validate('forms.fields.draft', 1, $proposal, $preview))->toThrow(OperationException::class);
});

it('does not substitute a different valid-looking preview for the one in the frozen semantic hash', function () {
    [$proposal, $preview] = mcpAuthoringPreviewFixture();
    $preview->changes[0]->facts[0]->after->text = 'A different actual consequence';
    expect(fn () => $this->previews->validate('forms.fields.draft', 1, $proposal, $preview))->toThrow(OperationException::class);
    unset($proposal->changes->preview);
    expect(fn () => $this->previews->validate('forms.fields.draft', 1, $proposal, $preview))->toThrow(OperationException::class);
});

it('accepts the exact sixty four KiB canonical boundary and rejects the next byte', function () {
    [$proposal, $preview] = mcpAuthoringPreviewFixture();
    $budget = new ContractLimits(bytes: 131072, stringBytes: 40000);
    $preview->changes[0]->facts = array_map(static fn ($index) => (object) [
        'name' => 'property'.$index,
        'before' => (object) ['kind' => 'absent'],
        'after' => (object) ['kind' => 'text', 'text' => $index < 7 ? str_repeat('x', 10000) : ''],
    ], range(1, 7));
    $padding = 65536 - strlen(JsonValue::canonical($preview, $budget));
    expect($padding)->toBeGreaterThan(0)->toBeLessThan(10000);
    $preview->changes[0]->facts[6]->after->text = str_repeat('x', $padding);
    $proposal->changes->preview = json_decode(JsonValue::canonical($preview, $budget), flags: JSON_THROW_ON_ERROR);
    $validated = $this->previews->validate('forms.fields.draft', 1, $proposal, $preview);
    expect(strlen(JsonValue::canonical($validated, $budget)))->toBe(65536);
    $preview->changes[0]->facts[6]->after->text .= 'x';
    expect(fn () => $this->previews->validate('forms.fields.draft', 1, $proposal, $preview))->toThrow(OperationException::class);
});

it('uses a consistent UTF8 byte budget for shape validation and frozen semantic comparison', function () {
    [$proposal, $preview] = mcpAuthoringPreviewFixture();
    $text = str_repeat("\u{1F642}", 10000);
    $preview->changes[0]->facts[0]->after->text = $text;
    $proposal->changes->preview = json_decode(JsonValue::canonical(
        $preview,
        new ContractLimits(bytes: 65536, stringBytes: 40000),
    ), flags: JSON_THROW_ON_ERROR);
    expect($this->previews->validate('forms.fields.draft', 1, $proposal, $preview)->changes[0]->facts[0]->after->text)->toBe($text);
});

it('validates the other closed authoring families without widening their allowed changes', function (string $operation, string $kind) {
    [$proposal, $preview] = mcpAuthoringPreviewFixture();
    $preview->operation_type = $operation;
    $preview->changes[0]->kind = $kind;
    if ($kind === 'setting_changed') {
        $preview->changes[0]->field_id = null;
        $preview->changes[0]->setting = 'set_branding.theme';
        $preview->affected_field_ids = [];
        $preview->counts = (object) ['changes' => 1, 'affected_fields' => 0, 'settings' => 1];
    }
    $proposal->changes->preview = json_decode(JsonValue::canonical($preview), flags: JSON_THROW_ON_ERROR);
    expect($this->previews->validate($operation, 1, $proposal, $preview))->toEqual($preview);
})->with([
    ['forms.settings.draft', 'setting_changed'],
    ['forms.calculations.draft', 'calculation_changed'],
    ['forms.logic.draft', 'logic_changed'],
]);

it('rejects duplicate contract registration instead of changing an already reviewed preview vocabulary', function () {
    expect(fn () => $this->previews->register(new AuthoringPreviewContract('forms.fields.draft')))
        ->toThrow(InvalidArgumentException::class);
});
