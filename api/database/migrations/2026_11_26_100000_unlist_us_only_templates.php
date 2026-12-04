<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Unlists the official rows of the US-only and duplicate templates retired on
 * 2026-11-26.
 *
 * The owner's SEO decisions of 2026-11-26 retired 22 template pages still
 * carrying the skeleton translated from OpnForm's library for jobs that are
 * American (SEO report P0-1): eleven answer 410 and eleven 301 to the page
 * closest to them. Their content files are gone, so the API no longer proxies
 * them from upstream, but it would still serve and list a `templates` row with
 * the slug for as long as the row is publicly listed, and so would its MCP
 * tools and the in-app AI. Production holds such rows for the six that were
 * local templates (alumni awards nomination, alumni testimonial, alumni
 * transcript request, appointment request, mortgage pre-approval and political
 * petition), seeded from their old local records.
 *
 * Only rows no user owns (`creator_id` null): a template a user saved under one
 * of these slugs stays theirs. The row is unlisted, not deleted, so nothing is
 * lost. Where no row exists this does nothing. See
 * docs/seo/decision-log/2026-11-26-us-only-templates-retired.md.
 */
return new class () extends Migration {
    private const SLUGS = [
        'activepieces-lead-capture-automation-template',
        'alumni-awards-nomination-template',
        'alumni-career-development-survey-template',
        'alumni-feedback-and-suggestions-form-template',
        'alumni-job-posting-submission-form-template',
        'alumni-mentorship-program-application-form-template',
        'alumni-reunion-rsvp-and-information-form-template',
        'alumni-testimonial-submission-form-template',
        'alumni-transcript-request-form-template',
        'alumni-travel-interest-survey-template',
        'alumni-yearbook-submission-form-template',
        'appointment-request-form-template',
        'charitable-gift-receipt-request-form-template',
        'direct-deposit-authorization-form-template',
        'field-trip-permission-slip-form-template',
        'food-drive-donation-collection-form-template',
        'gaming-tournament-registration-form-template',
        'garbage-collection-form-template',
        'legal-petition-form-template',
        'mortgage-pre-approval-application-template',
        'political-petition-form-template',
        'warranty-registration-form-template',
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
        // Not reversible: each of these pages answers 410 or 301 now, and
        // listing a row again would bring back, in the API, the MCP tools and
        // the in-app AI, a template the site no longer has.
    }
};
