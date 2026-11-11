<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Unlists the official rows of the templates the site no longer has.
 *
 * The helpful content audit (2026-11) retired fifteen template pages and an
 * older path of one of them (410), and moved the fan club template into the
 * membership template (301). Their content files are gone, so the API no longer
 * proxies them from upstream, but it would still serve and list a `templates`
 * row with the slug for as long as the row is publicly listed, and so would its
 * MCP tools and the in-app AI. Production holds one such row: the mobile banking
 * enrollment, seeded from its old local record, which asks for a password.
 *
 * Only rows no user owns (`creator_id` null): a template a user saved under one
 * of these slugs stays theirs. The row is unlisted, not deleted, so nothing is
 * lost. Where no row exists this does nothing. See
 * docs/seo/decision-log/2026-11-05-helpful-content-template-noindex-retire.md.
 */
return new class () extends Migration {
    private const SLUGS = [
        'alumni-chapter-registration-form-template',
        'alumni-research-collaboration-proposal-form-template',
        'atm-card-activation-form-template',
        'checkbook-request-form-template',
        'clan-or-guild-membership-application-form-template',
        'credit-card-application-form-template',
        'debit-card-replacement-request-form-template',
        'early-access-multi-select-controls-sign-up-template',
        'early-access-sign-up-multi-select-controls-template',
        'fan-club-membership-registration-template',
        'foreign-currency-exchange-request-form-template',
        'gaming-community-forum-registration-form-template',
        'mobile-banking-enrollment-form-template',
        'new-account-application-form-template',
        'overdraft-protection-request-form-template',
        'planned-giving-interest-form-template',
        'wire-transfer-request-form-template',
    ];

    public function up(): void
    {
        DB::table('templates')
            ->whereNull('creator_id')
            ->whereIn('slug', self::SLUGS)
            ->where('publicly_listed', true)
            ->update(['publicly_listed' => false]);
    }

    public function down(): void
    {
        // Not reversible: each of these pages answers 410 or 301 now, and listing a
        // row again would bring back a template the site no longer has (and, for the
        // mobile banking enrollment, a password field).
    }
};
