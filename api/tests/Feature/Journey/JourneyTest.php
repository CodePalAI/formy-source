<?php

use App\Models\Journey\JourneyClick;
use App\Models\Journey\JourneyContext;
use App\Models\Journey\JourneyReplaySegment;
use App\Models\Journey\JourneyVisit;
use App\Service\Journey\JourneyRetention;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

beforeEach(function () {
    config(['journey.enabled' => true, 'journey.public_enabled' => false, 'journey.replay_enabled' => false]);
    $this->travelTo(now()->startOfSecond());
    Storage::fake('journey');
});

function journeyVisit(array $overrides = []): array
{
    return array_replace([
        'type' => 'visit', 'id' => (string) Str::uuid(), 'session_id' => (string) Str::uuid(),
        'tab_id' => (string) Str::uuid(), 'path' => '/pricing', 'route' => 'pricing',
        'started_at' => now()->subSeconds(10)->toIso8601String(), 'observed_at' => now()->toIso8601String(),
        'active_ms' => 1000, 'ended' => false, 'replay_status' => 'not_recorded',
    ], $overrides);
}

function journeySnapshot(): array
{
    return [[
        'type' => 2, 'timestamp' => now()->subSeconds(5)->getTimestampMs(),
        'data' => ['node' => ['type' => 0, 'id' => 1, 'childNodes' => [
            ['type' => 2, 'id' => 2, 'tagName' => 'div', 'attributes' => ['data-secret' => 'private', 'style' => 'background:url(https://vendor.test/secret)'],
                'childNodes' => [['type' => 3, 'id' => 3, 'textContent' => 'respondent password']]],
            ['type' => 2, 'id' => 4, 'tagName' => 'script', 'attributes' => ['src' => 'https://vendor.test'], 'childNodes' => []],
        ]], 'initialOffset' => ['top' => 0, 'left' => 0]],
    ]];
}

it('issues hashed write credentials and never updates customer presence', function () {
    $user = $this->createUser(['last_seen_at' => now()->subDay()]);
    $this->actingAs($user, 'api');
    $response = $this->postJson('/journey/contexts')->assertOk()
        ->assertJsonPath('policy.enabled', true)->assertJsonPath('policy.replay_enabled', false)
        ->assertJsonPath('policy.public_enabled', false);
    $token = $response->json('token');
    expect(strlen($token))->toBe(64)
        ->and(JourneyContext::first()->token_hash)->toBe(hash('sha256', $token))
        ->and($user->fresh()->last_seen_at->equalTo(now()->subDay()))->toBeTrue();
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [journeyVisit()]])->assertStatus(202);
    expect($user->fresh()->last_seen_at->equalTo(now()->subDay()))->toBeTrue();
});

it('does not create context storage when disabled', function () {
    config(['journey.enabled' => false]);
    $this->postJson('/journey/contexts')->assertForbidden()->assertJsonPath('token', null)
        ->assertJsonPath('policy.enabled', false)->assertJsonPath('policy.replay_enabled', false)
        ->assertJsonPath('policy.public_enabled', false);
    expect(JourneyContext::count())->toBe(0);
});

it('accepts the same safe site routes as the browser including legal and template category pages', function () {
    $routes = json_decode(file_get_contents(base_path('../client/test/fixtures/journey-site-routes.json')), true, flags: JSON_THROW_ON_ERROR);
    $token = $this->postJson('/journey/contexts')->assertOk()->json('token');
    foreach ($routes['allowed'] as $path) {
        $this->postJson('/journey/events', [
            'context_token' => $token, 'events' => [journeyVisit(['path' => $path])],
        ])->assertStatus(202);
    }
    expect(JourneyVisit::count())->toBe(count($routes['allowed']));
    foreach ($routes['excluded'] as $path) {
        $this->postJson('/journey/events', [
            'context_token' => $token, 'events' => [journeyVisit(['path' => $path])],
        ])->assertStatus(422);
    }
    expect(JourneyVisit::count())->toBe(count($routes['allowed']));
});

it('records the guide surfaces as visits but never allows their DOM replay', function () {
    // The help center, workflow guides, developer docs, changelog and video
    // watch pages, as client/lib/journey/policy.js GUIDE_PATH: visits only.
    config(['journey.replay_enabled' => true]);
    $policy = app(\App\Service\Journey\JourneyRoutePolicy::class);
    foreach (['/help', '/help/add-calculated-field', '/guides/employee-onboarding', '/developers/api', '/changelog/2026-10', '/videos/form-with-signature-from-template'] as $path) {
        expect($policy->resolve(['path' => $path], null)['surface'])->toBe('site')
            ->and($policy->replayAllowed($path, 'site'))->toBeFalse();
    }
    expect($policy->replayAllowed('/pricing', 'site'))->toBeTrue();
});

