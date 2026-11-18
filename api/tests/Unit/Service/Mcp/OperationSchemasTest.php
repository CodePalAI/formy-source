<?php

use App\Service\AI\FormChat\FormSettingsCatalog;
use App\Service\AI\Prompts\Form\FormFieldSchemas;
use App\Service\Mcp\Projections\SubmissionProjector;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\DraftSchemas;
use App\Service\Mcp\Schemas\OperationSchema;
use App\Service\Mcp\Schemas\ResultEnvelope;
use App\Service\Mcp\Schemas\SafeContractValidator;
use App\Service\Mcp\Schemas\ValueSchema;
use Tests\Helpers\McpContractSources;
use Tests\Helpers\McpSafeFixtures as F;

beforeEach(function () {
    $this->safeRegistry = F::registry();
    $this->safeValidator = new SafeContractValidator($this->safeRegistry);
});

it('makes only reviewed executable variants available without claiming handlers or production readiness', function () {
    expect($this->safeRegistry->all())->toHaveCount(24);
    $metadata = McpContractSources::registry();
    foreach ($metadata->all() as $id => $operation) {
        $readiness = $this->safeRegistry->readiness($id);
        expect($readiness['handler'])->toBe('not_implemented')->and($readiness['production_ready'])->toBeFalse();
        expect($operation->input->state)->toBe('planned');
        if (isset($this->safeRegistry->all()[$id])) {
            $schema = $this->safeRegistry->get($id);
            expect($readiness['schema'])->toBe('executable')
                ->and($schema->version)->toBe($operation->version)
                ->and(array_diff($schema->variants, $operation->variants))->toBe([])
                ->and($schema->inputJsonSchema()['$schema'])->toBe('https://json-schema.org/draft/2020-12/schema')
                ->and($schema->outputJsonSchema()['type'])->toBe('object')
                ->and($schema->outputJsonSchema()['oneOf'])->not->toBeEmpty();
            foreach ($schema->outputJsonSchema()['oneOf'] as $alternative) {
                expect($alternative['type'])->toBe('object');
            }
        } else {
            expect($readiness['schema'])->toBe('planned');
            expect(fn () => $this->safeValidator->input($id, (object) []))->toThrow(ContractViolation::class);
        }
    }
    expect(fn () => $this->safeValidator->input('execute.arbitrary', (object) ['sql' => 'not permitted']))->toThrow(ContractViolation::class);
    expect(fn () => new OperationSchema('forms.read', 1, ValueSchema::object([]), ['success' => ValueSchema::object([])], []))->toThrow(InvalidArgumentException::class);
});

it('reuses canonical settings, field widths, field kind and formula limits instead of cloned catalogs', function () {
    $schema = $this->safeRegistry->get('forms.settings.draft');
    expect($schema->variants)->toHaveCount(20);
    foreach ($schema->variants as $name) {
        [$group, $key] = explode('.', $name);
        $descriptor = FormSettingsCatalog::spec()[$group][$key];
        $value = $schema->input->properties['changes']->items->cases[$name]->properties['value'];
        expect($value->allowsNull)->toBe($descriptor['nullable'] ?? false);
        if ($descriptor['kind'] === 'enum') {
            expect($value->constraints['enum'])->toBe($descriptor['values']);
        }
        if ($descriptor['kind'] === 'text') {
            expect($value->constraints['maxLength'])->toBe($descriptor['max']);
        }
    }
    $kinds = array_map(FormFieldSchemas::typeForRef(...), FormFieldSchemas::PROPERTY_REFS);
    expect(array_diff(DraftSchemas::FIELD_TYPES, $kinds))->toBe([]);
    $fields = $this->safeRegistry->get('forms.fields.draft')->input->properties['changes']->items->cases['add']->properties['field'];
    expect($fields->cases['text']->properties['width']->constraints['enum'])->toBe(FormFieldSchemas::BASE_PROPERTY_SCHEMA['properties']['width']['enum']);
});

