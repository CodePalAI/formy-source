<?php

use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use App\Service\Mcp\Schemas\SafeContractValidator;
use App\Service\Mcp\Submissions\SubmissionReadFields;
use Tests\Helpers\McpOAuth;

beforeEach(function () {
    McpOAuth::configure();
    [$this->submissionActor, $this->submissionBrowser] = McpOAuth::login();
    $this->submissionWorkspace = $this->createUserWorkspace($this->submissionActor);
    $this->submissionForm = $this->createForm($this->submissionActor, $this->submissionWorkspace);
    $this->submissionFields = new SubmissionReadFields(new SafeContractValidator(OperationSchemaRegistry::application()));
    $this->submissionInput = (object) [
        'workspace_id' => $this->submissionWorkspace->id, 'form_id' => $this->submissionForm->id,
        'status' => 'completed', 'fields' => ['shown'], 'filters' => [],
        'order' => [], 'limit' => 10, 'cursor' => null,
    ];
    $this->submissionAuthority = function (array $grants, array $fieldIds) {
        $tokens = McpOAuth::tokens(McpOAuth::client(), $this->submissionBrowser, [
            'account_grants' => [],
            'workspaces' => [[
                'workspace_id' => $this->submissionWorkspace->id, 'grants' => $grants,
                'forms' => [['form_id' => $this->submissionForm->id, 'field_ids' => $fieldIds]],
            ]],
        ], ['scope' => 'mcp:use '.implode(' ', $grants)]);

        return McpOAuth::context($tokens['access_token']);
    };
});

it('requires data and sensitive authority for every respondent read even before any matching rows exist', function () {
    foreach ([['submissions.read'], ['data.sensitive.read']] as $grants) {
        $credential = ($this->submissionAuthority)($grants, ['shown']);
        try {
            $this->submissionFields->assertBounds($credential, 'submissions.query', $this->submissionInput);
            $this->fail('Expected both canonical grants.');
        } catch (ContractViolation $failure) {
            expect($failure->errorCode)->toBe(ErrorCode::Forbidden);
        }
    }
    $credential = ($this->submissionAuthority)(['submissions.read', 'data.sensitive.read'], ['shown']);
    expect($this->submissionFields->assertBounds($credential, 'submissions.query', $this->submissionInput))->toBe(['shown']);
});

it('reads no response value from a form consented with an empty field list', function () {
    // The consent page sends field_ids: [] for a form ticked without fields; it means no field, never every field.
    $credential = ($this->submissionAuthority)(['submissions.read', 'data.sensitive.read'], []);
    expect(fn () => $this->submissionFields->assertBounds($credential, 'submissions.query', $this->submissionInput))
        ->toThrow(ContractViolation::class);
});

it('includes query-only and hierarchical references in the exact consent intersection', function (string $use) {
    $credential = ($this->submissionAuthority)(['submissions.read', 'data.sensitive.read'], ['shown', 'lines::old']);
    $input = clone $this->submissionInput;
    match ($use) {
        'filter' => $input->filters = [(object) ['field_id' => 'ungranted', 'operator' => 'is_null']],
        'sort' => $input->order = [(object) ['field_id' => 'ungranted', 'direction' => 'asc']],
        'historical-child' => $input->fields = ['lines::old'],
    };
    expect(fn () => $this->submissionFields->assertBounds($credential, 'submissions.query', $input))->toThrow(ContractViolation::class);
})->with(['filter', 'sort', 'historical-child']);

it('requires aggregate and sensitive bounds for groups and every count denominator reference', function (string $use) {
    $credential = ($this->submissionAuthority)(['submissions.aggregate', 'data.sensitive.read'], ['shown']);
    $input = (object) [
        'workspace_id' => $this->submissionWorkspace->id, 'form_id' => $this->submissionForm->id,
        'status' => 'completed', 'filters' => [], 'group_by' => [],
        'metrics' => [(object) ['kind' => 'count', 'field_id' => 'shown']], 'limit' => 10,
    ];
    expect($this->submissionFields->assertBounds($credential, 'submissions.analytics', $input))->toBe(['shown']);
    match ($use) {
        'group' => $input->group_by = ['ungranted'],
        'count' => $input->metrics = [(object) ['kind' => 'count', 'field_id' => 'ungranted']],
        'missing' => $input->metrics = [(object) ['kind' => 'missing', 'field_id' => 'ungranted']],
        'null' => $input->metrics = [(object) ['kind' => 'null', 'field_id' => 'ungranted']],
    };
    expect(fn () => $this->submissionFields->assertBounds($credential, 'submissions.analytics', $input))->toThrow(ContractViolation::class);
})->with(['group', 'count', 'missing', 'null']);

it('conceals ungranted workspace and form contexts without querying their existence', function () {
    $credential = ($this->submissionAuthority)(['submissions.read', 'data.sensitive.read'], ['shown']);
    foreach (['workspace_id', 'form_id'] as $key) {
        $input = clone $this->submissionInput;
        $input->{$key}++;
        try {
            $this->submissionFields->assertBounds($credential, 'submissions.query', $input);
            $this->fail('Expected a concealed scope failure.');
        } catch (ContractViolation $failure) {
            expect($failure->errorCode)->toBe(ErrorCode::NotFound);
        }
    }
});

it('allows only explicit content-free record counts without response-value sensitivity authority', function () {
    $credential = ($this->submissionAuthority)(['submissions.aggregate'], ['shown']);
    $input = (object) [
        'workspace_id' => $this->submissionWorkspace->id, 'form_id' => $this->submissionForm->id,
        'status' => 'completed', 'filters' => [], 'group_by' => [],
        'metrics' => [(object) ['kind' => 'records']], 'limit' => 1,
        'created_at' => (object) ['from' => '2026-01-01T00:00:00+03:00'],
    ];
    expect($this->submissionFields->assertBounds($credential, 'submissions.analytics', $input))->toBe([]);
    $input->metrics = [(object) ['kind' => 'count', 'field_id' => 'shown']];
    expect(fn () => $this->submissionFields->assertBounds($credential, 'submissions.analytics', $input))->toThrow(ContractViolation::class);
});
