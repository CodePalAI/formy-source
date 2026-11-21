<?php

namespace App\Service\Mcp\Auth;

use App\Models\Forms\Form;
use App\Models\Workspace;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use stdClass;

final readonly class McpAuthorizationTarget
{
    private function __construct(
        public ?int $workspaceId,
        public ?int $formId,
        public array $fieldIds,
        public ?string $collectionKind = null,
        public array $collectionIds = [],
    ) {
    }

    public static function account(): self
    {
        return new self(null, null, []);
    }

    public static function workspace(Workspace $workspace): self
    {
        return new self((int) $workspace->id, null, []);
    }

    /** Include every output, filter, sort, grouping, count and historical/repeater field. */
    public static function form(Form $form, array $fieldIds = []): self
    {
        return new self((int) $form->workspace_id, (int) $form->id, $fieldIds);
    }

    /** Server-resolved returned and lookahead IDs, not a caller-supplied query scope. */
    public static function formCollection(Workspace $workspace, array $formIds): self
    {
        if (! $workspace->exists || (int) $workspace->id < 1) {
            throw new McpOAuthException('access_denied', 403);
        }
        self::assertCollectionIds($formIds);

        return new self((int) $workspace->id, null, [], 'form_collection', $formIds);
    }

    /** Navigation metadata only; these IDs grant no workspace-level actions. */
    public static function workspaceNavigation(array $workspaceIds): self
    {
        self::assertCollectionIds($workspaceIds);

        return new self(null, null, [], 'workspace_navigation', $workspaceIds);
    }

    /** Recorded requirements only; this grants no access to a current object. */
    public static function fromRecorded(stdClass $value): self
    {
        $keys = array_keys(get_object_vars($value));
        sort($keys);
        if ($keys !== ['collection_ids', 'collection_kind', 'field_ids', 'form_id', 'workspace_id']
            || ($value->workspace_id !== null && (! is_int($value->workspace_id) || $value->workspace_id < 1))
            || ($value->form_id !== null && (! is_int($value->form_id) || $value->form_id < 1 || $value->workspace_id === null))
            || ! is_array($value->field_ids) || ! array_is_list($value->field_ids)
            || count($value->field_ids) > 1000
            || array_filter($value->field_ids, static fn ($id) => ! is_string($id) || $id === '') !== []
            || ($value->form_id === null && $value->field_ids !== [])
            || ! is_array($value->collection_ids) || ! array_is_list($value->collection_ids)
            || ! in_array($value->collection_kind, [null, 'form_collection', 'workspace_navigation'], true)
            || ($value->collection_kind === null && $value->collection_ids !== [])
            || ($value->collection_kind !== null && ($value->form_id !== null || $value->field_ids !== []))
            || ($value->collection_kind === 'form_collection' && $value->workspace_id === null)
            || ($value->collection_kind === 'workspace_navigation' && $value->workspace_id !== null)) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
        try {
            self::assertCollectionIds($value->collection_ids);
        } catch (McpOAuthException) {
            throw new OperationException(OperationFailure::StaleProposal);
        }

        return new self($value->workspace_id, $value->form_id, $value->field_ids, $value->collection_kind, $value->collection_ids);
    }

    private static function assertCollectionIds(array $ids): void
    {
        if (! array_is_list($ids) || count($ids) > 1000) {
            throw new McpOAuthException('access_denied', 403);
        }
        $seen = [];
        foreach ($ids as $id) {
            if (! is_int($id) || $id < 1 || isset($seen[$id])) {
                throw new McpOAuthException('access_denied', 403);
            }
            $seen[$id] = true;
        }
    }
}