it('exposes only the optional context-entry hostname as the session referrer', function () {
    $user = $this->createUser();
    $this->actingAs($user, 'api');
    $token = $this->postJson('/journey/contexts', ['referrer_host' => 'Docs.Example.COM'])->assertOk()->json('token');
    expect(JourneyContext::first()->referrer_host)->toBe('docs.example.com');
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [journeyVisit()]])->assertStatus(202);
    $admin = $this->createUser();
    config(['opnform.admin_emails' => [$admin->email]]);
    $this->actingAs($admin, 'api');
    $this->getJson("/admin/users/{$user->id}/journey")->assertOk()->assertJsonPath('data.0.referrer', 'docs.example.com');
});

it('rejects referrer URLs credentials ports addresses and malformed hostnames', function (string $host) {
    $this->postJson('/journey/contexts', ['referrer_host' => $host])->assertStatus(422);
    expect(JourneyContext::count())->toBe(0);
})->with([
    'https://example.com/private?token=secret', 'example.com/private', 'example.com?secret',
    'example.com#secret', 'person@example.com', 'example.com:443', '127.0.0.1', '127.0.0.1.', '[::1]',
    'example..com', '-example.com', 'exa_mple.com', 'example%2ecom', str_repeat('a', 64) . '.com',
]);

it('signals disabled collection and replay policy explicitly without success fallbacks', function () {
    $token = $this->postJson('/journey/contexts')->json('token');
    $visit = journeyVisit();
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$visit]])->assertStatus(202);
    $this->postJson('/journey/replay-segments', [
        'context_token' => $token, 'visit_id' => $visit['id'], 'sequence' => 0, 'events' => journeySnapshot(),
    ])->assertForbidden()->assertJsonPath('policy.replay_enabled', false);
    config(['journey.enabled' => false]);
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$visit]])
        ->assertForbidden()->assertJsonPath('policy.enabled', false);
});

it('links only explicit authenticated association and preserves guest provenance', function () {
    $token = $this->postJson('/journey/contexts')->json('token');
    $visit = journeyVisit();
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$visit]])->assertStatus(202);
    $this->postJson('/journey/events', ['context_token' => $token, 'associate' => true, 'events' => []])->assertForbidden();
    $user = $this->createUser();
    $this->actingAs($user, 'api');
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => []])->assertStatus(409);
    $this->postJson('/journey/events', ['context_token' => $token, 'associate' => true, 'events' => []])->assertStatus(202);
    $visit['active_ms'] = 5000;
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$visit]])->assertStatus(202);
    expect(JourneyContext::first()->user_id)->toBe($user->id)
        ->and(JourneyVisit::first()->actor_id)->toBeNull();
});

it('revokes a claimed context on cross-account conflict without reassigning history', function () {
    $first = $this->createUser();
    $this->actingAs($first, 'api');
    $token = $this->postJson('/journey/contexts')->json('token');
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [journeyVisit()]])->assertStatus(202);
    $this->actingAs($this->createUser(), 'api');
    $this->postJson('/journey/events', ['context_token' => $token, 'associate' => true, 'events' => []])->assertStatus(409);
    expect(JourneyContext::first()->user_id)->toBe($first->id)
        ->and(JourneyContext::first()->closed_at)->not->toBeNull();
    $this->actingAs($first, 'api');
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => []])->assertStatus(409);
});

it('stores idempotent monotonic snapshots and clicks and closes after final data', function () {
    $token = $this->postJson('/journey/contexts')->json('token');
    $visit = journeyVisit();
    $click = ['type' => 'click', 'id' => (string) Str::uuid(), 'visit_id' => $visit['id'], 'at' => now()->toIso8601String(), 'action' => 'button'];
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$visit, $click]])->assertStatus(202);
    $visit['active_ms'] = 5000;
    $visit['ended'] = true;
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$visit, $click]])->assertStatus(202);
    $visit['active_ms'] = 500;
    $visit['ended'] = false;
    $visit['observed_at'] = now()->subSeconds(2)->toIso8601String();
    $this->postJson('/journey/events', ['context_token' => $token, 'close' => true, 'events' => [$visit]])->assertStatus(202);
    expect(JourneyVisit::count())->toBe(1)->and(JourneyClick::count())->toBe(1)
        ->and(JourneyVisit::first()->active_ms)->toBe(5000)->and(JourneyVisit::first()->ended)->toBeTrue()
        ->and(JourneyVisit::first()->observed_at->equalTo(now()))->toBeTrue();
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => []])->assertStatus(409);
});

it('rejects unknown fields unsafe paths and impossible durations', function (array $changes) {
    $token = $this->postJson('/journey/contexts')->json('token');
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [journeyVisit($changes)]])->assertStatus(422);
    expect(JourneyVisit::count())->toBe(0);
})->with([
    [['path' => '/admin/users']],
    [['path' => '/forms/secret']],
    [['path' => '/signing/live-credential']],
    [['path' => '/pricing?email=private']],
    [['path' => '/pricing#private']],
    [['path' => '//evil.test']],
    [['path' => '/blog/%2e%2e/private']],
    [['path' => '/settings/reset-password/secret']],
    [['active_ms' => 50000]],
    [['user_id' => 1]],
    [['title' => 'Private answers']],
]);