it('validates real complete input schemas for all executable operations', function ($operation, $input) {
    $result = $this->safeValidator->input($operation, $input, F::selection(mayAdd: true));
    expect($result)->toEqual($input)->not->toBe($input);
})->with([
    ['context.current', (object) []],
    ['account.profile.read', (object) []],
    ['workspaces.read', (object) ['limit' => 10, 'cursor' => null]],
    ['workspaces.folders.read', (object) ['workspace_id' => 12, 'limit' => 10, 'cursor' => null]],
    ['forms.list', (object) ['workspace_id' => 12, 'limit' => 10, 'cursor' => null]],
    ['forms.read', (object) ['workspace_id' => 12, 'form_id' => 42]],
    ['forms.fields.inspect', (object) ['workspace_id' => 12, 'form_id' => 42]],
    ['forms.history.read', (object) ['workspace_id' => 12, 'form_id' => 42, 'limit' => 10, 'cursor' => null]],
    ['forms.create', (object) ['variant' => 'blank', 'workspace_id' => 12, 'title' => 'New form', 'idempotency_key' => F::UUID]],
    ['forms.trash', (object) ['variant' => 'single', 'workspace_id' => 12, 'targets' => [(object) ['form_id' => 42, 'expected_revision' => 7]], 'idempotency_key' => F::UUID]],
    ['forms.visibility', (object) ['variant' => 'draft', 'workspace_id' => 12, 'targets' => [(object) ['form_id' => 42, 'expected_revision' => 7]], 'idempotency_key' => F::UUID]],
    ['forms.fields.draft', F::draft([(object) ['kind' => 'update', 'field_id' => 'name', 'patch' => (object) ['name' => 'New name']]])],
    ['forms.settings.draft', F::draft([(object) ['setting' => 'set_branding.color', 'value' => '#abc']])],
    ['forms.calculations.draft', F::draft([(object) ['field_id' => 'total', 'formula' => 'ROUND({amount} * 2, 2)']])],
    ['forms.logic.draft', (object) ['workspace_id' => 12, 'form_id' => 42, 'expected_revision' => 7, 'idempotency_key' => F::UUID, 'field_ids' => ['name']]],
    ['submissions.query', F::query()],
    ['submissions.detail', (object) ['workspace_id' => 12, 'form_id' => 42, 'submission_id' => 123, 'fields' => ['name']]],
    ['submissions.analytics', (object) ['workspace_id' => 12, 'form_id' => 42, 'status' => 'completed', 'filters' => [], 'group_by' => [], 'metrics' => [(object) ['kind' => 'sum', 'field_id' => 'amount']], 'limit' => 10]],
    ['submissions.export', (object) ['workspace_id' => 12, 'form_id' => 42, 'expected_revision' => 7, 'idempotency_key' => F::UUID, 'selection' => (object) ['kind' => 'ids', 'submission_ids' => [123], 'order' => []], 'fields' => ['name'], 'status' => 'completed', 'format' => 'csv']],
    ['submissions.export', (object) ['workspace_id' => 12, 'form_id' => 42, 'expected_revision' => 7, 'idempotency_key' => F::UUID, 'selection' => (object) ['kind' => 'ids', 'submission_ids' => [123], 'order' => []], 'fields' => ['name'], 'status' => 'completed', 'format' => 'xlsx']],
    ['artifacts.redeem', (object) ['artifact_id' => F::UUID]],
    ['integrations.read', (object) ['workspace_id' => 12, 'form_id' => 42, 'limit' => 10, 'cursor' => null]],
    ['operations.status', (object) ['operation_id' => F::UUID]],
    ['operations.result', (object) ['operation_id' => F::UUID]],
]);

