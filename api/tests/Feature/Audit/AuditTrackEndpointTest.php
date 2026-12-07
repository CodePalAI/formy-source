<?php

namespace Tests\Feature\Audit;

use App\Models\AdminAuditLog;
use App\Models\User;
use App\Service\Audit\AuthoringRoutePolicy;
use App\Service\Audit\SendStepEventPolicy;
use App\Service\Forms\TemplateSourceAttribution;
use Illuminate\Support\Facades\Config;
use Tymon\JWTAuth\Facades\JWTAuth;

beforeEach(function () {
    Config::set('audit.enabled', true);
    Config::set('audit.tracking.enabled', true);
    foreach (AdminAuditLog::categories() as $category) {
        Config::set("audit.categories.{$category}", true);
        Config::set("audit.sample_rates.{$category}", 1.0);
    }
});

function trackedRow(): ?AdminAuditLog
{
    return AdminAuditLog::query()->latest('id')->first();
}

/**
 * The reason the endpoint is public at all. A visitor who reads pricing and
 * leaves is the row an operator most wants, and requiring a token would drop
 * exactly those.
 */
it('accepts a page view from a signed-out visitor', function () {
    $this->postJson('/audit/events', [
        'event' => 'navigation.page_view',
        'url' => 'https://formy.co/pricing',
        'visitor_id' => 'visitor-abcdef123456',
    ])->assertStatus(202);

    $row = trackedRow();

    expect($row)->not->toBeNull()
        ->and($row->action)->toBe('navigation.page_view')
        ->and($row->actor_id)->toBeNull()
        ->and($row->actor_type)->toBe(AdminAuditLog::ACTOR_GUEST)
        ->and($row->session_id)->toBe('visitor-abcdef123456');
});

/**
 * The single most important property of a public writer into an audit log.
 * Without an allowlist, anyone on the internet can post `user.block` and put a
 * fabricated administrative action in front of whoever reads this table next.
 */
it('refuses to write an action that is not on the allowlist', function () {
    foreach (['user.block', 'admin.anything', 'form.deleted', 'auth.login'] as $forged) {
        $this->postJson('/audit/events', [
            'event' => $forged,
            'url' => 'https://formy.co/',
        ])->assertStatus(422);
    }

    expect(AdminAuditLog::query()->count())->toBe(0);
});

/**
 * A caller may not choose which drawer their row lands in. `admin` is the trail
 * that answers "what did staff do", and a client-supplied row must never be
 * able to reach it.
 */
it('never lets a client-reported event reach the admin trail', function () {
    $this->postJson('/audit/events', [
        'event' => 'navigation.page_view',
        'url' => 'https://formy.co/',
        'category' => AdminAuditLog::CATEGORY_ADMIN,
    ])->assertStatus(202);

    expect(trackedRow()->category)->toBe(AdminAuditLog::CATEGORY_NAVIGATION);
});

/**
 * The row must say who was really there, not who the payload claims. Everything
 * in the body is attacker-controlled; the token is not.
 */
it('attributes the row to the bearer token, never to the payload', function () {
    $user = User::factory()->create();
    $impostor = User::factory()->create();

    $this->actingAs($user)->postJson('/audit/events', [
        'event' => 'checkout.viewed',
        'url' => 'https://formy.co/pricing',
        'actor_id' => $impostor->id,
        'actor_role' => AdminAuditLog::ROLE_ADMIN,
    ])->assertStatus(202);

    $row = trackedRow();

    expect($row->actor_id)->toBe($user->id)
        ->and($row->actor_id)->not->toBe($impostor->id)
        ->and($row->actor_role)->not->toBe(AdminAuditLog::ROLE_ADMIN);
});

/**
 * Signed links, reset tokens and OAuth codes all travel in query strings, and
 * this table is read by many people for a long time — the last place a live
 * credential should come to rest.
 */
it('strips credential-shaped query parameters from the stored url', function () {
    $this->postJson('/audit/events', [
        'event' => 'navigation.page_view',
        'url' => 'https://formy.co/reset?token=LIVE-SECRET-TOKEN&utm_source=email',
    ])->assertStatus(202);

    $row = trackedRow();

    expect($row->url)->not->toContain('LIVE-SECRET-TOKEN')
        // The key survives with its value replaced, so the row still records
        // that a token was present rather than pretending the link was clean.
        ->and($row->url)->toContain('token=')
        ->and($row->url)->toContain('utm_source=email');
});

