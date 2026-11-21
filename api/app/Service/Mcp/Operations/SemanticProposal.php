<?php

namespace App\Service\Mcp\Operations;

use App\Service\Mcp\Schemas\Scalars;
use App\Service\Mcp\Schemas\FormsLifecycle\CreateSchemas;
use App\Service\Mcp\Schemas\SchemaValidator;
use App\Service\Plans\EntitlementException;
use App\Service\Plans\EntitlementWitness;
use stdClass;

/**
 * Server-resolved semantics, never a model-authored approval summary.
 * The adapter validates its changes/destination/quota schemas before construction.
 */
final readonly class SemanticProposal
{
    /**
     * @param list<stdClass> $targets Exact {type,id,workspace_id,revision} records.
     * @param list<stdClass> $fields Exact {form_id,field_ids} selections.
     * @param list<int> $rowIds
     * @param list<int> $recipientIds
     * @param list<EffectIntent> $effects
     */
    public function __construct(
        public int $schemaVersion,
        public array $targets,
        public array $fields,
        public array $rowIds,
        public array $recipientIds,
        public ?stdClass $destination,
        public ?stdClass $cost,
        public stdClass $quota,
        public stdClass $changes,
        public array $effects,
        public ?EntitlementWitness $entitlementWitness = null,
    ) {
        $limit = app(OperationLimits::class)->get('max_items');
        $fieldLength = Scalars::field()->constraints['maxLength'];
        if ($schemaVersion < 1 || count($targets) < 1) {
            throw new OperationException(OperationFailure::InvalidInput);
        }
        foreach ([$targets, $fields, $rowIds, $recipientIds, $effects] as $items) {
            if (! array_is_list($items) || count($items) > $limit) {
                throw new OperationException(OperationFailure::LimitExceeded);
            }
        }
        foreach ([$rowIds, $recipientIds] as $ids) {
            if (count(array_unique($ids, SORT_REGULAR)) !== count($ids)) {
                throw new OperationException(OperationFailure::InvalidInput);
            }
            foreach ($ids as $id) {
                if (! is_int($id) || $id < 1) {
                    throw new OperationException(OperationFailure::InvalidInput);
                }
            }
        }
        foreach ($targets as $target) {
            if ($schemaVersion === CreateSchemas::PROPOSAL_VERSION && $target instanceof stdClass
                && ($target->type ?? null) === 'form_initialization') {
                (new SchemaValidator())->validate(CreateSchemas::target(), $target);
                if (count($targets) !== 1 || $fields !== [] || $rowIds !== [] || $recipientIds !== []
                    || $destination !== null || $cost !== null || $effects !== [] || get_object_vars($quota) !== []) {
                    throw new OperationException(OperationFailure::InvalidInput);
                }

                continue;
            }
            if (! $target instanceof stdClass
                || array_diff(array_keys(get_object_vars($target)), ['type', 'id', 'workspace_id', 'revision']) !== []
                || ! in_array($target->type ?? null, ['account', 'workspace', 'form'], true)
                || ! is_int($target->id ?? null) || $target->id < 1
                || ! is_int($target->revision ?? null) || $target->revision < 1 || $target->revision > 9007199254740991
                || ! property_exists($target, 'workspace_id')
                || ($target->type === 'form' && (! is_int($target->workspace_id) || $target->workspace_id < 1))
                || ($target->type !== 'form' && $target->workspace_id !== null)) {
                throw new OperationException(OperationFailure::InvalidInput);
            }
        }
        foreach ($fields as $selection) {
            if (! $selection instanceof stdClass
                || ! is_int($selection->form_id ?? null) || $selection->form_id < 1
                || ! is_array($selection->field_ids ?? null) || ! array_is_list($selection->field_ids)
                || count($selection->field_ids) > $limit
                || array_diff(array_keys(get_object_vars($selection)), ['form_id', 'field_ids']) !== []) {
                throw new OperationException(OperationFailure::InvalidInput);
            }
            foreach ($selection->field_ids as $field) {
                if (! is_string($field) || ! preg_match('/\A[A-Za-z0-9_:.-]{1,'.$fieldLength.'}\z/', $field)) {
                    throw new OperationException(OperationFailure::InvalidInput);
                }
            }
        }
        if ($cost !== null
            && (array_keys(get_object_vars($cost)) === []
                || array_diff(array_keys(get_object_vars($cost)), ['amount_minor', 'currency']) !== []
                || ! is_int($cost->amount_minor ?? null) || $cost->amount_minor < 0 || $cost->amount_minor > 9007199254740991
                || ! is_string($cost->currency ?? null) || ! preg_match('/\A[A-Z]{3}\z/', $cost->currency))) {
            throw new OperationException(OperationFailure::InvalidInput);
        }
        foreach ($effects as $effect) {
            if (! $effect instanceof EffectIntent) {
                throw new OperationException(OperationFailure::InvalidInput);
            }
            app(OperationPayloads::class)->canonical($effect->value(), app(OperationLimits::class)->get('effect_bytes'));
        }
        app(OperationPayloads::class)->canonical($this->value(), app(OperationLimits::class)->get('proposal_bytes'));
    }

    public function value(): stdClass
    {
        $value = (object) [
            'schema_version' => $this->schemaVersion,
            'targets' => $this->targets,
            'fields' => $this->fields,
            'row_ids' => $this->rowIds,
            'recipient_ids' => $this->recipientIds,
            'destination' => $this->destination,
            'cost' => $this->cost,
            'quota' => $this->quota,
            'changes' => $this->changes,
            'effects' => array_map(fn (EffectIntent $effect) => $effect->value(), $this->effects),
        ];
        if ($this->entitlementWitness !== null) {
            $value->entitlement_witness = $this->entitlementWitness->value();
        }

        return $value;
    }

    public static function fromValue(stdClass $value): self
    {
        try {
            $witness = property_exists($value, 'entitlement_witness')
                ? EntitlementWitness::fromValue($value->entitlement_witness)
                : null;
        } catch (EntitlementException) {
            throw new OperationException(OperationFailure::InvalidInput);
        }

        return new self(
            $value->schema_version,
            $value->targets,
            $value->fields,
            $value->row_ids,
            $value->recipient_ids,
            $value->destination,
            $value->cost,
            $value->quota,
            $value->changes,
            array_map(fn (stdClass $effect) => EffectIntent::fromValue($effect), $value->effects),
            $witness,
        );
    }
}
