<?php

namespace App\Service\Mcp\Schemas;

use App\Service\Forms\Computed\FormulaValidator;
use App\Service\Forms\RepeaterSchema;
use App\Service\Forms\SubmissionRowExpander;
use App\Service\Mcp\Authoring\AuthoringLogicAssignment;
use App\Service\Mcp\Projections\FieldSelection;
use App\Service\Mcp\Projections\Lifecycle\TrashResult;
use App\Service\Mcp\Projections\Lifecycle\UnpublishResult;
use App\Service\Mcp\Projections\Lifecycle\CreateResult;
use App\Service\Mcp\Schemas\Exports\ExportSchemas;
use App\Service\Mcp\Schemas\FormsLifecycle\TrashSchemas;
use App\Service\Mcp\Schemas\FormsLifecycle\UnpublishSchemas;
use App\Service\Mcp\Schemas\FormsLifecycle\CreateSchemas;
use Brick\Math\BigDecimal;
use stdClass;

final class SafeContractValidator
{
    public function __construct(private readonly OperationSchemaRegistry $registry, private readonly SchemaValidator $validator = new SchemaValidator())
    {
    }

    /** Shape-only preflight before concealed target resolution; never authority to execute. */
    public function inputShape(string $operationId, mixed $arguments): stdClass
    {
        $input = $this->validator->validate($this->registry->get($operationId)->input, $arguments);
        if (in_array($operationId, ['submissions.query', 'submissions.analytics'], true) && isset($input->created_at)) {
            $input->created_at = CreatedAtWindow::normalize($input->created_at);
        }
        if ($operationId === 'submissions.analytics') {
            foreach ($input->metrics as $metric) {
                if ($metric->kind === 'records' && ! DataSchemas::recordsOnly($input)) {
                    throw ContractViolation::at(ErrorCode::InvalidInput, '$.metrics', ViolationCode::Constraint);
                }
            }
        }
        if ($operationId === 'submissions.export') {
            return ExportSchemas::normalize($input);
        }

        return $input;
    }

    public function input(string $operationId, mixed $arguments, ?FieldSelection $selection = null): stdClass
    {
        $schema = $this->registry->get($operationId);
        $input = $this->inputShape($operationId, $arguments);
        if ($operationId === TrashSchemas::OPERATION) {
            return TrashSchemas::validateInput($input);
        }
        if ($operationId === UnpublishSchemas::OPERATION) {
            return UnpublishSchemas::validateInput($input);
        }
        if ($schema->requiresFields) {
            if ($selection === null) {
                throw ContractViolation::at(ErrorCode::InvalidInput, '$', ViolationCode::Field);
            }
            $selection->assertScope($input->workspace_id, $input->form_id);
            if (isset($input->expected_revision) && $input->expected_revision !== $selection->schemaRevision) {
                throw ContractViolation::at(ErrorCode::Conflict, '$.expected_revision', ViolationCode::Inconsistent);
            }
            $this->inputFields($operationId, $input, $selection);
        }

        return $input;
    }