it('denies missing field authority, other tenants and invented form boundaries', function () {
    expect(fn () => $this->safeValidator->input('submissions.query', F::query()))->toThrow(ContractViolation::class);
    foreach ([F::selection([]), F::selection(workspace: 99), F::selection(form: 99)] as $selection) {
        expect(fn () => $this->safeValidator->input('submissions.query', F::query(), $selection))->toThrow(ContractViolation::class);
    }
    expect(fn () => $this->safeValidator->input('submissions.query', F::query(['fields' => ['lines::amount']]), F::selection(['lines::amount'])))->toThrow(ContractViolation::class);
    expect(fn () => $this->safeValidator->input('submissions.query', F::query(['fields' => ['lines::amount']]), F::selection(['lines', 'other_lines', 'other_lines::amount'])))->toThrow(ContractViolation::class);
});

it('applies sensitive data authority to selected outputs and every filter/order/group/count oracle', function ($use) {
    $query = F::query(['fields' => ['amount']]);
    $operation = 'submissions.query';
    if ($use === 'selected') {
        $query->fields = ['name'];
    } elseif ($use === 'filter') {
        $query->filters = [(object) ['field_id' => 'name', 'operator' => 'is_null']];
    } elseif ($use === 'order') {
        $query->order = [(object) ['field_id' => 'name', 'direction' => 'asc']];
    } else {
        $operation = 'submissions.analytics';
        $query = (object) [
            'workspace_id' => 12, 'form_id' => 42, 'status' => 'completed', 'filters' => [],
            'group_by' => $use === 'group' ? ['name'] : [],
            'metrics' => [(object) ['kind' => 'count', 'field_id' => $use === 'count' ? 'name' : 'amount']], 'limit' => 10,
        ];
    }
    expect(fn () => $this->safeValidator->input($operation, $query, F::selection(sensitive: ['name'])))->toThrow(ContractViolation::class);
    expect($this->safeValidator->input($operation, $query, F::selection(sensitive: ['name'], allowSensitive: true)))->toEqual($query);
})->with(['selected', 'filter', 'order', 'group', 'count']);

it('does not permit secrets even with an explicit field and sensitive-data grant', function ($id) {
    expect(fn () => $this->safeValidator->input('submissions.query', F::query(['fields' => [$id]]), F::selection([$id], allowSensitive: true)))->toThrow(ContractViolation::class);
})->with(['secret', 'password']);

it('rejects incompatible comparison and summary types instead of relying on database coercion', function () {
    foreach ([
        ['name', 'gt', (object) ['kind' => 'text', 'value' => 'a']],
        ['amount', 'eq', (object) ['kind' => 'text', 'value' => '10']],
        ['accepted', 'eq', (object) ['kind' => 'decimal', 'value' => '0']],
        ['upload', 'eq', (object) ['kind' => 'text', 'value' => 'url']],
    ] as [$field, $operator, $value]) {
        $query = F::query(['fields' => ['name'], 'filters' => [(object) ['field_id' => $field, 'operator' => $operator, 'value' => $value]]]);
        expect(fn () => $this->safeValidator->input('submissions.query', $query, F::selection(['name', 'amount', 'accepted', 'upload'])))->toThrow(ContractViolation::class);
    }
    $summary = (object) ['workspace_id' => 12, 'form_id' => 42, 'status' => 'completed', 'filters' => [], 'group_by' => [], 'metrics' => [(object) ['kind' => 'sum', 'field_id' => 'name']], 'limit' => 10];
    expect(fn () => $this->safeValidator->input('submissions.analytics', $summary, F::selection()))->toThrow(ContractViolation::class);
});