/**
 * Public form pages are the highest-traffic surface in the product and already
 * have a purpose-built counter in `form_views`. Mirroring them here would
 * multiply the table for no new information.
 */
it('ignores paths the operator has excluded', function () {
    Config::set('audit.tracking.ignore_paths', ['/forms/']);

    $this->postJson('/audit/events', [
        'event' => 'navigation.page_view',
        'url' => 'https://formy.co/forms/some-public-form',
    ])->assertStatus(202);

    expect(AdminAuditLog::query()->count())->toBe(0);
});

/**
 * A search term is the most revealing thing a visitor volunteers, and it is
 * useless buried inside a URL nobody can filter on — so it is lifted into its
 * own column whether the client names it or leaves it in the query string.
 */
it('captures the search term as a filterable column', function () {
    $this->postJson('/audit/events', [
        'event' => 'navigation.search',
        'url' => 'https://formy.co/templates?q=customer%20survey',
    ])->assertStatus(202);

    expect(trackedRow()->search_query)->toBe('customer survey');
});

it('rejects a visitor id that is not the expected shape', function () {
    $this->postJson('/audit/events', [
        'event' => 'navigation.page_view',
        'url' => 'https://formy.co/',
        'visitor_id' => "short'; drop table admin_audit_logs; --",
    ])->assertStatus(422);
});

/**
 * The response is deliberately contentless. Telling an unauthenticated caller
 * whether their event was stored, sampled out or dropped by config would leak
 * the tracking configuration to anyone who asks.
 */
it('answers identically whether or not the event was stored', function () {
    $stored = $this->postJson('/audit/events', [
        'event' => 'navigation.page_view',
        'url' => 'https://formy.co/',
    ]);

    Config::set('audit.tracking.enabled', false);

    $dropped = $this->postJson('/audit/events', [
        'event' => 'navigation.page_view',
        'url' => 'https://formy.co/',
    ]);

    expect($dropped->status())->toBe($stored->status())
        ->and($dropped->json())->toBe($stored->json());
});

/**
 * `meta` is free-form and this is the one caller nobody vouches for, so the
 * shallow property bag has to be capped rather than trusted.
 */
it('refuses an oversized property bag', function () {
    $this->postJson('/audit/events', [
        'event' => 'navigation.page_view',
        'url' => 'https://formy.co/',
        'properties' => array_combine(
            array_map(fn ($i) => "key{$i}", range(1, 40)),
            array_fill(0, 40, 'value'),
        ),
    ])->assertStatus(422);
});

/**
 * Regression: the target *kind* used to be taken from the payload. The console
 * resolves that kind plus the id into a real record and prints its name and
 * email, so an anonymous caller could post `submission.viewed` with
 * `target_type=user` and manufacture a row that reads, in the audit log, as
 * though it were about a named account.
 */
it('ignores a caller-supplied target type and pins the kind to the event', function () {
    $victim = User::factory()->create();
    $actor = User::factory()->create();

    // Creating those users wrote their own audit rows, so the assertion has to
    // name the row it means rather than take the most recent one.
    $this->actingAs($actor)->postJson('/audit/events', [
        'event' => 'submission.viewed',
        'url' => 'https://formy.co/home?submissions=abc',
        'target_type' => 'user',
        'target_id' => (string) $victim->id,
    ])->assertStatus(202);

    $row = AdminAuditLog::query()->where('action', 'submission.viewed')->sole();

    expect($row->target_type)->toBe('form')
        ->and($row->target_type)->not->toBe('user');
});

/**
 * The same event from a guest is not evidence of anything — nobody signed in
 * cannot have opened a form's responses. It is kept, because a forged beacon is
 * itself worth seeing, but it must not sit in the submission category wearing a
 * target id it had no standing to name.
 */
it('demotes a signed-in-only event to navigation when there is no session', function () {
    $victim = User::factory()->create();

    $this->postJson('/audit/events', [
        'event' => 'submission.viewed',
        'url' => 'https://formy.co/home?submissions=abc',
        'target_id' => (string) $victim->id,
    ])->assertStatus(202);

    $row = AdminAuditLog::query()->where('action', 'submission.viewed')->sole();

    expect($row->category)->toBe(AdminAuditLog::CATEGORY_NAVIGATION)
        ->and($row->target_type)->toBeNull()
        ->and($row->target_id)->toBeNull();
});

