<?php

use App\Service\Forms\RepeaterSchema;
use App\Service\Forms\RepeaterSnapshot;
use App\Service\Mcp\Projections\FieldDefinition;
use App\Service\Mcp\Projections\FieldSelection;
use App\Service\Mcp\Projections\MetadataProjector;
use App\Service\Mcp\Projections\SubmissionProjector;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorEnvelope;
use App\Service\Mcp\Schemas\ResultEnvelope;
use App\Service\Mcp\Schemas\SafeContractValidator;
use Tests\Helpers\McpSafeFixtures as F;

beforeEach(function () {
    $this->projectionRegistry = F::registry();
    $this->metadataProjector = new MetadataProjector($this->projectionRegistry);
    $this->submissionProjector = new SubmissionProjector($this->projectionRegistry);
});

it('labels a later repeater child as a current fallback only when the historical value is genuinely missing', function () {
    $row = F::submission();
    $row['data']['lines'] = [[]];
    $row['meta'] = [RepeaterSnapshot::META_KEY => ['version' => RepeaterSnapshot::VERSION, 'groups' => [
        'lines' => ['name' => 'Original group name', 'fields' => []],
    ]]];
    $selection = F::selection(['lines', 'lines::amount']);
    $result = $this->submissionProjector->submission($row, F::properties(), [], $selection, ['lines::amount']);
    expect($result->fields[0]->name)->toBe('Original group name')
        ->and($result->fields[0]->provenance)->toBe('submission_snapshot')
        ->and($result->fields[0]->value->rows[0]->fields[0]->provenance)->toBe('current_fallback')
        ->and($result->fields[0]->value->rows[0]->fields[0]->value)->toEqual((object) ['kind' => 'missing']);
    $row['data']['lines'][0]['amount'] = '12';
    expect(fn () => $this->submissionProjector->submission($row, F::properties(), [], $selection, ['lines::amount']))
        ->toThrow(ContractViolation::class);
});

it('projects context from safe identifiers and explicit consent without credential or membership-stamp leaks', function () {
    $identifiers = [
        'user_id' => 1, 'client_id' => F::UUID, 'connection_id' => F::OTHER_UUID,
        'consent_version' => 2, 'policy_version' => 1,
        'principal_id' => F::UUID, 'consent_id' => F::UUID, 'token' => 'SECRET_CANARY',
    ];
    $bounds = [
        'account_grants' => ['context.read'],
        'workspaces' => [
            ['workspace_id' => 12, 'grants' => ['workspaces.read'], 'forms' => null, 'membership_stamp' => 'SECRET_CANARY'],
            ['workspace_id' => 13, 'grants' => ['forms.metadata.read'], 'forms' => [
                ['form_id' => 42, 'field_ids' => null, 'membership_id' => 'SECRET_CANARY'],
                ['form_id' => 43, 'field_ids' => []],
                ['form_id' => 44, 'field_ids' => ['name']],
            ]],
        ],
    ];
    $data = $this->metadataProjector->context($identifiers, $bounds);
    expect(array_keys(get_object_vars($data)))->toBe(['user_id', 'client_id', 'connection_id', 'consent_version', 'policy_version', 'account_grants', 'workspaces'])
        ->and($data->workspaces[0]->forms)->toBeNull()
        ->and($data->workspaces[1]->forms[0]->field_ids)->toBeNull()
        ->and($data->workspaces[1]->forms[1]->field_ids)->toBe([])
        ->and(json_encode($data))->not->toContain('SECRET_CANARY', 'token', 'membership', 'principal_id');
    unset($bounds['workspaces'][0]['forms']);
    expect(fn () => $this->metadataProjector->context($identifiers, $bounds))->toThrow(ContractViolation::class);
});

