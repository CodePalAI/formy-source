<?php

use App\Http\Resources\WorkspaceResource;
use App\Models\User;
use App\Models\UserInvite;
use App\Models\Workspace;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;

beforeEach(function () {
    config(['formy.pricing_enabled' => true]);
    Http::preventStrayRequests();
    Mail::fake();
});

function workspacePlanGuidancePayload($test, Workspace $workspace): array
{
    return collect($test->getJson(route('open.workspaces.index'))->assertOk()->json())
        ->firstWhere('id', $workspace->id);
}

it('publishes the effective signing allowance alongside the unchanged monthly matrix limit', function (
    string $tier,
    string $interval,
    int $monthlyLimit,
    int $effectiveLimit,
) {
    $owner = $tier === 'free' ? $this->createUser() : $this->createUserOnTier($tier);
    if ($tier !== 'free') {
        $priceId = "pri_test_{$tier}_{$interval}";
        config(["pricing.test.$tier.pricing.$interval" => $priceId]);
        $owner->subscriptions()->first()->items()->update(['price_id' => $priceId]);
        $owner->flush();
    }
    $workspace = $this->createUserWorkspace($owner);
    $this->actingAsUser($owner);

    $payload = workspacePlanGuidancePayload($this, $workspace);

    expect($payload['plan_tier'])->toBe($tier)
        ->and($payload['plan_billing_interval'])->toBe($interval)
        ->and($payload['limits']['signed_submissions_limit'])->toBe($monthlyLimit)
        ->and($payload['signed_submissions_limit'])->toBe($effectiveLimit);
})->with([
    ['free', 'monthly', 5, 5],
    ['lite', 'monthly', 25, 25],
    ['lite', 'yearly', 25, 300],
    ['basic', 'monthly', 150, 150],
    ['basic', 'yearly', 150, 1800],
    ['pro', 'monthly', 500, 500],
    ['pro', 'yearly', 500, 6000],
]);

it('uses the highest-tier quota owner cadence instead of any annual co-admin', function () {
    config([
        'pricing.test.pro.pricing.monthly' => 'pri_pro_monthly',
        'pricing.test.lite.pricing.yearly' => 'pri_lite_yearly',
    ]);
    $owner = $this->createUserOnTier('pro');
    $owner->subscriptions()->first()->items()->update(['price_id' => 'pri_pro_monthly']);
    $coAdmin = $this->createUserOnTier('lite');
    $coAdmin->subscriptions()->first()->items()->update(['price_id' => 'pri_lite_yearly']);
    $workspace = $this->createUserWorkspace($owner);
    $coAdmin->workspaces()->attach($workspace->id, ['role' => User::ROLE_ADMIN]);
    $owner->flush();
    $coAdmin->flush();
    $workspace->flush();
    $this->actingAsUser($coAdmin);

    $payload = workspacePlanGuidancePayload($this, $workspace);

    expect($payload['is_yearly_plan'])->toBeTrue()
        ->and($payload['plan_tier'])->toBe('pro')
        ->and($payload['plan_billing_interval'])->toBe('monthly')
        ->and($payload['signed_submissions_limit'])->toBe(500);
});

it('reports Basic with two included account seats left without reserving pending invitations', function () {
    $owner = $this->createUserOnTier('basic');
    $workspace = $this->createUserWorkspace($owner);
    UserInvite::inviteUser('pending@example.test', User::ROLE_USER, $workspace);
    $this->actingAsUser($owner);

    $payload = workspacePlanGuidancePayload($this, $workspace);

    expect($payload['features']['team_invites'])->toBeTrue()
        ->and($payload['account_seat_usage'])->toBe(['used' => 1, 'included' => 3]);
});

it('counts seats across the Pro billing account even when the selected workspace only contains its owner', function () {
    $owner = $this->createUserOnTier('pro');
    $first = $this->createUserWorkspace($owner);
    $second = $this->createUserWorkspace($owner);
    $first->users()->attach(User::factory()->count(9)->create()->modelKeys(), ['role' => User::ROLE_USER]);
    $this->actingAsUser($owner);

    $payload = workspacePlanGuidancePayload($this, $second);

    expect($payload['users_count'])->toBe(1)
        ->and($payload['account_seat_usage'])->toBe(['used' => 10, 'included' => 10]);
});

it('matches billed memberships rather than deduplicating people across workspaces', function () {
    $owner = $this->createUserOnTier('pro');
    $first = $this->createUserWorkspace($owner);
    $second = $this->createUserWorkspace($owner);
    $member = $this->createUser();
    $member->workspaces()->attach([$first->id, $second->id], ['role' => User::ROLE_USER]);
    $this->actingAsUser($owner);

    expect(workspacePlanGuidancePayload($this, $second)['account_seat_usage'])
        ->toBe(['used' => 3, 'included' => 10]);
});