/**
 * Guest-meaningful events keep their real category — a signed-out visitor
 * opening checkout is the whole point of tracking checkout.
 */
it('keeps the pinned category for events that are meaningful without a session', function () {
    $this->postJson('/audit/events', [
        'event' => 'checkout.viewed',
        'url' => 'https://formy.co/subscriptions/checkout',
    ])->assertStatus(202);

    expect(trackedRow()->category)->toBe(AdminAuditLog::CATEGORY_BILLING);
});

/**
 * Every other row in this table is something the server watched happen. These
 * are things a browser claimed. An operator has to be able to tell which is
 * which before treating a row as evidence.
 */
it('stamps client-reported rows with their provenance', function () {
    $this->postJson('/audit/events', [
        'event' => 'navigation.page_view',
        'url' => 'https://formy.co/pricing',
    ])->assertStatus(202);

    expect(trackedRow()->meta['reported_by'] ?? null)->toBe('client');
});

/**
 * Regression: redaction only covered the query string, but our most sensitive
 * tokens live in the *path*. A password reset link reported by the client was
 * being stored intact, so anyone with read access to the audit log could take
 * over an account by replaying a URL out of it.
 */
it('strips credentials that live in the url path, not just the query string', function () {
    $this->postJson('/audit/events', [
        'event' => 'navigation.page_view',
        'url' => 'https://formy.co/password/reset/9f8e7d6c5b4a3f2e1d0c?email=a%40b.co',
        'path' => '/password/reset/9f8e7d6c5b4a3f2e1d0c',
    ])->assertStatus(202);

    $row = trackedRow();

    expect($row->url)->not->toContain('9f8e7d6c5b4a3f2e1d0c')
        ->and($row->url)->toContain('/password/reset')
        ->and($row->meta['path'] ?? '')->not->toContain('9f8e7d6c5b4a3f2e1d0c');
});

it('strips the signed token from a pro-offer link', function () {
    $this->postJson('/audit/events', [
        'event' => 'navigation.page_view',
        'url' => 'https://formy.co/pro-offer/eyJhbGciOiJIUzI1NiJ9.secret',
    ])->assertStatus(202);

    expect(trackedRow()->url)->not->toContain('secret');
});

it('redacts invitation credentials from stored navigation and referrers', function (string $path) {
    $this->postJson('/audit/events', [
        'event' => 'navigation.page_view',
        'url' => 'https://example.test'.$path.'?utm_source=mail&token=inert-query-secret#inert-fragment',
        'path' => $path,
        'referrer' => 'https://example.test'.$path.'?ref=invite&signature=inert-reference-secret',
    ])->assertStatus(202);

    $row = AdminAuditLog::query()->where('action', 'navigation.page_view')->sole();
    $expectedPath = str_replace('inert-payload.inert-mac', '[redacted]', $path);

    expect($row->url)->toContain($expectedPath)
        ->and($row->url)->toContain('utm_source=mail')
        ->and($row->meta['path'])->toBe($expectedPath)
        ->and($row->referrer)->toContain($expectedPath)
        ->and($row->referrer)->toContain('ref=invite')
        ->and($row->meta['reported_by'])->toBe('client');

    foreach (['inert-payload.inert-mac', 'inert-query-secret', 'inert-reference-secret', 'inert-fragment'] as $secret) {
        expect($row->toJson())->not->toContain($secret);
    }
})->with([
    '/signing/inert-payload.inert-mac',
    '/signing/inert-payload.inert-mac/submit',
    '/signing/inert-payload.inert-mac/verify/request',
    '/bulk-invites/inert-payload.inert-mac',
]);

function authoringBeacon(string $route = 'forms-create', ?int $id = null): array
{
    $path = AuthoringRoutePolicy::ROUTES[$route][0];

    return [
        'event' => 'navigation.page_view',
        'url' => $path,
        'path' => $path,
        'target_id' => $id === null ? null : (string) $id,
        'visitor_id' => 'synthetic-visitor-003',
        'properties' => [
            'route' => $route,
            'phase' => 'enter',
            'audit_contract' => AuthoringRoutePolicy::CONTRACT,
        ],
    ];
}

function authoringRows()
{
    return AdminAuditLog::query()->where('action', 'navigation.page_view');
}

