<?php

use App\Models\AdminAuditLog;
use App\Models\Template;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;

beforeEach(function () {
    config([
        'audit.enabled' => true, 'audit.tracking.enabled' => true,
        'audit.categories.form' => true, 'audit.sample_rates.form' => 1,
        'opnform.admin_emails' => [], 'opnform.moderator_emails' => [], 'opnform.template_editor_emails' => [],
    ]);
    Http::preventStrayRequests();
    Queue::fake();
    // A public row of its own, so making it private never depends on which templates the repo owns.
    Template::create([
        'slug' => 'public-selection-fixture-template',
        'name' => 'Selection fixture',
        'short_description' => 'Selection fixture',
        'description' => 'Selection fixture',
        'structure' => ['properties' => []],
        'questions' => [],
        'publicly_listed' => true,
    ]);
});

function publicTemplateSelectionFixture(): array
{
    return [
        'event' => 'template.selected', 'url' => '/templates/[template]', 'path' => '/templates/[template]',
        'visitor_id' => 'synthetic-visitor',
        'properties' => [
            'template_contract' => 'public-template-selection-v1',
            'source_family' => 'template_detail_visibility_unknown',
            'template_slug' => 'public-selection-fixture-template', 'ref' => 'compare_jotform',
        ],
    ];
}

it('persists only public destination selection and explicitly unknown preview visibility', function () {
    $payload = publicTemplateSelectionFixture();
    $payload += ['title' => 'PRIVATE', 'search' => 'PRIVATE', 'referrer' => 'https://formy.test/private', 'target_id' => '999'];
    $payload['properties']['email'] = 'PRIVATE';
    $this->postJson('/audit/events', $payload)->assertStatus(202);
    $event = AdminAuditLog::where('action', 'template.selected')->sole();
    expect($event->actor_id)->toBeNull()
        ->and($event->target_id)->toBeNull()
        ->and($event->search_query)->toBeNull()
        ->and($event->referrer)->toBeNull()
        ->and($event->meta['properties']['source_family'])->toBe('template_detail_visibility_unknown')
        ->and($event->meta['properties']['template_slug'])->toBe('public-selection-fixture-template')
        ->and(json_encode($event->meta))->not->toContain('PRIVATE');
    Http::assertNothingSent();
});

it('drops unavailable destinations and malformed contracts without a generic fallback', function () {
    $payload = publicTemplateSelectionFixture();
    foreach ([
        array_replace_recursive($payload, ['properties' => ['template_contract' => 'wrong']]),
        array_replace_recursive($payload, ['properties' => ['template_slug' => 'missing-public-template']]),
        array_replace_recursive($payload, ['properties' => ['source_family' => 'proven_public_seo_entry']]),
        array_replace($payload, ['url' => '/forms/private', 'path' => '/forms/private']),
    ] as $input) {
        $this->postJson('/audit/events', $input)->assertStatus(202)->assertExactJson(['ok' => true]);
    }
    $template = Template::where('slug', $payload['properties']['template_slug'])->firstOrFail();
    $template->update(['publicly_listed' => false]);
    $this->postJson('/audit/events', $payload)->assertStatus(202);
    expect(AdminAuditLog::where('action', 'template.selected')->count())->toBe(0);
});

it('excludes current staff but records an ordinary authenticated selector as themselves', function () {
    $user = $this->createUser(['email' => 'selector@business-fixture.invalid']);
    config(['opnform.admin_emails' => [$user->email]]);
    $this->actingAs($user)->postJson('/audit/events', publicTemplateSelectionFixture())->assertStatus(202);
    expect(AdminAuditLog::where('action', 'template.selected')->count())->toBe(0);
    config(['opnform.admin_emails' => []]);
    Auth::forgetGuards();
    $this->actingAs($user->fresh())->postJson('/audit/events', publicTemplateSelectionFixture())->assertStatus(202);
    expect(AdminAuditLog::where('action', 'template.selected')->sole()->actor_id)->toBe($user->id);
});

it('retains an eligible bearer-authenticated selector without downgrading their identity', function () {
    $user = $this->createUser(['email' => 'selector@business-fixture.invalid']);
    config(['app.jwt_skip_ip_ua_validation' => true]);
    $token = \Tymon\JWTAuth\Facades\JWTAuth::fromUser($user);
    $this->withHeader('Authorization', 'Bearer '.$token)
        ->postJson('/audit/events', publicTemplateSelectionFixture())->assertStatus(202);
    $event = AdminAuditLog::where('action', 'template.selected')->sole();
    expect($event->actor_id)->toBe($user->id)
        ->and($event->actor_type)->toBe(AdminAuditLog::ACTOR_USER)
        ->and($event->actor_role)->toBeNull()
        ->and($event->session_id)->toBe('synthetic-visitor');
});

it('does not downgrade invalid credentials or accept an unrelated event carrying the selection contract', function () {
    $payload = publicTemplateSelectionFixture();
    $payload['event'] = 'navigation.page_view';
    $this->postJson('/audit/events', $payload)->assertStatus(202);
    $this->withHeader('Authorization', 'Bearer synthetic-invalid-token')
        ->postJson('/audit/events', publicTemplateSelectionFixture())->assertStatus(202);
    expect(AdminAuditLog::count())->toBe(0);
});

it('respects the existing ignore paths and collection switches', function (string $setting) {
    match ($setting) {
        'ignore' => config(['audit.tracking.ignore_paths' => ['/templates']]),
        'tracking' => config(['audit.tracking.enabled' => false]),
        'category' => config(['audit.categories.form' => false]),
        'sample' => config(['audit.sample_rates.form' => 0]),
    };
    $this->postJson('/audit/events', publicTemplateSelectionFixture())->assertStatus(202);
    expect(AdminAuditLog::where('action', 'template.selected')->count())->toBe(0);
})->with(['ignore', 'tracking', 'category', 'sample']);

it('excludes other staff, blocked accounts and both impersonation claims', function (string $exclusion, int $status) {
    $user = $this->createUser(['email' => 'excluded@business-fixture.invalid']);
    config(['app.jwt_skip_ip_ua_validation' => true]);
    if (in_array($exclusion, ['moderator', 'template_editor'], true)) {
        config(['opnform.'.$exclusion.'_emails' => [$user->email]]);
    } elseif ($exclusion === 'blocked') {
        $user->forceFill(['blocked_at' => now()])->saveQuietly();
    }
    $claims = in_array($exclusion, ['impersonating', 'admin_impersonating'], true)
        ? [$exclusion => true, 'impersonator_id' => $user->id] : [];
    $token = \Tymon\JWTAuth\Facades\JWTAuth::claims($claims)->fromUser($user);
    $this->withHeader('Authorization', 'Bearer '.$token)->postJson('/audit/events', publicTemplateSelectionFixture())->assertStatus($status);
    expect(AdminAuditLog::where('action', 'template.selected')->count())->toBe(0);
})->with([['moderator', 202], ['template_editor', 202], ['blocked', 403], ['impersonating', 403], ['admin_impersonating', 202]]);
