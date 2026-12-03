<?php

declare(strict_types=1);

namespace App\Service\Forms\Submissions\Completion;

use JsonSerializable;
use LogicException;
use SensitiveParameter;
use stdClass;

/** An unverified observation value. Only a separately authorized durable read can establish its facts. */
final readonly class CompletionReceipt implements JsonSerializable
{
    public const ITEM_STATES = [
        'pending', 'queued', 'claimed', 'attempt_started', 'handed_off', 'succeeded', 'accepted',
        'delivered', 'refused', 'failed_safe', 'uncertain', 'held', 'cancelled', 'expired', 'not_applicable',
    ];

    private function __construct(private string $encoded)
    {
    }

    public static function fromObservation(#[SensitiveParameter] mixed $input): self
    {
        $value = CompletionLimits::record($input, [
            'format_version', 'kind', 'observed_at', 'identity', 'write', 'completion_id',
            'release', 'publication', 'items',
        ]);
        if ($value->format_version !== CompletionLimits::VERSION || $value->kind !== 'native_completion_observation') {
            self::invalid();
        }
        $at = CompletionLimits::instant($value->observed_at);
        $value->identity = CompletionLimits::record($value->identity, [
            'workspace_id', 'form_id', 'submission_id', 'original_form_revision', 'original_submission_revision',
        ]);
        foreach (get_object_vars($value->identity) as $id) {
            CompletionLimits::identifier($id);
        }
        $value->write = CompletionLimits::record($value->write, ['state', 'changed', 'form_revision', 'submission_revision', 'status']);
        CompletionLimits::choice($value->write->state, ['committed', 'outcome_unconfirmed']);
        CompletionLimits::choice($value->release, ['not_applicable', 'awaiting_release', 'released', 'unknown']);
        CompletionLimits::choice($value->publication, [
            'not_applicable', 'outcome_unconfirmed', 'awaiting_release', 'pending', 'in_progress',
            'partial', 'uncertain', 'settled', 'cancelled', 'expired', 'blocked',
        ]);
        if ($value->completion_id !== null) {
            CompletionLimits::uuid($value->completion_id);
        }
        $items = $seen = [];
        foreach (CompletionLimits::items($value->items, CompletionLimits::EFFECTS) as $position => $item) {
            $item = CompletionLimits::record($item, [
                'item_id', 'position', 'family', 'variant', 'state', 'code',
                'attempt_started_at', 'native_record_id', 'evidence',
            ]);
            CompletionLimits::uuid($item->item_id);
            $family = CompletionFamily::parse($item->family);
            $family->variant($item->variant);
            CompletionLimits::choice($item->state, self::ITEM_STATES);
            if ($item->position !== $position || isset($seen[$item->item_id])) {
                self::invalid();
            }
            $seen[$item->item_id] = true;
            $codes = match ($item->state) {
                'refused' => ['authority_changed', 'stale_selection', 'destination_changed', 'capacity', 'unavailable'],
                'failed_safe' => ['not_sent', 'unavailable'],
                'uncertain' => ['unknown_effect'],
                'held' => ['release_unknown', 'unavailable'],
                'cancelled' => ['cancelled'],
                'expired' => ['expired'],
                'not_applicable' => ['disabled', 'condition_false', 'already_recorded'],
                default => [],
            };
            if ($codes === []) {
                if ($item->code !== null) {
                    self::invalid();
                }
            } else {
                CompletionLimits::choice($item->code, $codes);
            }
            if ($item->native_record_id !== null) {
                CompletionLimits::identifier($item->native_record_id);
            }
            $started = $item->attempt_started_at === null ? null : CompletionLimits::instant($item->attempt_started_at);
            if (($started !== null && $started > $at)
                || (in_array($item->state, ['attempt_started', 'accepted', 'delivered', 'uncertain'], true) && $started === null)
                || (in_array($item->state, ['pending', 'queued', 'claimed', 'refused', 'failed_safe', 'held', 'cancelled', 'expired', 'not_applicable'], true) && $started !== null)) {
                self::invalid();
            }
            if ($item->evidence !== null) {
                $item->evidence = CompletionLimits::record($item->evidence, ['kind', 'identity_sha256', 'observed_at']);
                CompletionLimits::choice($item->evidence->kind, [
                    'native_record', 'local_callback', 'provider_acceptance', 'provider_delivery', 'reconciliation',
                    'bounded_diagnostic_capture', 'local_diagnostic_publication',
                ]);
                CompletionLimits::digest($item->evidence->identity_sha256);
                $evidenceAt = CompletionLimits::instant($item->evidence->observed_at);
                if ($evidenceAt > $at || ($started !== null && $evidenceAt < $started)) {
                    self::invalid();
                }
            }
            $proof = $item->evidence?->kind;
            $localSuccess = match ($family) {
                CompletionFamily::CacheInvalidation => ['local_callback', 'reconciliation'],
                CompletionFamily::ModelAudit, CompletionFamily::LifecycleFirstSubmission => ['native_record', 'reconciliation'],
                // These attest only to local obligations, not an external Logger/Sentry send.
                CompletionFamily::Diagnostic => ['bounded_diagnostic_capture', 'local_diagnostic_publication'],
                default => [],
            };
            if (($item->state === 'accepted' && ! in_array($proof, ['provider_acceptance', 'reconciliation'], true))
                || ($item->state === 'delivered' && ! in_array($proof, ['provider_delivery', 'reconciliation'], true))
                || (in_array($item->state, ['accepted', 'delivered'], true)
                    && ! $family->hasDestination() && $family !== CompletionFamily::Telemetry)
                || (in_array($item->state, ['pending', 'queued', 'claimed', 'attempt_started', 'held'], true)
                    && $item->evidence !== null)
                || ($item->state === 'succeeded'
                    && (! in_array($proof, $localSuccess, true)
                        || ($family !== CompletionFamily::CacheInvalidation && $item->native_record_id === null)))
                || ($item->state === 'uncertain' && ($item->code !== 'unknown_effect' || $item->evidence !== null))
                || ($item->state === 'cancelled' && $item->code !== 'cancelled')
                || ($item->state === 'expired' && $item->code !== 'expired')) {
                self::invalid();
            }
            CompletionLimits::encode($item, CompletionLimits::ITEM_RECEIPT_BYTES);
            $items[] = $item;
        }
        $value->items = $items;
        self::consistent($value);

        return new self(CompletionLimits::encode($value));
    }

    private static function consistent(#[SensitiveParameter] stdClass $value): void
    {
        $write = $value->write;
        if ($write->state === 'outcome_unconfirmed') {
            if ($write->changed !== null || $write->form_revision !== null || $write->submission_revision !== null
                || $write->status !== null || $value->release !== 'unknown'
                || $value->publication !== 'outcome_unconfirmed' || $value->items !== []) {
                self::invalid();
            }

            return;
        }
        CompletionLimits::boolean($write->changed);
        CompletionLimits::identifier($write->form_revision);
        CompletionLimits::identifier($write->submission_revision);
        CompletionLimits::choice($write->status, ['partial', 'completed']);
        if (! $write->changed) {
            if ($write->form_revision !== $value->identity->original_form_revision
                || $write->submission_revision !== $value->identity->original_submission_revision
                || $value->completion_id !== null || $value->items !== []
                || $value->release !== 'not_applicable' || $value->publication !== 'not_applicable') {
                self::invalid();
            }

            return;
        }
        if ($value->completion_id === null || $write->form_revision < $value->identity->original_form_revision
            || $write->submission_revision <= $value->identity->original_submission_revision
            || $value->release === 'not_applicable'
            || in_array($value->publication, ['not_applicable', 'outcome_unconfirmed'], true)) {
            self::invalid();
        }
        $states = array_column($value->items, 'state');
        if ($value->release !== 'released') {
            if (array_diff($states, ['pending', 'held', 'cancelled', 'expired']) !== []
                || ! in_array($value->publication, [
                    $value->release === 'unknown' ? 'blocked' : 'awaiting_release', 'cancelled', 'expired',
                ], true)) {
                self::invalid();
            }
        } elseif ($value->publication === 'awaiting_release') {
            self::invalid();
        }
        if (in_array('uncertain', $states, true) !== ($value->publication === 'uncertain')) {
            self::invalid();
        }
        $positive = array_intersect($states, ['succeeded', 'accepted', 'delivered']);
        $terminal = ['succeeded', 'accepted', 'delivered', 'refused', 'failed_safe', 'cancelled', 'expired', 'not_applicable'];
        if (($value->publication === 'pending' && array_diff($states, ['pending', 'queued']) !== [])
            || ($value->publication === 'in_progress' && array_intersect($states, ['claimed', 'attempt_started', 'handed_off']) === [])
            || ($value->publication === 'partial' && ($positive === [] || count($positive) === count($states)))
            || ($value->publication === 'settled' && array_diff($states, $terminal) !== [])
            || ($value->release === 'released' && $value->publication === 'blocked'
                && array_diff($states, ['pending', 'held', 'refused', 'failed_safe', 'cancelled', 'expired', 'not_applicable']) !== [])
            || ($value->publication === 'cancelled' && ($states === [] || array_diff($states, ['cancelled']) !== []))
            || ($value->publication === 'expired' && ($states === [] || array_diff($states, ['expired']) !== []))) {
            self::invalid();
        }
    }

    public function value(): stdClass
    {
        return json_decode($this->encoded, false, 32, JSON_THROW_ON_ERROR);
    }

    public function encoded(): string
    {
        return $this->encoded;
    }

    public function counts(): array
    {
        $counts = array_fill_keys(self::ITEM_STATES, 0);
        foreach ($this->value()->items as $item) {
            $counts[$item->state]++;
        }

        return ['total' => array_sum($counts), ...$counts];
    }

    public function jsonSerialize(): stdClass
    {
        return $this->value();
    }

    public function __debugInfo(): array
    {
        return ['kind' => 'native_completion_observation', 'counts' => $this->counts()];
    }

    public function __serialize(): never
    {
        throw new LogicException('Completion observations require bounded decoding.');
    }

    public function __unserialize(#[SensitiveParameter] array $data): never
    {
        throw new LogicException('Completion observations require bounded decoding.');
    }

    private static function invalid(): never
    {
        throw new CompletionException(CompletionFailure::InvalidReceipt);
    }
}
