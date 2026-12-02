<?php

use App\Service\Mcp\Contracts\Classification;
use App\Service\Mcp\Runtime\McpApprovalContinuation;
use App\Service\Mcp\Runtime\McpOperationOutputContract;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\JobState;
use App\Service\Mcp\Schemas\Scalars;
use App\Service\Mcp\Schemas\ValueSchema;
use Tests\Helpers\McpContractSources;
use Tests\Helpers\McpSafeFixtures as F;

function mcpOutputReceipt(string $state = 'succeeded'): stdClass
{
    $receipt = F::job();
    $receipt->operation_type = 'forms.fields.draft';
    $receipt->state = $state;
    $receipt->artifact_ids = [];
    $receipt->completed = $receipt->failed = $receipt->accepted = $receipt->uncertain = 0;
    $receipt->outcomes = [];

    if (in_array($state, ['awaiting_approval', 'denied', 'stale'], true)) {
        $receipt->total = 0;

        return $receipt;
    }
    $effect = match ($state) {
        'partially_succeeded' => 'succeeded',
        'expired', 'revoked' => 'cancelled',
        default => $state,
    };
    $code = match ($state) {
        'failed' => 'provider_failure',
        'uncertain' => 'unknown_effect',
        'cancelled', 'expired', 'revoked' => $state,
        default => null,
    };
    $receipt->outcomes = [(object) ['item_id' => 1, 'state' => $effect, 'code' => $code]];
    match ($state) {
        'succeeded', 'delivered', 'partially_succeeded' => $receipt->completed = 1,
        'accepted' => $receipt->accepted = 1,
        'uncertain' => $receipt->uncertain = 1,
        'failed' => $receipt->failed = 1,
        'cancelled' => $receipt->cancel_requested = true,
        default => null,
    };
    if ($state === 'partially_succeeded') {
        $receipt->total = 2;
        $receipt->failed = 1;
        $receipt->outcomes[] = (object) ['item_id' => 2, 'state' => 'failed', 'code' => 'provider_failure'];
    }

    return $receipt;
}

beforeEach(function () {
    $this->operationMetadata = McpContractSources::registry();
    $this->continuations = new McpApprovalContinuation(
        'https://forms.example.test/app/',
        'https://forms.example.test',
        static fn (): int => 1775131200,
    );
    $this->outputContract = new McpOperationOutputContract(
        $this->operationMetadata->get('forms.fields.draft'),
        F::registry()->get('forms.fields.draft')->output,
        $this->continuations,
    );
    $this->savedResult = F::envelope('forms.fields.draft', F::saved(), 'saved');
    $this->approval = (object) [
        'approval_id' => F::OTHER_UUID,
        'expires_at' => '2026-04-02T12:05:00Z',
        'url' => 'https://forms.example.test/app/settings/mcp/approvals/'.F::OTHER_UUID.'#handoff='.str_repeat('a', 64),
    ];
});

it('preserves the exact detached domain envelope inside the actual ledger state', function () {
    $receipt = mcpOutputReceipt();
    $result = $this->outputContract->make($receipt, null, $this->savedResult);
    expect($result->state)->toBe('succeeded')
        ->and($result->data->receipt)->toEqual($receipt)->not->toBe($receipt)
        ->and($result->data->result)->toEqual($this->savedResult)->not->toBe($this->savedResult)
        ->and($result->data->result->state)->toBe('saved')
        ->and($result->data->approval)->toBeNull();
    $this->savedResult->data->revision = 99;
    expect($result->data->result->data->revision)->toBe(8);
});

it('retains unchanged domain outcomes without fabricating a changed form', function () {
    $unchanged = F::saved();
    $unchanged->revision = 7;
    $unchanged->changed_field_ids = [];
    $receipt = mcpOutputReceipt();
    $receipt->total = $receipt->completed = 0;
    $receipt->outcomes = [];
    $result = $this->outputContract->make($receipt, null, F::envelope('forms.fields.draft', $unchanged, 'unchanged'));
    expect($result->state)->toBe('succeeded')
        ->and($result->data->result->state)->toBe('unchanged')
        ->and($result->data->receipt->total)->toBe(0);
});