it('returns bounded exact workspace, form, history and integration metadata only', function () {
    $workspace = $this->metadataProjector->workspace(['id' => 12, 'name' => 'Workspace', 'role' => 'readonly', 'smtp_password' => 'SECRET_CANARY']);
    $summary = $this->metadataProjector->formSummary(F::form());
    $history = $this->metadataProjector->history([
        'id' => 5, 'form_id' => 42, 'created_at' => F::TIME, 'creator_id' => null,
        'snapshot' => ['password' => 'SECRET_CANARY'], 'creator_email' => 'SECRET_CANARY',
    ]);
    $integration = $this->metadataProjector->integration([
        'id' => 9, 'form_id' => 42, 'integration_id' => 'make', 'status' => 'active',
        'data' => ['url' => 'SECRET_CANARY'], 'logic' => 'SECRET_CANARY', 'oauth_id' => 'SECRET_CANARY',
    ]);
    expect($workspace)->toEqual((object) ['workspace_id' => 12, 'name' => 'Workspace', 'role' => 'readonly'])
        ->and($summary->form_id)->toBe(42)
        ->and($history)->toEqual((object) ['version_id' => 5, 'form_id' => 42, 'created_at' => F::TIME, 'creator_id' => null])
        ->and($integration)->toEqual((object) ['integration_id' => 9, 'form_id' => 42, 'integration_type' => 'make', 'status' => 'active'])
        ->and(json_encode([$workspace, $summary, $history, $integration]))->not->toContain('SECRET_CANARY', 'snapshot', 'oauth_id');
    expect($this->metadataProjector->integration([
        'id' => 10, 'form_id' => 42, 'integration_id' => 'google_sheets_v2', 'status' => 'inactive',
    ])->integration_type)->toBe('google_sheets');
});

it('validates all first-seven read envelope output contracts without application boot or database access', function () {
    $results = new ResultEnvelope($this->projectionRegistry, new SafeContractValidator($this->projectionRegistry));
    $selection = F::selection(['name']);
    $page = fn ($data) => (object) ['items' => [$data], 'next_cursor' => null];
    $cases = [
        ['context.current', (object) [], $this->metadataProjector->context([
            'user_id' => 1, 'client_id' => F::UUID, 'connection_id' => F::OTHER_UUID, 'consent_version' => 1, 'policy_version' => 1,
        ], ['account_grants' => [], 'workspaces' => []])],
        ['workspaces.read', (object) ['limit' => 1, 'cursor' => null], $page($this->metadataProjector->workspace(['id' => 12, 'name' => 'Workspace', 'role' => 'admin']))],
        ['forms.list', (object) ['workspace_id' => 12, 'limit' => 1, 'cursor' => null], $page($this->metadataProjector->formSummary(F::form()))],
        ['forms.read', (object) ['workspace_id' => 12, 'form_id' => 42], $this->metadataProjector->form(F::form(), F::properties(), $selection)],
        ['forms.fields.inspect', (object) ['workspace_id' => 12, 'form_id' => 42], (object) ['workspace_id' => 12, 'form_id' => 42, 'fields' => $this->metadataProjector->fields(F::properties(), $selection)]],
        ['forms.history.read', (object) ['workspace_id' => 12, 'form_id' => 42, 'limit' => 1, 'cursor' => null], $page($this->metadataProjector->history(['id' => 5, 'form_id' => 42, 'created_at' => F::TIME, 'creator_id' => 1]))],
        ['integrations.read', (object) ['workspace_id' => 12, 'form_id' => 42, 'limit' => 1, 'cursor' => null], $page($this->metadataProjector->integration(['id' => 1, 'form_id' => 42, 'integration_id' => 'make', 'status' => 'active']))],
    ];
    foreach ($cases as [$id, $arguments, $data]) {
        expect($results->make($id, 'read', $data, $selection, $arguments)->data)->toEqual($data);
    }
});

it('projects safe form definitions with only selected current and archived child metadata', function () {
    $selection = F::selection(['name', 'lines', 'lines::amount', 'lines::old']);
    $data = $this->metadataProjector->form(F::form(), F::properties(), $selection);
    $fields = array_column($data->fields, null, 'field_id');
    expect($data->projection)->toBe('safe_definition_v1')
        ->and(array_keys($fields))->toBe(['lines', 'name'])
        ->and(array_column($fields['lines']->children, 'field_id'))->toBe(['lines::amount', 'lines::old'])
        ->and($fields['lines']->children[1]->provenance)->toBe('archived_definition')
        ->and(json_encode($data))->not->toContain('SECRET_CANARY', 'secret_input', 'prefill', 'custom_code', 'password')
        ->and(array_column($data->settings, 'setting'))->toContain('set_branding.color');
    $wrongRevision = F::form();
    $wrongRevision['revision'] = 8;
    expect(fn () => $this->metadataProjector->form($wrongRevision, F::properties(), $selection))->toThrow(ContractViolation::class);
    expect(fn () => $this->metadataProjector->form(F::form(), [], $selection))->toThrow(ContractViolation::class);
});