it('agrees with the client fixture without accepting unknown or respondent paths', function () {
    $user = $this->actingAsUser();
    $form = $this->createForm($user, $this->createUserWorkspace($user));
    $cases = json_decode(file_get_contents(base_path('../client/test/fixtures/audit-authoring-routes.json')), true, flags: JSON_THROW_ON_ERROR);
    $expected = 0;

    foreach ($cases as $case) {
        $payload = authoringBeacon(id: $form->id);
        $payload['url'] = $payload['path'] = $case['canonical'] ?? $case['path'];
        $payload['properties']['route'] = $case['name'];
        $this->postJson('/audit/events', $payload)->assertStatus(202);
        $expected += $case['canonical'] !== null ? 1 : 0;
        expect(authoringRows()->count())->toBe($expected, $case['path']);
    }

    expect(array_column(array_filter($cases, fn ($case) => $case['canonical'] !== null), 'name'))
        ->toEqual(array_keys(AuthoringRoutePolicy::ROUTES));
});

it('keeps only canonical metadata after independently authorizing the form', function () {
    $user = $this->actingAsUser();
    $form = $this->createForm($user, $this->createUserWorkspace($user), ['title' => 'PRIVATE TITLE']);
    $payload = authoringBeacon('forms-slug-show-share', $form->id);
    $payload += [
        'title' => 'PRIVATE TITLE',
        'search' => 'PRIVATE ANSWER',
        'referrer' => 'https://example.test/forms/private-slug?answer=PRIVATE',
        'locale' => 'PRIVATE',
        'viewport' => 'PRIVATE',
    ];
    $payload['properties']['answer'] = 'PRIVATE ANSWER';
    $payload['properties']['token'] = 'PRIVATE TOKEN';
    $payload['duration_ms'] = 1500;
    $this->withHeader('Referer', 'https://example.test/forms/PRIVATE-HTTP-REFERRER')
        ->postJson('/audit/events', $payload)->assertStatus(202);

    $row = authoringRows()->sole();
    expect($row->actor_id)->toBe($user->id)
        ->and($row->session_id)->toBe('synthetic-visitor-003')
        ->and($row->target_id)->toBeNull()
        ->and($row->target_type)->toBeNull()
        ->and($row->referrer)->toBeNull()
        ->and($row->search_query)->toBeNull()
        ->and($row->url)->toBe('/forms/[form]/show/share')
        ->and($row->duration_ms)->toBe(1500)
        ->and($row->meta)->toBe([
            'path' => '/forms/[form]/show/share',
            'properties' => ['route' => 'forms-slug-show-share', 'phase' => 'enter', 'audit_contract' => 'authoring-v1'],
            'reported_by' => 'client',
        ]);
});

it('allows only generic guest creation without authenticated form access', function () {
    $this->postJson('/audit/events', authoringBeacon('forms-create-guest'))->assertStatus(202);
    expect(authoringRows()->sole()->actor_id)->toBeNull();
    foreach (['forms-create', 'forms-slug-edit', 'forms-slug-show-share'] as $route) {
        $this->postJson('/audit/events', authoringBeacon($route, 42))->assertStatus(202);
    }
    expect(authoringRows()->count())->toBe(1);
});

it('rejects legacy clients, mismatched paths, external URLs and unsupported events or phases', function () {
    $this->actingAsUser();
    $base = authoringBeacon();
    $invalid = [
        array_replace_recursive($base, ['properties' => ['audit_contract' => 'old']]),
        array_replace_recursive($base, ['properties' => ['phase' => 'publish']]),
        array_replace($base, ['properties' => ['route' => 'forms-create']]),
        array_replace($base, ['url' => 'https://example.test/forms/create']),
        array_replace($base, ['path' => '/forms/private']),
        array_replace($base, ['url' => '/forms/create?answer=private']),
        array_replace($base, ['event' => 'navigation.search']),
        array_replace($base, ['event' => 'form.editor_opened']),
        array_replace($base, ['url' => '/home', 'path' => '/forms/private']),
    ];
    foreach ($invalid as $payload) {
        $this->postJson('/audit/events', $payload)->assertStatus(202);
    }
    expect(authoringRows()->count())->toBe(0);
});