it('never accepts invalid credentials as anonymous or staff activity', function () {
    $this->withHeader('Authorization', 'Bearer invalid')->postJson('/journey/contexts')->assertUnauthorized();
    $this->flushHeaders();
    $staff = $this->createUser();
    config(['opnform.admin_emails' => [$staff->email]]);
    $this->actingAs($staff, 'api');
    $this->postJson('/journey/contexts')->assertForbidden();
});

it('excludes impersonation', function () {
    $user = $this->createUser();
    config(['app.jwt_skip_ip_ua_validation' => true]);
    $token = \Tymon\JWTAuth\Facades\JWTAuth::claims(['admin_impersonating' => true])->fromUser($user);
    $this->withHeader('Authorization', 'Bearer ' . $token)->postJson('/journey/contexts')->assertForbidden();
});

it('does not treat a local development actor as authentication', function () {
    config(['formy.actor_provider' => 'local']);
    $context = $this->postJson('/journey/contexts')->assertOk()->json('token');
    $this->postJson('/journey/events', ['context_token' => $context, 'associate' => true, 'events' => []])->assertForbidden();
    expect(JourneyContext::first()->user_id)->toBeNull();
});

it('denies another context visit click and session identifiers', function () {
    $first = $this->postJson('/journey/contexts')->json('token');
    $second = $this->postJson('/journey/contexts')->json('token');
    $visit = journeyVisit();
    $this->postJson('/journey/events', ['context_token' => $first, 'events' => [$visit]])->assertStatus(202);
    $this->postJson('/journey/events', ['context_token' => $second, 'events' => [$visit]])->assertStatus(409);
    $this->postJson('/journey/events', ['context_token' => $second, 'events' => [journeyVisit(['session_id' => $visit['session_id']])]])->assertStatus(409);
    $this->postJson('/journey/events', ['context_token' => $second, 'events' => [[
        'type' => 'click', 'id' => (string) Str::uuid(), 'visit_id' => $visit['id'], 'at' => now()->toIso8601String(), 'action' => 'link',
    ]]])->assertStatus(409);
});

it('rejects private click labels text and selectors instead of counting them', function (array $extra) {
    $token = $this->postJson('/journey/contexts')->json('token');
    $visit = journeyVisit();
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$visit]])->assertStatus(202);
    $click = array_replace([
        'type' => 'click', 'id' => (string) Str::uuid(), 'visit_id' => $visit['id'],
        'at' => now()->toIso8601String(), 'action' => 'button',
    ], $extra);
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$click]])->assertStatus(422);
    expect(JourneyClick::count())->toBe(0);
})->with([
    [['label' => 'private answer']],
    [['text' => 'private answer']],
    [['selector' => '#private-answer']],
    [['action' => 'private answer']],
]);

it('requires current form proof and revokes public coverage when privacy changes', function () {
    config(['journey.public_enabled' => true]);
    $owner = $this->createUser();
    $form = $this->createForm($owner, $this->createUserWorkspace($owner), ['visibility' => 'public']);
    $proof = $this->getJson('/forms/' . $form->slug)->assertOk()->json('journey_context');
    expect($proof)->toBeString();
    $token = $this->postJson('/journey/contexts')->json('token');
    $visit = journeyVisit(['path' => '/forms/[form]', 'route' => 'forms-slug']);
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$visit]])->assertStatus(422);
    $visit['form_context'] = $proof;
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$visit]])->assertStatus(202);
    expect(JourneyVisit::first()->form_id)->toBe($form->id);
    $form->update(['privacy_preset' => 'protected']);
    $this->getJson('/forms/' . $form->slug)->assertOk()->assertJsonPath('journey_context', null);
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$visit]])->assertStatus(422);
    app(JourneyRetention::class)->prune();
    expect(JourneyVisit::count())->toBe(0);
});

it('rechecks authoring membership rather than trusting a form identifier', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $this->actingAs($user, 'api');
    $proof = $this->getJson('/open/forms/' . $form->slug)->assertOk()->json('journey_context');
    expect($proof)->toBeString();
    $token = $this->postJson('/journey/contexts')->json('token');
    $visit = journeyVisit(['path' => '/forms/[form]/edit', 'route' => 'forms-slug-edit', 'form_context' => $proof]);
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$visit]])->assertStatus(202);
    $workspace->users()->detach($user->id);
    $user->unsetRelation('workspaces');
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$visit]])->assertStatus(422);
});