it('permits bounded draft fields without silently broadening a field-limited connection', function () {
    $add = F::draft([
        (object) ['kind' => 'add', 'field' => (object) ['id' => 'new_field', 'type' => 'text', 'name' => 'New'], 'before_field_id' => 'name'],
        (object) ['kind' => 'move', 'field_id' => 'new_field', 'before_field_id' => null],
    ]);
    expect(fn () => $this->safeValidator->input('forms.fields.draft', $add, F::selection()))->toThrow(ContractViolation::class);
    expect($this->safeValidator->input('forms.fields.draft', $add, F::selection(mayAdd: true)))->toEqual($add);
    $add->changes[0]->field->secret_input = true;
    expect(fn () => $this->safeValidator->input('forms.fields.draft', $add, F::selection(mayAdd: true)))->toThrow(ContractViolation::class);
    unset($add->changes[0]->field->secret_input);
    $add->changes[0]->field->prefill = 'SECRET_CANARY';
    expect(fn () => $this->safeValidator->input('forms.fields.draft', $add, F::selection(mayAdd: true)))->toThrow(ContractViolation::class);
});

it('rejects duplicate or unsupported draft edits and cannot relabel a consequential field type as direct', function () {
    $cases = [
        [(object) ['kind' => 'update', 'field_id' => 'name', 'patch' => (object) []]],
        [(object) ['kind' => 'remove', 'field_id' => 'signature']],
        [(object) ['kind' => 'move', 'field_id' => 'name', 'before_field_id' => 'name']],
        [(object) ['kind' => 'add', 'field' => (object) ['id' => 'name', 'name' => 'Duplicate', 'type' => 'text'], 'before_field_id' => null]],
        [(object) ['kind' => 'add', 'field' => (object) ['id' => 'choice2', 'name' => 'Choice', 'type' => 'select', 'options' => [(object) ['id' => 'x', 'name' => 'X'], (object) ['id' => 'x', 'name' => 'Y']]], 'before_field_id' => null]],
    ];
    foreach ($cases as $changes) {
        expect(fn () => $this->safeValidator->input('forms.fields.draft', F::draft($changes), F::selection(['name', 'signature'], mayAdd: true)))->toThrow(ContractViolation::class);
    }
});

it('rejects gated settings and deliberately unimplemented rich/URL semantics', function ($setting, $value) {
    expect(fn () => $this->safeValidator->input('forms.settings.draft', F::draft([(object) ['setting' => $setting, 'value' => $value]]), F::selection()))->toThrow(ContractViolation::class);
})->with([
    ['set_experience.use_captcha', false],
    ['set_experience.require_signer_identity_verification', false],
    ['set_privacy.enable_ip_tracking', true],
    ['set_success_page.redirect_url', 'https://example.test'],
    ['set_success_page.submitted_text', '<p>hello</p>'],
    ['password', 'SECRET_CANARY'],
    ['set_branding.color', 'red'],
    ['set_branding.no_branding', 'true'],
]);

it('validates formulas with the canonical grammar and explicit reference authority', function ($formula) {
    expect(fn () => $this->safeValidator->input('forms.calculations.draft', F::draft([(object) ['field_id' => 'total', 'formula' => $formula]]), F::selection()))->toThrow(ContractViolation::class);
})->with(['SUM({amount})', '{ungranted} + 1', '{total} + 1', '1 / 0', '{amount} {amount}', 'phpinfo()', str_repeat('1+', 512).'1']);

it('validates outputs, binds requested selections and rejects secret or success-shaped substitutions', function () {
    $selection = F::selection();
    $projected = (new SubmissionProjector($this->safeRegistry))->submission(F::submission(), F::properties(), [], $selection, ['name', 'amount']);
    $page = F::envelope('submissions.query', (object) ['items' => [$projected], 'next_cursor' => null]);
    $valid = $this->safeValidator->output('submissions.query', $page, $selection, F::query());
    expect($valid->data->items)->toHaveCount(1);
    $page->data->items[0]->token = 'SECRET_CANARY';
    expect(fn () => $this->safeValidator->output('submissions.query', $page, $selection))->toThrow(ContractViolation::class);
    unset($page->data->items[0]->token);
    $page->data->items[0]->fields = [];
    expect(fn () => $this->safeValidator->output('submissions.query', $page, $selection, F::query()))->toThrow(ContractViolation::class);
    $page->data->items[0]->fields = $valid->data->items[0]->fields;
    $page->data->items[0]->workspace_id = 13;
    expect(fn () => $this->safeValidator->output('submissions.query', $page, $selection))->toThrow(ContractViolation::class);
});

