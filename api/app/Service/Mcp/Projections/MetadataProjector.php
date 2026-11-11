<?php

namespace App\Service\Mcp\Projections;

use App\Service\AI\FormChat\FormSettingsCatalog;
use App\Service\Forms\SubmissionRowExpander;
use App\Service\Integrations\Sheets\SheetsProtocol;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\CoreSchemas;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\FolderSchemas;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use App\Service\Mcp\Schemas\ResultEnvelope;
use App\Service\Mcp\Schemas\SafeContractValidator;
use App\Service\Mcp\Schemas\SchemaValidator;
use App\Service\Mcp\Schemas\ViolationCode;
use stdClass;

/**
 * Explicit detached snapshots only. No ORM accessors, relations, URL minting,
 * normalization via JSON encoding, or whole-resource serialization.
 */
final class MetadataProjector
{
    private readonly ResultEnvelope $results;

    public function __construct(private readonly OperationSchemaRegistry $registry)
    {
        $this->results = new ResultEnvelope($registry, new SafeContractValidator($registry));
    }

    public function context(array $identifiers, array $grantSnapshot): stdClass
    {
        $data = $this->pick($identifiers, ['user_id', 'client_id', 'connection_id', 'consent_version', 'policy_version']);
        $data->account_grants = $grantSnapshot['account_grants'] ?? null;
        if (! isset($grantSnapshot['workspaces']) || ! is_array($grantSnapshot['workspaces'])
            || ! array_is_list($grantSnapshot['workspaces']) || count($grantSnapshot['workspaces']) > 100) {
            throw ContractViolation::at(ErrorCode::InvalidOutput, '$.workspaces', ViolationCode::Type);
        }
        $data->workspaces = [];
        foreach ($grantSnapshot['workspaces'] as $workspace) {
            if (! is_array($workspace)) {
                throw ContractViolation::at(ErrorCode::InvalidOutput, '$.workspaces', ViolationCode::Type);
            }
            $projected = $this->pick($workspace, ['workspace_id', 'grants', 'forms']);
            if ($projected->forms !== null) {
                if (! is_array($projected->forms) || ! array_is_list($projected->forms) || count($projected->forms) > 100) {
                    throw ContractViolation::at(ErrorCode::InvalidOutput, '$.workspaces', ViolationCode::Type);
                }
                $forms = [];
                foreach ($projected->forms as $form) {
                    if (! is_array($form)) {
                        throw ContractViolation::at(ErrorCode::InvalidOutput, '$.workspaces', ViolationCode::Type);
                    }
                    $forms[] = $this->pick($form, ['form_id', 'field_ids']);
                }
                $projected->forms = $forms;
            }
            $data->workspaces[] = $projected;
        }

        return $this->results->make('context.current', 'read', $data)->data;
    }

    public function workspace(array $row): stdClass
    {
        return (new SchemaValidator())->validate(CoreSchemas::workspace(), $this->pick($row, [
            'workspace_id' => 'id', 'name', 'role',
        ]), ErrorCode::InvalidOutput);
    }

    public function account(array $row, int $userId): stdClass
    {
        $data = $this->results->make('account.profile.read', 'read', $this->pick($row, [
            'user_id' => 'id', 'name', 'email', 'email_verified', 'two_factor_enabled', 'can_change_email',
        ]))->data;
        if ($data->user_id !== $userId) {
            throw ContractViolation::at(ErrorCode::InvalidOutput, '$.user_id', ViolationCode::Inconsistent);
        }

        return $data;
    }

    public function formSummary(array $row): stdClass
    {
        return (new SchemaValidator())->validate(CoreSchemas::formSummary(), $this->pick($row, [
            'workspace_id', 'form_id' => 'id', 'title', 'visibility', 'revision', 'updated_at',
        ]), ErrorCode::InvalidOutput);
    }

    public function folder(array $row): stdClass
    {
        return (new SchemaValidator())->validate(FolderSchemas::folder(), $this->pick($row, [
            'folder_id' => 'id', 'workspace_id', 'name', 'color', 'position',
        ]), ErrorCode::InvalidOutput);
    }

    public function form(array $row, array $properties, FieldSelection $selection): stdClass
    {
        $data = $this->formSummary($row);
        $selection->assertScope($data->workspace_id, $data->form_id, ErrorCode::InvalidOutput);
        if ($selection->schemaRevision !== $data->revision) {
            throw ContractViolation::at(ErrorCode::InvalidOutput, '$.revision', ViolationCode::Inconsistent);
        }
        $data->projection = 'safe_definition_v1';
        $data->fields = $this->fields($properties, $selection);
        $data->settings = [];
        foreach ($this->settingSources() as $setting => $locator) {
            $source = $locator['container'] === null ? $row : ($row[$locator['container']] ?? []);
            if (! is_array($source)) {
                throw ContractViolation::at(ErrorCode::InvalidOutput, '$.settings', ViolationCode::Type);
            }
            if (array_key_exists($locator['key'], $source)) {
                $data->settings[] = (object) ['setting' => $setting, 'value' => $source[$locator['key']]];
            }
        }

        return $this->results->make('forms.read', 'read', $data, $selection)->data;
    }

