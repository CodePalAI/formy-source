<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Unlists the official rows of the templates merged into others in batch 3b2.
 *
 * The helpful content audit (2026-11) merged twelve more template pages, the
 * alumni, fundraising and newsletter series, into six templates that took in
 * what each had of use (301). Their content files are gone, so the API no
 * longer proxies them from upstream, but it would still serve and list a
 * `templates` row with the slug for as long as the row is publicly listed, and
 * so would its MCP tools and the in-app AI. Production holds one such row: the
 * child or project sponsorship form, a local template the 2026-08-17 seed
 * migration inserted, which the donation template has taken in.
 *
 * Only rows no user owns (`creator_id` null): a template a user saved under one
 * of these slugs stays theirs. The row is unlisted, not deleted, so nothing is
 * lost. Where no row exists this does nothing. See
 * docs/seo/decision-log/2026-11-06-helpful-content-template-merges-3b2.md.
 */
return new class () extends Migration {
    private const SLUGS = [
        'alumni-association-membership-renewal-template',
        'alumni-contact-update-form-template',
        'alumni-donation-and-fundraising-form-template',
        'alumni-event-registration-form-template',
        'alumni-newsletter-subscription-form-template',
        'alumni-scholarship-application-form-template',
        'alumni-volunteer-sign-up-template',
        'charity-newsletter-subscription-form-template',
        'entertainment-newsletter-subscription-form-template',
        'fundraising-campaign-sign-up-form-template',
        'matching-gift-donation-form-template',
        'sponsor-a-child-or-project-form-template',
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
        // Not reversible: each of these pages answers 301 now, and listing a row
        // again would bring back, in the API, the MCP tools and the in-app AI, a
        // template the site sends to another.
    }
};
