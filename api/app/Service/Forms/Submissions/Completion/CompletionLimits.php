<?php

declare(strict_types=1);

namespace App\Service\Forms\Submissions\Completion;

use App\Service\Auth\AuthorizationRevision;
use App\Service\Plans\EntitlementException;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementReadSet;
use App\Service\Plans\EntitlementWitness;
use DateInterval;
use DateTimeImmutable;
use DateTimeZone;
use Illuminate\Support\Str;
use JsonException;
use SensitiveParameter;
use stdClass;

/** Operational encoding limits only; neither plan entitlements nor live admission. */
final readonly class CompletionLimits
{
    public const VERSION = 1;
    public const RESPONSES = 1;
    public const INTEGRATIONS = 32;
    public const LIFECYCLE_DEFINITIONS = 32;
    public const LIFECYCLE_RUNS = 128;
    public const DESTINATIONS = 100;
    public const EFFECTS = 256;
    public const FILE_OCCURRENCES = 100;
    public const MANAGED_OCCURRENCES = 100;
    public const AGGREGATE_BYTES = 2_097_152;
    public const ANSWER_BYTES = 1_048_576;
    public const ANSWER_DEPTH = 32;
    public const META_BYTES = 65_536;
    public const SCHEMA_BYTES = 524_288;
    public const SETTINGS_BYTES = 16_384;
    public const DIAGNOSTICS = 64;
    public const DIAGNOSTIC_BYTES = 2_048;
    public const AUDIT_BYTES = 65_536;
    public const ITEM_RECEIPT_BYTES = 16_384;
    public const PUBLICATION_SECONDS = 86_400;
    public const PAYLOAD_SECONDS = 1_209_600;
    public const TOMBSTONE_SECONDS = 7_776_000;
    public const JSON_FLAGS = JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE
        | JSON_UNESCAPED_SLASHES | JSON_PRESERVE_ZERO_FRACTION;

    private function __construct(public int $newPreparationAllowance)
    {
    }

    /** The producer must supply the actual lower configured allowance, never a fallback. */
    public static function fromPreparationAllowance(mixed $allowance): self
    {
        return new self(self::integer($allowance, 1, self::MANAGED_OCCURRENCES));
    }

    public function counts(#[SensitiveParameter] mixed $value): stdClass
    {
        $caps = [
            'responses' => self::RESPONSES,
            'integrations' => self::INTEGRATIONS,
            'lifecycle_definitions' => self::LIFECYCLE_DEFINITIONS,
            'lifecycle_runs' => self::LIFECYCLE_RUNS,
            'destinations' => self::DESTINATIONS,
            'effects' => self::EFFECTS,
            'file_occurrences' => self::FILE_OCCURRENCES,
            'managed_occurrences' => self::MANAGED_OCCURRENCES,
            'new_preparations' => $this->newPreparationAllowance,
            'diagnostics' => self::DIAGNOSTICS,
            'audits' => self::EFFECTS,
        ];
        $value = self::record($value, array_keys($caps));
        $ordered = new stdClass();
        foreach ($caps as $key => $maximum) {
            $ordered->{$key} = self::integer($value->{$key}, $key === 'responses' ? 1 : 0, $maximum);
        }
        if ($ordered->managed_occurrences > $ordered->file_occurrences
            || $ordered->new_preparations > $ordered->managed_occurrences
            || $ordered->diagnostics + $ordered->audits > $ordered->effects) {
            throw new CompletionException(CompletionFailure::LimitExceeded);
        }

        return $ordered;
    }

    public static function record(#[SensitiveParameter] mixed $value, array $keys): stdClass
    {
        if (! is_object($value) || $value::class !== stdClass::class
            || count(get_object_vars($value)) !== count($keys)
            || array_diff(array_keys(get_object_vars($value)), $keys) !== []) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }

        return (object) array_replace(array_fill_keys($keys, null), get_object_vars($value));
    }

    public static function items(#[SensitiveParameter] mixed $value, int $maximum): array
    {
        if (! is_array($value) || ! array_is_list($value)) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }
        if (count($value) > $maximum) {
            throw new CompletionException(CompletionFailure::LimitExceeded);
        }

        return $value;
    }

    public static function integer(#[SensitiveParameter] mixed $value, int $minimum, int $maximum): int
    {
        if (! is_int($value)) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }
        if ($value < $minimum || $value > $maximum) {
            throw new CompletionException(CompletionFailure::LimitExceeded);
        }

        return $value;
    }

    public static function identifier(#[SensitiveParameter] mixed $value): int
    {
        if (! EntitlementReadSet::identifier($value)) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }

        return $value;
    }

    public static function uuid(#[SensitiveParameter] mixed $value): string
    {
        if (! is_string($value) || ! Str::isUuid($value) || strtolower($value) !== $value) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }

        return $value;
    }

    public static function digest(#[SensitiveParameter] mixed $value): string
    {
        if (! is_string($value) || ! preg_match('/\A[a-f0-9]{64}\z/', $value)) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }

        return $value;
    }

    public static function choice(#[SensitiveParameter] mixed $value, array $choices): string
    {
        if (! is_string($value) || ! in_array($value, $choices, true)) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }

        return $value;
    }

    public static function boolean(#[SensitiveParameter] mixed $value): bool
    {
        if (! is_bool($value)) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }

        return $value;
    }

    public static function text(#[SensitiveParameter] mixed $value, int $maximum, bool $nullable = false): ?string
    {
        if ($value === null && $nullable) {
            return null;
        }
        if (! is_string($value) || ! mb_check_encoding($value, 'UTF-8')) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }
        if (strlen($value) > $maximum) {
            throw new CompletionException(CompletionFailure::LimitExceeded);
        }

        return $value;
    }

    public static function field(#[SensitiveParameter] mixed $value): string
    {
        if (! is_string($value) || ! preg_match('/\A[a-zA-Z0-9_-]{1,255}\z/', $value)) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }

        return $value;
    }

    public static function ids(#[SensitiveParameter] mixed $value, int $maximum): array
    {
        $ids = self::items($value, $maximum);
        $seen = [];
        foreach ($ids as $id) {
            self::identifier($id);
            if (isset($seen[$id])) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
            $seen[$id] = true;
        }

        return $ids;
    }

    /** Validate without decoding/re-encoding the stored JSON or rounding its numbers. */
    public static function rawJson(#[SensitiveParameter] mixed $value, int $maximum, bool $allowNull = false): string
    {
        if (! is_string($value) || $maximum < 1 || $maximum > self::ANSWER_BYTES) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }
        if (strlen($value) > $maximum) {
            throw new CompletionException(CompletionFailure::LimitExceeded);
        }
        if (! json_validate($value, self::ANSWER_DEPTH)
            || (! in_array(substr(ltrim($value, " \t\n\r"), 0, 1), ['{', '['], true)
                && ! ($allowNull && trim($value, " \t\n\r") === 'null'))) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }

        return $value;
    }

    public static function accepted(
        #[SensitiveParameter] mixed $input,
        #[SensitiveParameter] stdClass $identity,
        #[SensitiveParameter] stdClass $deadlines,
        #[SensitiveParameter] string $answersJson,
    ): stdClass {
        $value = self::record($input, [
            'form_revision', 'submission_revision', 'accepted_at', 'status', 'was_completed',
            'answers_sha256', 'document_sha256',
        ]);
        self::identifier($value->form_revision);
        self::identifier($value->submission_revision);
        self::choice($value->status, ['partial', 'completed']);
        self::boolean($value->was_completed);
        $at = self::instant($value->accepted_at);
        if ($value->form_revision < $identity->original_form_revision
            || $value->submission_revision <= $identity->original_submission_revision
            || ($value->was_completed && $value->status === 'partial')
            || $at < self::instant($deadlines->origin_at)
            || $at >= self::instant($deadlines->publication_until)
            || self::digest($value->answers_sha256) !== hash('sha256', $answersJson)) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }
        if ($value->document_sha256 !== null) {
            self::digest($value->document_sha256);
        }

        return $value;
    }

    /** Encode only closed, already validated records; count keys, separators and escaped raw JSON too. */
    public static function encode(#[SensitiveParameter] stdClass|array $value, int $maximum = self::AGGREGATE_BYTES): string
    {
        if ($maximum < 1 || $maximum > self::AGGREGATE_BYTES) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }
        $nodes = 0;
        self::assertDataOnly($value, 0, $nodes);
        try {
            $encoded = json_encode($value, self::JSON_FLAGS, 64);
        } catch (JsonException) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }
        if (strlen($encoded) > $maximum) {
            throw new CompletionException(CompletionFailure::LimitExceeded);
        }

        return $encoded;
    }

    private static function assertDataOnly(#[SensitiveParameter] mixed $value, int $depth, int &$nodes): void
    {
        if (++$nodes > self::AGGREGATE_BYTES || $depth > self::ANSWER_DEPTH) {
            throw new CompletionException(CompletionFailure::LimitExceeded);
        }
        if (is_object($value)) {
            if ($value::class !== stdClass::class) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
            foreach (get_object_vars($value) as $child) {
                self::assertDataOnly($child, $depth + 1, $nodes);
            }
        } elseif (is_array($value)) {
            if (! array_is_list($value)) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
            foreach ($value as $child) {
                self::assertDataOnly($child, $depth + 1, $nodes);
            }
        } elseif ($value !== null && ! is_scalar($value)) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }
    }

    /** Count every retained plaintext part once, including potential history and later receipts. */
    public static function aggregateBytes(#[SensitiveParameter] array $encodedParts): int
    {
        $bytes = 0;
        foreach (self::items($encodedParts, self::EFFECTS + 2) as $part) {
            if (! is_string($part)) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
            $length = strlen($part);
            if ($length > self::AGGREGATE_BYTES - $bytes) {
                throw new CompletionException(CompletionFailure::LimitExceeded);
            }
            $bytes += $length;
        }

        return $bytes;
    }

    public static function identity(#[SensitiveParameter] mixed $value): stdClass
    {
        $value = self::record($value, [
            'origin', 'actor_id', 'actor_security_revision', 'workspace_id', 'form_id', 'submission_id',
            'original_form_revision', 'original_submission_revision', 'target_binding', 'entitlement_witness',
        ]);
        self::choice($value->origin, ['owner_prepared_replace_v1']);
        foreach (['actor_id', 'workspace_id', 'form_id', 'submission_id', 'original_form_revision', 'original_submission_revision'] as $key) {
            self::identifier($value->{$key});
        }
        if (! AuthorizationRevision::valid($value->actor_security_revision)) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }
        self::digest($value->target_binding);
        $witnessValue = self::record($value->entitlement_witness, [
            'format_version', 'profile', 'profile_version', 'writer_generation',
            'operator_revision', 'global_flag_revision', 'workspaces', 'owners', 'valid_until',
        ]);
        if ($witnessValue->valid_until !== null) {
            self::instant($witnessValue->valid_until);
        }
        try {
            $witness = EntitlementWitness::fromValue($witnessValue);
        } catch (EntitlementException) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }
        if ($witness->profile !== EntitlementProfile::SubmissionQuota
            || ! in_array($value->workspace_id, array_column($witness->value()->workspaces, 'id'), true)) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }
        $value->entitlement_witness = $witness->value();

        return $value;
    }

    public static function instant(#[SensitiveParameter] mixed $value): DateTimeImmutable
    {
        if (! is_string($value)
            || ! preg_match('/\A\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z\z/', $value)) {
            throw new CompletionException(CompletionFailure::InvalidDeadline);
        }
        $date = DateTimeImmutable::createFromFormat('!Y-m-d\TH:i:s.u\Z', $value, new DateTimeZone('UTC'));
        if ($date === false || $date->format('Y-m-d\TH:i:s.u\Z') !== $value) {
            throw new CompletionException(CompletionFailure::InvalidDeadline);
        }

        return $date;
    }

    public static function deadlines(#[SensitiveParameter] mixed $value, ?string $witnessUntil): stdClass
    {
        $value = self::record($value, [
            'origin_at', 'original_authority_until', 'original_privacy_until',
            'publication_until', 'payload_until', 'tombstone_until',
        ]);
        $origin = self::instant($value->origin_at);
        $publication = self::instant($value->publication_until);
        $payload = self::instant($value->payload_until);
        $tombstone = self::instant($value->tombstone_until);
        if ($publication <= $origin || $payload < $publication || $tombstone < $payload
            || $publication > $origin->add(new DateInterval('PT'.self::PUBLICATION_SECONDS.'S'))
            || $payload > $origin->add(new DateInterval('PT'.self::PAYLOAD_SECONDS.'S'))
            || $tombstone > $origin->add(new DateInterval('PT'.self::TOMBSTONE_SECONDS.'S'))) {
            throw new CompletionException(CompletionFailure::InvalidDeadline);
        }
        foreach ([$value->original_authority_until, $witnessUntil] as $until) {
            if ($until !== null && $publication > self::instant($until)) {
                throw new CompletionException(CompletionFailure::InvalidDeadline);
            }
        }
        if ($value->original_privacy_until !== null && $tombstone > self::instant($value->original_privacy_until)) {
            throw new CompletionException(CompletionFailure::InvalidDeadline);
        }

        return $value;
    }
}
