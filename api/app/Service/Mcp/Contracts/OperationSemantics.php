<?php

namespace App\Service\Mcp\Contracts;

use InvalidArgumentException;

final readonly class OperationSemantics
{
    private const READ_COLLECTION_TARGETS = [
        'forms.list' => 'form_collection',
        'workspaces.read' => 'workspace_navigation',
    ];

    private function __construct(
        public Risk $risk,
        public bool $mutates,
        public bool $writesFormDefinition,
        public string $target,
        public string $revision,
        public string $idempotency,
        public string $approval,
        public string $job,
        public string $provider,
        public string $selection,
        public string $notes,
    ) {
    }

    public static function fromArray(array $data, Risk $risk, string $id): self
    {
        ContractData::keys($data, ['target', 'form_definition', 'revision', 'job', 'provider', 'selection', 'notes'], [], "{$id}.semantics");
        $target = ContractData::choice($data['target'], ['principal', 'workspace', 'form', 'draft_only', 'live_form', 'selection', 'operation', 'participant', 'none', ...array_values(self::READ_COLLECTION_TARGETS)], "{$id}.target");
        $revision = ContractData::choice($data['revision'], ['required', 'initialize', 'not_applicable'], "{$id}.revision");
        $formDefinition = ContractData::boolean($data['form_definition'], "{$id}.form_definition");
        $mutates = ! in_array($risk, [Risk::Read, Risk::Excluded], true);
        $provider = ContractData::choice($data['provider'], ['none', 'read', 'configuration', 'delivery', 'financial', 'browser'], "{$id}.provider");
        $job = ContractData::choice($data['job'], ['none', 'durable', 'existing_job_adapter'], "{$id}.job");
        $selection = ContractData::choice($data['selection'], ['none', 'single', 'frozen'], "{$id}.selection");

        $collectionTarget = self::READ_COLLECTION_TARGETS[$id] ?? null;
        if ($collectionTarget !== null && $target !== $collectionTarget) {
            throw new InvalidArgumentException("{$id}: requires its canonical read-collection target [{$collectionTarget}], not whole-workspace or artificial object authority.");
        }
        if (in_array($target, self::READ_COLLECTION_TARGETS, true)
            && ($target !== $collectionTarget || $risk !== Risk::Read || $formDefinition
                || $revision !== 'not_applicable' || $job !== 'none' || $provider !== 'none' || $selection !== 'frozen')) {
            throw new InvalidArgumentException("{$id}: read-collection targets require their exact operation, read-only risk, frozen IDs and no revision, provider, job or form-definition effects.");
        }
        if ($formDefinition && (! $mutates || $revision === 'not_applicable')) {
            throw new InvalidArgumentException("{$id}: every form-definition writer requires a revision or initializes a new revision.");
        }
        if ($risk === Risk::DraftEdit && ($target !== 'draft_only' || $provider !== 'none')) {
            throw new InvalidArgumentException("{$id}: direct draft edits must target drafts only and have no external effects.");
        }
        if ($risk === Risk::Read && ! in_array($provider, ['none', 'read'], true)) {
            throw new InvalidArgumentException("{$id}: a read cannot dispatch or configure an external effect.");
        }
        if ($target === 'selection' && $mutates && $selection !== 'frozen') {
            throw new InvalidArgumentException("{$id}: bulk mutations require a frozen selection.");
        }
        if ($risk === Risk::Excluded && ($target !== 'none' || $revision !== 'not_applicable' || $provider !== 'none' || $job !== 'none' || $selection !== 'none')) {
            throw new InvalidArgumentException("{$id}: excluded inventory cannot declare executable effects or jobs.");
        }

        $classification = $risk->classification();

        return new self(
            $risk,
            $mutates,
            $formDefinition,
            $target,
            $revision,
            match ($classification) {
                Classification::BrowserCompleted => 'browser_owned',
                Classification::Excluded => 'not_applicable',
                default => $mutates ? 'required' : 'not_applicable',
            },
            match ($classification) {
                Classification::ApprovalGated => 'fresh_formy',
                Classification::BrowserCompleted => 'trusted_browser',
                Classification::Excluded => 'not_applicable',
                Classification::Direct => 'none',
            },
            $job,
            $provider,
            $selection,
            ContractData::text($data['notes'], "{$id}.semantics.notes"),
        );
    }
}