it('continues an admitted authoring page after proof expiry without admitting new pages or bypassing revocation', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $this->actingAs($user, 'api');
    $proof = $this->getJson('/open/forms/' . $form->slug)->assertOk()->json('journey_context');
    $token = $this->postJson('/journey/contexts')->assertOk()->json('token');
    $visit = journeyVisit(['path' => '/forms/[form]/edit', 'route' => 'forms-slug-edit', 'form_context' => $proof]);
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$visit]])->assertStatus(202);
    $this->travel(31)->minutes();
    $visit['observed_at'] = now()->toIso8601String();
    $visit['active_ms'] = 1800000;
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$visit]])->assertStatus(202);
    expect(JourneyVisit::find($visit['id'])->active_ms)->toBe(1800000);
    // The same page coming back from idle: a new visit and session, the page's own proof.
    $returned = array_replace($visit, [
        'id' => (string) Str::uuid(), 'session_id' => (string) Str::uuid(),
        'started_at' => now()->subSeconds(10)->toIso8601String(), 'active_ms' => 1000,
    ]);
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$returned]])->assertStatus(202);
    expect(JourneyVisit::find($returned['id'])->form_id)->toBe($form->id);
    // Another page, or another context, still needs a live proof.
    $this->postJson('/journey/events', [
        'context_token' => $token, 'events' => [array_replace($returned, ['id' => (string) Str::uuid(), 'tab_id' => (string) Str::uuid()])],
    ])->assertStatus(422);
    $anotherContext = $this->postJson('/journey/contexts')->assertOk()->json('token');
    $this->postJson('/journey/events', ['context_token' => $anotherContext, 'events' => [$visit]])->assertStatus(409);
    $this->postJson('/journey/events', [
        'context_token' => $anotherContext, 'events' => [array_replace($returned, ['id' => (string) Str::uuid()])],
    ])->assertStatus(422);
    $workspace->users()->detach($user->id);
    $user->unsetRelation('workspaces');
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$visit]])->assertStatus(422);
    $this->postJson('/journey/events', [
        'context_token' => $token, 'events' => [array_replace($returned, ['id' => (string) Str::uuid()])],
    ])->assertStatus(422);
    expect(JourneyVisit::count())->toBe(2);
});

it('continues a public form left open past its proof only on the same page and form version', function () {
    config(['journey.public_enabled' => true]);
    $owner = $this->createUser();
    $form = $this->createForm($owner, $this->createUserWorkspace($owner), ['visibility' => 'public']);
    $proof = $this->getJson('/forms/' . $form->slug)->assertOk()->json('journey_context');
    $token = $this->postJson('/journey/contexts')->assertOk()->json('token');
    $visit = journeyVisit(['path' => '/forms/[form]', 'route' => 'forms-slug', 'form_context' => $proof]);
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$visit]])->assertStatus(202);
    $this->travel(45)->minutes();
    $returned = fn (array $overrides = []) => array_replace($visit, [
        'id' => (string) Str::uuid(), 'session_id' => (string) Str::uuid(),
        'started_at' => now()->subSeconds(10)->toIso8601String(), 'observed_at' => now()->toIso8601String(),
    ], $overrides);
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$returned()]])->assertStatus(202);
    $this->postJson('/journey/events', [
        'context_token' => $token, 'events' => [$returned(['tab_id' => (string) Str::uuid()])],
    ])->assertStatus(422);
    // A privacy change and its reversal retire the version the page was admitted
    // at; a proof for the new version has to be live to get in.
    $form->update(['privacy_preset' => 'protected']);
    $form->update(['privacy_preset' => 'standard']);
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$returned()]])->assertStatus(422);
    $current = $this->getJson('/forms/' . $form->slug)->assertOk()->json('journey_context');
    $this->travel(31)->minutes();
    $this->postJson('/journey/events', [
        'context_token' => $token, 'events' => [$returned(['form_context' => $current])],
    ])->assertStatus(422);
    expect(JourneyVisit::count())->toBe(2);
});

it('does not carry a page admitted on one surface over to another', function () {
    config(['journey.public_enabled' => true]);
    $owner = $this->createUser();
    $form = $this->createForm($owner, $this->createUserWorkspace($owner), ['visibility' => 'public']);
    $this->actingAs($owner, 'api');
    $public = $this->getJson('/forms/' . $form->slug)->assertOk()->json('journey_context');
    $authoring = $this->getJson('/open/forms/' . $form->slug)->assertOk()->json('journey_context');
    $token = $this->postJson('/journey/contexts')->assertOk()->json('token');
    $tab = (string) Str::uuid();
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [journeyVisit([
        'path' => '/forms/[form]', 'route' => 'forms-slug', 'form_context' => $public, 'tab_id' => $tab,
    ])]])->assertStatus(202);
    $this->travel(31)->minutes();
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [journeyVisit([
        'path' => '/forms/[form]/edit', 'route' => 'forms-slug-edit', 'form_context' => $authoring, 'tab_id' => $tab,
    ])]])->assertStatus(422);
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [journeyVisit([
        'path' => '/forms/[form]', 'route' => 'forms-slug', 'form_context' => $public, 'tab_id' => $tab,
    ])]])->assertStatus(202);
    expect(JourneyVisit::where('surface', 'authoring')->count())->toBe(0);
});