    /**
     * Pass validated arguments to also bind output scope, IDs, page limits and
     * selected columns. Projections alone cannot prove query completeness.
     */
    public function output(string $operationId, mixed $result, ?FieldSelection $selection = null, ?stdClass $arguments = null): stdClass
    {
        $schema = $this->registry->get($operationId);
        $output = $this->validator->validate($schema->output, $result, ErrorCode::InvalidOutput, ContractLimits::output());
        if ($operationId === CreateSchemas::OPERATION) {
            $projector = new CreateResult();
            if ($arguments === null) {
                $projector->validateData($output->data);
            } else {
                $projector->bindInput($output->data, $arguments);
            }
            if (($output->state === 'unchanged') !== ($output->data->outcome === 'recovered')) {
                throw ContractViolation::at(ErrorCode::InvalidOutput, '$.state', ViolationCode::Inconsistent);
            }

            return $output;
        }
        if (in_array($operationId, [TrashSchemas::OPERATION, UnpublishSchemas::OPERATION], true)) {
            $projector = $operationId === TrashSchemas::OPERATION ? new TrashResult() : new UnpublishResult();
            if ($arguments === null) {
                $projector->validateData($output->data);
            } else {
                $projector->bindInput($output->data, $arguments);
            }
            if (($output->state === 'unchanged') !== ($output->data->counts->changes === 0)) {
                throw ContractViolation::at(ErrorCode::InvalidOutput, '$.state', ViolationCode::Inconsistent);
            }

            return $output;
        }
        $authoringReceipt = in_array($operationId, AuthoringSchemas::OPERATIONS, true) && $arguments !== null;
        if ($schema->requiresFields && $selection === null) {
            throw ContractViolation::at(ErrorCode::InvalidOutput, '$', ViolationCode::Field);
        }
        if ($selection !== null) {
            if ($authoringReceipt) {
                $selection->assertScope($output->data->workspace_id, $output->data->form_id, ErrorCode::InvalidOutput);
            } else {
                $this->outputFields($output->data, $selection);
            }
        }
        if ($arguments !== null) {
            // A saved receipt may name a removed field and the pre-write revision.
            $input = $authoringReceipt ? $this->inputShape($operationId, $arguments) : $this->input($operationId, $arguments, $selection);
            $this->bindResult($operationId, $input, $output);
        }
        $this->receipt($output);
        if ($operationId === 'submissions.analytics') {
            $this->summary($output->data);
        }
        if (in_array($operationId, ['submissions.detail', 'submissions.query'], true)) {
            foreach ($output->data->items ?? [$output->data] as $submission) {
                $this->submission($submission);
            }
        }
        $this->identities($operationId, $output->data);

        return $output;
    }

    private function inputFields(string $operationId, stdClass $input, FieldSelection $selection): void
    {
        if ($operationId === 'submissions.export') {
            $this->inputFields('submissions.query', ExportSchemas::query($input), $selection);

            return;
        }
        foreach (['fields', 'field_ids', 'group_by'] as $key) {
            foreach ($input->{$key} ?? [] as $index => $id) {
                $field = $selection->field($id, path: '$.'.$key.'['.$index.']');
                if ($key === 'group_by') {
                    FieldConstraints::comparable($field, ErrorCode::InvalidInput, '$.group_by');
                }
            }
        }
        foreach ($input->filters ?? [] as $index => $filter) {
            $path = '$.filters['.$index.']';
            $field = $selection->field($filter->field_id, path: $path.'.field_id');
            FieldConstraints::queryField($field, ErrorCode::InvalidInput, $path);
            if (isset($filter->value)) {
                FieldConstraints::comparable($field, ErrorCode::InvalidInput, $path);
                FieldConstraints::scalar($field, $filter->value->kind, ErrorCode::InvalidInput, $path.'.value');
                if (in_array($filter->operator, ['lt', 'lte', 'gt', 'gte'], true) && ! in_array($filter->value->kind, ['decimal', 'date', 'timestamp'], true)) {
                    throw ContractViolation::at(ErrorCode::InvalidInput, $path, ViolationCode::Unsupported);
                }
            }
        }
        $ordered = [];
        foreach ($input->order ?? [] as $index => $order) {
            $path = '$.order['.$index.']';
            $field = $selection->field($order->field_id, path: $path.'.field_id');
            FieldConstraints::comparable($field, ErrorCode::InvalidInput, $path);
            $this->unique($ordered, $order->field_id, ErrorCode::InvalidInput, '$.order');
        }
        foreach ($input->metrics ?? [] as $index => $metric) {
            if ($metric->kind === 'records') {
                continue;
            }
            $path = '$.metrics['.$index.']';
            $field = $selection->field($metric->field_id, path: $path.'.field_id');
            FieldConstraints::aggregate($field, $metric->kind, ErrorCode::InvalidInput, $path);
        }
        if ($operationId === 'forms.fields.draft') {
            $this->draftFields($input, $selection);
        } elseif ($operationId === 'forms.logic.draft' && isset($input->logic)) {
            AuthoringLogicAssignment::validate($input->logic);
            foreach (AuthoringLogicAssignment::references($input->logic) as $id) {
                $selection->field($id, path: '$.logic');
            }
        } elseif ($operationId === 'forms.settings.draft') {
            $settings = [];
            foreach ($input->changes as $change) {
                $this->unique($settings, $change->setting, ErrorCode::InvalidInput, '$.changes');
            }
        } elseif ($operationId === 'forms.calculations.draft') {
            $targets = [];
            foreach ($input->changes as $index => $change) {
                $path = '$.changes['.$index.']';
                $field = $selection->field($change->field_id, path: $path.'.field_id');
                if ($field->type !== 'computed') {
                    throw ContractViolation::at(ErrorCode::InvalidInput, $path.'.field_id', ViolationCode::Unsupported);
                }
                $this->unique($targets, $change->field_id, ErrorCode::InvalidInput, '$.changes');
                $formula = (new FormulaValidator())->validate($change->formula, $selection->ids(), $change->field_id);
                if (! $formula['valid']) {
                    throw ContractViolation::at(ErrorCode::InvalidInput, $path.'.formula', ViolationCode::Constraint);
                }
                foreach ($formula['references'] as $reference) {
                    $selection->field($reference, path: $path.'.formula');
                }
            }
        }
    }