it('preserves actual values, missing versus null and historical removed top-level field provenance', function () {
    $data = F::submission();
    $data['data']['name'] = '';
    $data['data']['total'] = null;
    $data['data']['removed'] = 'Past answer';
    $selection = F::selection(['name', 'amount', 'total', 'accepted', 'day', 'removed']);
    $result = $this->submissionProjector->submission(
        $data,
        F::properties(),
        [F::field('removed')],
        $selection,
        ['name', 'amount', 'total', 'accepted', 'day', 'removed'],
    );
    $fields = array_column($result->fields, null, 'field_id');
    expect($fields['name']->value)->toEqual((object) ['kind' => 'text', 'value' => ''])
        ->and($fields['amount']->value)->toEqual((object) ['kind' => 'decimal', 'value' => '12.5'])
        ->and($fields['total']->value)->toEqual((object) ['kind' => 'null'])
        ->and($fields['accepted']->value)->toEqual((object) ['kind' => 'boolean', 'value' => false])
        ->and($fields['day']->value)->toEqual((object) ['kind' => 'missing'])
        ->and($fields['removed']->provenance)->toBe('archived_definition')
        ->and($fields['removed']->value->value)->toBe('Past answer')
        ->and(json_encode($result))->not->toContain('SECRET_CANARY', 'token');
});

it('uses historical repeater snapshots and group-local IDs without leaking other children or metadata', function () {
    $snapshotGroup = F::field('lines', 'repeater', ['name' => 'Historical group', 'repeater' => ['fields' => [
        F::field('amount', 'number', ['name' => 'Historical amount']),
        F::field('note', 'text', ['name' => 'Historical note']),
        F::field('old', 'text', ['name' => 'Historical removed']),
    ]]]);
    $meta = ['repeaters' => RepeaterSnapshot::capture([$snapshotGroup]), 'signing' => ['proof' => 'SECRET_CANARY']];
    $selection = F::selection(['lines', 'lines::amount', 'lines::note', 'lines::old', 'other_lines', 'other_lines::amount']);
    $result = $this->submissionProjector->submission(
        F::submission(['meta' => $meta]),
        F::properties(),
        [],
        $selection,
        ['lines::amount', 'lines::note', 'lines::old'],
    );
    $group = $result->fields[0];
    expect($group->name)->toBe('Historical group')
        ->and($group->provenance)->toBe('submission_snapshot')
        ->and(array_column($group->value->rows[0]->fields, 'name'))->toBe(['Historical amount', 'Historical note', 'Historical removed'])
        ->and(array_column($group->value->rows[0]->fields, 'field_id'))->toBe(['lines::amount', 'lines::note', 'lines::old'])
        ->and($group->value->rows[0]->fields[1]->value->kind)->toBe('null')
        ->and(json_encode($result))->not->toContain('SECRET_CANARY', 'other_lines', 'ungranted', 'signing');
    $result->fields[0]->value->rows[0]->fields[0]->field_id = 'other_lines::amount';
    expect(fn () => (new SafeContractValidator($this->projectionRegistry))->output('submissions.detail', F::envelope('submissions.detail', $result), $selection))->toThrow(ContractViolation::class);
});

it('explicitly marks current repeater fallback and never fabricates missing child schema', function () {
    $result = $this->submissionProjector->submission(
        F::submission(),
        F::properties(),
        [],
        F::selection(['lines', 'lines::amount']),
        ['lines::amount'],
    );
    expect($result->fields[0]->provenance)->toBe('current_fallback')
        ->and($result->fields[0]->value->rows[0]->fields[0]->provenance)->toBe('current_fallback');
    $meta = ['repeaters' => ['version' => 1, 'groups' => ['lines' => ['name' => 'Historical', 'fields' => []]]]];
    expect(fn () => $this->submissionProjector->submission(
        F::submission(['meta' => $meta]),
        F::properties(),
        [],
        F::selection(['lines', 'lines::amount']),
        ['lines::amount'],
    ))->toThrow(ContractViolation::class);
    $meta['repeaters']['version'] = 2;
    expect(fn () => $this->submissionProjector->submission(
        F::submission(['meta' => $meta]),
        F::properties(),
        [],
        F::selection(['lines']),
        ['lines'],
    ))->toThrow(ContractViolation::class);
});

it('returns only authorized opaque artifact references for uploads including URL-upload and signature fields', function () {
    $selection = F::selection(['upload', 'signature']);
    expect(fn () => $this->submissionProjector->submission(F::submission(), F::properties(), [], $selection, ['upload']))->toThrow(ContractViolation::class);
    $data = $this->submissionProjector->submission(F::submission(), F::properties(), [], $selection, ['upload', 'signature'], [
        'upload' => [F::UUID], 'signature' => [F::OTHER_UUID],
    ]);
    expect($data->fields[0]->value)->toEqual((object) ['kind' => 'artifacts', 'artifact_ids' => [F::UUID]])
        ->and(json_encode($data))->not->toContain('SECRET_CANARY', 'storage.invalid', 'data:image', 'base64');
    expect(fn () => $this->submissionProjector->submission(F::submission(), F::properties(), [], $selection, ['upload'], [
        'upload' => ['https://storage.invalid/private?secret=SECRET_CANARY'],
    ]))->toThrow(ContractViolation::class);
});