it('irreversibly revokes form history and in-flight proof versions when protection is enabled then reversed', function ($attribute, $protected, $standard) {
    $user = $this->createUser();
    $form = $this->createForm($user, $this->createUserWorkspace($user));
    $this->actingAs($user, 'api');
    $proof = $this->getJson('/open/forms/' . $form->slug)->assertOk()->json('journey_context');
    $token = $this->postJson('/journey/contexts')->assertOk()->json('token');
    $visit = journeyVisit(['path' => '/forms/[form]/edit', 'route' => 'forms-slug-edit', 'form_context' => $proof]);
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$visit]])->assertStatus(202);
    $admitted = JourneyVisit::first()->getAttributes();
    $form->update([$attribute => $protected]);
    $version = $form->journey_context_version;
    expect($version)->toBeString();
    $form->update([$attribute => $standard]);
    expect($form->fresh()->journey_context_version)->toBe($version);
    // A writer admitted before the protection commit finishes after its reversal.
    JourneyVisit::create(array_replace($admitted, ['id' => (string) Str::uuid()]));
    expect(app(\App\Service\Journey\JourneyReader::class)->read($user, 7, 1)['meta']['summary']['page_views'])->toBe(0);
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$visit]])->assertStatus(422);
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [[
        'type' => 'click', 'id' => (string) Str::uuid(), 'visit_id' => $visit['id'], 'at' => now()->toIso8601String(), 'action' => 'button',
    ]]])->assertStatus(422);
    $freshProof = $this->getJson('/open/forms/' . $form->slug)->assertOk()
        ->assertJsonMissingPath('journey_context_version')->json('journey_context');
    $freshVisit = array_replace($visit, ['id' => (string) Str::uuid(), 'form_context' => $freshProof]);
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$freshVisit]])->assertStatus(202);
    expect(JourneyVisit::find($freshVisit['id'])->form_version)->toBe($form->fresh()->journey_context_version)
        ->and($form->fresh()->privacy_preset)->not->toBe('protected')
        ->and($form->fresh()->has_password)->toBeFalse();
    expect(app(\App\Service\Journey\JourneyReader::class)->read($user, 7, 1)['meta']['summary']['page_views'])->toBe(1);
    app(JourneyRetention::class)->prune();
    expect(JourneyVisit::pluck('id')->all())->toBe([$freshVisit['id']]);
})->with([['privacy_preset', 'protected', 'standard'], ['password', 'synthetic-password', '']]);

it('refreshes current policy when a previously issued context is resumed', function () {
    $token = $this->postJson('/journey/contexts')->assertOk()->json('token');
    config(['journey.public_enabled' => true, 'journey.replay_enabled' => true]);
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => []])->assertStatus(202)
        ->assertJsonPath('policy.public_enabled', true)->assertJsonPath('policy.replay_enabled', true);
    expect(JourneyContext::count())->toBe(1);
});

it('serializes empty replay attribute maps as objects through storage and the admin API', function () {
    config(['journey.replay_enabled' => true]);
    $user = $this->createUser();
    $this->actingAs($user, 'api');
    $token = $this->postJson('/journey/contexts')->assertOk()->json('token');
    $visit = journeyVisit();
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$visit]])->assertStatus(202);
    $this->postJson('/journey/replay-segments', [
        'context_token' => $token, 'visit_id' => $visit['id'], 'sequence' => 0, 'events' => journeySnapshot(),
    ])->assertStatus(202);
    $segment = JourneyReplaySegment::first();
    $stored = json_decode(Storage::disk('journey')->get($segment->storage_key), flags: JSON_THROW_ON_ERROR);
    expect($stored[0]->data->node->childNodes[0]->attributes)->toBeInstanceOf(\stdClass::class);
    $admin = $this->createUser();
    config(['opnform.admin_emails' => [$admin->email]]);
    $this->actingAs($admin, 'api');
    $response = $this->getJson("/admin/users/{$user->id}/journey/replay/{$segment->id}")->assertOk();
    $wire = json_decode($response->getContent(), flags: JSON_THROW_ON_ERROR);
    expect($wire->data->events[0]->data->node->childNodes[0]->attributes)->toBeInstanceOf(\stdClass::class);
});