it('counts each account once while serializing many workspaces', function (int $workspaceCount) {
    $owner = $this->createUserOnTier('pro');
    for ($index = 0; $index < $workspaceCount; $index++) {
        $this->createUserWorkspace($owner);
    }
    $this->actingAsUser($owner);
    DB::flushQueryLog();
    DB::enableQueryLog();

    try {
        $response = $this->getJson(route('open.workspaces.index'))->assertOk();
        $seatQueries = collect(DB::getQueryLog())->filter(function (array $query) {
            $sql = str_replace(['"', '`'], '', $query['query']);
            return str_contains($sql, 'count(*)') && str_contains($sql, 'users.id != ?');
        });

        expect($response->json())->toHaveCount($workspaceCount);
        foreach ($response->json() as $workspace) {
            expect($workspace['account_seat_usage'])->toBe(['used' => 1, 'included' => 10]);
        }
        expect($seatQueries)->toHaveCount($workspaceCount);
    } finally {
        DB::disableQueryLog();
        DB::flushQueryLog();
    }
})->with([10, 50]);

it('refreshes account seat usage on the next request after membership changes', function () {
    $owner = $this->createUserOnTier('basic');
    $workspace = $this->createUserWorkspace($owner);
    $this->actingAsUser($owner);

    expect(workspacePlanGuidancePayload($this, $workspace)['account_seat_usage']['used'])->toBe(1);

    $member = $this->createUser();
    $workspace->users()->attach($member, ['role' => User::ROLE_USER]);

    expect(workspacePlanGuidancePayload($this, $workspace)['account_seat_usage']['used'])->toBe(2);
});

it('reads the billing owner subscription bundle instead of the inviter or workspace effective tier', function () {
    $owner = $this->createUserOnTier('basic');
    $workspace = $this->createUserWorkspace($owner);
    $coAdmin = $this->createUserOnTier('pro');
    $coAdmin->workspaces()->attach($workspace->id, ['role' => User::ROLE_ADMIN]);
    $workspace->flush();
    $this->actingAsUser($coAdmin);

    $payload = workspacePlanGuidancePayload($this, $workspace);

    expect($payload['plan_tier'])->toBe('pro')
        ->and($payload['account_seat_usage'])->toBe(['used' => 2, 'included' => 3]);
});

it('preserves the legacy billed bundle instead of promising Unlimited seats', function () {
    config(['pricing.test.legacy_default.product_id' => 'prod_legacy_guidance']);
    $owner = $this->createUserOnTier('basic');
    $owner->subscriptions()->first()->items()->update(['product_id' => 'prod_legacy_guidance']);
    $owner->flush();
    $workspace = $this->createUserWorkspace($owner);
    $this->actingAsUser($owner);

    $payload = workspacePlanGuidancePayload($this, $workspace);

    expect($payload['plan_tier'])->toBe('enterprise')
        ->and($payload['account_seat_usage'])->toBe(['used' => 1, 'included' => 1]);
});

it('keeps actual subscription seat billing visible alongside a lifetime license', function () {
    $owner = $this->createUserOnTier('basic', $this->createAppSumoLicensedUser());
    $workspace = $this->createUserWorkspace($owner);
    $this->actingAsUser($owner);

    $payload = workspacePlanGuidancePayload($this, $workspace);

    expect($payload['plan_tier'])->toBe('enterprise')
        ->and($payload['account_seat_usage'])->toBe(['used' => 1, 'included' => 3]);
});

it('does not publish account billing usage to non-admin members', function () {
    $owner = $this->createUserOnTier('basic');
    $workspace = $this->createUserWorkspace($owner);
    $member = $this->createUser();
    $member->workspaces()->attach($workspace->id, ['role' => User::ROLE_USER]);
    $this->actingAsUser($member);

    expect(workspacePlanGuidancePayload($this, $workspace))->not->toHaveKey('account_seat_usage');
});

it('does not quote seat billing when there is no recurring billing owner', function () {
    $owner = $this->createUser();
    $workspace = $this->createUserWorkspace($owner);
    $this->actingAsUser($owner);

    expect(workspacePlanGuidancePayload($this, $workspace)['account_seat_usage'])->toBeNull();
});

it('preserves unlimited allowances and does not quote charges with pricing disabled', function () {
    config(['formy.pricing_enabled' => false]);
    $owner = $this->createUser();
    $workspace = $this->createUserWorkspace($owner);
    $this->actingAsUser($owner);

    $payload = workspacePlanGuidancePayload($this, $workspace);

    expect($payload['signed_submissions_limit'])->toBeNull()
        ->and($payload['account_seat_usage'])->toBeNull();
});

it('keeps plan and billing details out of the public workspace shape', function () {
    $workspace = $this->createUserWorkspace($this->createUserOnTier('basic'));
    $payload = (new WorkspaceResource($workspace))->restrictForGuest()->resolve(Request::create('/'));

    expect($payload)->not->toHaveKeys([
        'account_seat_usage',
        'plan_billing_interval',
        'signed_submissions_limit',
        'morning_plan_required',
    ]);
});