it('validates revision, idempotency and actual changed fields on saved versus unchanged receipts', function () {
    $input = F::draft([(object) ['kind' => 'update', 'field_id' => 'name', 'patch' => (object) ['name' => 'New']]]);
    $envelope = new ResultEnvelope($this->safeRegistry, $this->safeValidator);
    $receipt = $envelope->make('forms.fields.draft', 'saved', F::saved(), F::selection(), $input);
    expect($receipt->state)->toBe('saved')->and($receipt->data->revision)->toBe(8);
    foreach ([
        ['revision', 7], ['previous_revision', 6], ['idempotency_key', F::OTHER_UUID],
        ['changed_field_ids', ['amount']], ['changed_settings', ['set_privacy.enable_ip_tracking']],
        ['generated_ids', [(object) ['reference' => 'invented', 'id' => 'unselected']]],
    ] as [$key, $value]) {
        $data = F::saved();
        $data->{$key} = $value;
        expect(fn () => $envelope->make('forms.fields.draft', 'saved', $data, F::selection(), $input))->toThrow(ContractViolation::class);
    }
    $unchanged = F::saved();
    $unchanged->revision = 7;
    $unchanged->etag = '"form-42-v7"';
    $unchanged->status = 'no_op';
    $unchanged->changed_field_ids = [];
    expect($envelope->make('forms.fields.draft', 'unchanged', $unchanged, F::selection(), $input)->state)->toBe('unchanged');
    expect(fn () => $envelope->make('forms.fields.draft', 'saved', $unchanged, F::selection(), $input))->toThrow(ContractViolation::class);
});

it('uses explicit not-executed approvals instead of claiming a consequential export completed', function () {
    $args = (object) [
        'workspace_id' => 12, 'form_id' => 42, 'expected_revision' => 7, 'idempotency_key' => F::UUID,
        'selection' => (object) ['kind' => 'ids', 'submission_ids' => [123], 'order' => []], 'fields' => ['name'], 'status' => 'completed', 'format' => 'csv',
    ];
    $data = (object) [
        'workspace_id' => 12, 'form_id' => 42, 'approval_id' => F::UUID,
        'expires_at' => '2026-04-02T12:05:00Z', 'effect' => 'not_executed',
        'continuation' => 'fresh_confirmation_in_formy', 'selection_count' => 1, 'field_ids' => ['name'],
    ];
    $result = F::envelope('submissions.export', $data, 'awaiting_approval');
    expect($this->safeValidator->output('submissions.export', $result, F::selection(), $args)->state)->toBe('awaiting_approval');
    $result->state = 'saved';
    expect(fn () => $this->safeValidator->output('submissions.export', $result, F::selection(), $args))->toThrow(ContractViolation::class);
    $result->state = 'awaiting_approval';
    $data->selection_count = 2;
    expect(fn () => $this->safeValidator->output('submissions.export', $result, F::selection(), $args))->toThrow(ContractViolation::class);
});

it('rejects invented job completion, unbounded outcomes and raw provider errors', function () {
    $args = (object) ['operation_id' => F::UUID];
    $envelope = F::envelope('operations.result', F::job());
    expect($this->safeValidator->output('operations.result', $envelope, arguments: $args)->data->state)->toBe('succeeded');
    foreach ([['completed', 0], ['failed', 1], ['provider_error', 'SECRET_CANARY'], ['outcomes', array_fill(0, 101, (object) ['item_id' => 123, 'state' => 'failed', 'code' => 'provider_failure'])]] as [$key, $value]) {
        $job = F::job();
        $job->{$key} = $value;
        expect(fn () => $this->safeValidator->output('operations.result', F::envelope('operations.result', $job), arguments: $args))->toThrow(ContractViolation::class);
    }
});

