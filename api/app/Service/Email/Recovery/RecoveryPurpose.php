<?php

namespace App\Service\Email\Recovery;

/**
 * What a recovery email is *for*.
 *
 * The purpose — not the template, not the automation — is the stable identity
 * of an outreach slot. That distinction is the whole reason this enum exists:
 * an admin who writes their own words to a stuck user has still fulfilled
 * "help them verify", and the automated copy of that same help must not go out
 * behind them. Keying on `template_key` could not express that, because the
 * admin picked a different template.
 *
 * There are three, and there is deliberately no fourth. Every additional
 * purpose is another email a real person receives.
 */
enum RecoveryPurpose: string
{
    /** The address is unverified, so the account cannot publish anything. */
    case VerifyEmail = 'verify_email';

    /** Verified, but nothing has been built yet. */
    case CreateForm = 'create_form';

    /**
     * Something exists but has never received a completed response.
     *
     * Covers both halves of "has a form but no responses": a draft that was
     * never published, and a published form nobody has answered. They are two
     * messages, not two budgets — publishing is progress, and progress must not
     * hand somebody a fresh allowance of reminders.
     */
    case FirstResponse = 'first_response';

    /**
     * The Hebrew label shown in the admin panel.
     */
    public function label(): string
    {
        return match ($this) {
            self::VerifyEmail => 'אימות כתובת דוא״ל',
            self::CreateForm => 'יצירת טופס ראשון',
            self::FirstResponse => 'קבלת תגובה ראשונה',
        };
    }

    /**
     * How many automated messages this purpose may send, by default.
     *
     * Two. The first is the genuinely useful one; the second adds help rather
     * than repeating the first. A third is available in the automation editor
     * for an operator who decides they want it, and is still bounded by the
     * rolling contact limits.
     */
    public function defaultMessageAllowance(): int
    {
        return 2;
    }

    public static function tryFromValue(?string $value): ?self
    {
        return $value === null ? null : self::tryFrom($value);
    }

    /**
     * @return array<int, string>
     */
    public static function values(): array
    {
        return array_map(static fn (self $case) => $case->value, self::cases());
    }
}