it('can explicitly redact unavailable artifact capabilities without inventing empty successful references', function () {
    $selection = F::selection(['upload', 'signature', 'name']);
    $data = $this->submissionProjector->submission(
        F::submission(),
        F::properties(),
        [],
        $selection,
        ['upload', 'signature', 'name'],
        redactUnavailableArtifacts: true,
    );
    expect($data->fields[0]->value)->toEqual((object) ['kind' => 'redacted', 'reason' => 'artifact_reference_unavailable'])
        ->and($data->fields[1]->value->kind)->toBe('redacted')
        ->and($data->fields[2]->value->kind)->toBe('text')
        ->and(json_encode($data))->not->toContain('SECRET_CANARY', 'storage.invalid', 'data:image', 'artifact_ids');
    $data->fields[2]->value = (object) ['kind' => 'redacted', 'reason' => 'artifact_reference_unavailable'];
    expect(fn () => (new SafeContractValidator($this->projectionRegistry))->output('submissions.detail', F::envelope('submissions.detail', $data), $selection))
        ->toThrow(ContractViolation::class);
});
it('does not return secret or unauthorized historical fields even with broad sensitive authority', function ($field) {
    $selection = F::selection([$field], allowSensitive: true);
    expect(fn () => $this->metadataProjector->fields(F::properties(), $selection))->toThrow(ContractViolation::class);
    expect(fn () => $this->submissionProjector->submission(F::submission(), F::properties(), [], $selection, [$field]))->toThrow(ContractViolation::class);
})->with(['secret', 'password']);

it('fails explicitly for malformed values, definitions, projections and scope instead of samples or silent coercion', function ($case) {
    $row = F::submission();
    $properties = F::properties();
    $ids = ['name', 'amount'];
    $selection = F::selection();
    match ($case) {
        'foreign-workspace' => $row['workspace_id'] = 13,
        'foreign-form' => $row['form_id'] = 43,
        'string-form-id' => $row['form_id'] = '42',
        'unknown-status' => $row['status'] = 'sample',
        'invalid-timestamp' => $row['created_at'] = 'yesterday',
        'object-answer' => $row['data']['name'] = (object) ['token' => 'SECRET_CANARY'],
        'numeric-overprecision' => $row['data']['amount'] = '1.1234567',
        'numeric-exponent' => $row['data']['amount'] = '1e99999999',
        'numeric-boolean' => $row['data']['amount'] = true,
        'numeric-infinity' => $row['data']['amount'] = INF,
        'too-much-text' => $row['data']['name'] = str_repeat('x', 4097),
        'duplicate-definition' => $properties[] = F::field('name'),
        'missing-definition' => $properties = [],
        'missing-field' => $ids = ['ungranted'],
        'secret-mislabelled' => $properties[0]['secret_input'] = true,
        'type-mislabelled' => $properties[0]['type'] = 'number',
        'unsafe-secret-flag' => $properties[0]['secret_input'] = 'false',
        'meta-object' => $row['meta'] = new stdClass(),
    };
    try {
        $this->submissionProjector->submission($row, $properties, [], $selection, $ids);
        $this->fail('Expected an explicit projection error.');
    } catch (ContractViolation $error) {
        expect(ErrorEnvelope::fromViolation($error)->kind)->toBe('error')
            ->and(json_encode(ErrorEnvelope::fromViolation($error)))->not->toContain('SECRET_CANARY', 'yesterday', 'ungranted', '1e99999999');
    }
})->with([
    'foreign-workspace', 'foreign-form', 'string-form-id', 'unknown-status', 'invalid-timestamp',
    'object-answer', 'numeric-overprecision', 'numeric-exponent', 'numeric-boolean', 'numeric-infinity',
    'too-much-text', 'duplicate-definition', 'missing-definition', 'missing-field', 'secret-mislabelled',
    'type-mislabelled', 'unsafe-secret-flag', 'meta-object',
]);

