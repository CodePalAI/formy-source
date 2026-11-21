<?php

use App\Models\AdminAlert;
use App\Models\AdminAuditLog;
use App\Models\Billing\DiscountEligibilityRequest;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Auth\AccountPhone;
use App\Services\Messaging\PhoneNumber;
use Illuminate\Support\Facades\Config;

/**
 * The account mobile on every staff surface that names a user: the list and
 * detail payloads carry it (E.164 plus a display form, both null without a
 * number), and every user search finds it however the caller reads it out.
 */
beforeEach(function () {
    Config::set('opnform.admin_emails', ['phone-admin@example.com']);
    Config::set('opnform.moderator_emails', ['phone-mod@example.com']);
});

function phoneVisibilityAdmin(): User
{
    return User::factory()->create(['email' => 'phone-admin@example.com']);
}

function phoneVisibilityModerator(): User
{
    return User::factory()->create(['email' => 'phone-mod@example.com']);
}

function phoneVisibilityCaller(array $attributes = [], string $phone = '+972522345678'): User
{
    $user = User::factory()->create(['name' => 'Noa Levi', 'email' => 'caller@example.com', ...$attributes]);
    $user->forceFill(['phone' => $phone, 'phone_added_at' => now()])->save();

    return $user->refresh();
}

describe('PhoneNumber::searchPattern', function () {
    it('normalises a partial number to a pattern over the stored E.164', function (string $typed, ?string $pattern) {
        expect(PhoneNumber::searchPattern($typed))->toBe($pattern);
    })->with([
        'local trunk prefix' => ['052-234', '+97252234%'],
        'local, parenthesised' => ['(052) 234 5678', '+972522345678%'],
        'international' => ['+972 52 234', '+97252234%'],
        'international dialling prefix' => ['00972-52-234', '+97252234%'],
        'maqaf between groups' => ["052\u{05BE}234", '+97252234%'],
        'bare digits, anywhere in the number' => ['2345678', '%2345678%'],
        'short local partial' => ['052', null],
        'short bare digits read as an id' => ['12345', null],
        'an email' => ['dan052234@example.com', null],
        'a name' => ['Noa', null],
        'empty' => ['', null],
    ]);

    it('rewrites the trunk prefix for the configured region only', function () {
        expect(PhoneNumber::searchPattern('020 7946 0', 'GB'))->toBe('+442079460%')
            ->and(PhoneNumber::searchPattern('020 7946 0', 'IL'))->toBe('+9722079460%');
    });
});

it('finds a user in the directory by a partial number', function (string $typed) {
    $caller = phoneVisibilityCaller();
    phoneVisibilityCaller(['email' => 'other@example.com', 'name' => 'Other'], '+972531112233');

    $response = $this->actingAs(phoneVisibilityAdmin(), 'api')
        ->getJson('/admin/users?q='.urlencode($typed))
        ->assertOk();

    expect(collect($response->json('data'))->pluck('id')->all())->toBe([$caller->id]);
})->with(['052-234', '052 234 56', '+972-52-234', '00972 52 234', '2345678', '(052) 234-5678']);

it('does not turn a short number into a phone search', function () {
    phoneVisibilityCaller();

    $this->actingAs(phoneVisibilityAdmin(), 'api')
        ->getJson('/admin/users?q=2345')
        ->assertOk()
        ->assertJsonCount(0, 'data');
});

it('returns the number on lookup search results and finds callers by it', function () {
    $caller = phoneVisibilityCaller();
    $silent = User::factory()->create(['name' => 'Noa Silent', 'email' => 'silent@example.com']);

    $byPhone = $this->actingAs(phoneVisibilityModerator(), 'api')
        ->getJson('/moderator/search-users?q='.urlencode('052-234-56'))
        ->assertOk();

    expect($byPhone->json('total'))->toBe(1)
        ->and($byPhone->json('results.0'))->toMatchArray([
            'id' => $caller->id,
            'phone' => '+972522345678',
            'phone_display' => '052-234-5678',
        ]);

    $byName = $this->getJson('/moderator/search-users?q=Noa')->assertOk();
    $rows = collect($byName->json('results'))->keyBy('id');

    expect($rows[$silent->id]['phone'])->toBeNull()
        ->and($rows[$silent->id]['phone_display'])->toBeNull()
        ->and($rows[$caller->id]['phone_display'])->toBe('052-234-5678');
});

it('opens a lookup profile by phone number and shows the number on it', function (string $identifier) {
    $caller = phoneVisibilityCaller();

    $response = $this->actingAs(phoneVisibilityModerator(), 'api')
        ->getJson('/moderator/fetch-user/'.rawurlencode($identifier))
        ->assertOk();

    expect($response->json('user.id'))->toBe($caller->id)
        ->and($response->json('user.phone'))->toBe('+972522345678')
        ->and($response->json('user.phone_display'))->toBe('052-234-5678');
})->with(['052-234-5678', '0522345678', '+972522345678']);

it('still treats a numeric identifier as an id first', function () {
    $caller = phoneVisibilityCaller();

    $this->actingAs(phoneVisibilityModerator(), 'api')
        ->getJson('/moderator/fetch-user/'.$caller->id)
        ->assertOk()
        ->assertJsonPath('user.id', $caller->id);
});

