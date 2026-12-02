<?php

namespace App\Service\Forms\Submissions;

use App\Models\Forms\Form;
use App\Service\Mcp\Projections\FieldSelection;
use App\Service\Mcp\Projections\StoredDefinitions;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use stdClass;

final readonly class SubmissionDefinitions
{
    public function __construct(
        public int $workspaceId,
        public int $formId,
        public int $revision,
        public array $current,
        public array $removed,
    ) {
        if ($workspaceId < 1 || $formId < 1 || $revision < 1) {
            throw new ContractViolation(ErrorCode::UnsupportedContract);
        }
        $currentIds = StoredDefinitions::index($current);
        $removedIds = StoredDefinitions::index($removed);
        if (array_intersect_key($currentIds, $removedIds) !== []) {
            throw new ContractViolation(ErrorCode::UnsupportedContract);
        }
    }

    public static function fromProjection(int $workspaceId, int $formId, int $revision, stdClass $projection): self
    {
        $detach = static function (stdClass $field): array {
            $result = get_object_vars($field);
            if (isset($field->repeater)) {
                $result['repeater'] = [
                    'fields' => array_map(get_object_vars(...), $field->repeater->fields),
                    'removed_fields' => array_map(get_object_vars(...), $field->repeater->removed_fields),
                ];
            }

            return $result;
        };

        return new self(
            $workspaceId,
            $formId,
            $revision,
            array_map($detach, $projection->current),
            array_map($detach, $projection->removed)
        );
    }

    public function assertScope(Form $form, ?FieldSelection $selection = null): void
    {
        if ($this->workspaceId !== (int) $form->workspace_id || $this->formId !== (int) $form->id
            || $this->revision !== $form->getAttribute('definition_revision')) {
            throw new ContractViolation(ErrorCode::Conflict);
        }
        if ($selection !== null) {
            $selection->assertScope($this->workspaceId, $this->formId);
            if ($selection->schemaRevision !== $this->revision) {
                throw new ContractViolation(ErrorCode::Conflict);
            }
        }
    }
}
