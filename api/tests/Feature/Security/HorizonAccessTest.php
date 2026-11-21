<?php

use Illuminate\Support\Facades\Gate;

/*
 * Horizon shows every queued job payload and can retry jobs. Upstream shipped
 * a gate naming the upstream maintainer's address, which anyone could have
 * registered here; only Formy admins (ADMIN_EMAILS) may pass now.
 */

beforeEach(function () {
    config(['opnform.admin_emails' => ['ops-admin@formy.test']]);
});

it('admits Formy admins and nobody else through the Horizon gate', function () {
    $admin = $this->createUser(['email' => 'ops-admin@formy.test']);
    $member = $this->createUser(['email' => 'member@formy.test']);
    $upstreamMaintainer = $this->createUser(['email' => 'julien@notionforms.io']);

    expect(Gate::forUser($admin)->allows('viewHorizon'))->toBeTrue()
        ->and(Gate::forUser($member)->allows('viewHorizon'))->toBeFalse()
        ->and(Gate::forUser($upstreamMaintainer)->allows('viewHorizon'))->toBeFalse()
        ->and(Gate::forUser(null)->allows('viewHorizon'))->toBeFalse();
});

it('keeps the gate closed when no admin is configured', function () {
    config(['opnform.admin_emails' => explode(',', '')]);
    $user = $this->createUser(['email' => 'member@formy.test']);

    expect(Gate::forUser($user)->allows('viewHorizon'))->toBeFalse();
});

it('serves the dashboard to an admin only', function () {
    $path = '/'.config('horizon.path');

    $this->get($path)->assertForbidden();
    $this->getJson($path.'/api/stats')->assertForbidden();

    foreach (['member@formy.test', 'julien@notionforms.io'] as $email) {
        $user = $this->createUser(['email' => $email]);

        $this->actingAs($user, 'api')->get($path)->assertForbidden();
        $this->actingAs($user, 'api')->getJson($path.'/api/stats')->assertForbidden();
        $this->actingAs($user, 'api')->getJson($path.'/api/jobs/failed')->assertForbidden();
    }

    $admin = $this->createUser(['email' => 'ops-admin@formy.test']);
    $this->actingAs($admin, 'api')->get($path)->assertOk();
});
