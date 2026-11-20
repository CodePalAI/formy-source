<?php

use App\Models\Mcp\McpArtifact;
use App\Models\Mcp\McpExportSource;
use App\Service\Forms\Submissions\SubmissionReadSnapshot;
use App\Service\Mcp\Approvals\ApprovalPreviewContracts;
use App\Service\Mcp\Artifacts\ArtifactState;
use App\Service\Mcp\Exports\ExportApprovalPreviewContract;
use App\Service\Mcp\Exports\ExportFormat;
use App\Service\Mcp\Exports\ExportLimits;
use App\Service\Mcp\Exports\ExportPlan;
use App\Service\Mcp\Exports\ExportRenderer;
use App\Service\Mcp\Exports\ExportSnapshot;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Projections\MetadataProjector;
use App\Service\Mcp\Projections\SubmissionProjector;
use App\Service\Mcp\Schemas\SafeContractValidator;
use Illuminate\Support\Str;
use Tests\Helpers\McpSafeFixtures as F;

beforeEach(function () {
    $schemas = F::registry();
    $selection = F::selection(['name', 'amount']);
    $fields = ['name', 'amount'];
    $row = (new SubmissionProjector($schemas))->submission(F::submission(), F::properties(), [], $selection, $fields);
    $snapshot = ExportSnapshot::capture(
        new SubmissionReadSnapshot([$row], F::TIME, hash('sha256', 'bounded-test-source')),
        $selection,
        $fields,
        new SafeContractValidator($schemas),
    );
    $input = (object) [
        'workspace_id' => 12, 'form_id' => 42, 'expected_revision' => 7, 'idempotency_key' => F::UUID,
        'fields' => $fields, 'status' => 'completed', 'format' => 'json',
        'selection' => (object) ['kind' => 'ids', 'submission_ids' => [123], 'order' => []],
    ];
    $this->plan = ExportPlan::capture(
        $input,
        $snapshot,
        (new MetadataProjector($schemas))->fields(F::properties(), $selection),
        new ExportRenderer(),
        new ExportLimits(),
    );
    $this->exportSnapshot = $snapshot;
    $this->exportInput = $input;
    $this->exportDefinitions = (new MetadataProjector($schemas))->fields(F::properties(), $selection);
});

it('seals exact XLSX bytes in the unchanged v1 proposal preview and effect before persistence', function () {
    $this->exportInput->format = 'xlsx';
    $renderer = new ExportRenderer();
    $plan = ExportPlan::capture($this->exportInput, $this->exportSnapshot, $this->exportDefinitions, $renderer, new ExportLimits());
    $file = $renderer->render($this->exportSnapshot, ExportFormat::Xlsx);
    $plan->assertFile($file);
    expect(ExportPlan::fromProposal($plan->proposal())->value())->toEqual($plan->value())
        ->and($plan->value()->preview->format)->toBe('xlsx')
        ->and($plan->proposal()->effects)->toHaveCount(1)
        ->and($plan->proposal()->effects[0]->payload->bytes)->toBe($file->bytes)
        ->and($plan->proposal()->effects[0]->payload->content_hash)->toBe($file->digest)
        ->and(McpArtifact::count())->toBe(0)
        ->and(McpExportSource::count())->toBe(0);
    $plan->assertFile($renderer->render($this->exportSnapshot, ExportFormat::Xlsx));
    expect(fn () => $plan->assertFile($renderer->render($this->exportSnapshot, ExportFormat::Csv)))->toThrow(OperationException::class);
});

it('round-trips through the real bounded core proposal and operation-specific preview registry', function () {
    $proposal = $this->plan->proposal();
    expect(ExportPlan::fromProposal($proposal)->value())->toEqual($this->plan->value())
        ->and($proposal->effects)->toHaveCount(1)
        ->and($proposal->effects[0]->executor)->toBe(ExportPlan::EXECUTOR)
        ->and($proposal->rowIds)->toBe([123]);
    $registry = new ApprovalPreviewContracts();
    $registry->register(new ExportApprovalPreviewContract());
    $preview = $registry->validate('submissions.export', 1, $proposal, $this->plan->value()->preview);
    expect($preview->row_count)->toBe(1)->and($preview->expires_no_later_than)->toBe('2026-04-02T13:00:00Z');
    $preview->row_count++;
    expect(fn () => $registry->validate('submissions.export', 1, $proposal, $preview))->toThrow(OperationException::class);
});

it('rejects altered destinations, provider payloads, row membership and approval labels', function () {
    foreach (['destination', 'effect', 'rows', 'labels'] as $mutation) {
        $proposal = $this->plan->proposal();
        if ($mutation === 'destination') {
            $proposal->destination->url = 'https://untrusted.example.test';
        } elseif ($mutation === 'effect') {
            $payload = $proposal->effects[0]->payload;
            $payload->bytes++;
        } elseif ($mutation === 'rows') {
            $proposal->changes->snapshot->rows[0]->submission_id++;
        } else {
            $proposal->changes->preview->definitions[0]->field_id = 'unselected';
        }
        expect(fn () => ExportPlan::fromProposal($proposal))->toThrow(OperationException::class);
    }
});

it('persists immutable artifact bindings and retains the cleanup record after purging', function () {
    $artifact = new McpArtifact();
    $artifact->forceFill([
        'id' => (string) Str::uuid(), 'operation_id' => (string) Str::uuid(), 'connection_id' => (string) Str::uuid(),
        'workspace_id' => 12, 'form_id' => 42, 'state' => ArtifactState::Pending, 'format' => ExportFormat::Json,
        'renderer_version' => 1, 'binding_hash' => str_repeat('a', 64), 'proposal_hash' => str_repeat('b', 64),
        'snapshot_hash' => str_repeat('c', 64), 'content_hash' => str_repeat('d', 64), 'planned_bytes' => 123, 'row_count' => 1,
        'expires_at' => now()->addHour(), 'next_check_at' => now()->addMinute(),
    ])->save();
    $changed = $artifact->fresh();
    $changed->expires_at = now()->addDay();
    expect(fn () => $changed->save())->toThrow(OperationException::class);
    $artifact->state = ArtifactState::Available;
    $artifact->bytes = 123;
    $artifact->published_at = now();
    $artifact->save();
    $artifact->state = ArtifactState::Purging;
    $artifact->invalidated_at = now();
    $artifact->save();
    $artifact->state = ArtifactState::Purged;
    $artifact->purged_at = now();
    $artifact->save();
    expect(McpArtifact::query()->find($artifact->id)->state)->toBe(ArtifactState::Purged)
        ->and($artifact->toArray())->toHaveKeys(['id', 'state'])->not->toHaveKey('content_hash');
    $artifact->state = ArtifactState::Available;
    expect(fn () => $artifact->save())->toThrow(OperationException::class);
});

it('never mutates the indexed source selection or cascades away erasure lookup metadata', function () {
    $source = new McpExportSource();
    $source->forceFill([
        'operation_id' => (string) Str::uuid(), 'workspace_id' => 12, 'form_id' => 42,
        'definition_revision' => 7, 'row_ids' => [123], 'created_at' => now(),
        'expires_at' => now()->addHour(), 'next_check_at' => now()->addMinute(),
    ])->save();
    $source->row_ids = [];
    expect(fn () => $source->save())->toThrow(OperationException::class);
    expect($source->fresh()->row_ids)->toBe([123]);
});