it('accepts resumed idle clicks only after their cumulative visit window is refreshed', function () {
    $token = $this->postJson('/journey/contexts')->assertOk()->json('token');
    $visit = journeyVisit();
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$visit]])->assertStatus(202);
    $this->travel(5)->minutes();
    $visit['observed_at'] = now()->toIso8601String();
    $visit['active_ms'] = 60000;
    $click = ['type' => 'click', 'id' => (string) Str::uuid(), 'visit_id' => $visit['id'], 'at' => now()->toIso8601String(), 'action' => 'button'];
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$click, $visit]])->assertStatus(422);
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$visit, $click]])->assertStatus(202);
    expect(JourneyClick::count())->toBe(1)->and(JourneyVisit::first()->active_ms)->toBe(60000);
});

it('keeps masked replay private idempotent and scoped to its immutable user', function () {
    config(['journey.replay_enabled' => true]);
    $user = $this->createUser();
    $this->actingAs($user, 'api');
    $token = $this->postJson('/journey/contexts')->json('token');
    $visit = journeyVisit(['replay_status' => 'ready']);
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$visit]])->assertStatus(202);
    $payload = ['context_token' => $token, 'visit_id' => $visit['id'], 'sequence' => 0, 'events' => journeySnapshot()];
    $this->postJson('/journey/replay-segments', $payload)->assertStatus(202);
    $this->postJson('/journey/replay-segments', $payload)->assertStatus(202);
    expect(JourneyReplaySegment::count())->toBe(1);
    $segment = JourneyReplaySegment::first();
    $contents = Storage::disk('journey')->get($segment->storage_key);
    expect($contents)->not->toContain('respondent', 'private', 'vendor.test', 'script', 'data-secret');
    $this->getJson("/admin/users/{$user->id}/journey/replay/{$segment->id}")->assertForbidden();
    $admin = $this->createUser();
    config(['opnform.admin_emails' => [$admin->email]]);
    $this->actingAs($admin, 'api');
    $this->getJson("/admin/users/{$user->id}/journey/replay/{$segment->id}")->assertOk()->assertJsonPath('data.events.0.type', 2);
    $other = $this->createUser();
    $this->getJson("/admin/users/{$other->id}/journey/replay/{$segment->id}")->assertNotFound();
    $this->getJson("/admin/users/{$user->id}/journey")->assertOk()
        ->assertJsonPath('meta.summary.page_views', 1)->assertJsonPath('data.0.visits.0.provenance', 'authenticated')
        ->assertJsonMissing(['context_token' => $token]);
});

it('derives confirmed replay readiness from accepted segments despite later lower client states', function (string $status) {
    config(['journey.replay_enabled' => true]);
    $token = $this->postJson('/journey/contexts')->json('token');
    $visit = journeyVisit(['replay_status' => 'ready']);
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$visit]])->assertStatus(202);
    expect(JourneyVisit::first()->replay_status)->toBe('recording');
    $this->postJson('/journey/replay-segments', [
        'context_token' => $token, 'visit_id' => $visit['id'], 'sequence' => 0, 'events' => journeySnapshot(),
    ])->assertStatus(202);
    expect(JourneyVisit::first()->replay_status)->toBe('ready');
    $this->travel(1)->seconds();
    $visit['observed_at'] = now()->toIso8601String();
    $visit['replay_status'] = $status;
    $visit['ended'] = true;
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$visit]])->assertStatus(202);
    expect(JourneyVisit::first()->replay_status)->toBe('ready')->and(JourneyVisit::first()->ended)->toBeTrue();
})->with(['not_recorded', 'recording', 'disabled']);

it('preserves explicit replay gaps across stale heartbeats and accepted segment retries', function (string $status) {
    config(['journey.replay_enabled' => true]);
    $token = $this->postJson('/journey/contexts')->json('token');
    $visit = journeyVisit(['replay_status' => 'recording']);
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$visit]])->assertStatus(202);
    $payload = ['context_token' => $token, 'visit_id' => $visit['id'], 'sequence' => 0, 'events' => journeySnapshot()];
    $this->postJson('/journey/replay-segments', $payload)->assertStatus(202);
    $visit['replay_status'] = $status;
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$visit]])->assertStatus(202);
    $visit['replay_status'] = 'recording';
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$visit]])->assertStatus(202);
    $this->postJson('/journey/replay-segments', $payload)->assertStatus(202);
    expect(JourneyVisit::first()->replay_status)->toBe($status);
})->with(['privacy', 'performance', 'incomplete']);

it('rejects oversized unsupported and partial-chain replay payloads', function () {
    config(['journey.replay_enabled' => true]);
    $token = $this->postJson('/journey/contexts')->json('token');
    $visit = journeyVisit();
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$visit]])->assertStatus(202);
    $payload = ['context_token' => $token, 'visit_id' => $visit['id'], 'sequence' => 0, 'events' => journeySnapshot()];
    $payload['events'][0]['data']['secret'] = str_repeat('x', 262144);
    $this->postJson('/journey/replay-segments', $payload)->assertStatus(413);
    $payload['events'] = [['type' => 3, 'timestamp' => now()->getTimestampMs(), 'data' => ['source' => 0, 'texts' => [], 'attributes' => [], 'adds' => [], 'removes' => []]]];
    $this->postJson('/journey/replay-segments', $payload)->assertStatus(422);
    $payload['events'] = journeySnapshot();
    $payload['events'][] = ['type' => 3, 'timestamp' => now()->getTimestampMs(), 'data' => ['source' => 8, 'commands' => []]];
    $this->postJson('/journey/replay-segments', $payload)->assertStatus(422);
    expect(JourneyReplaySegment::count())->toBe(0);
});