    private function draftFields(stdClass $input, FieldSelection $selection): void
    {
        $added = [];
        foreach ($input->changes as $index => $change) {
            $path = '$.changes['.$index.']';
            if ($change->kind === 'add') {
                $selection->assertCanAdd();
                $id = $change->field->id;
                if ($selection->contains($id)) {
                    throw ContractViolation::at(ErrorCode::InvalidInput, $path.'.field.id', ViolationCode::Duplicate);
                }
                $this->unique($added, $id, ErrorCode::InvalidInput, $path.'.field.id');
                $added[$id] = $change->field->type;
                $this->draftOptions($change->field->options ?? [], $path.'.field.options');
            } else {
                $id = $change->field_id;
                if (isset($added[$id])) {
                    $type = $added[$id];
                } else {
                    $field = $selection->field($id, path: $path.'.field_id');
                    if (! in_array($field->type, DraftSchemas::FIELD_TYPES, true) || $field->uploads) {
                        throw ContractViolation::at(ErrorCode::InvalidInput, $path.'.field_id', ViolationCode::Unsupported);
                    }
                    $type = $field->type;
                }
                if ($change->kind === 'update' && isset($change->patch->options)) {
                    if ($type !== 'select') {
                        throw ContractViolation::at(ErrorCode::InvalidInput, $path.'.patch.options', ViolationCode::Unsupported);
                    }
                    $this->draftOptions($change->patch->options, $path.'.patch.options');
                }
            }
            if (isset($change->before_field_id)) {
                if ($change->before_field_id === $id) {
                    throw ContractViolation::at(ErrorCode::InvalidInput, $path.'.before_field_id', ViolationCode::Constraint);
                }
                if (! isset($added[$change->before_field_id])) {
                    $selection->field($change->before_field_id, path: $path.'.before_field_id');
                }
            }
        }
    }

    private function draftOptions(array $options, string $path): void
    {
        $ids = [];
        foreach ($options as $option) {
            $this->unique($ids, $option->id, ErrorCode::InvalidInput, $path);
        }
    }