it('denies foreign, missing, deleted and forged form identifiers without an existence oracle', function () {
    $owner = User::factory()->create();
    $form = $this->createForm($owner, $this->createUserWorkspace($owner));
    $this->actingAsUser();
    foreach ([$form->id, 999999] as $id) {
        $this->postJson('/audit/events', authoringBeacon('forms-slug-edit', $id) + [
            'actor_id' => $owner->id, 'workspace_id' => $form->workspace_id,
        ])->assertStatus(202)->assertExactJson(['ok' => true]);
    }
    $this->actingAs($owner);
    $form->delete();
    $this->postJson('/audit/events', authoringBeacon('forms-slug-edit', $form->id))->assertStatus(202);
    $this->postJson('/audit/events', authoringBeacon('forms-slug-edit'))->assertStatus(202);
    expect(authoringRows()->count())->toBe(0);
});

it('keeps read-only management access separate from editing and integrations', function () {
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace);
    $reader = $this->actingAsUser();
    $workspace->users()->attach($reader->id, ['role' => 'readonly']);

    $this->postJson('/audit/events', authoringBeacon('forms-slug-show-submissions', $form->id))->assertStatus(202);
    $this->postJson('/audit/events', authoringBeacon('forms-slug-edit', $form->id))->assertStatus(202);
    $this->postJson('/audit/events', authoringBeacon('forms-slug-show-integrations', $form->id))->assertStatus(202);
    expect(authoringRows()->count())->toBe(1);
});

it('excludes staff from the authoring exception without disabling their general audit', function (string $role) {
    $user = $this->actingAsUser();
    $form = $this->createForm($user, $this->createUserWorkspace($user));
    foreach (['admin', 'moderator', 'template_editor'] as $staffRole) {
        Config::set("opnform.{$staffRole}_emails", []);
    }
    Config::set("opnform.{$role}_emails", [$user->email]);
    if ($role === 'template_editor') {
        expect($user->admin)->toBeFalse()
            ->and($user->moderator)->toBeFalse()
            ->and($user->template_editor)->toBeTrue();
    }
    foreach (array_keys(AuthoringRoutePolicy::ROUTES) as $route) {
        $this->postJson('/audit/events', authoringBeacon($route, $form->id))->assertStatus(202);
    }
    $this->postJson('/audit/events', ['event' => 'navigation.page_view', 'url' => '/home'])->assertStatus(202);
    expect(authoringRows()->count())->toBe(1)
        ->and(authoringRows()->sole()->url)->toBe('/home');
})->with(['admin', 'moderator', 'template_editor']);

it('excludes both JWT impersonation claims', function (string $claim, int $status) {
    $user = User::factory()->create();
    Config::set('app.jwt_skip_ip_ua_validation', true);
    $token = JWTAuth::claims([$claim => true, 'impersonator_id' => $user->id])->fromUser($user);
    $this->withHeader('Authorization', 'Bearer ' . $token)
        ->postJson('/audit/events', authoringBeacon())->assertStatus($status);
    expect(authoringRows()->count())->toBe(0);
})->with([['impersonating', 403], ['admin_impersonating', 202]]);

it('retains the true actor for an authenticated exit and ignores caller actor claims', function () {
    $user = $this->actingAsUser();
    $payload = authoringBeacon();
    $payload['properties']['phase'] = 'exit';
    $payload['duration_ms'] = 1250;
    $payload['actor_id'] = 999999;
    $this->postJson('/audit/events', $payload)->assertStatus(202);
    expect(authoringRows()->sole()->actor_id)->toBe($user->id)
        ->and(authoringRows()->sole()->meta['properties']['phase'])->toBe('exit');
});

it('preserves custom exclusions and provides an authoring-only rollback switch', function () {
    $this->actingAsUser();
    Config::set('audit.tracking.ignore_paths', ['/forms/', '/forms/create']);
    $this->postJson('/audit/events', authoringBeacon())->assertStatus(202);
    Config::set('audit.tracking.ignore_paths', ['/forms/']);
    Config::set('audit.tracking.authoring_enabled', false);
    $this->postJson('/audit/events', authoringBeacon())->assertStatus(202);
    $this->postJson('/audit/events', ['event' => 'navigation.page_view', 'url' => '/pricing'])->assertStatus(202);
    expect(authoringRows()->count())->toBe(1)
        ->and(authoringRows()->sole()->url)->toBe('/pricing');
});

