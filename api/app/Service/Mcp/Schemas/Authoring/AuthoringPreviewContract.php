<?php

namespace App\Service\Mcp\Schemas\Authoring;

use App\Service\Mcp\Approvals\ApprovalPreviewContract;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Schemas\AuthoringSchemas;
use App\Service\Mcp\Schemas\ContractLimits;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Mcp\Schemas\ValueSchema;
use App\Service\Mcp\Schemas\ViolationCode;
use stdClass;

final readonly class AuthoringPreviewContract implements ApprovalPreviewContract
{
    public function __construct(private string $operation)
    {
        AuthoringSchemas::preview($operation);
    }

    public function operationId(): string
    {
        return $this->operation;
    }

    public function operationVersion(): int
    {
        return 1;
    }

    public function kind(): string
    {
        return 'form_authoring';
    }

    public function version(): int
    {
        return 1;
    }

    public function schema(): ValueSchema
    {
        return AuthoringSchemas::preview($this->operation);
    }

    public function assertBindings(stdClass $preview, SemanticProposal $proposal): void
    {
        $target = $proposal->targets[0] ?? null;
        $selection = $proposal->fields[0] ?? null;
        if (count($proposal->targets) !== 1 || $target?->type !== 'form'
            || $target->id !== $preview->target->form_id || $target->workspace_id !== $preview->target->workspace_id
            || $target->revision !== $preview->target->expected_revision
            || count($proposal->fields) !== 1 || $selection?->form_id !== $target->id
            || ! $this->sameIds($selection->field_ids, $preview->referenced_field_ids)
            || $proposal->schemaVersion !== 1 || $proposal->effects !== [] || $proposal->cost !== null
            || $proposal->destination !== null || $proposal->rowIds !== [] || $proposal->recipientIds !== []) {
            $this->invalid('$.target');
        }
        $frozen = $proposal->changes->preview ?? null;
        if (! $frozen instanceof stdClass || $this->canonical($frozen) !== $this->canonical($preview)) {
            $this->invalid('$');
        }

        $allowedKinds = match ($this->operation) {
            'forms.fields.draft' => ['field_added', 'field_updated', 'field_removed', 'field_moved', 'field_duplicated'],
            'forms.settings.draft' => ['setting_changed'],
            'forms.calculations.draft' => ['calculation_changed'],
            'forms.logic.draft' => ['logic_changed'],
        };
        $fields = $settings = $changes = [];
        $delta = 0;
        $removed = false;
        foreach ($preview->changes as $change) {
            if (! in_array($change->kind, $allowedKinds, true)) {
                $this->invalid('$.changes');
            }
            if ($change->kind === 'setting_changed') {
                if ($change->field_id !== null || $change->setting === null || in_array($change->setting, $settings, true)) {
                    $this->invalid('$.changes');
                }
                $settings[] = $change->setting;
            } else {
                if ($change->field_id === null || $change->setting !== null
                    || ! in_array($change->field_id, $preview->referenced_field_ids, true)) {
                    $this->invalid('$.changes');
                }
                $fields[] = $change->field_id;
            }
            $key = $change->kind.':'.($change->field_id ?? $change->setting);
            if (isset($changes[$key])) {
                $this->invalid('$.changes');
            }
            $changes[$key] = true;
            $facts = [];
            foreach ($change->facts as $fact) {
                if (isset($facts[$fact->name]) || $this->canonical($fact->before) === $this->canonical($fact->after)) {
                    $this->invalid('$.changes');
                }
                $facts[$fact->name] = true;
                $this->value($fact->before);
                $this->value($fact->after);
                if ((in_array($change->kind, ['field_added', 'field_duplicated'], true) && $fact->before->kind !== 'absent')
                    || ($change->kind === 'field_removed' && $fact->after->kind !== 'absent')) {
                    $this->invalid('$.changes');
                }
            }
            $delta += match ($change->kind) {
                'field_added', 'field_duplicated' => 1,
                'field_removed' => -1,
                default => 0,
            };
            $removed = $removed || $change->kind === 'field_removed';
        }
        if ($preview->counts->changes !== count($preview->changes)
            || $preview->counts->affected_fields !== count(array_unique($fields))
            || $preview->counts->settings !== count($settings)
            || ! $this->sameIds(array_values(array_unique($fields)), $preview->affected_field_ids)
            || in_array('no_change', $preview->consequences, true) !== ($preview->changes === [])
            || in_array('removes_definition_fields', $preview->consequences, true) !== $removed
            || in_array('changes_live_form', $preview->consequences, true) !== ($preview->changes !== [] && $preview->target->visibility !== 'draft')
            || ($preview->changes === [] && $preview->consequences !== ['no_change'])) {
            $this->invalid('$.counts');
        }
        $quota = $delta === 0 ? [] : [(object) ['resource' => 'form_fields', 'delta' => $delta]];
        if ($this->canonical($preview->quota) !== $this->canonical($quota)
            || $this->canonical($proposal->quota) !== $this->canonical((object) ['form_fields_delta' => $delta])) {
            $this->invalid('$.quota');
        }
    }

    private function value(stdClass $value): void
    {
        if ($value->kind === 'options') {
            $ids = array_column($value->values, 'id');
            if (count(array_unique($ids)) !== count($ids)) {
                $this->invalid('$.changes');
            }
        }
    }

    private function sameIds(array $left, array $right): bool
    {
        return count($left) === count($right) && array_diff($left, $right) === [] && array_diff($right, $left) === [];
    }

    private function canonical(mixed $value): string
    {
        return JsonValue::canonical($value, new ContractLimits(bytes: 65536, stringBytes: 40000));
    }

    private function invalid(string $path): never
    {
        throw ContractViolation::at(ErrorCode::InvalidOutput, $path, ViolationCode::Inconsistent);
    }
}
