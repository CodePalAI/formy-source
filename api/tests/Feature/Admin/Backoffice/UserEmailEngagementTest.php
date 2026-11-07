<?php

namespace Tests\Feature\Admin\Backoffice;

use App\Models\Email\EmailMessage;
use App\Models\User;

beforeEach(function () {
    config(['opnform.admin_emails' => ['engagement-admin@example.test']]);

    $this->freezeTime();
});

function emailEngagementAdmin(): User
{
    return test()->createUser(['email' => 'engagement-admin@example.test']);
}

function engagementRowFor(User $admin, User $target): array
{
    $rows = test()->actingAs($admin)
        ->getJson('/admin/users?' . http_build_query(['per_page' => 100, 'q' => $target->email]))
        ->assertOk()
        ->json('data');

    return collect($rows)->firstWhere('id', $target->id);
}

function engagementMessage(User $user, array $overrides = []): EmailMessage
{
    return EmailMessage::factory()->create([
        'user_id' => $user->id,
        'to_email' => $user->email,
        'status' => EmailMessage::STATUS_DELIVERED,
        ...$overrides,
    ]);
}

it('reports zero contact for an account we have never written to', function () {
    $admin = emailEngagementAdmin();
    $target = $this->createUser();

    expect(engagementRowFor($admin, $target)['email_engagement'])->toBe([
        'sent' => 0,
        'opened' => 0,
        'last_sent_at' => null,
        'last_opened_at' => null,
    ]);
});

it('counts every category, because the felt volume is the total', function () {
    $admin = emailEngagementAdmin();
    $target = $this->createUser();

    engagementMessage($target, [
        'category' => EmailMessage::CATEGORY_TRANSACTIONAL,
        'created_at' => now()->subDays(3),
    ]);
    engagementMessage($target, [
        'category' => EmailMessage::CATEGORY_LIFECYCLE,
        'created_at' => now()->subDay(),
    ]);

    $engagement = engagementRowFor($admin, $target)['email_engagement'];

    expect($engagement['sent'])->toBe(2)
        ->and($engagement['last_sent_at'])->toBe(now()->subDay()->toIso8601String());
});

it('does not count mail that was blocked before it reached a transport', function () {
    $admin = emailEngagementAdmin();
    $target = $this->createUser();

    engagementMessage($target, ['status' => EmailMessage::STATUS_SUPPRESSED]);
    engagementMessage($target, ['status' => EmailMessage::STATUS_SHADOW]);
    engagementMessage($target, ['status' => EmailMessage::STATUS_CANCELLED]);

    // Telling an operator somebody was emailed when a suppression deliberately
    // stopped it is the one error that would cause them to skip a real person.
    expect(engagementRowFor($admin, $target)['email_engagement']['sent'])->toBe(0);
});

it('separates opens from sends and reports the most recent of each', function () {
    $admin = emailEngagementAdmin();
    $target = $this->createUser();

    engagementMessage($target, [
        'created_at' => now()->subDays(4),
        'first_opened_at' => now()->subDays(4)->addHour(),
    ]);
    engagementMessage($target, [
        'created_at' => now()->subDays(2),
        'first_opened_at' => now()->subDays(2)->addHours(3),
    ]);
    engagementMessage($target, ['created_at' => now()->subDay()]);

    $engagement = engagementRowFor($admin, $target)['email_engagement'];

    expect($engagement['sent'])->toBe(3)
        ->and($engagement['opened'])->toBe(2)
        ->and($engagement['last_sent_at'])->toBe(now()->subDay()->toIso8601String())
        ->and($engagement['last_opened_at'])->toBe(now()->subDays(2)->addHours(3)->toIso8601String());
});

it('attributes mail to the right account', function () {
    $admin = emailEngagementAdmin();
    $target = $this->createUser();
    $other = $this->createUser();

    engagementMessage($other);

    expect(engagementRowFor($admin, $target)['email_engagement']['sent'])->toBe(0)
        ->and(engagementRowFor($admin, $other)['email_engagement']['sent'])->toBe(1);
});
