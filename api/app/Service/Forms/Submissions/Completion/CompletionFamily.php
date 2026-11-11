<?php

declare(strict_types=1);

namespace App\Service\Forms\Submissions\Completion;

use SensitiveParameter;

/** Closed snapshot vocabulary, not a registry of available executors. */
enum CompletionFamily: string
{
    case LifecycleFirstSubmission = 'lifecycle_first_submission';
    case Notification = 'notification';
    case MorningIssuance = 'morning_issuance';
    case CacheInvalidation = 'cache_invalidation';
    case SignatureSeal = 'signature_seal';
    case SubmissionPdf = 'submission_pdf';
    case Telemetry = 'telemetry';
    case DriveDelivery = 'drive_delivery';
    case SheetsDelivery = 'sheets_delivery';
    case SigningInvitation = 'signing_invitation';
    case ModelAudit = 'model_audit';
    case Diagnostic = 'diagnostic';

    public static function parse(#[SensitiveParameter] mixed $value): self
    {
        return is_string($value)
            ? (self::tryFrom($value) ?? throw new CompletionException(CompletionFailure::InvalidEnvelope))
            : throw new CompletionException(CompletionFailure::InvalidEnvelope);
    }

    public function variant(#[SensitiveParameter] mixed $value): string
    {
        if (in_array($this, [self::SignatureSeal, self::SubmissionPdf, self::SigningInvitation], true)
            || in_array($value, ['cached_pdf', 'native_download', 'public_file_link'], true)) {
            throw new CompletionException(CompletionFailure::UnsupportedObligation);
        }

        return CompletionLimits::choice($value, match ($this) {
            self::LifecycleFirstSubmission => ['first_submission_fact_v1'],
            self::Notification => [
                'email', 'sms', 'slack', 'discord', 'telegram', 'webhook',
                'zapier', 'n8n', 'activepieces', 'albato', 'make', 'pabbly',
            ],
            self::MorningIssuance => ['native_issuance_v1'],
            self::CacheInvalidation => ['native_counters_v1'],
            self::Telemetry => ['form_submission_v1'],
            self::DriveDelivery => ['source_snapshot_v1'],
            self::SheetsDelivery => ['first_completion_v1'],
            self::ModelAudit => ['submission_completed_v1'],
            self::Diagnostic => [
                'audit_snapshot_failed', 'audit_persistence_failed',
                'signing_conditions_failed', 'signing_condition_not_met',
                'signing_recipient_unresolved', 'signing_already_complete', 'signing_initiated',
                'sheets_duplicate_suppressed', 'sheets_settings_unreadable',
                'computed_warning', 'computed_evaluation_failed', 'computed_tamper_overwritten',
            ],
            self::SignatureSeal, self::SubmissionPdf, self::SigningInvitation => [],
        });
    }

    public function phase(): int
    {
        return match ($this) {
            self::DriveDelivery => 1,
            self::SheetsDelivery => 2,
            self::SigningInvitation => 3,
            self::ModelAudit, self::Diagnostic => 4,
            default => 0,
        };
    }

    public function integrationKind(#[SensitiveParameter] string $variant): ?string
    {
        $this->variant($variant);

        return match ($this) {
            self::Notification => $variant,
            self::MorningIssuance => 'morning',
            self::DriveDelivery => 'google_drive',
            self::SheetsDelivery => 'google_sheets',
            default => null,
        };
    }

    public function hasDestination(): bool
    {
        return in_array($this, [
            self::Notification, self::MorningIssuance, self::DriveDelivery, self::SheetsDelivery,
        ], true);
    }
}