    private function outputFields(mixed $value, FieldSelection $selection, string $path = '$.data'): void
    {
        if ($value instanceof stdClass) {
            if (isset($value->workspace_id, $value->form_id)) {
                $selection->assertScope($value->workspace_id, $value->form_id, ErrorCode::InvalidOutput);
                if (isset($value->revision) && ! isset($value->previous_revision) && $value->revision !== $selection->schemaRevision) {
                    throw ContractViolation::at(ErrorCode::InvalidOutput, $path.'.revision', ViolationCode::Inconsistent);
                }
            }
            if (isset($value->field_id)) {
                $field = $selection->field($value->field_id, ErrorCode::InvalidOutput, $path.'.field_id');
                if (isset($value->field_type) && $value->field_type !== $field->type) {
                    throw ContractViolation::at(ErrorCode::InvalidOutput, $path.'.field_type', ViolationCode::Inconsistent);
                }
                if (isset($value->value->kind)) {
                    FieldConstraints::scalar($field, $value->value->kind, ErrorCode::InvalidOutput, $path.'.value');
                    if ($value->value->kind === 'repeater') {
                        foreach ($value->value->rows as $index => $row) {
                            if ($row->index !== $index) {
                                throw ContractViolation::at(ErrorCode::InvalidOutput, $path.'.value.rows', ViolationCode::Inconsistent);
                            }
                            foreach ($row->fields as $cell) {
                                $parts = SubmissionRowExpander::splitColumnId($cell->field_id);
                                if ($parts === null || $parts[0] !== $value->field_id) {
                                    throw ContractViolation::at(ErrorCode::InvalidOutput, $path.'.value.rows', ViolationCode::Field);
                                }
                            }
                        }
                    }
                }
                if (isset($value->denominator, $value->kind)) {
                    FieldConstraints::aggregate($field, $value->kind, ErrorCode::InvalidOutput, $path);
                }
                if (isset($value->children)) {
                    $children = [];
                    foreach ($value->children as $child) {
                        $parts = SubmissionRowExpander::splitColumnId($child->field_id);
                        if ($field->type !== 'repeater' || $parts === null || $parts[0] !== $field->id) {
                            throw ContractViolation::at(ErrorCode::InvalidOutput, $path.'.children', ViolationCode::Field);
                        }
                        $this->unique($children, $child->field_id, ErrorCode::InvalidOutput, $path.'.children');
                    }
                }
            }
            foreach (['field_ids', 'selected_field_ids', 'changed_field_ids'] as $key) {
                foreach ($value->{$key} ?? [] as $id) {
                    if ($key !== 'changed_field_ids' || $selection->contains($id) || ! $selection->mayAddFields) {
                        $selection->field($id, ErrorCode::InvalidOutput, $path.'.'.$key);
                    }
                }
            }
            if (isset($value->fields) && is_array($value->fields)) {
                $ids = [];
                foreach ($value->fields as $cell) {
                    if ($cell instanceof stdClass && isset($cell->field_id)) {
                        $this->unique($ids, $cell->field_id, ErrorCode::InvalidOutput, $path.'.fields');
                    }
                }
            }
            foreach (get_object_vars($value) as $key => $child) {
                $this->outputFields($child, $selection, $path.'.'.$key);
            }
        } elseif (is_array($value)) {
            foreach ($value as $index => $child) {
                $this->outputFields($child, $selection, $path.'['.$index.']');
            }
        }
    }