it('bounds repeater rows and validates real row objects instead of normalizing malformed data away', function () {
    foreach ([[['amount' => '1'], 'invalid row'], ['not' => 'a list'], array_fill(0, RepeaterSchema::ENTRIES_CEILING + 1, [])] as $rows) {
        $row = F::submission();
        $row['data']['lines'] = $rows;
        expect(fn () => $this->submissionProjector->submission(
            $row,
            F::properties(),
            [],
            F::selection(['lines', 'lines::amount']),
            ['lines::amount'],
        ))->toThrow(ContractViolation::class);
    }
    $properties = F::properties();
    $properties[11]['repeater']['fields'] = 'malformed';
    expect(fn () => $this->metadataProjector->fields($properties, F::selection(['lines'])))->toThrow(ContractViolation::class);
});

it('projects artifact metadata without locations, human identity or raw payloads', function () {
    $artifact = [
        'artifact_id' => F::UUID, 'workspace_id' => 12, 'form_id' => 42, 'media_type' => 'application/pdf', 'bytes' => 120,
        'created_at' => F::TIME, 'expires_at' => '2026-04-02T12:30:00Z', 'status' => 'available',
        'storage_path' => 'SECRET_CANARY', 'download_url' => 'SECRET_CANARY', 'filename' => 'SECRET_CANARY', 'signature' => 'SECRET_CANARY',
    ];
    $result = $this->metadataProjector->artifact($artifact);
    expect($result->artifact_id)->toBe(F::UUID)->and(json_encode($result))->not->toContain('SECRET_CANARY', 'url', 'path', 'filename');
    $artifact['expires_at'] = F::TIME;
    expect(fn () => $this->metadataProjector->artifact($artifact))->toThrow(ContractViolation::class);
});

it('keeps field identities typed and selections immutable, explicit and group-scoped', function () {
    $numeric = FieldDefinition::fromStored(['id' => '123', 'type' => 'text', 'name' => 'Legacy numeric ID']);
    $selection = new FieldSelection(12, 42, 7, [$numeric]);
    expect($selection->ids())->toBe(['123'])
        ->and($selection->field('123')->id)->toBe('123')
        ->and((new ReflectionClass($selection))->isReadOnly())->toBeTrue()
        ->and((new ReflectionClass($numeric))->isReadOnly())->toBeTrue();
    expect(fn () => new FieldSelection(12, 42, 7, [$numeric, $numeric]))->toThrow(InvalidArgumentException::class);
    expect(fn () => F::selection(['lines::amount'])->field('lines::amount'))->toThrow(ContractViolation::class);
    $reordered = new FieldSelection(12, 42, 7, [
        FieldDefinition::fromStored(F::field('amount', 'number')), FieldDefinition::fromStored(F::field('name')),
    ]);
    expect($reordered->fingerprint())->toBe(F::selection(['name', 'amount'])->fingerprint());
});

it('rejects identity-duplicate metadata pages and mixed-parent child metadata', function () {
    $validator = new SafeContractValidator($this->projectionRegistry);
    $one = $this->metadataProjector->workspace(['id' => 12, 'name' => 'Workspace', 'role' => 'admin']);
    $two = clone $one;
    $two->name = 'Different name for same ID';
    expect(fn () => $validator->output('workspaces.read', F::envelope('workspaces.read', (object) [
        'items' => [$one, $two], 'next_cursor' => null,
    ])))->toThrow(ContractViolation::class);
    $selection = F::selection(['lines', 'lines::amount', 'other_lines', 'other_lines::amount']);
    $fields = $this->metadataProjector->fields(F::properties(), $selection);
    $fields[0]->children[0]->field_id = 'other_lines::amount';
    expect(fn () => $validator->output('forms.fields.inspect', F::envelope('forms.fields.inspect', (object) [
        'workspace_id' => 12, 'form_id' => 42, 'fields' => $fields,
    ]), $selection))->toThrow(ContractViolation::class);
});

it('bounds cumulative historical repeater cells before constructing an oversized result', function () {
    $children = [];
    $descriptors = [FieldDefinition::fromStored(F::field('group', 'repeater'))];
    $selected = [];
    $entry = [];
    for ($i = 0; $i < 11; $i++) {
        $child = F::field('child'.$i);
        $children[] = $child;
        $descriptors[] = FieldDefinition::fromStored($child, groupId: 'group');
        $selected[] = 'group::child'.$i;
        $entry['child'.$i] = 'x';
    }
    $selection = new FieldSelection(12, 42, 7, $descriptors);
    $row = F::submission([
        'data' => ['group' => array_fill(0, 100, $entry)],
        'meta' => ['repeaters' => ['version' => 1, 'groups' => ['group' => ['name' => 'Group', 'fields' => $children]]]],
    ]);
    expect(fn () => $this->submissionProjector->submission(
        $row,
        [F::field('group', 'repeater')],
        [],
        $selection,
        $selected,
    ))->toThrow(ContractViolation::class);
});
