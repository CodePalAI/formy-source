<?php

namespace App\Service\Sales;

/**
 * Where internal sales mail goes: the daily digest and the unfinished-checkout
 * alert.
 *
 * `FORMY_SALES_EMAIL` (comma-separated), falling back to `ADMIN_EMAILS` like
 * the homepage sales form, so a deployment without a sales mailbox still gets
 * the mail instead of silently dropping it.
 */
final class SalesMailbox
{
    /** @return list<string> */
    public static function recipients(): array
    {
        $configured = config('formy.sales.recipient');
        $list = is_string($configured) && trim($configured) !== ''
            ? explode(',', $configured)
            : (array) config('opnform.admin_emails', []);

        return collect($list)
            ->map(fn ($email) => trim((string) $email))
            ->filter(fn (string $email) => filter_var($email, FILTER_VALIDATE_EMAIL) !== false)
            ->unique()
            ->values()
            ->all();
    }
}