    private function bindResult(string $operationId, stdClass $input, stdClass $result): void
    {
        $data = $result->data;
        foreach (['workspace_id', 'form_id', 'submission_id', 'artifact_id', 'operation_id', 'status'] as $key) {
            if (property_exists($input, $key) && property_exists($data, $key) && $input->{$key} !== $data->{$key}) {
                throw ContractViolation::at(ErrorCode::InvalidOutput, '$.data.'.$key, ViolationCode::Scope);
            }
        }
        if (isset($data->items)) {
            if (isset($input->limit) && count($data->items) > $input->limit) {
                throw ContractViolation::at(ErrorCode::InvalidOutput, '$.data.items', ViolationCode::Limit);
            }
            foreach ($data->items as $item) {
                foreach (['workspace_id', 'form_id', 'status'] as $key) {
                    if (isset($input->{$key}, $item->{$key}) && $input->{$key} !== $item->{$key}) {
                        throw ContractViolation::at(ErrorCode::InvalidOutput, '$.data.items', ViolationCode::Scope);
                    }
                }
                if ($operationId === 'workspaces.folders.read' && $data->next_cursor !== null && count($data->items) !== $input->limit) {
                    throw ContractViolation::at(ErrorCode::InvalidOutput, '$.data.items', ViolationCode::Inconsistent);
                }
            }
        }
        if (in_array($result->state, ['saved', 'unchanged'], true)
            && ($data->previous_revision !== $input->expected_revision || $data->idempotency_key !== $input->idempotency_key)) {
            throw ContractViolation::at(ErrorCode::InvalidOutput, '$.data', ViolationCode::Inconsistent);
        }
        if (in_array($result->state, ['saved', 'unchanged'], true)) {
            $allowedFields = $input->field_ids ?? [];
            $allowedSettings = [];
            foreach ($input->changes ?? [] as $change) {
                if (isset($change->field_id)) {
                    $allowedFields[] = $change->field_id;
                } elseif (isset($change->field)) {
                    $allowedFields[] = $change->field->id;
                } elseif (isset($change->setting)) {
                    $allowedSettings[] = $change->setting;
                }
            }
            if (array_diff($data->changed_field_ids, $allowedFields) !== [] || array_diff($data->changed_settings, $allowedSettings) !== []) {
                throw ContractViolation::at(ErrorCode::InvalidOutput, '$.data', ViolationCode::Inconsistent);
            }
        }
        if (in_array($operationId, ['submissions.query', 'submissions.detail'], true)) {
            foreach ($data->items ?? [$data] as $submission) {
                if ($submission->selected_field_ids !== $input->fields) {
                    throw ContractViolation::at(ErrorCode::InvalidOutput, '$.data', ViolationCode::Field);
                }
                if (isset($input->created_at) && ! CreatedAtWindow::contains($input->created_at, $submission->created_at)) {
                    throw ContractViolation::at(ErrorCode::InvalidOutput, '$.data.items', ViolationCode::Scope);
                }
            }
        }
        if ($operationId === 'submissions.export') {
            if ($data->field_ids !== $input->fields || ($input->selection->kind === 'ids' && $data->selection_count !== count($input->selection->submission_ids))) {
                throw ContractViolation::at(ErrorCode::InvalidOutput, '$.data', ViolationCode::Inconsistent);
            }
        }
        if ($operationId === 'submissions.analytics') {
            if (count($data->groups) > $input->limit) {
                throw ContractViolation::at(ErrorCode::InvalidOutput, '$.data.groups', ViolationCode::Limit);
            }
            if (($input->group_by === [] && (count($data->groups) !== 1 || $data->truncated))
                || ($data->truncated && count($data->groups) !== $input->limit)) {
                throw ContractViolation::at(ErrorCode::InvalidOutput, '$.data.groups', ViolationCode::Inconsistent);
            }
            $expectedMetrics = array_map(fn ($metric) => $metric->kind.':'.($metric->field_id ?? ''), $input->metrics);
            foreach ($data->groups as $group) {
                $keys = array_column($group->keys, 'field_id');
                $metrics = array_map(fn ($metric) => $metric->kind.':'.($metric->field_id ?? ''), $group->metrics);
                if ($keys !== $input->group_by || $metrics !== $expectedMetrics) {
                    throw ContractViolation::at(ErrorCode::InvalidOutput, '$.data.groups', ViolationCode::Inconsistent);
                }
            }
        }
        if ($operationId === 'forms.settings.draft') {
            foreach ($data->changed_settings as $key) {
                if (! in_array($key, $this->registry->get($operationId)->variants, true)) {
                    throw ContractViolation::at(ErrorCode::InvalidOutput, '$.data.changed_settings', ViolationCode::Unsupported);
                }
            }
        }
    }

    private function receipt(stdClass $result): void
    {
        $data = $result->data;
        if (in_array($result->state, ['saved', 'unchanged'], true)) {
            $expected = $data->previous_revision + ($result->state === 'saved' ? 1 : 0);
            $changed = $data->changed_field_ids !== [] || $data->changed_settings !== [];
            if ($data->revision !== $expected || $changed !== ($result->state === 'saved')) {
                throw ContractViolation::at(ErrorCode::InvalidOutput, '$.data', ViolationCode::Inconsistent);
            }
            if (in_array($result->operation, AuthoringSchemas::OPERATIONS, true)
                && ($data->etag !== '"form-'.$data->form_id.'-v'.$data->revision.'"'
                    || $data->status !== ($result->state === 'saved' ? 'updated' : 'no_op'))) {
                throw ContractViolation::at(ErrorCode::InvalidOutput, '$.data', ViolationCode::Inconsistent);
            }
        }
        if (in_array($result->operation, ['operations.status', 'operations.result'], true)) {
            JobReceiptRules::assertConsistent($data, $this->registry->operationVersion($data->operation_type));
        }
        if ($result->operation === 'artifacts.redeem' && $data->expires_at <= $data->created_at) {
            throw ContractViolation::at(ErrorCode::InvalidOutput, '$.data.expires_at', ViolationCode::Inconsistent);
        }
    }