it('rejects input and pointer-movement replay sources even when masked', function (int $source) {
    config(['journey.replay_enabled' => true]);
    $token = $this->postJson('/journey/contexts')->json('token');
    $visit = journeyVisit();
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$visit]])->assertStatus(202);
    $events = journeySnapshot();
    $events[] = ['type' => 3, 'timestamp' => now()->getTimestampMs(), 'data' => ['source' => $source, 'id' => 2, 'text' => '***', 'positions' => []]];
    $this->postJson('/journey/replay-segments', [
        'context_token' => $token, 'visit_id' => $visit['id'], 'sequence' => 0, 'events' => $events,
    ])->assertStatus(422);
    expect(JourneyReplaySegment::count())->toBe(0);
})->with([1, 5]);

it('accepts the masked rrweb metadata mutation click scroll and viewport contract', function () {
    config(['journey.replay_enabled' => true]);
    $token = $this->postJson('/journey/contexts')->json('token');
    $visit = journeyVisit();
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$visit]])->assertStatus(202);
    $events = [
        ['type' => 4, 'timestamp' => now()->subSeconds(6)->getTimestampMs(), 'data' => ['href' => '/pricing', 'width' => 1200, 'height' => 800]],
        ...journeySnapshot(),
        ['type' => 3, 'timestamp' => now()->getTimestampMs(), 'data' => ['source' => 0, 'texts' => [], 'attributes' => [], 'removes' => [], 'adds' => []]],
        ['type' => 3, 'timestamp' => now()->getTimestampMs(), 'data' => ['source' => 2, 'type' => 2, 'id' => 2, 'x' => 10, 'y' => 10]],
        ['type' => 3, 'timestamp' => now()->getTimestampMs(), 'data' => ['source' => 3, 'id' => 2, 'x' => -10, 'y' => 100]],
        ['type' => 3, 'timestamp' => now()->getTimestampMs(), 'data' => ['source' => 4, 'width' => 600, 'height' => 800]],
    ];
    $this->postJson('/journey/replay-segments', [
        'context_token' => $token, 'visit_id' => $visit['id'], 'sequence' => 0, 'events' => $events,
    ])->assertStatus(202);
    expect(JourneyReplaySegment::count())->toBe(1);
});

it('bounds nested admin collections while totals cover the entire selected range', function () {
    $user = $this->createUser();
    $this->actingAs($user, 'api');
    $token = $this->postJson('/journey/contexts')->json('token');
    $session = (string) Str::uuid();
    for ($i = 0; $i < 3; $i++) {
        $visits = array_map(fn () => journeyVisit(['session_id' => $session]), range(1, $i === 2 ? 1 : 50));
        $this->postJson('/journey/events', ['context_token' => $token, 'events' => $visits])->assertStatus(202);
    }
    $admin = $this->createUser();
    config(['opnform.admin_emails' => [$admin->email]]);
    $this->actingAs($admin, 'api');
    $this->getJson("/admin/users/{$user->id}/journey?days=90")->assertOk()
        ->assertJsonPath('meta.summary.page_views', 101)->assertJsonPath('meta.summary.active_ms', 101000)
        ->assertJsonPath('data.0.has_more', true)->assertJsonCount(100, 'data.0.visits');
    $this->getJson("/admin/users/{$user->id}/journey?days=365")->assertUnprocessable();
});

it('caps click arrays independently for each visit while preserving full counts', function () {
    $user = $this->createUser();
    $this->actingAs($user, 'api');
    $token = $this->postJson('/journey/contexts')->json('token');
    $session = (string) Str::uuid();
    $visits = [journeyVisit(['session_id' => $session]), journeyVisit(['session_id' => $session])];
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => $visits])->assertStatus(202);
    foreach ($visits as $visit) {
        JourneyClick::insert(array_map(fn () => [
            'id' => (string) Str::uuid(), 'visit_id' => $visit['id'], 'at' => now(), 'action' => 'button',
        ], range(1, 101)));
    }
    $admin = $this->createUser();
    config(['opnform.admin_emails' => [$admin->email]]);
    $this->actingAs($admin, 'api');
    $this->getJson("/admin/users/{$user->id}/journey")->assertOk()
        ->assertJsonPath('data.0.visits.0.clicks_has_more', true)->assertJsonPath('data.0.visits.1.click_count', 101)
        ->assertJsonCount(100, 'data.0.visits.0.clicks')->assertJsonCount(100, 'data.0.visits.1.clicks');
});