    /** @return array<string, array{container: ?string, key: string}> Reviewed detached source keys, not a model dump. */
    public function settingSources(): array
    {
        $sources = [];
        $cases = $this->registry->get('forms.settings.draft')->input->properties['changes']->items->cases;
        foreach (FormSettingsCatalog::spec() as $group => $settings) {
            foreach ($settings as $key => $descriptor) {
                if (! isset($cases[$group.'.'.$key])) {
                    continue;
                }
                $sources[$group.'.'.$key] = ['container' => $descriptor['container'] ?? null, 'key' => $descriptor['target'] ?? $key];
            }
        }

        return $sources;
    }

    /** @return list<stdClass> */
    public function fields(array $properties, FieldSelection $selection): array
    {
        $definitions = StoredDefinitions::index($properties);
        $fields = [];
        foreach ($selection->ids() as $id) {
            if (SubmissionRowExpander::splitColumnId($id) !== null) {
                continue;
            }
            if (! isset($definitions[$id])) {
                throw ContractViolation::at(ErrorCode::InvalidOutput, '$.fields', ViolationCode::Unsupported);
            }
            $field = $definitions[$id];
            $metadata = $this->field($field, $selection);
            $metadata->children = [];
            if ($metadata->field_type === 'repeater') {
                $group = StoredDefinitions::repeater($field, null);
                foreach ($selection->ids() as $childId) {
                    $parts = SubmissionRowExpander::splitColumnId($childId);
                    if ($parts === null || $parts[0] !== $id) {
                        continue;
                    }
                    if (! isset($group['fields'][$parts[1]])) {
                        throw ContractViolation::at(ErrorCode::InvalidOutput, '$.fields', ViolationCode::Unsupported);
                    }
                    $child = $group['fields'][$parts[1]];
                    $metadata->children[] = $this->field($child, $selection, $id, ($child['archived'] ?? false) ? 'archived_definition' : 'current_definition');
                }
            }
            $fields[] = $metadata;
        }
        $data = (object) ['workspace_id' => $selection->workspaceId, 'form_id' => $selection->formId, 'fields' => $fields];

        return $this->results->make('forms.fields.inspect', 'read', $data, $selection)->data->fields;
    }

    public function history(array $row): stdClass
    {
        return (new SchemaValidator())->validate(CoreSchemas::history(), $this->pick($row, [
            'version_id' => 'id', 'form_id', 'created_at', 'creator_id',
        ]), ErrorCode::InvalidOutput);
    }

    public function integration(array $row): stdClass
    {
        $schema = $this->registry->get('integrations.read')->output->cases['read']->properties['data']->properties['items']->items;
        $metadata = $this->pick($row, [
            'integration_id' => 'id', 'form_id', 'integration_type' => 'integration_id', 'status',
        ]);
        if ($metadata->integration_type === SheetsProtocol::INTEGRATION_ID) {
            $metadata->integration_type = 'google_sheets';
        }

        return (new SchemaValidator())->validate($schema, $metadata, ErrorCode::InvalidOutput);
    }

    public function artifact(array $metadata): stdClass
    {
        return $this->results->make('artifacts.redeem', 'read', $this->pick($metadata, [
            'artifact_id', 'workspace_id', 'form_id', 'media_type', 'bytes', 'created_at', 'expires_at', 'status',
        ]))->data;
    }

    private function field(array $field, FieldSelection $selection, ?string $groupId = null, string $provenance = 'current_definition'): stdClass
    {
        $definition = StoredDefinitions::assertMatches($field, $selection, $groupId);
        $value = $this->pick($field, ['name']);
        $value->field_id = $definition->id;
        $value->field_type = $definition->type;
        $value->provenance = $provenance;
        $value->required = $field['required'] ?? false;
        $value->hidden = $field['hidden'] ?? false;

        return $value;
    }

    /** Known fields only. Missing data is an error; explicit null is preserved. */
    private function pick(array $row, array $keys): stdClass
    {
        $value = new stdClass();
        foreach ($keys as $target => $source) {
            if (! array_key_exists($source, $row)) {
                throw ContractViolation::at(ErrorCode::InvalidOutput, '$', ViolationCode::Missing);
            }
            $value->{is_int($target) ? $source : $target} = $row[$source];
        }

        return $value;
    }
}