    private function summary(stdClass $data): void
    {
        $groups = [];
        foreach ($data->groups as $group) {
            $this->unique($groups, JsonValue::canonical($group->keys), ErrorCode::InvalidOutput, '$.data.groups');
            $keys = $metrics = [];
            foreach ($group->keys as $key) {
                $this->unique($keys, $key->field_id, ErrorCode::InvalidOutput, '$.data.groups');
            }
            foreach ($group->metrics as $metric) {
                $this->unique($metrics, $metric->kind.':'.($metric->field_id ?? ''), ErrorCode::InvalidOutput, '$.data.groups');
                if (in_array($metric->kind, ['count', 'missing', 'null', 'records'], true)
                    && ($metric->value === null || ! preg_match('/^(?:0|[1-9][0-9]*)$/D', $metric->value)
                        || BigDecimal::of($metric->value)->isGreaterThan($metric->denominator))) {
                    throw ContractViolation::at(ErrorCode::InvalidOutput, '$.data.groups', ViolationCode::Inconsistent);
                }
                if (($metric->kind === 'records' && ($group->keys !== [] || count($group->metrics) !== 1
                    || count($data->groups) !== 1 || $data->truncated || $metric->value !== (string) $metric->denominator))
                    || (in_array($metric->kind, ['sum', 'min', 'max'], true) && $metric->denominator === 0 && $metric->value !== null)) {
                    throw ContractViolation::at(ErrorCode::InvalidOutput, '$.data.groups', ViolationCode::Inconsistent);
                }
            }
        }
    }

    private function submission(stdClass $submission): void
    {
        $expected = [];
        foreach ($submission->selected_field_ids as $id) {
            $parts = SubmissionRowExpander::splitColumnId($id);
            $expected[$parts === null ? $id : $parts[0]] ??= [];
            if ($parts !== null) {
                $expected[$parts[0]][] = $id;
            }
        }
        $actual = array_column($submission->fields, 'field_id');
        if (array_diff($actual, array_keys($expected)) !== [] || array_diff(array_keys($expected), $actual) !== []) {
            throw ContractViolation::at(ErrorCode::InvalidOutput, '$.data.fields', ViolationCode::Field);
        }
        $cells = 0;
        foreach ($submission->fields as $field) {
            if ($field->value->kind !== 'repeater') {
                continue;
            }
            foreach ($field->value->rows as $row) {
                $children = array_column($row->fields, 'field_id');
                $cells += count($children);
                if (array_diff($children, $expected[$field->field_id]) !== [] || array_diff($expected[$field->field_id], $children) !== []) {
                    throw ContractViolation::at(ErrorCode::InvalidOutput, '$.data.fields', ViolationCode::Field);
                }
            }
        }
        if ($cells > RepeaterSchema::MAX_CELLS_PER_SUBMISSION) {
            throw ContractViolation::at(ErrorCode::InvalidOutput, '$.data.fields', ViolationCode::Limit);
        }
    }

    private function identities(string $operationId, stdClass $data): void
    {
        $key = match ($operationId) {
            'workspaces.read' => 'workspace_id',
            'workspaces.folders.read' => 'folder_id',
            'forms.list' => 'form_id',
            'forms.history.read' => 'version_id',
            'integrations.read' => 'integration_id',
            'submissions.query' => 'submission_id',
            default => null,
        };
        if ($key !== null) {
            $seen = [];
            foreach ($data->items as $item) {
                $this->unique($seen, (string) $item->{$key}, ErrorCode::InvalidOutput, '$.data.items');
            }
        }
        if ($operationId === 'workspaces.folders.read') {
            $previous = 0;
            foreach ($data->items as $item) {
                if ($item->folder_id <= $previous) {
                    throw ContractViolation::at(ErrorCode::InvalidOutput, '$.data.items', ViolationCode::Inconsistent);
                }
                $previous = $item->folder_id;
            }
            if ($data->items === [] && $data->next_cursor !== null) {
                throw ContractViolation::at(ErrorCode::InvalidOutput, '$.data.next_cursor', ViolationCode::Inconsistent);
            }
        }
        if ($operationId === 'context.current') {
            $workspaces = [];
            foreach ($data->workspaces as $workspace) {
                $this->unique($workspaces, (string) $workspace->workspace_id, ErrorCode::InvalidOutput, '$.data.workspaces');
                $forms = [];
                foreach ($workspace->forms ?? [] as $form) {
                    $this->unique($forms, (string) $form->form_id, ErrorCode::InvalidOutput, '$.data.workspaces');
                }
            }
        }
    }

    private function unique(array &$seen, string $key, ErrorCode $error, string $path): void
    {
        if (isset($seen[$key])) {
            throw ContractViolation::at($error, $path, ViolationCode::Duplicate);
        }
        $seen[$key] = true;
    }
}