it('validates actual aggregate denominators and request-bound groups and metrics', function () {
    $args = (object) [
        'workspace_id' => 12, 'form_id' => 42, 'status' => 'completed', 'filters' => [],
        'group_by' => [], 'metrics' => [(object) ['kind' => 'count', 'field_id' => 'amount']], 'limit' => 5,
    ];
    $data = (object) [
        'workspace_id' => 12, 'form_id' => 42, 'status' => 'completed', 'source' => 'actual_submissions',
        'timezone' => 'UTC', 'groups' => [(object) ['keys' => [], 'metrics' => [(object) [
            'kind' => 'count', 'field_id' => 'amount', 'value' => '3', 'denominator' => 5,
        ]]]], 'truncated' => false,
    ];
    $envelope = F::envelope('submissions.analytics', $data);
    expect($this->safeValidator->output('submissions.analytics', $envelope, F::selection(), $args)->data->source)->toBe('actual_submissions');
    foreach (['6', '-1', '1.5', null] as $invalidCount) {
        $data->groups[0]->metrics[0]->value = $invalidCount;
        expect(fn () => $this->safeValidator->output('submissions.analytics', $envelope, F::selection(), $args))->toThrow(ContractViolation::class);
    }
    $data->groups[0]->metrics[0]->value = '3';
    $data->groups[0]->metrics[0]->field_id = 'name';
    expect(fn () => $this->safeValidator->output('submissions.analytics', $envelope, F::selection(), $args))->toThrow(ContractViolation::class);
});

it('offers shape-only preflight without turning absence of field authorization into a wildcard', function () {
    $raw = (object) ['workspace_id' => 12, 'form_id' => 42];
    expect($this->safeValidator->inputShape('forms.read', $raw))->toEqual($raw)->not->toBe($raw);
    expect(fn () => $this->safeValidator->input('forms.read', $raw))->toThrow(ContractViolation::class);
    $raw->password = 'SECRET_CANARY';
    expect(fn () => $this->safeValidator->inputShape('forms.read', $raw))->toThrow(ContractViolation::class);
    $draft = F::draft([(object) ['kind' => 'remove', 'field_id' => 'name']], ['expected_revision' => 6]);
    try {
        $this->safeValidator->input('forms.fields.draft', $draft, F::selection());
        $this->fail('Expected a stale revision conflict.');
    } catch (ContractViolation $error) {
        expect($error->errorCode->value)->toBe('conflict');
    }
});

it('can represent an authorized empty read collection without a synthetic workspace-wide or form target', function (string $operation, stdClass $arguments) {
    $input = $this->safeValidator->input($operation, $arguments);
    $result = $this->safeValidator->output($operation, F::envelope($operation, (object) [
        'items' => [], 'next_cursor' => null,
    ]), arguments: $input);

    expect($result->state)->toBe('read')
        ->and($result->data->items)->toBe([])
        ->and($result->data->next_cursor)->toBeNull()
        ->and($this->safeRegistry->get($operation)->requiresFields)->toBeFalse();
})->with([
    ['forms.list', (object) ['workspace_id' => 12, 'limit' => 10, 'cursor' => null]],
    ['workspaces.read', (object) ['limit' => 10, 'cursor' => null]],
]);

it('does not conflate accepted with delivered or allow impossible job counters and aliases', function () {
    $job = F::job();
    $job->state = 'accepted';
    $job->accepted = 1;
    $job->completed = 0;
    $job->outcomes = [(object) ['item_id' => 1, 'state' => 'accepted', 'code' => null]];
    expect($this->safeValidator->output('operations.status', F::envelope('operations.status', $job))->data->completed)->toBe(0);
    foreach ([
        ['operation_type', 'submission_export'], ['operation_version', 2], ['completed', 1],
        ['outcomes', [(object) ['item_id' => 1, 'state' => 'delivered', 'code' => null]]],
        ['outcomes', [(object) ['item_id' => 2, 'state' => 'accepted', 'code' => null]]],
        ['outcomes', [(object) ['item_id' => 1, 'state' => 'failed', 'code' => null]]],
        ['state', 'succeeded'],
    ] as [$key, $value]) {
        $invalid = clone $job;
        $invalid->{$key} = $value;
        expect(fn () => $this->safeValidator->output('operations.status', F::envelope('operations.status', $invalid)))->toThrow(ContractViolation::class);
    }
});

