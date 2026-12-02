<?php

declare(strict_types=1);

namespace App\Service\Forms\Submissions\Completion;

use JsonSerializable;
use LogicException;
use SensitiveParameter;
use stdClass;

/** A bounded potential-selection description, never proof that native admission occurred. */
final readonly class PotentialCompletionAdmission implements JsonSerializable
{
    private function __construct(private string $encoded)
    {
    }

    public static function fromValue(#[SensitiveParameter] mixed $input, CompletionLimits $limits): self
    {
        $value = CompletionLimits::record($input, [
            'format_version', 'stage', 'identity', 'deadlines', 'preparation_allowance',
            'projection', 'bounds', 'integration_ids', 'lifecycle_definition_ids',
            'lifecycle_run_ids', 'selections',
        ]);
        if ($value->format_version !== CompletionLimits::VERSION || $value->stage !== 'potential'
            || $value->preparation_allowance !== $limits->newPreparationAllowance) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }
        $value->identity = CompletionLimits::identity($value->identity);
        $value->deadlines = CompletionLimits::deadlines(
            $value->deadlines,
            $value->identity->entitlement_witness->valid_until,
        );
        $value->bounds = $limits->counts($value->bounds);
        $value->projection = self::projection($value->projection);
        $value->integration_ids = CompletionLimits::ids($value->integration_ids, $value->bounds->integrations);
        $value->lifecycle_definition_ids = CompletionLimits::ids($value->lifecycle_definition_ids, $value->bounds->lifecycle_definitions);
        $value->lifecycle_run_ids = CompletionLimits::ids($value->lifecycle_run_ids, $value->bounds->lifecycle_runs);

        $selections = [];
        $seen = [];
        $effects = $destinations = $phase = 0;
        foreach (CompletionLimits::items($value->selections, CompletionLimits::EFFECTS) as $selection) {
            $selection = CompletionLimits::record($selection, [
                'key', 'family', 'variant', 'integration_id', 'maximum_effects',
                'maximum_destinations', 'recipient_mode', 'recipient_bindings', 'depends_on',
            ]);
            CompletionLimits::digest($selection->key);
            $family = CompletionFamily::parse($selection->family);
            $family->variant($selection->variant);
            if (isset($seen[$selection->key]) || $family->phase() < $phase) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
            $seen[$selection->key] = true;
            $phase = $family->phase();
            if ($family->integrationKind($selection->variant) !== null) {
                CompletionLimits::identifier($selection->integration_id);
                if (! in_array($selection->integration_id, $value->integration_ids, true)) {
                    throw new CompletionException(CompletionFailure::InvalidEnvelope);
                }
            } elseif ($selection->integration_id !== null) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
            $effects += CompletionLimits::integer($selection->maximum_effects, 1, CompletionLimits::EFFECTS);
            $destinations += CompletionLimits::integer($selection->maximum_destinations, 0, CompletionLimits::DESTINATIONS);
            $selection->depends_on = self::dependencies($selection->depends_on);
            if (array_diff($selection->depends_on, $value->projection->unresolved) !== []) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
            $bindings = [];
            foreach (CompletionLimits::items($selection->recipient_bindings, CompletionLimits::DESTINATIONS) as $binding) {
                $bindings[] = CompletionLimits::digest($binding);
            }
            if (count(array_unique($bindings)) !== count($bindings)) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
            $selection->recipient_bindings = $bindings;
            CompletionLimits::choice($selection->recipient_mode, ['none', 'exact', 'computed']);
            if (! $family->hasDestination()) {
                if ($selection->recipient_mode !== 'none' || $bindings !== [] || $selection->maximum_destinations !== 0) {
                    throw new CompletionException(CompletionFailure::InvalidEnvelope);
                }
            } elseif ($selection->maximum_destinations !== $selection->maximum_effects
                || $selection->recipient_mode === 'none'
                || ($selection->recipient_mode === 'exact' && count($bindings) !== $selection->maximum_destinations)
                || ($selection->recipient_mode === 'computed' && ($bindings !== [] || $selection->depends_on === []))) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
            $selections[] = $selection;
        }
        if ($effects > $value->bounds->effects || $destinations > $value->bounds->destinations) {
            throw new CompletionException(CompletionFailure::LimitExceeded);
        }
        $value->selections = $selections;

        return new self(CompletionLimits::encode($value));
    }

    private static function projection(#[SensitiveParameter] mixed $input): stdClass
    {
        $value = CompletionLimits::record($input, [
            'validated_input_json', 'stored_candidate_json', 'samples', 'unresolved',
        ]);
        $value->validated_input_json = CompletionLimits::rawJson($value->validated_input_json, CompletionLimits::ANSWER_BYTES);
        $value->stored_candidate_json = CompletionLimits::rawJson($value->stored_candidate_json, CompletionLimits::ANSWER_BYTES);
        $value->unresolved = self::dependencies($value->unresolved);
        $samples = [];
        $seen = [];
        foreach (CompletionLimits::items($value->samples, CompletionLimits::EFFECTS) as $sample) {
            $sample = CompletionLimits::record($sample, ['field_id', 'kind', 'value']);
            CompletionLimits::field($sample->field_id);
            CompletionLimits::choice($sample->kind, ['uuid', 'time']);
            if ($sample->kind === 'uuid') {
                CompletionLimits::uuid($sample->value);
            } else {
                CompletionLimits::instant($sample->value);
            }
            $key = $sample->field_id.':'.$sample->kind;
            if (isset($seen[$key])) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
            $seen[$key] = true;
            $samples[] = $sample;
        }
        $value->samples = $samples;

        return $value;
    }

    private static function dependencies(#[SensitiveParameter] mixed $input): array
    {
        $values = CompletionLimits::items($input, 4);
        foreach ($values as $value) {
            CompletionLimits::choice($value, ['auto_id', 'authoritative_computed', 'uuid', 'time']);
        }
        if (count(array_unique($values)) !== count($values)) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }

        return $values;
    }

    /** Called on already structurally validated snapshots; this does not execute a selector. */
    public function assertSnapshotBounds(#[SensitiveParameter] stdClass $snapshot, stdClass $counts): void
    {
        $potential = $this->value();
        if ($snapshot->potential_digest !== $this->digest()
            || CompletionLimits::encode($snapshot->identity) !== CompletionLimits::encode($potential->identity)
            || CompletionLimits::encode($snapshot->deadlines) !== CompletionLimits::encode($potential->deadlines)) {
            throw new CompletionException(CompletionFailure::PotentialExceeded);
        }
        foreach (get_object_vars($potential->bounds) as $key => $maximum) {
            if ($counts->{$key} > $maximum) {
                throw new CompletionException(CompletionFailure::PotentialExceeded);
            }
        }
        self::assertSubsequence(array_column($snapshot->integrations, 'id'), $potential->integration_ids);
        self::assertSubsequence($snapshot->lifecycle->definition_ids, $potential->lifecycle_definition_ids);
        self::assertSubsequence($snapshot->lifecycle->run_ids, $potential->lifecycle_run_ids);
        $selections = [];
        foreach ($potential->selections as $position => $selection) {
            $selections[$selection->key] = [$position, $selection];
        }
        $previous = -1;
        $used = $recipients = [];
        foreach ($snapshot->effects as $effect) {
            if (! isset($selections[$effect->selection_key])) {
                throw new CompletionException(CompletionFailure::PotentialExceeded);
            }
            [$position, $selection] = $selections[$effect->selection_key];
            if ($position < $previous || $selection->family !== $effect->family
                || $selection->variant !== $effect->variant || $selection->integration_id !== $effect->integration_id) {
                throw new CompletionException(CompletionFailure::PotentialExceeded);
            }
            $previous = $position;
            $used[$selection->key] = ($used[$selection->key] ?? 0) + 1;
            if ($used[$selection->key] > $selection->maximum_effects) {
                throw new CompletionException(CompletionFailure::PotentialExceeded);
            }
            if ($effect->destination !== null) {
                $recipients[$selection->key][] = hash('sha256', CompletionLimits::encode($effect->destination));
            }
        }
        foreach ($recipients as $key => $bindings) {
            $selection = $selections[$key][1];
            if (count($bindings) > $selection->maximum_destinations
                || count(array_unique($bindings)) !== count($bindings)) {
                throw new CompletionException(CompletionFailure::PotentialExceeded);
            }
            if ($selection->recipient_mode === 'exact') {
                self::assertSubsequence($bindings, $selection->recipient_bindings);
            }
        }
    }

    private static function assertSubsequence(#[SensitiveParameter] array $actual, #[SensitiveParameter] array $potential): void
    {
        $position = 0;
        foreach ($actual as $value) {
            while ($position < count($potential) && $potential[$position] !== $value) {
                $position++;
            }
            if ($position === count($potential)) {
                throw new CompletionException(CompletionFailure::PotentialExceeded);
            }
            $position++;
        }
    }

    public function value(): stdClass
    {
        return json_decode($this->encoded, false, 64, JSON_THROW_ON_ERROR);
    }

    public function encoded(): string
    {
        return $this->encoded;
    }

    public function digest(): string
    {
        return hash('sha256', $this->encoded);
    }

    public function __debugInfo(): array
    {
        return ['stage' => 'potential', 'bytes' => strlen($this->encoded)];
    }

    public function jsonSerialize(): never
    {
        throw new LogicException('Private completion values require explicit bounded encoding.');
    }

    public function __serialize(): never
    {
        throw new LogicException('Private completion values require explicit bounded encoding.');
    }

    public function __unserialize(#[SensitiveParameter] array $data): never
    {
        throw new LogicException('Private completion values require explicit bounded decoding.');
    }
}
