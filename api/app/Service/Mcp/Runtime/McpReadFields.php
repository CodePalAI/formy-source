<?php

namespace App\Service\Mcp\Runtime;

use App\Models\Forms\Form;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Projections\FieldDefinition;
use App\Service\Mcp\Projections\FieldSelection;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;

final readonly class McpReadFields
{
    public function __construct(private McpReadAccess $access, private McpStoredReadSource $sources)
    {
    }

    public function selection(McpReadOperation $operation, McpCredentialContext $credential, Form $form, ?array $authorizedIds = null): FieldSelection
    {
        if (!is_int($form->definition_revision)) {
            throw new ContractViolation(ErrorCode::InvalidOutput);
        }

        $fields = [];
        $bounds = $this->access->formBounds($credential, $form->workspace_id, $form->id);
        $form->properties = $this->sources->properties($form, $authorizedIds ?? $bounds);
        foreach ($form->properties as $property) {
            if (!is_array($property) || !is_string($property['id'] ?? null)) {
                if ($bounds !== null) {
                    continue;
                }
                throw new ContractViolation(ErrorCode::InvalidOutput);
            }
            $id = $property['id'];
            if (!$this->selected($operation, $credential, $form, $id, $authorizedIds) || $this->knownSecret($property)) {
                continue;
            }
            $definition = FieldDefinition::fromStored($property);
            if ($definition->secret) {
                continue;
            }
            $fields[] = $definition;
            if ($definition->type !== 'repeater') {
                continue;
            }
            $seenChildren = [];
            foreach (['fields', 'removed_fields'] as $key) {
                $children = $property['repeater'][$key] ?? [];
                if (!is_array($children) || !array_is_list($children)) {
                    throw new ContractViolation(ErrorCode::InvalidOutput);
                }
                foreach ($children as $child) {
                    if (!is_array($child) || !is_string($child['id'] ?? null)) {
                        if ($bounds !== null) {
                            continue;
                        }
                        throw new ContractViolation(ErrorCode::InvalidOutput);
                    }
                    $selected = $this->selected($operation, $credential, $form, $id.'::'.$child['id'], $authorizedIds) && !$this->knownSecret($child);
                    if (isset($seenChildren[$child['id']])) {
                        if ($key === 'fields' && $selected) {
                            throw new ContractViolation(ErrorCode::InvalidOutput);
                        }
                        continue;
                    }
                    $seenChildren[$child['id']] = true;
                    if (!$selected) {
                        continue;
                    }
                    $childDefinition = FieldDefinition::fromStored($child, groupId: $id);
                    if (!$childDefinition->secret) {
                        $fields[] = $childDefinition;
                    }
                }
            }
        }

        $selection = new FieldSelection($form->workspace_id, $form->id, $form->definition_revision, $fields);
        if ($authorizedIds !== null && array_diff($authorizedIds, $selection->ids()) !== []) {
            throw new ContractViolation(ErrorCode::InvalidOutput);
        }

        return $selection;
    }

    private function knownSecret(array $field): bool
    {
        // Excluded definitions must not influence metadata validation or counts.
        return ($field['secret_input'] ?? null) === true || ($field['type'] ?? null) === 'password';
    }

    private function selected(McpReadOperation $operation, McpCredentialContext $credential, Form $form, string $id, ?array $authorizedIds): bool
    {
        return ($authorizedIds === null || in_array($id, $authorizedIds, true))
            && $this->access->permits($operation, $credential, $form->workspace_id, $form->id, [$id]);
    }
}