it('shows an empty phone on a lookup profile without one', function () {
    $user = User::factory()->create();

    $this->actingAs(phoneVisibilityModerator(), 'api')
        ->getJson('/moderator/fetch-user/'.$user->id)
        ->assertOk()
        ->assertJsonPath('user.phone', null)
        ->assertJsonPath('user.phone_display', null);
});

it('searches and labels users by phone in the command palette', function () {
    $caller = phoneVisibilityCaller();

    $this->actingAs(phoneVisibilityAdmin(), 'api')
        ->getJson('/admin/search?q='.urlencode('052-234'))
        ->assertOk()
        ->assertJsonCount(1, 'users')
        ->assertJsonPath('users.0.id', $caller->id)
        ->assertJsonPath('users.0.phone_display', '052-234-5678');
});

it('shows owner and member numbers on workspaces and searches by them', function () {
    $caller = phoneVisibilityCaller();
    $workspace = Workspace::factory()->create(['name' => 'Levi Studio']);
    $workspace->users()->attach($caller->id, ['role' => 'admin']);
    Workspace::factory()->create(['name' => 'Elsewhere'])->users()->attach(User::factory()->create()->id, ['role' => 'admin']);

    $this->actingAs(phoneVisibilityAdmin(), 'api');

    $this->getJson('/admin/workspaces?q='.urlencode('052-234'))
        ->assertOk()
        ->assertJsonCount(1, 'data')
        ->assertJsonPath('data.0.owners.0.phone', '+972522345678')
        ->assertJsonPath('data.0.owners.0.phone_display', '052-234-5678');

    $this->getJson("/admin/workspaces/{$workspace->id}")
        ->assertOk()
        ->assertJsonPath('members.0.phone_display', '052-234-5678');
});

it('shows the customer number on subscriptions and searches by it', function () {
    $caller = phoneVisibilityCaller();
    $caller->subscriptions()->create(['type' => 'default', 'paddle_id' => 'sub_'.str_repeat('a', 26), 'status' => 'active']);
    User::factory()->create()->subscriptions()->create(['type' => 'default', 'paddle_id' => 'sub_'.str_repeat('b', 26), 'status' => 'active']);

    $this->actingAs(phoneVisibilityAdmin(), 'api')
        ->getJson('/admin/subscriptions?q='.urlencode('+972 52 234'))
        ->assertOk()
        ->assertJsonCount(1, 'data')
        ->assertJsonPath('data.0.user.phone', '+972522345678')
        ->assertJsonPath('data.0.user.phone_display', '052-234-5678');
});

it('shows the account number on alerts and finds alerts by it', function () {
    $caller = phoneVisibilityCaller();
    $alertAttributes = [
        'type' => AdminAlert::TYPE_SPAM_FORM,
        'severity' => AdminAlert::SEVERITY_CRITICAL,
        'title' => 'Suspicious form',
        'reason' => 'Asks visitors for their banking password.',
    ];
    AdminAlert::create([...$alertAttributes, 'user_id' => $caller->id, 'user_name' => $caller->name, 'user_email' => $caller->email]);
    AdminAlert::create([...$alertAttributes, 'user_name' => 'Someone', 'user_email' => 'someone@example.test']);

    $this->actingAs(phoneVisibilityAdmin(), 'api')
        ->getJson('/admin/alerts?status=all&q='.urlencode('052-234'))
        ->assertOk()
        ->assertJsonCount(1, 'data')
        ->assertJsonPath('data.0.user.phone_display', '052-234-5678');
});

it('shows a user target\'s number in the audit log', function () {
    $admin = phoneVisibilityAdmin();
    $caller = phoneVisibilityCaller();
    AdminAuditLog::create([
        'actor_id' => $admin->id,
        'actor_role' => AdminAuditLog::ROLE_ADMIN,
        'action' => 'user.block',
        'status' => AdminAuditLog::STATUS_SUCCESS,
        'target_type' => User::class,
        'target_id' => (string) $caller->id,
    ]);

    $this->actingAs($admin, 'api')
        ->getJson('/admin/audit-logs')
        ->assertOk()
        ->assertJsonPath('data.0.target.phone', '+972522345678')
        ->assertJsonPath('data.0.target.phone_display', '052-234-5678');
});

it('shows the requester number on discount requests', function () {
    $caller = phoneVisibilityCaller();
    DiscountEligibilityRequest::create([
        'user_id' => $caller->id,
        'type' => 'nonprofit',
        'organization_name' => 'עמותת אור לילדים',
        'registration_number' => '580123456',
        'status' => DiscountEligibilityRequest::STATUS_PENDING,
        'plan_family' => 'basic',
        'plan_interval' => 'yearly',
    ]);

    $this->actingAs(phoneVisibilityModerator(), 'api')
        ->getJson(route('moderator.discount-requests.index'))
        ->assertOk()
        ->assertJsonPath('data.0.user.phone', '+972522345678')
        ->assertJsonPath('data.0.user.phone_display', '052-234-5678');
});

it('formats a stored number for display and never invents one', function () {
    expect(AccountPhone::fields('+972522345678'))->toBe(['phone' => '+972522345678', 'phone_display' => '052-234-5678'])
        ->and(AccountPhone::fields('+14155552671')['phone_display'])->toBe('+1 415-555-2671')
        ->and(AccountPhone::fields(null))->toBe(['phone' => null, 'phone_display' => null])
        ->and(AccountPhone::fields(''))->toBe(['phone' => null, 'phone_display' => null]);
});