it('preserves every real ledger state rather than relabeling it saved or successful', function (JobState $state) {
    $pending = $state === JobState::AwaitingApproval;
    $result = $this->outputContract->make(
        mcpOutputReceipt($state->value),
        $pending ? $this->approval : null,
        in_array($state, [JobState::AwaitingApproval, JobState::Denied, JobState::Stale], true) ? null : $this->savedResult,
    );
    expect($result->state)->toBe($state->value)
        ->and($result->data->receipt->state)->toBe($state->value);
})->with(JobState::cases());

it('keeps a closed artifact result even when the generic receipt contains no artifact IDs', function () {
    $contract = new McpOperationOutputContract(
        $this->operationMetadata->get('submissions.export'),
        ValueSchema::object(['artifact_id' => Scalars::uuid(), 'state' => ValueSchema::enum(['pending', 'available'])]),
        $this->continuations,
    );
    $receipt = F::job();
    $receipt->artifact_ids = [];
    $domain = (object) ['artifact_id' => F::OTHER_UUID, 'state' => 'available'];
    $result = $contract->make($receipt, null, $domain);
    expect($result->data->receipt->artifact_ids)->toBe([])
        ->and($result->data->result)->toEqual($domain);
});

it('emits a finite closed object schema separate from existing native operation schemas', function () {
    $schema = $this->outputContract->jsonSchema();
    $success = $schema['oneOf'][0];
    expect($schema['type'])->toBe('object')
        ->and($success['additionalProperties'])->toBeFalse()
        ->and($success['properties']->state['enum'])->toBe(array_column(JobState::cases(), 'value'))
        ->and($success['properties']->data['required'])->toBe(['receipt', 'approval', 'result'])
        ->and($success['properties']->data['additionalProperties'])->toBeFalse()
        ->and($schema['oneOf'][1]['properties']->kind['enum'])->toBe(['error'])
        ->and(strlen(json_encode($schema, JSON_THROW_ON_ERROR)))->toBeLessThan(12000);
    expect(array_keys(F::registry()->get('forms.fields.draft')->output->cases))->toBe(['saved', 'unchanged']);
});

it('does not grant ledger exposure to reads, browser steps, exclusions or nonobject results', function () {
    $ineligible = array_filter($this->operationMetadata->all(), static fn ($operation): bool => ! $operation->semantics->mutates
        || ! in_array($operation->classification, [Classification::Direct, Classification::ApprovalGated], true));
    expect($ineligible)->toHaveKey('forms.read')
        ->and(array_column($ineligible, 'classification'))->toContain(Classification::BrowserCompleted, Classification::Excluded);
    foreach ($ineligible as $operation) {
        expect(fn () => new McpOperationOutputContract(
            $operation,
            ValueSchema::object([]),
            $this->continuations,
        ))->toThrow(InvalidArgumentException::class);
    }
    foreach ([ValueSchema::text(100), ValueSchema::list(Scalars::id(), 10), ValueSchema::object([])->nullable()] as $schema) {
        expect(fn () => new McpOperationOutputContract(
            $this->operationMetadata->get('forms.fields.draft'),
            $schema,
            $this->continuations,
        ))->toThrow(InvalidArgumentException::class);
    }
});

it('requires real pending confirmation and never combines it with a committed domain result', function () {
    $pending = mcpOutputReceipt('awaiting_approval');
    expect(fn () => $this->outputContract->make($pending, null, null))->toThrow(ContractViolation::class)
        ->and(fn () => $this->outputContract->make($pending, $this->approval, $this->savedResult))->toThrow(ContractViolation::class)
        ->and(fn () => $this->outputContract->make(mcpOutputReceipt(), $this->approval, $this->savedResult))->toThrow(ContractViolation::class)
        ->and(fn () => $this->outputContract->make(mcpOutputReceipt(), null, null))->toThrow(ContractViolation::class);
});

it('rejects inconsistent identity version state counters and unknown result fields', function (string $defect) {
    $value = $this->outputContract->make(mcpOutputReceipt(), null, $this->savedResult);
    match ($defect) {
        'operation' => $value->operation = 'forms.settings.draft',
        'receipt-operation' => $value->data->receipt->operation_type = 'forms.settings.draft',
        'version' => $value->version = 2,
        'receipt-version' => $value->data->receipt->operation_version = 2,
        'state' => $value->state = 'queued',
        'invented-state' => $value->state = 'saved',
        'counters' => $value->data->receipt->failed = 1,
        'duplicate' => $value->data->receipt->outcomes[] = clone $value->data->receipt->outcomes[0],
        'unknown-data' => $value->data->token = 'PRIVATE_CANARY',
        'unknown-result' => $value->data->result->credential = 'PRIVATE_CANARY',
        'foreign-domain' => $value->data->result->operation = 'forms.settings.draft',
        'missing-result' => $value->data->result = null,
    };
    expect(fn () => $this->outputContract->validate($value))->toThrow(ContractViolation::class);
})->with([
    'operation', 'receipt-operation', 'version', 'receipt-version', 'state', 'invented-state',
    'counters', 'duplicate', 'unknown-data', 'unknown-result', 'foreign-domain', 'missing-result',
]);