it('fails closed for raw-slug exclusions without needing to collect a private slug', function () {
    $user = $this->actingAsUser();
    $form = $this->createForm($user, $this->createUserWorkspace($user));
    Config::set('audit.tracking.ignore_paths', ['/forms/', '/forms/private-slug']);
    $this->postJson('/audit/events', authoringBeacon('forms-slug-edit', $form->id))->assertStatus(202);
    expect(authoringRows()->count())->toBe(0);
});

it('authorizes both entry and exit using a real ordinary-user bearer', function () {
    $user = User::factory()->create();
    $form = $this->createForm($user, $this->createUserWorkspace($user));
    Config::set('app.jwt_skip_ip_ua_validation', true);
    $token = JWTAuth::fromUser($user);
    foreach (['enter', 'exit'] as $phase) {
        $payload = authoringBeacon('forms-slug-edit', $form->id);
        $payload['properties']['phase'] = $phase;
        $this->withHeader('Authorization', 'Bearer ' . $token)
            ->postJson('/audit/events', $payload)->assertStatus(202);
    }
    expect(authoringRows()->count())->toBe(2)
        ->and(authoringRows()->pluck('actor_id')->unique()->all())->toBe([$user->id]);
});

it('drops private referrers when the next page is ordinary navigation', function (string $referrer) {
    $this->postJson('/audit/events', [
        'event' => 'navigation.page_view',
        'url' => '/pricing',
        'referrer' => $referrer,
    ])->assertStatus(202);
    expect(authoringRows()->sole()->referrer)->toBeNull();
})->with([
    'https://example.test/forms/private-slug/edit?answer=PRIVATE',
    '/%66orms/private',
    '/elsewhere/../forms/private',
    '/elsewhere/%2e%2e/forms/private',
    '//example.test/forms/private',
    '/forms\\private',
    'http://[',
]);

it('does not disguise an invalid bearer as guest creation', function () {
    $this->withHeader('Authorization', 'Bearer synthetic-invalid-token')
        ->postJson('/audit/events', authoringBeacon('forms-create-guest'))->assertStatus(202);
    expect(authoringRows()->count())->toBe(0);
});

it('denies authoring telemetry for a blocked actor', function () {
    $user = $this->actingAsUser();
    $user->forceFill(['blocked_at' => now()])->save();
    $this->actingAs($user)->postJson('/audit/events', authoringBeacon())->assertStatus(403);
    expect(authoringRows()->count())->toBe(0);
});

function sendStepBeacon(?int $id, string $step = 'ready_to_send', string $action = 'viewed'): array
{
    return [
        'event' => SendStepEventPolicy::EVENT,
        'url' => SendStepEventPolicy::PATH,
        'path' => SendStepEventPolicy::PATH,
        'target_id' => $id === null ? null : (string) $id,
        'visitor_id' => 'synthetic-visitor-004',
        'properties' => [
            'send_contract' => SendStepEventPolicy::CONTRACT,
            'step' => $step,
            'action' => $action,
        ],
    ];
}

function sendStepRows()
{
    return AdminAuditLog::query()->where('action', SendStepEventPolicy::EVENT);
}

function markTemplateSource($form, array $source): void
{
    $row = AdminAuditLog::forTarget($form->getMorphClass(), $form->id)->where('action', 'form.created')->orderBy('id')->first();
    expect($row)->not->toBeNull();
    $row->forceFill(['meta' => [...($row->meta ?? []), 'template_source' => $source]])->save();
}

it('agrees with the client on every send step and action', function () {
    $fixture = json_decode(file_get_contents(base_path('../client/test/fixtures/audit-send-steps.json')), true, flags: JSON_THROW_ON_ERROR);
    expect($fixture)->toBe(SendStepEventPolicy::STEPS);
});

