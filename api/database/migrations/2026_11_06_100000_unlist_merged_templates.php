<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Unlists the official rows of the templates merged into others.
 *
 * The helpful content audit (2026-11) merged eighteen template pages into the
 * templates that took in what each had of use (301). Their content files are
 * gone, so the API no longer proxies them from upstream, but it would still
 * serve and list a `templates` row with the slug for as long as the row is
 * publicly listed, and so would its MCP tools and the in-app AI. Production
 * holds one such row: the wholesale or bulk purchase inquiry, which the product
 * inquiry template has taken in.
 *
 * Only rows no user owns (`creator_id` null): a template a user saved under one
 * of these slugs stays theirs. The row is unlisted, not deleted, so nothing is
 * lost. Where no row exists this does nothing. See
 * docs/seo/decision-log/2026-11-06-helpful-content-template-merges.md.
 */
return new class () extends Migration {
    private const SLUGS = [
        'account-closure-request-form-template',
        'change-of-address-form-template',
        'charity-event-registration-template',
        'customer-feedback-and-satisfaction-survey-template',
        'customer-feedback-survey-template',
        'december-holiday-feedback-survey-form-template',
        'environmental-petition-form-template',
        'escalation-and-complaint-resolution-form-template',
        'gaming-event-ticket-purchase-form-template',
        'in-kind-donation-form-template-streamline-your-donations',
        'it-equipment-loan-request-form-template',
        'january-client-feedback-survey-template',
        'service-feedback-template',
        'software-license-request-form-template',
        'sponsorship-request-form-template',
        'technical-support-request-form-template',
        'training-feedback-survey-template',
        'wholesale-bulk-purchase-inquiry-form-template',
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
