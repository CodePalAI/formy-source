<?php

use App\Models\AdminAuditLog;
use App\Models\Email\EmailSuppression;
use App\Service\Email\EmailConsentService;

/*
 * People who clicked "unsubscribe" while the link could not record anything
 * are taken off optional mail now, from the page-view audit of their click.
 */

function unsubscribeVisit(string $url, string $at): void
{
    AdminAuditLog::forceCreate([
        'category' => AdminAuditLog::CATEGORY_NAVIGATION,
        'action' => 'navigation.page_view',
        'url' => $url,
        'meta' => ['path' => '/email/unsubscribe'],
        'created_at' => $at,
        'updated_at' => $at,
    ]);
}

function runUnsubscribeBackfill(): void
{
    (require database_path('migrations/2026_09_30_000100_honour_unsubscribe_requests_made_while_the_link_was_broken.php'))->up();
}

it('records an optional unsubscribe for every signed link opened before the fix', function () {
    unsubscribeVisit('https://formy.co.il/email/unsubscribe?category=lifecycle&email=Dana%40Example.com&signature=abc', '2026-09-06 13:22:01');
    unsubscribeVisit('https://formy.co.il/email/unsubscribe?category=lifecycle&email=dana%40example.com&signature=abc', '2026-09-06 13:22:04');
    unsubscribeVisit('https://formy.co.il/email/unsubscribe?category=nudge&email=omer%40example.com&signature=def', '2026-09-29 08:18:53');

    runUnsubscribeBackfill();

    expect(EmailSuppression::query()->orderBy('email')->pluck('email')->all())->toBe(['dana@example.com', 'omer@example.com'])
        ->and(EmailSuppression::query()->pluck('scope')->unique()->all())->toBe([EmailSuppression::SCOPE_OPTIONAL])
        ->and(EmailSuppression::query()->pluck('reason')->unique()->all())->toBe([EmailSuppression::REASON_UNSUBSCRIBE])
        ->and(app(EmailConsentService::class)->allows('dana@example.com', 'lifecycle'))->toBeFalse()
        ->and(app(EmailConsentService::class)->allows('dana@example.com', 'transactional'))->toBeTrue();
});

it('ignores unsigned links, visits after the fix and addresses already suppressed', function () {
    unsubscribeVisit('https://formy.co.il/email/unsubscribe?email=typed%40example.com', '2026-09-10 10:00:00');
    unsubscribeVisit('https://formy.co.il/email/unsubscribe?email=later%40example.com&signature=x', '2026-09-29 15:00:00');
    unsubscribeVisit('https://formy.co.il/email/unsubscribe?email=bounced%40example.com&signature=x', '2026-09-10 10:00:00');
    EmailSuppression::forceCreate([
        'email' => 'bounced@example.com', 'scope' => EmailSuppression::SCOPE_OPTIONAL,
        'reason' => EmailSuppression::REASON_HARD_BOUNCE, 'source' => 'ses',
    ]);

    runUnsubscribeBackfill();

    expect(EmailSuppression::query()->pluck('email')->all())->toBe(['bounced@example.com'])
        ->and(EmailSuppression::query()->value('reason'))->toBe(EmailSuppression::REASON_HARD_BOUNCE);
});
