<?php

declare(strict_types=1);

namespace App\Service\Forms\Submissions\Completion;

use JsonSerializable;
use LogicException;
use SensitiveParameter;
use stdClass;

/** Immutable data describing an accepted snapshot, not proof of a commit, release or permission. */
final readonly class CompletionEnvelope implements JsonSerializable
{
    private function __construct(private string $encoded)
    {
    }

    public static function fromValue(
        #[SensitiveParameter] mixed $input,
        PotentialCompletionAdmission $potential,
        CompletionLimits $limits,
    ): self {
        $value = CompletionLimits::record($input, [
            'format_version', 'stage', 'completion_id', 'potential_digest', 'identity', 'accepted',
            'deadlines', 'answers_json', 'meta_json', 'schema_json', 'integrations', 'lifecycle',
            'files', 'file_evidence', 'effects', 'diagnostics', 'audits', 'delivery_context', 'sheets_delivery_ids',
            'due_participant_ids',
        ]);
        if ($value->format_version !== CompletionLimits::VERSION || $value->stage !== 'accepted_snapshot'
            || $potential->value()->preparation_allowance !== $limits->newPreparationAllowance) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }
        CompletionLimits::uuid($value->completion_id);
        CompletionLimits::digest($value->potential_digest);
        $value->identity = CompletionLimits::identity($value->identity);
        $value->deadlines = CompletionLimits::deadlines($value->deadlines, $value->identity->entitlement_witness->valid_until);
        $value->answers_json = CompletionLimits::rawJson($value->answers_json, CompletionLimits::ANSWER_BYTES);
        $value->meta_json = CompletionLimits::rawJson($value->meta_json, CompletionLimits::META_BYTES, true);
        $value->schema_json = CompletionLimits::rawJson($value->schema_json, CompletionLimits::SCHEMA_BYTES);
        $value->accepted = CompletionLimits::accepted($value->accepted, $value->identity, $value->deadlines, $value->answers_json);
        $value->integrations = self::integrations($value->integrations);
        $value->lifecycle = CompletionLimits::record($value->lifecycle, ['definition_ids', 'run_ids']);
        $value->lifecycle->definition_ids = CompletionLimits::ids($value->lifecycle->definition_ids, CompletionLimits::LIFECYCLE_DEFINITIONS);
        $value->lifecycle->run_ids = CompletionLimits::ids($value->lifecycle->run_ids, CompletionLimits::LIFECYCLE_RUNS);
        $fileEvidence = CompletionFileEvidence::fromSnapshot((object) [
            'completion_id' => $value->completion_id, 'identity' => $value->identity,
            'accepted' => $value->accepted, 'deadlines' => $value->deadlines,
            'answers_json' => $value->answers_json, 'schema_json' => $value->schema_json,
            'files' => $value->files, 'file_evidence' => $value->file_evidence,
        ]);
        $files = $fileEvidence->value();
        $value->files = $files->files;
        $value->file_evidence = $files->header;
        $value->diagnostics = self::diagnostics($value);
        $value->audits = self::audits($value);
        $value->effects = self::effects($value);
        self::deliveryContext($value);

        $counts = $limits->counts((object) [
            'responses' => 1,
            'integrations' => count($value->integrations),
            'lifecycle_definitions' => count($value->lifecycle->definition_ids),
            'lifecycle_runs' => count($value->lifecycle->run_ids),
            'destinations' => count(array_filter($value->effects, static fn (stdClass $effect): bool => $effect->destination !== null)),
            'effects' => count($value->effects),
            'file_occurrences' => count($value->files),
            'managed_occurrences' => $fileEvidence->managedOccurrences,
            'new_preparations' => $fileEvidence->newPreparations,
            'diagnostics' => count($value->diagnostics),
            'audits' => count($value->audits),
        ]);
        $potential->assertSnapshotBounds($value, $counts);
        $encoded = CompletionLimits::encode($value);
        CompletionLimits::aggregateBytes([$potential->encoded(), $encoded]);

        return new self($encoded);
    }

    private static function integrations(#[SensitiveParameter] mixed $input): array
    {
        $result = $seen = [];
        foreach (CompletionLimits::items($input, CompletionLimits::INTEGRATIONS) as $value) {
            $value = CompletionLimits::record($value, ['id', 'kind', 'provider_account_id', 'settings']);
            CompletionLimits::identifier($value->id);
            CompletionLimits::choice($value->kind, [
                'email', 'sms', 'slack', 'discord', 'telegram', 'webhook', 'zapier',
                'n8n', 'activepieces', 'albato', 'make', 'pabbly', 'morning', 'google_drive', 'google_sheets',
            ]);
            if (isset($seen[$value->id])) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
            $seen[$value->id] = true;
            if ($value->provider_account_id !== null) {
                CompletionLimits::identifier($value->provider_account_id);
            }
            $settings = CompletionLimits::record($value->settings, [
                'version', 'source_digest', 'locale', 'field_ids', 'subject', 'body', 'body_format',
                'attachment_representation', 'sheets_protocol', 'row_mode',
            ]);
            if ($settings->version !== 1) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
            CompletionLimits::digest($settings->source_digest);
            if (! is_string($settings->locale) || ! preg_match('/\A[a-z]{2}(?:-[A-Z]{2})?\z/', $settings->locale)) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
            $fields = CompletionLimits::items($settings->field_ids, CompletionLimits::SETTINGS_BYTES);
            foreach ($fields as $field) {
                CompletionLimits::field($field);
            }
            if (count(array_unique($fields)) !== count($fields)) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
            CompletionLimits::text($settings->subject, CompletionLimits::SETTINGS_BYTES, true);
            CompletionLimits::text($settings->body, CompletionLimits::SETTINGS_BYTES, true);
            if (in_array($value->kind, ['email', 'sms'], true)) {
                CompletionLimits::choice($settings->body_format, $value->kind === 'sms' ? ['text'] : ['text', 'html']);
            } elseif ($settings->subject !== null || $settings->body !== null || $settings->body_format !== null) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
            if (in_array($settings->attachment_representation, ['cached_pdf', 'native_download', 'public_file_link'], true)) {
                throw new CompletionException(CompletionFailure::UnsupportedObligation);
            }
            CompletionLimits::choice($settings->attachment_representation, ['none', 'file_name', 'inline_image']);
            if ($value->kind === 'google_sheets') {
                CompletionLimits::choice($settings->sheets_protocol, ['legacy', 'v2']);
                CompletionLimits::choice($settings->row_mode, ['per_response', 'item_rows']);
            } elseif ($settings->sheets_protocol !== null || $settings->row_mode !== null) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
            CompletionLimits::encode($settings, CompletionLimits::SETTINGS_BYTES);
            $value->settings = $settings;
            $result[] = $value;
        }

        return $result;
    }

    private static function diagnostics(#[SensitiveParameter] stdClass $snapshot): array
    {
        $result = $seen = [];
        foreach (CompletionLimits::items($snapshot->diagnostics, CompletionLimits::DIAGNOSTICS) as $value) {
            $value = CompletionLimits::record($value, ['id', 'variant', 'level', 'context']);
            CompletionLimits::uuid($value->id);
            CompletionFamily::Diagnostic->variant($value->variant);
            $expectedLevel = in_array($value->variant, [
                'signing_condition_not_met', 'signing_already_complete', 'signing_initiated',
                'sheets_duplicate_suppressed', 'computed_tamper_overwritten',
            ], true) ? 'info' : 'warning';
            if ($value->level !== $expectedLevel) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
            if (isset($seen[$value->id])) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
            $seen[$value->id] = true;
            $context = CompletionLimits::record($value->context, [
                'workspace_id', 'form_id', 'submission_id', 'field_id', 'integration_id',
                'fields', 'count', 'cap', 'length', 'reason', 'detail',
            ]);
            foreach (['workspace_id', 'form_id', 'submission_id'] as $key) {
                if ($context->{$key} !== $snapshot->identity->{$key}) {
                    throw new CompletionException(CompletionFailure::InvalidEnvelope);
                }
            }
            if ($context->field_id !== null) {
                CompletionLimits::field($context->field_id);
            }
            if ($context->integration_id !== null) {
                CompletionLimits::identifier($context->integration_id);
            }
            foreach (CompletionLimits::items($context->fields, CompletionLimits::EFFECTS) as $field) {
                CompletionLimits::field($field);
            }
            if (count(array_unique($context->fields)) !== count($context->fields)) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
            if ($value->variant === 'computed_tamper_overwritten'
                && ($context->fields === [] || $context->count !== count($context->fields))) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
            foreach (['count', 'cap', 'length'] as $number) {
                if ($context->{$number} !== null) {
                    CompletionLimits::integer($context->{$number}, 0, 9_007_199_254_740_991);
                }
            }
            CompletionLimits::choice($context->reason, match ($value->variant) {
                'audit_snapshot_failed' => ['snapshot_failed'],
                'audit_persistence_failed' => ['persistence_failed'],
                'signing_conditions_failed' => ['evaluation_failed'],
                'signing_condition_not_met' => ['condition_false'],
                'signing_recipient_unresolved' => ['recipient_unresolved'],
                'signing_already_complete' => ['already_complete'],
                'signing_initiated' => ['initiated'],
                'sheets_duplicate_suppressed' => ['duplicate_delivery'],
                'sheets_settings_unreadable' => ['invalid_settings'],
                'computed_warning', 'computed_evaluation_failed' => [
                    'cap_exceeded', 'cycle', 'empty', 'self_reference', 'missing_ref_or_invalid', 'invalid',
                ],
                'computed_tamper_overwritten' => ['supplied_computed_value'],
            });
            if ($context->detail !== null) {
                CompletionLimits::choice($context->detail, ['too_many_computed_fields', 'depth_exceeded', 'formula_length']);
                if ($context->reason !== 'cap_exceeded') {
                    throw new CompletionException(CompletionFailure::InvalidEnvelope);
                }
            }
            CompletionLimits::encode($context, CompletionLimits::DIAGNOSTIC_BYTES);
            $value->context = $context;
            $result[] = $value;
        }

        return $result;
    }

    private static function audits(#[SensitiveParameter] stdClass $snapshot): array
    {
        $result = $seen = [];
        foreach (CompletionLimits::items($snapshot->audits, CompletionLimits::EFFECTS) as $value) {
            $value = CompletionLimits::record($value, ['id', 'without_respondent_identity', 'snapshot']);
            CompletionLimits::uuid($value->id);
            CompletionLimits::boolean($value->without_respondent_identity);
            if (isset($seen[$value->id]) || $snapshot->accepted->status !== 'completed' || $snapshot->accepted->was_completed) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
            $seen[$value->id] = true;
            $audit = CompletionLimits::record($value->snapshot, [
                'category', 'action', 'actor_id', 'actor_type', 'actor_role', 'actor_name', 'actor_email',
                'impersonator_id', 'status', 'summary', 'workspace_id', 'target_type', 'target_id',
                'url', 'route', 'method', 'referrer', 'search_query', 'session_id', 'meta',
                'ip', 'country', 'device', 'browser', 'platform', 'duration_ms', 'user_agent',
            ]);
            if ($audit->category !== 'submission' || $audit->action !== 'submission.completed'
                || $audit->actor_id !== $snapshot->identity->actor_id || $audit->impersonator_id !== null
                || $audit->workspace_id !== $snapshot->identity->workspace_id
                || $audit->target_id !== (string) $snapshot->identity->submission_id
                || $audit->target_type !== 'App\\Models\\Forms\\FormSubmission'
                || $audit->status !== 'success' || $audit->summary !== 'Partial form submission completed.') {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
            CompletionLimits::choice($audit->actor_type, ['admin', 'moderator', 'user']);
            if ($audit->actor_role !== null) {
                CompletionLimits::choice($audit->actor_role, ['admin', 'moderator']);
            }
            foreach ([
                'actor_name' => 120, 'actor_email' => 191, 'url' => 2048, 'route' => 255,
                'referrer' => 2048, 'search_query' => 255, 'session_id' => 255, 'ip' => 64,
                'country' => 64, 'device' => 255, 'browser' => 255, 'platform' => 255, 'user_agent' => 1024,
            ] as $key => $maximum) {
                CompletionLimits::text($audit->{$key}, $maximum * 4, true);
                if ($audit->{$key} !== null && mb_strlen($audit->{$key}, 'UTF-8') > $maximum) {
                    throw new CompletionException(CompletionFailure::LimitExceeded);
                }
            }
            if ($audit->method !== null) {
                CompletionLimits::choice($audit->method, ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);
            }
            if ($audit->duration_ms !== null) {
                CompletionLimits::integer($audit->duration_ms, 0, 2_147_483_647);
            }
            $audit->meta = CompletionLimits::record($audit->meta, ['form_id', 'status']);
            if ($audit->meta->form_id !== $snapshot->identity->form_id || $audit->meta->status !== 'completed') {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
            if ($value->without_respondent_identity) {
                foreach (['ip', 'country', 'device', 'browser', 'platform', 'user_agent', 'session_id'] as $field) {
                    if ($audit->{$field} !== null) {
                        throw new CompletionException(CompletionFailure::InvalidEnvelope);
                    }
                }
            }
            CompletionLimits::encode($audit, CompletionLimits::AUDIT_BYTES);
            $value->snapshot = $audit;
            $result[] = $value;
        }

        return $result;
    }

    private static function effects(#[SensitiveParameter] stdClass $snapshot): array
    {
        $result = $seen = $observations = $integrationsUsed = $singletons = [];
        $integrations = array_column($snapshot->integrations, null, 'id');
        $phase = 0;
        foreach (CompletionLimits::items($snapshot->effects, CompletionLimits::EFFECTS) as $position => $value) {
            $value = CompletionLimits::record($value, [
                'item_id', 'position', 'selection_key', 'family', 'variant', 'integration_id',
                'destination', 'native_record_id', 'native_record_ownership', 'file_occurrences', 'observation_id',
            ]);
            CompletionLimits::uuid($value->item_id);
            CompletionLimits::digest($value->selection_key);
            $family = CompletionFamily::parse($value->family);
            $family->variant($value->variant);
            if ($value->position !== $position || isset($seen[$value->item_id]) || $family->phase() < $phase
                || ($snapshot->accepted->status === 'partial' && $family !== CompletionFamily::Diagnostic)
                || ($snapshot->accepted->was_completed && in_array($family, [
                    CompletionFamily::LifecycleFirstSubmission, CompletionFamily::SheetsDelivery, CompletionFamily::ModelAudit,
                ], true))) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
            $seen[$value->item_id] = true;
            $phase = $family->phase();
            if (in_array($family, [
                CompletionFamily::LifecycleFirstSubmission, CompletionFamily::CacheInvalidation,
                CompletionFamily::Telemetry, CompletionFamily::ModelAudit,
                CompletionFamily::MorningIssuance, CompletionFamily::DriveDelivery, CompletionFamily::SheetsDelivery,
            ], true)) {
                if ($value->integration_id !== null) {
                    CompletionLimits::identifier($value->integration_id);
                }
                $key = $family->value.':'.($value->integration_id ?? 'none');
                if (isset($singletons[$key])) {
                    throw new CompletionException(CompletionFailure::InvalidEnvelope);
                }
                $singletons[$key] = true;
            }
            $kind = $family->integrationKind($value->variant);
            if ($kind !== null) {
                CompletionLimits::identifier($value->integration_id);
                if (! isset($integrations[$value->integration_id]) || $integrations[$value->integration_id]->kind !== $kind) {
                    throw new CompletionException(CompletionFailure::InvalidEnvelope);
                }
                $integrationsUsed[$value->integration_id] = true;
            } elseif ($value->integration_id !== null) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
            if ($family->hasDestination()) {
                $value->destination = self::destination($value->destination, $kind, $integrations[$value->integration_id]->provider_account_id);
            } elseif ($value->destination !== null) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
            if ($value->native_record_id !== null) {
                CompletionLimits::identifier($value->native_record_id);
                CompletionLimits::choice($value->native_record_ownership, ['new', 'reference_only']);
            } elseif ($value->native_record_ownership !== null
                || in_array($family, [CompletionFamily::DriveDelivery, CompletionFamily::SheetsDelivery], true)) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
            $indexes = CompletionLimits::items($value->file_occurrences, CompletionLimits::FILE_OCCURRENCES);
            $previous = -1;
            foreach ($indexes as $index) {
                CompletionLimits::integer($index, 0, count($snapshot->files) - 1);
                if ($index <= $previous || ! $family->hasDestination()) {
                    throw new CompletionException(CompletionFailure::InvalidEnvelope);
                }
                $previous = $index;
            }
            if (in_array($family, [CompletionFamily::ModelAudit, CompletionFamily::Diagnostic], true)) {
                CompletionLimits::uuid($value->observation_id);
                $source = $family === CompletionFamily::ModelAudit ? $snapshot->audits : $snapshot->diagnostics;
                $matches = array_values(array_filter($source, static fn (stdClass $item): bool => $item->id === $value->observation_id));
                if (count($matches) !== 1 || isset($observations[$value->observation_id])
                    || ($family === CompletionFamily::Diagnostic && $matches[0]->variant !== $value->variant)) {
                    throw new CompletionException(CompletionFailure::InvalidEnvelope);
                }
                $observations[$value->observation_id] = true;
            } elseif ($value->observation_id !== null) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
            $result[] = $value;
        }
        if (count($observations) !== count($snapshot->audits) + count($snapshot->diagnostics)
            || count($integrationsUsed) !== count($integrations)
            || (! isset($singletons[CompletionFamily::LifecycleFirstSubmission->value.':none'])
                && ($snapshot->lifecycle->definition_ids !== [] || $snapshot->lifecycle->run_ids !== []))) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }

        return $result;
    }

    private static function destination(#[SensitiveParameter] mixed $input, string $integrationKind, ?int $accountId): stdClass
    {
        $value = CompletionLimits::record($input, ['kind', 'recipient', 'provider_account_id', 'identity_sha256']);
        $kind = match ($integrationKind) {
            'email' => 'email',
            'sms' => 'phone',
            default => 'provider',
        };
        if ($value->kind !== $kind || $value->provider_account_id !== $accountId) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }
        CompletionLimits::digest($value->identity_sha256);
        if ($kind === 'provider') {
            if ($value->recipient !== null) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
        } elseif ($kind === 'email') {
            if (! is_string($value->recipient) || strlen($value->recipient) > 320
                || filter_var($value->recipient, FILTER_VALIDATE_EMAIL) === false) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
        } elseif (! is_string($value->recipient) || ! preg_match('/\A\+[1-9][0-9]{1,14}\z/', $value->recipient)) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }

        return $value;
    }

    private static function deliveryContext(#[SensitiveParameter] stdClass $snapshot): void
    {
        $context = CompletionLimits::record($snapshot->delivery_context, ['version', 'drive_delivery_ids']);
        if ($context->version !== 1 || ! is_object($context->drive_delivery_ids)
            || $context->drive_delivery_ids::class !== stdClass::class) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }
        if (count(get_object_vars($context->drive_delivery_ids)) > CompletionLimits::INTEGRATIONS) {
            throw new CompletionException(CompletionFailure::LimitExceeded);
        }
        foreach (get_object_vars($context->drive_delivery_ids) as $integrationId => $deliveryId) {
            if (! preg_match('/\A[1-9][0-9]{0,15}\z/', (string) $integrationId)
                || (string) (int) $integrationId !== (string) $integrationId) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
            CompletionLimits::identifier((int) $integrationId);
            CompletionLimits::identifier($deliveryId);
        }
        $expectedDrive = new stdClass();
        $expectedSheets = [];
        foreach ($snapshot->effects as $effect) {
            if ($effect->family === CompletionFamily::DriveDelivery->value) {
                $key = (string) $effect->integration_id;
                if (property_exists($expectedDrive, $key)) {
                    throw new CompletionException(CompletionFailure::InvalidEnvelope);
                }
                $expectedDrive->{$key} = $effect->native_record_id;
            } elseif ($effect->family === CompletionFamily::SheetsDelivery->value) {
                $expectedSheets[] = $effect->native_record_id;
            }
        }
        if (CompletionLimits::encode($context->drive_delivery_ids) !== CompletionLimits::encode($expectedDrive)
            || CompletionLimits::ids($snapshot->sheets_delivery_ids, CompletionLimits::INTEGRATIONS) !== $expectedSheets) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }
        if ($snapshot->due_participant_ids !== []) {
            throw new CompletionException(CompletionFailure::UnsupportedObligation);
        }
        $snapshot->delivery_context = $context;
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
        return ['stage' => 'accepted_snapshot', 'bytes' => strlen($this->encoded)];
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