it('erases account history and eventually deletes its private blobs', function () {
    config(['journey.replay_enabled' => true]);
    $user = $this->createUser();
    $this->actingAs($user, 'api');
    $token = $this->postJson('/journey/contexts')->json('token');
    $visit = journeyVisit();
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$visit]])->assertStatus(202);
    $this->postJson('/journey/replay-segments', ['context_token' => $token, 'visit_id' => $visit['id'], 'sequence' => 0, 'events' => journeySnapshot()])->assertStatus(202);
    $key = JourneyReplaySegment::first()->storage_key;
    $user->delete();
    expect(JourneyVisit::count())->toBe(0)->and(JourneyContext::count())->toBe(0)->and(JourneyReplaySegment::count())->toBe(0);
    $this->travel(2)->hours();
    $this->artisan('journey:prune')->assertExitCode(0);
    Storage::disk('journey')->assertMissing($key);
});

it('prunes retained visits after ninety days', function () {
    $token = $this->postJson('/journey/contexts')->json('token');
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [journeyVisit()]])->assertStatus(202);
    $this->travel(91)->days();
    $this->artisan('journey:prune --dry-run')->expectsOutput('visits: 1')->assertExitCode(0);
    expect(JourneyVisit::count())->toBe(1);
    $this->artisan('journey:prune')->assertExitCode(0);
    expect(JourneyVisit::count())->toBe(0)->and(JourneyContext::count())->toBe(0);
});

it('isolates collection routes from product throttle and presence middleware', function () {
    $router = app('router');
    foreach (['journey.contexts', 'journey.events', 'journey.replay'] as $name) {
        $middleware = $router->gatherRouteMiddleware($router->getRoutes()->getByName($name));
        expect(implode(' ', $middleware))->not->toContain(
            'throttle:formy.api',
            'ThrottleRequests:formy.api',
            'TrackUserActivity',
            'ImpersonationMiddleware',
            'StartSession'
        )->toContain('ThrottleRequests:journey-');
    }
});

it('can throttle telemetry without exhausting a product API allowance', function () {
    $this->withMiddleware(\Illuminate\Routing\Middleware\ThrottleRequests::class);
    config(['journey.throttle.contexts' => 1]);
    $this->postJson('/journey/contexts')->assertOk();
    $this->postJson('/journey/contexts')->assertStatus(429);
    $this->postJson('/login', [])->assertUnprocessable();
});

it('retains millisecond visit identity across duplicate heartbeats', function () {
    $token = $this->postJson('/journey/contexts')->json('token');
    $visit = journeyVisit(['started_at' => now()->subSeconds(10)->addMilliseconds(123)->toISOString()]);
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$visit]])->assertStatus(202);
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$visit]])->assertStatus(202);
});

it('does not accept late guest evidence after an authenticated boundary', function () {
    $token = $this->postJson('/journey/contexts')->json('token');
    $visit = journeyVisit();
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$visit]])->assertStatus(202);
    $this->actingAs($this->createUser(), 'api');
    $this->postJson('/journey/events', ['context_token' => $token, 'associate' => true, 'events' => []])->assertStatus(202);
    Auth::guard('api')->forgetUser();
    $this->travel(2)->seconds();
    $visit['observed_at'] = now()->toIso8601String();
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$visit]])->assertStatus(409);
});

it('does not relabel a queued pre-login visit arriving with association', function () {
    $token = $this->postJson('/journey/contexts')->json('token');
    $visit = journeyVisit();
    $this->actingAs($this->createUser(), 'api');
    $this->postJson('/journey/events', ['context_token' => $token, 'associate' => true, 'events' => [$visit]])->assertStatus(202);
    expect(JourneyVisit::first()->actor_id)->toBeNull();
});

it('makes failed uploads discoverable for cleanup without exposing payload errors', function () {
    config(['journey.replay_enabled' => true]);
    $token = $this->postJson('/journey/contexts')->json('token');
    $visit = journeyVisit();
    $this->postJson('/journey/events', ['context_token' => $token, 'events' => [$visit]])->assertStatus(202);
    $disk = Mockery::mock();
    $disk->shouldReceive('put')->once()->andThrow(new RuntimeException('private credentials'));
    Storage::shouldReceive('disk')->with('journey')->andReturn($disk);
    $this->postJson('/journey/replay-segments', [
        'context_token' => $token, 'visit_id' => $visit['id'], 'sequence' => 0, 'events' => journeySnapshot(),
    ])->assertStatus(503)->assertDontSee('private credentials');
    expect(JourneyReplaySegment::count())->toBe(0)->and(DB::table('journey_blob_deletions')->count())->toBe(1);
});