it('preserves partial success after cancellation without counting cancelled items as failed', function (string $operation, bool $truncated) {
    $job = F::job();
    $job->state = 'partially_succeeded';
    $job->completed = $truncated ? 100 : 1;
    $job->total = $job->completed + 1;
    $job->cancel_requested = true;
    $job->outcomes = array_map(
        fn (int $id) => (object) ['item_id' => $id, 'state' => 'succeeded', 'code' => null],
        range(1, $job->completed),
    );
    if (! $truncated) {
        $job->outcomes[] = (object) ['item_id' => $job->total, 'state' => 'cancelled', 'code' => 'cancelled'];
    }
    $job->outcomes_truncated = $truncated;
    $result = $this->safeValidator->output($operation, F::envelope($operation, $job), arguments: (object) ['operation_id' => F::UUID]);

    expect($result->data->state)->toBe('partially_succeeded')
        ->and($result->data->failed)->toBe(0)
        ->and($result->data->completed)->toBe($job->completed)
        ->and($result->data->outcomes_truncated)->toBe($truncated);
})->with([
    ['operations.status', false],
    ['operations.result', false],
    ['operations.status', true],
    ['operations.result', true],
]);

it('keeps partial success distinct from completion, acceptance and uncertainty', function () {
    $job = F::job();
    $job->state = 'partially_succeeded';
    $job->total = 2;
    $job->failed = 1;
    $job->outcomes[] = (object) ['item_id' => 2, 'state' => 'failed', 'code' => 'provider_failure'];
    expect($this->safeValidator->output('operations.result', F::envelope('operations.result', $job))->data->failed)->toBe(1);

    foreach ([
        ['completed' => 1, 'failed' => 0, 'cancel_requested' => false],
        ['completed' => 0, 'failed' => 0, 'cancel_requested' => true],
        ['completed' => 2, 'failed' => 0, 'cancel_requested' => true],
        ['completed' => 1, 'failed' => 0, 'accepted' => 1, 'cancel_requested' => true],
        ['completed' => 1, 'failed' => 0, 'uncertain' => 1, 'cancel_requested' => true],
    ] as $overrides) {
        $invalid = (object) array_replace((array) $job, ['outcomes' => []], $overrides);
        expect(fn () => $this->safeValidator->output('operations.result', F::envelope('operations.result', $invalid)))
            ->toThrow(ContractViolation::class);
    }
});

it('rejects repeated-item query quantifiers until their query units have an explicit executable contract', function () {
    $selection = F::selection(['name', 'lines', 'lines::amount']);
    $input = F::query(['fields' => ['lines::amount'], 'filters' => [(object) ['field_id' => 'lines::amount', 'operator' => 'is_null']]]);
    expect(fn () => $this->safeValidator->input('submissions.query', $input, $selection))->toThrow(ContractViolation::class);
    $input->filters = [];
    expect($this->safeValidator->input('submissions.query', $input, $selection)->fields)->toBe(['lines::amount']);
});

it('includes the separately validated safe error envelope in advertised output schemas', function () {
    foreach ($this->safeRegistry->all() as $operation) {
        $alternatives = $operation->outputJsonSchema()['oneOf'];
        $error = $alternatives[array_key_last($alternatives)];
        expect($error['properties']->kind['enum'])->toBe(['error'])
            ->and($error['additionalProperties'])->toBeFalse();
    }
});
