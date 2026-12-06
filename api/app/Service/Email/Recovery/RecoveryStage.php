<?php

namespace App\Service\Email\Recovery;

/**
 * Where a user actually is in first activation, right now.
 *
 * Read from live models every time it is asked for. Never cached on the user
 * row, never inferred from which emails were sent — the entire failure mode
 * this system exists to avoid is telling somebody to "create your first form"
 * ninety seconds after they created one.
 *
 * The order is the funnel order, and {@see self::rank()} depends on it: a user
 * can jump stages (draft before verifying is common), but they cannot go
 * backwards, and recovery must never re-open a stage they are already past.
 */
enum RecoveryStage: string
{
    /** No verified address. Nothing can be published until this is done. */
    case Unverified = 'unverified';

    /** Verified, nothing built. */
    case NoForm = 'no_form';

    /**
     * A form exists but is not accepting responses — draft, or closed.
     *
     * Autosave means a half-finished form in the editor is already a row in
     * the database. Telling that person to "share your form" would be advice
     * they cannot act on, which is why this is a separate stage from the one
     * below rather than lumped in as "has a form".
     */
    case DraftForm = 'draft_form';

    /** Published and accepting, but nobody has completed it. */
    case PublishedNoResponses = 'published_no_responses';

    /** At least one completed response. Recovery is finished. */
    case Activated = 'activated';

    public function label(): string
    {
        return match ($this) {
            self::Unverified => 'לא אימת דוא״ל',
            self::NoForm => 'טרם יצר טופס',
            self::DraftForm => 'טופס בטיוטה',
            self::PublishedNoResponses => 'טופס פורסם ללא תגובות',
            self::Activated => 'התקבלה תגובה',
        };
    }

    /**
     * The outreach this stage calls for, or null when none is warranted.
     *
     * Both form stages map to the same purpose on purpose: they are two
     * different messages drawn from one shared allowance.
     */
    public function purpose(): ?RecoveryPurpose
    {
        return match ($this) {
            self::Unverified => RecoveryPurpose::VerifyEmail,
            self::NoForm => RecoveryPurpose::CreateForm,
            self::DraftForm, self::PublishedNoResponses => RecoveryPurpose::FirstResponse,
            self::Activated => null,
        };
    }

    /**
     * How far along the funnel this stage is.
     *
     * Used to decide whether a pending reminder has been overtaken by events.
     * A run scheduled while the user was at `NoForm` must not send once they
     * have reached `DraftForm`, even though neither stage is "finished".
     */
    public function rank(): int
    {
        return match ($this) {
            self::Unverified => 0,
            self::NoForm => 1,
            self::DraftForm => 2,
            self::PublishedNoResponses => 3,
            self::Activated => 4,
        };
    }

    /** Nothing further to say. */
    public function isComplete(): bool
    {
        return $this === self::Activated;
    }

    public static function tryFromValue(?string $value): ?self
    {
        return $value === null ? null : self::tryFrom($value);
    }
}