it('records a send step with the template the form was created from', function () {
    $user = $this->actingAsUser();
    $form = $this->createForm($user, $this->createUserWorkspace($user), ['title' => 'PRIVATE TITLE']);
    markTemplateSource($form, [
        'contract' => TemplateSourceAttribution::CONTRACT,
        'status' => 'public_template',
        'slug' => 'building-committee-receipt-template',
        'ref' => 'templates_detail',
    ]);
    $payload = sendStepBeacon($form->id, 'share', 'whatsapp') + [
        'title' => 'PRIVATE TITLE',
        'search' => 'PRIVATE ANSWER',
        'referrer' => 'https://example.test/forms/private-slug?answer=PRIVATE',
    ];
    $payload['properties']['phone'] = 'PRIVATE PHONE';
    $this->postJson('/audit/events', $payload)->assertStatus(202);

    $row = sendStepRows()->sole();
    expect($row->actor_id)->toBe($user->id)
        ->and($row->target_id)->toBe((string) $form->id)
        ->and($row->workspace_id)->toBe($form->workspace_id)
        ->and($row->url)->toBe(SendStepEventPolicy::PATH)
        ->and($row->referrer)->toBeNull()
        ->and($row->search_query)->toBeNull()
        ->and($row->session_id)->toBe('synthetic-visitor-004')
        ->and($row->meta)->toBe([
            'send_contract' => 'send-step-v1',
            'step' => 'share',
            'action' => 'whatsapp',
            'template_source' => [
                'status' => 'public_template',
                'slug' => 'building-committee-receipt-template',
                'ref' => 'templates_detail',
            ],
            'reported_by' => 'client',
        ])
        ->and($row->toJson())->not->toContain('PRIVATE');
});

it('reports an unattributed form as unknown rather than trusting the browser', function () {
    $user = $this->actingAsUser();
    $form = $this->createForm($user, $this->createUserWorkspace($user));
    $payload = sendStepBeacon($form->id);
    $payload['properties']['template_source'] = 'public_template:forged';
    $this->postJson('/audit/events', $payload)->assertStatus(202);
    $this->postJson('/audit/events', sendStepBeacon($form->id, 'ready_to_send', 'publish'))->assertStatus(202);

    expect(sendStepRows()->count())->toBe(2)
        ->and(sendStepRows()->get()->pluck('meta.template_source.status')->unique()->values()->all())->not->toContain('public_template');
});

it('rejects unknown steps, actions, contracts and paths', function () {
    $user = $this->actingAsUser();
    $form = $this->createForm($user, $this->createUserWorkspace($user));
    $base = sendStepBeacon($form->id);
    $invalid = [
        array_replace_recursive($base, ['properties' => ['send_contract' => 'authoring-v1']]),
        array_replace_recursive($base, ['properties' => ['step' => 'share']]),
        array_replace_recursive($base, ['properties' => ['action' => 'sent']]),
        array_replace_recursive($base, ['properties' => ['step' => 'toString']]),
        array_replace($base, ['url' => '/forms/private-slug/show/share']),
        array_replace($base, ['path' => '/forms/[form]/edit']),
        array_replace($base, ['url' => 'https://example.test/forms/[form]/show/share']),
        array_replace($base, ['target_id' => 'private-slug']),
        array_replace($base, ['target_id' => null]),
    ];
    foreach ($invalid as $payload) {
        $this->postJson('/audit/events', $payload)->assertStatus(202);
    }
    expect(sendStepRows()->count())->toBe(0);
});

it('records nothing for a guest, a foreign form, staff or the rollback switch', function () {
    $owner = User::factory()->create();
    $form = $this->createForm($owner, $this->createUserWorkspace($owner));
    $this->postJson('/audit/events', sendStepBeacon($form->id))->assertStatus(202);

    $this->actingAsUser();
    $this->postJson('/audit/events', sendStepBeacon($form->id))->assertStatus(202)->assertExactJson(['ok' => true]);
    $this->postJson('/audit/events', sendStepBeacon(999999))->assertStatus(202)->assertExactJson(['ok' => true]);

    $this->actingAs($owner);
    Config::set('opnform.admin_emails', [$owner->email]);
    $this->postJson('/audit/events', sendStepBeacon($form->id))->assertStatus(202);
    Config::set('opnform.admin_emails', []);

    Config::set('audit.tracking.authoring_enabled', false);
    $this->postJson('/audit/events', sendStepBeacon($form->id))->assertStatus(202);

    expect(sendStepRows()->count())->toBe(0);
});

it('records nothing under impersonation', function () {
    $user = User::factory()->create();
    $form = $this->createForm($user, $this->createUserWorkspace($user));
    Config::set('app.jwt_skip_ip_ua_validation', true);
    $token = JWTAuth::claims(['admin_impersonating' => true, 'impersonator_id' => $user->id])->fromUser($user);
    $this->withHeader('Authorization', 'Bearer ' . $token)
        ->postJson('/audit/events', sendStepBeacon($form->id))->assertStatus(202);
    expect(sendStepRows()->count())->toBe(0);
});
