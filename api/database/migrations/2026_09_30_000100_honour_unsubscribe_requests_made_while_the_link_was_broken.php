<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Honour the unsubscribe requests made while the link was broken.
 *
 * Until the Sep 29 deploy every "unsubscribe" link in our email opened a page
 * that could not record anything, first a 404 and then a page whose signed
 * link no longer matched. People who clicked it asked to stop receiving
 * optional mail and were never taken off the list. Each visit is still in the
 * page-view audit with the full link, which names the address it was sent to,
 * so the request is recorded now exactly as the working link records it: an
 * `optional` unsubscribe, which stops lifecycle and marketing mail and leaves
 * account mail alone.
 *
 * Only links that carry our signature count, and an address that already has
 * a suppression keeps it untouched.
 */
return new class extends Migration
{
    private const FIXED_AT = '2026-09-29 12:30:00';

    public function up(): void
    {
        $visits = DB::table('admin_audit_logs')
            ->where('action', 'navigation.page_view')
            ->where('created_at', '<', self::FIXED_AT)
            ->where('url', 'like', '%/email/unsubscribe%')
            ->get(['url']);

        $emails = [];
        foreach ($visits as $visit) {
            parse_str((string) parse_url((string) $visit->url, PHP_URL_QUERY), $query);
            $email = mb_strtolower(trim((string) ($query['email'] ?? '')));
            if (($query['signature'] ?? '') === '' || filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
                continue;
            }
            $emails[$email] = true;
        }

        $now = now();
        foreach (array_keys($emails) as $email) {
            DB::table('email_suppressions')->insertOrIgnore([
                'email' => $email,
                'scope' => 'optional',
                'reason' => 'unsubscribe',
                'source' => 'link_backfill',
                'note' => 'Opened the unsubscribe link before '.self::FIXED_AT.' UTC, when it could not record the request.',
                'created_at' => $now,
                'updated_at' => $now,
            ]);
        }
    }

    public function down(): void
    {
        DB::table('email_suppressions')->where('source', 'link_backfill')->delete();
    }
};