it('rejects noncanonical or foreign continuations without echoing the handoff', function (string $url) {
    $this->approval->url = str_replace(['{id}', '{other}', '{secret}'], [F::OTHER_UUID, F::UUID, str_repeat('a', 64)], $url);
    try {
        $this->outputContract->make(mcpOutputReceipt('awaiting_approval'), $this->approval, null);
        $this->fail('An invalid continuation was accepted.');
    } catch (ContractViolation $error) {
        expect($error->errorCode)->toBe(ErrorCode::InvalidOutput)
            ->and($error->getMessage())->not->toContain(str_repeat('a', 64))->not->toContain($this->approval->url);
    }
})->with([
    'https://attacker.example/app/settings/mcp/approvals/{id}#handoff={secret}',
    'https://forms.example.test.evil.test/app/settings/mcp/approvals/{id}#handoff={secret}',
    'http://forms.example.test/app/settings/mcp/approvals/{id}#handoff={secret}',
    'https://forms.example.test/app/settings/mcp/approvals/{other}#handoff={secret}',
    'https://forms.example.test/app/settings/mcp/approvals/{id}?handoff={secret}',
    'https://forms.example.test/app/settings/mcp/approvals/{id}#handoff={secret}&approved=true',
    'https://forms.example.test/app/settings/mcp/approvals/{id}#handoff={secret}%00',
    'https://forms.example.test/app/settings/mcp/approvals/{id}#handoff=not-a-core-secret',
    'https://forms.example.test/app/settings/mcp/approvals/{id}#handoff={secret}'."\n",
    'https://forms.example.test/app/settings/mcp/approvals%2F{id}#handoff={secret}',
    'https://forms.example.test/app/settings/mcp/approvals/../approvals/{id}#handoff={secret}',
    'https://forms.example.test/settings/mcp/approvals/{id}#handoff={secret}',
]);

it('rejects an expired real-shaped challenge instead of presenting stale approval as executable', function (string $expires) {
    $this->approval->expires_at = $expires;
    try {
        $this->outputContract->make(mcpOutputReceipt('awaiting_approval'), $this->approval, null);
        $this->fail('An expired continuation was accepted.');
    } catch (ContractViolation $error) {
        expect($error->errorCode)->toBe(ErrorCode::ApprovalExpired);
    }
})->with(['2026-04-02T12:00:00Z', '2026-04-02T11:59:59Z']);

it('rejects malformed expiry calendars and private extension fields', function () {
    $this->approval->expires_at = '2026-02-30T12:05:00Z';
    expect(fn () => $this->continuations->validate($this->approval))->toThrow(ContractViolation::class);
    $this->approval->expires_at = '2026-04-02T12:05:00Z';
    $this->approval->secret = 'PRIVATE_CANARY';
    expect(fn () => $this->continuations->validate($this->approval))->toThrow(ContractViolation::class);
});

it('fails closed for an untrusted or ambiguous configured continuation base', function (string $frontend) {
    expect(fn () => new McpApprovalContinuation($frontend, 'https://forms.example.test', static fn (): int => 0))
        ->toThrow(InvalidArgumentException::class);
})->with([
    'http://forms.example.test', 'ftp://forms.example.test', 'https://attacker.example',
    'https://operator:secret@forms.example.test', 'https://forms.example.test?next=other',
    'https://forms.example.test#other', 'https://forms.example.test/app/../other',
    'https://forms.example.test/app/%2e%2e/other', 'https://forms.example.test/app//other',
    "https://forms.example.test/\n", 'https://forms.example.test\\other',
]);

it('fails visibly rather than substituting a default for an invalid clock', function () {
    $policy = new McpApprovalContinuation('https://forms.example.test/app', 'https://forms.example.test', static fn (): string => '1775131200');
    expect(fn () => $policy->validate($this->approval))->toThrow(LogicException::class);
});
