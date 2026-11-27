<?php

namespace Tests\Helpers;

use App\Models\Forms\Form;
use App\Models\Workspace;
use App\Service\Forms\FormDraftChangeService;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpPolicyContext;
use App\Service\Mcp\Operations\EffectIntent;
use App\Service\Mcp\Operations\DurableOperationAdapter;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Schemas\JsonValue;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use RuntimeException;
use stdClass;

/** Synthetic database-only domain, never registered outside tests. */
final readonly class McpOperationTestAdapter implements DurableOperationAdapter
{
    public function __construct(private string $operation = 'sending.dispatch')
    {
    }

    public function operationId(): string
    {
        return $this->operation;
    }

    public function version(): int
    {
        return 1;
    }

    public function validate(stdClass $arguments): stdClass
    {
        if (! is_int($arguments->form_id ?? null) || ! is_string($arguments->value ?? null)
            || array_diff(array_keys(get_object_vars($arguments)), ['form_id', 'value', 'shape', 'scheduled_at']) !== []) {
            throw new OperationException(OperationFailure::InvalidInput);
        }

        return json_decode(JsonValue::canonical($arguments), false, 32, JSON_THROW_ON_ERROR);
    }

    public function lockTargets(McpPolicyContext $context, stdClass $arguments, ?SemanticProposal $proposal): void
    {
        $form = Form::query()->findOrFail($arguments->form_id);
        Workspace::query()->whereKey($form->workspace_id)->lockForUpdate()->firstOrFail();
        $form = Form::query()->whereKey($form->id)->lockForUpdate()->firstOrFail();
        Gate::forUser($context->actor())->authorize('update', $form);
        DB::table('mcp_test_targets')->where('form_id', $form->id)->lockForUpdate()->first();
    }

    public function prepare(McpCredentialContext $context, stdClass $arguments): SemanticProposal
    {
        return $this->proposal($arguments);
    }

    public function refresh(McpCredentialContext $context, SemanticProposal $proposal): SemanticProposal
    {
        return $this->refreshProposal($proposal);
    }

    private function refreshProposal(SemanticProposal $proposal): SemanticProposal
    {
        return $this->proposal((object) [
            'form_id' => $proposal->targets[0]->id,
            'value' => $proposal->changes->value,
            'shape' => $proposal->changes->shape,
            'scheduled_at' => $proposal->effects[0]->scheduledAt?->format('Y-m-d\TH:i:s\Z') ?? null,
        ], $proposal->recipientIds);
    }

    public function preview(McpCredentialContext $context, SemanticProposal $proposal): stdClass
    {
        return (object) [
            'kind' => 'test_delivery', 'version' => 1,
            'operation_type' => $this->operation, 'operation_version' => 1,
            'form_id' => $proposal->targets[0]->id,
            'revision' => $proposal->targets[0]->revision,
            'recipient_ids' => $proposal->recipientIds,
            'destination' => $proposal->destination,
            'cost' => $proposal->cost,
        ];
    }

    public function commit(McpCredentialContext $context, SemanticProposal $proposal, string $operationId): stdClass
    {
        DB::table('mcp_test_commits')->insert(['operation_id' => $operationId, 'value' => $proposal->changes->value]);
        if (config('mcp_test.native_form_commit')) {
            $form = Form::findOrFail($proposal->targets[0]->id);
            app(FormDraftChangeService::class)->apply($context->actor(), $form, $form->definition_revision, [
                'title' => $proposal->changes->value,
            ]);
        }
        if (config('mcp_test.stale_commit')) {
            DB::afterCommit(static fn () => throw new RuntimeException('A rolled-back native callback must not run.'));
            if (config('mcp_test.hold_stale_commit')) {
                echo "HELD\n";
                flush();
                if (trim(fgets(STDIN)) !== 'CONTINUE') {
                    throw new RuntimeException('Missing commit-time stale barrier release.');
                }
            }
            throw new OperationException(OperationFailure::StaleProposal);
        }
        if (config('mcp_test.fail_commit')) {
            throw new RuntimeException('synthetic-private-domain-failure');
        }

        return (object) ['recorded_operation_id' => $operationId, 'private_value' => $proposal->changes->value];
    }

    public function revalidateDispatch(McpPolicyContext $context, SemanticProposal $proposal, stdClass $committedResult): void
    {
        if ($this->operation === 'forms.fields.draft') {
            throw new OperationException(OperationFailure::NotConfigured);
        }
        if (JsonValue::canonical($this->refreshProposal($proposal)->value()) !== JsonValue::canonical($proposal->value())) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
    }

    public function projectResult(McpCredentialContext $context, SemanticProposal $proposal, stdClass $result): stdClass
    {
        return (object) ['recorded_operation_id' => $result->recorded_operation_id];
    }

    private function proposal(stdClass $arguments, ?array $frozen = null): SemanticProposal
    {
        $form = Form::query()->findOrFail($arguments->form_id);
        $target = DB::table('mcp_test_targets')->where('form_id', $form->id)->first();
        $entitlement = DB::table('mcp_test_entitlements')->where('workspace_id', $form->workspace_id)->first();
        if ($entitlement === null) {
            throw new OperationException(OperationFailure::NotConfigured);
        }
        $currentIds = json_decode($target->recipients, true, 32, JSON_THROW_ON_ERROR);
        $ids = $frozen ?? $currentIds;
        if (array_diff($ids, $currentIds) !== []) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
        $destination = (object) ['kind' => 'test_destination', 'identity' => $target->destination];
        $schedule = isset($arguments->scheduled_at) ? CarbonImmutable::parse($arguments->scheduled_at) : null;
        $effects = $this->operation === 'forms.fields.draft' ? [] : array_map(fn (int $id) => new EffectIntent(
            'test.delivery',
            $destination,
            (object) ['recipient_id' => $id, 'private_message' => $arguments->value],
            $schedule,
        ), $ids);

        return new SemanticProposal(
            1,
            [(object) ['type' => 'form', 'id' => $form->id, 'workspace_id' => $form->workspace_id, 'revision' => (int) $target->revision]],
            [],
            [],
            $ids,
            $destination,
            (object) ['amount_minor' => (int) $target->cost_minor * count($ids), 'currency' => 'ILS'],
            (object) ['units' => count($ids), 'version' => (int) $entitlement->revision],
            (object) ['value' => $arguments->value, 'shape' => $arguments->shape ?? (object) []],
            $effects,
        );
    }
}
