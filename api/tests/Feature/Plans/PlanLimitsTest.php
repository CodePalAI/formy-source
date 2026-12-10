<?php

use App\Http\Resources\FormResource;
use App\Service\AI\AiRequestLimits;
use App\Service\Plans\PlanPolicy;
use Illuminate\Support\Str;

/*
|--------------------------------------------------------------------------
| Plan limits: backend-enforced gates
|--------------------------------------------------------------------------
|
| Covers the server-side restrictions added in Phases 1 & 2 of the Formy
| pricing-parity rollout. Each test pins a single gate so a regression
| narrows the search surface (rather than one mega-test that smuggles many
| assertions).
|
*/

/**
 * Pin an active-form cap for the tests that exercise the cap machinery.
 *
 * No tier ships a form cap any more — forms cost nothing to serve, and giving
 * them away is what closes the gap against the form builders. The enforcement
 * path still matters: workspace overrides and license records can carry a cap,
 * and a downgrade has to grandfather what is already published. Those tests
 * therefore state the limit they are testing instead of borrowing a marketing
 * number that is free to move without them.
 */
function pinActiveFormCap(int $limit = 5): void
{
    config()->set('plans.tiers.free.limits.forms', $limit);
}

it('exposes Free defaults from PlanPolicy and falls back closed for unknown features', function () {
    expect(PlanPolicy::limit('free', 'forms'))->toBeNull()
        ->and(PlanPolicy::limit('free', 'signed_submissions_limit'))->toBe(5)
        ->and(PlanPolicy::limit('free', 'fields_per_form'))->toBe(30)
        ->and(PlanPolicy::limit('free', 'custom_domains'))->toBe(0)
        ->and(PlanPolicy::feature('free', 'remove_branding'))->toBeFalse()
        ->and(PlanPolicy::feature('pro', 'remove_branding'))->toBeTrue()
        ->and(PlanPolicy::feature('free', 'totally-unknown-feature-xyz'))->toBeFalse();
});

it('publishes the plans matrix on the public feature-flags surface', function () {
    $matrix = PlanPolicy::publicMatrix();

    expect($matrix)
        ->toHaveKeys(['currency', 'tier_order', 'tiers', 'pro_integrations'])
        ->and($matrix['currency'])->toBe('ILS')
        ->and($matrix['tier_order'])->toBe(['free', 'lite', 'basic', 'pro', 'enterprise'])
        ->and($matrix['tiers'])->toHaveKeys(['free', 'lite', 'basic', 'pro', 'enterprise'])
        ->and($matrix['tiers']['free']['limits']['forms'])->toBeNull()
        ->and($matrix['tiers']['lite']['limits']['forms'])->toBeNull()
        ->and($matrix['tiers']['basic']['limits']['forms'])->toBeNull()
        ->and($matrix['tiers']['free']['limits']['included_seats'])->toBe(1)
        ->and($matrix['tiers']['basic']['limits']['included_seats'])->toBe(3)
        ->and($matrix['tiers']['pro']['limits']['included_seats'])->toBe(10)
        ->and($matrix['tiers']['free']['limits']['ai_generations_per_month'])->toBe(10)
        ->and($matrix['tiers']['basic']['limits']['messaging_credits_per_month'])->toBe(150)
        ->and($matrix['tiers']['lite']['features']['remove_branding'])->toBeTrue()
        ->and($matrix['tiers']['lite']['features']['secret_input'])->toBeTrue()
        ->and($matrix['tiers']['lite']['features']['seo_meta'])->toBeTrue()
        ->and($matrix['tiers']['lite']['features']['email_advanced_recipients'])->toBeTrue()
        ->and($matrix['tiers']['lite']['features']['analytics'])->toBeFalse()
        ->and($matrix['tiers']['basic']['features']['analytics'])->toBeTrue()
        ->and($matrix['pro_integrations'])->toContain('slack');
});

it('derives the cheapest tier that satisfies each enforced feature or quota', function () {
    expect(PlanPolicy::minimumTierForFeature('remove_branding'))->toBe('lite')
        ->and(PlanPolicy::minimumTierForFeature('analytics'))->toBe('basic')
        ->and(PlanPolicy::minimumTierForFeature('custom_code'))->toBe('pro')
        ->and(PlanPolicy::minimumTierForFeature('bulk_send'))->toBe('lite')
        ->and(PlanPolicy::minimumTierForFeature('team_invites'))->toBe('basic')
        ->and(PlanPolicy::minimumTierForFeature('phone_delivery'))->toBe('lite')
        // Every tier is unlimited on forms, so no tier "satisfies" a higher
        // number by being above another — the helper has nothing to climb to.
        ->and(PlanPolicy::minimumTierForLimit('forms', 6))->toBe('free')
        ->and(PlanPolicy::minimumTierForLimit('signed_submissions_limit', 26))->toBe('basic')
        ->and(PlanPolicy::minimumTierForLimit('signed_submissions_limit', 151))->toBe('pro')
        ->and(PlanPolicy::minimumTierForLimit('signed_submissions_limit', 501))->toBe('enterprise')
        ->and(PlanPolicy::minimumTierForLimit('custom_domains', 1))->toBe('basic');
});

it('exposes the current workspace feature and limit maps to entitlement-aware clients', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $this->getJson(route('open.workspaces.index'))
        ->assertSuccessful()
        ->assertJsonPath('0.plan_tier', 'free')
        ->assertJsonPath('0.features.custom_smtp', false)
        ->assertJsonPath('0.features.secret_input', false)
        ->assertJsonPath('0.limits.forms', null)
        ->assertJsonPath('0.limits.custom_domains', 0)
        ->assertJsonPath('0.storage_used_bytes', 0)
        ->assertJsonPath('0.signed_submissions_used', 0);
});

it('blocks file storage above the workspace quota with an actionable next tier', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $workspace->forceFill(['storage_used_bytes' => 49_000_000])->saveQuietly();

    try {
        PlanPolicy::assertCanStoreFile($workspace->fresh(), 2_000_000);
        $this->fail('Expected the workspace storage limit to block the upload.');
    } catch (\App\Exceptions\PlanLimitException $exception) {
        expect($exception->toArray())
            ->toMatchArray([
                'type' => 'plan_limit',
                'code' => 'workspace_storage',
                'feature' => 'workspace_storage_bytes',
                'limit' => 50_000_000,
                'current' => 49_000_000,
                'target_plan' => 'lite',
            ]);
    }
});

it('declares every advertised Pro entitlement in the backend plan matrix', function () {
    foreach (['workspaces', 'fields_per_form', 'team_seats'] as $limitKey) {
        expect(PlanPolicy::limit('pro', $limitKey))->toBeNull();
    }

    expect(PlanPolicy::limit('pro', 'forms'))->toBeNull()
        ->and(PlanPolicy::limit('pro', 'signed_submissions_limit'))->toBe(500)
        ->and(PlanPolicy::limit('pro', 'file_size_bytes'))->toBe(50_000_000)
        ->and(PlanPolicy::limit('pro', 'included_seats'))->toBe(10)
        ->and(PlanPolicy::limit('pro', 'custom_domains'))->toBe(1);

    foreach ([
        'remove_branding',
        'custom_code',
        'custom_css',
        'custom_smtp',
        'partial_submissions',
        'ip_tracking',
        'editable_submissions',
        'pro_integrations',
        'team_invites',
        'analytics',
        'priority_support',
    ] as $featureKey) {
        expect(PlanPolicy::feature('pro', $featureKey))->toBeTrue();
    }

    foreach (['slack', 'discord', 'telegram'] as $integrationId) {
        expect(config('plans.pro_integrations'))->toContain($integrationId);
    }
});

it('includes metered AI generation on every tier in the plan matrix', function () {
    expect(PlanPolicy::feature('free', 'ai_generation'))->toBeTrue()
        ->and(PlanPolicy::limit('free', 'ai_generations_per_month'))->toBe(10)
        ->and(PlanPolicy::limit('lite', 'ai_generations_per_month'))->toBe(100)
        ->and(PlanPolicy::limit('enterprise', 'ai_generations_per_month'))->toBeNull()
        ->and(PlanPolicy::feature('lite', 'ai_generation'))->toBeTrue()
        ->and(PlanPolicy::feature('basic', 'ai_generation'))->toBeTrue()
        ->and(PlanPolicy::feature('pro', 'ai_generation'))->toBeTrue()
        ->and(PlanPolicy::feature('enterprise', 'ai_generation'))->toBeTrue();
});

it('meters AI generation on Free and blocks guests outright', function () {
    // Free now *has* AI, capped at a small monthly allowance rather than
    // gated: the try-before-you-buy moment is the whole point of the tier.
    $free = $this->createUser();
    expect(fn () => PlanPolicy::assertCanUseAiGeneration($free))
        ->not->toThrow(\App\Exceptions\PlanLimitException::class);

    // Guests (no authenticated user) have no allowance to draw on.
    expect(fn () => PlanPolicy::assertCanUseAiGeneration(null))
        ->toThrow(\App\Exceptions\PlanLimitException::class);

    $lite = $this->createUserOnTier('lite');
    expect(fn () => PlanPolicy::assertCanUseAiGeneration($lite->fresh()))
        ->not->toThrow(\App\Exceptions\PlanLimitException::class);
});

it('reports Free tier limits on a fresh workspace and Pro limits once subscribed', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);

    expect($workspace->fresh()->max_forms)->toBeNull()
        ->and($workspace->fresh()->signed_submissions_limit)->toBe(5)
        ->and($workspace->fresh()->max_fields_per_form)->toBe(30)
        ->and($workspace->fresh()->max_file_size)->toBe(5_000_000);

    // Promote the owner to a Pro subscriber. A mapped product id resolves the
    // default subscription to the Pro tier (an unmapped one would grandfather
    // to the Unlimited tier).
    config(['pricing.test.pro.product_id' => 'prod_test_pro']);
    $subscription = $user->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => Str::random(),
        'status' => 'active',
    ]);
    $subscription->items()->create([
        'product_id' => 'prod_test_pro',
        'price_id' => Str::random(),
        'status' => 'active',
        'quantity' => 1,
    ]);
    $user->flush();
    $workspace->flush();

    $fresh = $workspace->fresh();
    expect($fresh->max_forms)->toBeNull()
        ->and($fresh->signed_submissions_limit)->toBe(500)
        ->and($fresh->max_fields_per_form)->toBeNull()
        ->and($fresh->max_file_size)->toBe(50_000_000);
});

it('derives custom-domain limits from the active workspace tier', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);

    expect($workspace->fresh()->custom_domain_count_limit)->toBe(0);

    // Promote to a Pro subscriber. Custom domains start at Pro (one domain);
    // only the Unlimited tier removes the cap entirely (null).
    config(['pricing.test.pro.product_id' => 'prod_test_pro']);
    $subscription = $user->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => Str::random(),
        'status' => 'active',
    ]);
    $subscription->items()->create([
        'product_id' => 'prod_test_pro',
        'price_id' => Str::random(),
        'status' => 'active',
        'quantity' => 1,
    ]);
    $user->flush();
    $workspace->flush();

    expect($workspace->fresh()->custom_domain_count_limit)->toBe(1);
});

it('resolves Enterprise subscriptions to Enterprise limits and features', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);

    $user->subscriptions()->create([
        'type' => 'enterprise',
        'paddle_id' => Str::random(),
        'status' => 'active',
    ]);
    $user->flush();

    $freshUser = $user->fresh();
    $freshWorkspace = $workspace->fresh();

    expect($freshUser->has_enterprise_subscription)->toBeTrue()
        ->and(PlanPolicy::tierForUser($freshUser))->toBe(PlanPolicy::TIER_ENTERPRISE)
        ->and($freshWorkspace->is_enterprise)->toBeTrue()
        ->and($freshWorkspace->max_file_size)->toBe(100_000_000)
        ->and($freshWorkspace->custom_domain_count_limit)->toBeNull()
        ->and(PlanPolicy::workspaceHasFeature($freshWorkspace, 'sso'))->toBeFalse();
});

it('resolves a Lite subscription to Lite limits and only the remove_branding feature', function () {
    $user = $this->createUserOnTier('lite');
    $workspace = $this->createUserWorkspace($user);

    $fresh = $workspace->fresh();
    expect(PlanPolicy::tierForWorkspace($fresh))->toBe('lite')
        ->and($fresh->max_forms)->toBeNull()
        ->and($fresh->signed_submissions_limit)->toBe(25)
        ->and($fresh->signed_submissions_window)->toBe('period')
        ->and($fresh->max_fields_per_form)->toBeNull()
        ->and($fresh->max_file_size)->toBe(10_000_000)
        ->and($fresh->custom_domain_count_limit)->toBe(0)
        ->and(PlanPolicy::workspaceHasFeature($fresh, 'remove_branding'))->toBeTrue()
        ->and(PlanPolicy::workspaceHasFeature($fresh, 'analytics'))->toBeFalse()
        ->and(PlanPolicy::workspaceHasFeature($fresh, 'partial_submissions'))->toBeFalse()
        ->and(PlanPolicy::workspaceHasFeature($fresh, 'custom_code'))->toBeFalse();
});

it('resolves a Basic subscription to Basic limits and mid-tier features', function () {
    $user = $this->createUserOnTier('basic');
    $workspace = $this->createUserWorkspace($user);

    $fresh = $workspace->fresh();
    expect(PlanPolicy::tierForWorkspace($fresh))->toBe('basic')
        ->and($fresh->max_forms)->toBeNull()
        ->and($fresh->signed_submissions_limit)->toBe(150)
        ->and($fresh->max_fields_per_form)->toBeNull()
        ->and($fresh->max_file_size)->toBe(25_000_000)
        ->and($fresh->custom_domain_count_limit)->toBe(1)
        ->and(PlanPolicy::workspaceHasFeature($fresh, 'remove_branding'))->toBeTrue()
        ->and(PlanPolicy::workspaceHasFeature($fresh, 'analytics'))->toBeTrue()
        ->and(PlanPolicy::workspaceHasFeature($fresh, 'partial_submissions'))->toBeTrue()
        ->and(PlanPolicy::workspaceHasFeature($fresh, 'ip_tracking'))->toBeTrue()
        ->and(PlanPolicy::workspaceHasFeature($fresh, 'editable_submissions'))->toBeTrue()
        ->and(PlanPolicy::workspaceHasFeature($fresh, 'pro_integrations'))->toBeTrue()
        ->and(PlanPolicy::workspaceHasFeature($fresh, 'custom_code'))->toBeFalse()
        ->and(PlanPolicy::workspaceHasFeature($fresh, 'custom_smtp'))->toBeFalse()
        ->and(PlanPolicy::workspaceHasFeature($fresh, 'bulk_send'))->toBeTrue()
        ->and(PlanPolicy::workspaceHasFeature($fresh, 'team_invites'))->toBeTrue();
});

it('grandfathers an active default subscription with an unmapped product to the Unlimited tier', function () {
    // No family product ids are configured for this random product, so the
    // tier resolver cannot place it on lite/basic/pro and defensively
    // grandfathers it to Unlimited so paying customers never lose access.
    // (`is_enterprise` stays false — that flag tracks a true enterprise
    // *contract*; the grandfather path only lifts the effective tier.)
    $user = $this->createProUser();
    $workspace = $this->createUserWorkspace($user);

    expect(PlanPolicy::tierForUser($user->fresh()))->toBe(PlanPolicy::TIER_ENTERPRISE)
        ->and(PlanPolicy::tierForWorkspace($workspace->fresh()))->toBe(PlanPolicy::TIER_ENTERPRISE)
        ->and($workspace->fresh()->is_pro)->toBeTrue();
});

it('soft-coerces a Free workspace fourth form to draft with a plan-limit warning', function () {
    pinActiveFormCap();
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    for ($i = 0; $i < 5; $i++) {
        $this->createForm($user, $workspace); // factory default visibility = public
    }

    $form = $this->makeForm($user, $workspace);
    $payload = (new FormResource($form))->toArray(request());
    $payload['visibility'] = 'public';

    $response = $this->postJson(route('open.forms.store'), $payload)
        ->assertSuccessful()
        ->assertJsonPath('plan_limit_warning.type', 'plan_limit')
        ->assertJsonPath('plan_limit_warning.code', 'active_forms_soft')
        ->assertJsonPath('plan_limit_warning.feature', 'forms')
        ->assertJsonPath('plan_limit_warning.limit', 5)
        ->assertJsonPath('plan_limit_warning.target_plan', 'lite')
        ->assertJsonPath('form.visibility', 'draft');

    expect($workspace->forms()->count())->toBe(6)
        ->and($workspace->forms()->where('visibility', 'public')->count())->toBe(5);
});

it('lets a Free workspace at the active-form cap save an explicit draft without a warning', function () {
    pinActiveFormCap();
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    for ($i = 0; $i < 3; $i++) {
        $this->createForm($user, $workspace);
    }

    $form = $this->makeForm($user, $workspace);
    $payload = (new FormResource($form))->toArray(request());
    $payload['visibility'] = 'draft';

    $this->postJson(route('open.forms.store'), $payload)
        ->assertSuccessful()
        ->assertJsonMissing(['plan_limit_warning' => true])
        ->assertJsonPath('form.visibility', 'draft');
});

it('allows a Pro workspace to create more forms than the Free cap allows', function () {
    pinActiveFormCap();
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);

    for ($i = 0; $i < 6; $i++) {
        $form = $this->makeForm($user, $workspace);
        $payload = (new FormResource($form))->toArray(request());
        $this->postJson(route('open.forms.store'), $payload)->assertSuccessful();
    }

    expect($workspace->forms()->count())->toBe(6);
});

it('sanitizes Pro-only form flags submitted by Free users', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->makeForm($user, $workspace);

    $payload = (new FormResource($form))->toArray(request());
    $payload['no_branding'] = true;
    $payload['enable_partial_submissions'] = true;
    $payload['enable_ip_tracking'] = true;
    $payload['editable_submissions'] = true;
    $payload['custom_code'] = '<script>alert(1)</script>';

    $response = $this->postJson(route('open.forms.store'), $payload)
        ->assertSuccessful();

    $created = \App\Models\Forms\Form::find($response->json('form.id'));
    expect((bool) $created->no_branding)->toBeFalse()
        ->and((bool) $created->enable_partial_submissions)->toBeFalse()
        ->and((bool) $created->enable_ip_tracking)->toBeFalse()
        ->and((bool) $created->editable_submissions)->toBeFalse()
        ->and((string) ($created->custom_code ?? ''))->toBe('');

    // Phase C: structured plan_strip_warnings should mirror the silent strip so
    // the FE can surface a conversion banner.
    $warnings = $response->json('plan_strip_warnings');
    expect($warnings)->toBeArray()->not->toBeEmpty();
    $codes = collect($warnings)->pluck('code')->all();
    expect($codes)->toContain('remove_branding')
        ->and($codes)->toContain('partial_submissions')
        ->and($codes)->toContain('ip_tracking')
        ->and($codes)->toContain('editable_submissions')
        ->and($codes)->toContain('custom_code');
    $expectedTargets = [
        'remove_branding' => 'lite',
        'partial_submissions' => 'basic',
        'ip_tracking' => 'basic',
        'editable_submissions' => 'basic',
        'custom_code' => 'pro',
    ];
    foreach ($warnings as $w) {
        expect($w)->toHaveKeys(['type', 'code', 'feature', 'target_plan', 'message'])
            ->and($w['type'])->toBe('plan_limit')
            ->and($w['target_plan'])->toBe($expectedTargets[$w['code']]);
    }
});

it('persists upload-field eligibility on create and update, independently of the size setting', function (string $tier, bool $enabled) {
    $user = $this->actingAsUser($tier === 'free' ? $this->createUser() : $this->createUserOnTier($tier));
    $workspace = $this->createUserWorkspace($user);
    $form = $this->makeForm($user, $workspace, [
        'properties' => [[
            'id' => (string) Str::uuid(),
            'name' => 'Attachment',
            'type' => 'url',
            'file_upload' => true,
        ]],
    ]);
    $payload = (new FormResource($form))->toArray(request());

    expect($workspace->fresh()->max_file_size)->toBeGreaterThan(0);
    $created = $this->postJson(route('open.forms.store'), $payload)
        ->assertSuccessful()
        ->assertJsonPath('form.properties.0.file_upload', $enabled);

    $saved = \App\Models\Forms\Form::findOrFail($created->json('form.id'));
    expect($saved->properties[0]['file_upload'])->toBe($enabled);

    $payload = (new FormResource($saved))->toArray(request());
    $payload['properties'][0]['file_upload'] = true;
    $this->putJson(route('open.forms.update', $saved), $payload, ['If-Match' => $payload['etag']])
        ->assertSuccessful()
        ->assertJsonPath('form.properties.0.file_upload', $enabled);

    expect($saved->fresh()->properties[0]['file_upload'])->toBe($enabled);
    $this->getJson(route('open.forms.show', $saved))
        ->assertSuccessful()
        ->assertJsonPath('properties.0.file_upload', $enabled);
})->with([
    'Free size setting does not enable uploads' => ['free', false],
    'Lite enables upload fields' => ['lite', true],
]);

it('emits plan_strip_warnings on the update path when a Free user enables Pro flags', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'draft']);

    $payload = (new FormResource($form->fresh()))->toArray(request());
    $payload['no_branding'] = true;
    $payload['custom_code'] = '<script>console.log(1)</script>';

    $response = $this->putJson(route('open.forms.update', $form), $payload, ['If-Match' => $payload['etag']])
        ->assertSuccessful();

    $codes = collect($response->json('plan_strip_warnings'))->pluck('code')->all();
    expect($codes)->toContain('remove_branding')
        ->and($codes)->toContain('custom_code');
    $fresh = $form->fresh();
    expect((bool) $fresh->no_branding)->toBeFalse()
        ->and((string) ($fresh->custom_code ?? ''))->toBe('');
});

it('coerces legacy paid settings and field options with named warnings', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $data = [
        'seo_meta' => ['page_title' => 'Private title'],
        'redirect_url' => 'https://example.com/thanks',
        'database_fields_update' => ['email-field-id'],
        'properties' => [
            [
                'name' => 'Password',
                'type' => 'text',
                'secret_input' => true,
                'generates_uuid' => true,
                'generates_auto_increment_id' => true,
                'auto_increment_prefix' => '2027-',
                'auto_increment_min_digits' => 4,
            ],
            ['name' => 'Attachment', 'type' => 'url', 'file_upload' => true],
        ],
    ];

    $records = PlanPolicy::coerceProFormFlags($data, $workspace);
    $codes = collect($records)->pluck('code')->unique()->values()->all();

    expect($data['seo_meta'])->toBe([])
        ->and($data['redirect_url'])->toBeNull()
        ->and($data['database_fields_update'])->toBeNull()
        ->and($data['properties'][0]['secret_input'])->toBeFalse()
        ->and($data['properties'][0]['generates_uuid'])->toBeFalse()
        ->and($data['properties'][0]['generates_auto_increment_id'])->toBeFalse()
        ->and($data['properties'][0]['auto_increment_prefix'])->toBeNull()
        ->and($data['properties'][0]['auto_increment_min_digits'])->toBeNull()
        ->and(collect($records)->where('code', 'generated_ids'))->not->toBeEmpty()
        ->and($data['properties'][1]['file_upload'])->toBeFalse()
        ->and($codes)->toContain('seo_meta')
        ->and($codes)->toContain('redirect_url')
        ->and($codes)->toContain('database_fields_update')
        ->and($codes)->toContain('secret_input')
        ->and($codes)->toContain('generated_ids')
        ->and($codes)->toContain('file_upload');
});

it('strips inherited Pro flags and emits plan_strip_warnings when a Free user duplicates a Pro form', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    // Seed a form whose stored row has Pro flags set (e.g. user previously had Pro).
    $source = $this->createForm($user, $workspace, [
        'visibility' => 'draft',
        'no_branding' => true,
        'enable_partial_submissions' => true,
        'custom_code' => 'window.foo=1',
    ]);

    $response = $this->postJson(route('open.forms.duplicate', $source), ['expected_revision' => $source->definition_revision])
        ->assertSuccessful();

    $codes = collect($response->json('plan_strip_warnings'))->pluck('code')->all();
    expect($codes)->toContain('remove_branding')
        ->and($codes)->toContain('partial_submissions')
        ->and($codes)->toContain('custom_code');

    $newId = $response->json('new_form.id');
    $copy = \App\Models\Forms\Form::find($newId);
    expect((bool) $copy->no_branding)->toBeFalse()
        ->and((bool) $copy->enable_partial_submissions)->toBeFalse()
        ->and((string) ($copy->custom_code ?? ''))->toBe('');
});

it('strips Pro flags and emits plan_strip_warnings when moving a Pro form into a Free workspace', function () {
    $user = $this->actingAsUser();
    $source = $this->createUserWorkspace($user);
    $target = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $source, [
        'visibility' => 'draft',
        'no_branding' => true,
        'enable_ip_tracking' => true,
    ]);

    $response = $this->postJson(route('open.forms.workspace.update', ['form' => $form, 'workspace' => $target]), [
        'expected_revision' => $form->definition_revision,
    ])
        ->assertSuccessful();

    $codes = collect($response->json('plan_strip_warnings'))->pluck('code')->all();
    expect($codes)->toContain('remove_branding')
        ->and($codes)->toContain('ip_tracking');
    $fresh = $form->fresh();
    expect($fresh->workspace_id)->toBe($target->id)
        ->and((bool) $fresh->no_branding)->toBeFalse()
        ->and((bool) $fresh->enable_ip_tracking)->toBeFalse();
});

it('rejects a Free workspace adding a Pro-only integration via the API', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'status' => 'active',
        'integration_id' => 'slack',
        'logic' => null,
        'data' => ['slack_webhook_url' => 'https://hooks.slack.com/services/T/B/X'],
    ])->assertForbidden();
});

it('allows a Pro workspace to add every Pro-only messaging integration via the API', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $telegramProvider = \App\Models\OAuthProvider::factory()->create([
        'user_id' => $user->id,
        'provider' => 'telegram',
        'provider_user_id' => 'telegram_chat_123',
    ]);

    $integrationPayloads = [
        'slack' => [
            'status' => 'active',
            'integration_id' => 'slack',
            'logic' => null,
            'data' => ['slack_webhook_url' => 'https://hooks.slack.com/services/T000/B000/XXX'],
        ],
        'discord' => [
            'status' => 'active',
            'integration_id' => 'discord',
            'logic' => null,
            'data' => ['discord_webhook_url' => 'https://discord.com/api/webhooks/123/token'],
        ],
        'telegram' => [
            'status' => 'active',
            'integration_id' => 'telegram',
            'oauth_id' => $telegramProvider->id,
            'logic' => null,
            'data' => [
                'include_submission_data' => true,
                'include_hidden_fields_submission_data' => false,
                'link_open_form' => true,
                'link_edit_form' => true,
                'views_submissions_count' => true,
                'link_edit_submission' => true,
            ],
        ],
    ];

    foreach ($integrationPayloads as $integrationId => $payload) {
        $this->postJson(route('open.forms.integrations.create', $form), $payload)
            ->assertSuccessful();

        $this->assertDatabaseHas('form_integrations', [
            'form_id' => $form->id,
            'integration_id' => $integrationId,
            'status' => 'active',
        ]);
    }
});

it('blocks a Free workspace from analytics endpoints', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->getJson(route('open.workspaces.form.stats', [$workspace, $form]) . '?date_from=' . now()->subDays(7)->format('Y-m-d') . '&date_to=' . now()->format('Y-m-d'))
        ->assertForbidden();

    $this->getJson(route('open.workspaces.form.stats-details', [$workspace, $form]))
        ->assertForbidden();
});

it('blocks a Free workspace from inviting team members', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $newUser = \App\Models\User::factory()->create(['email' => 'plan-free-invite@example.com']);

    $this->postJson(route('open.workspaces.users.add', ['workspace' => $workspace]), [
        'email' => $newUser->email,
        'role' => 'user',
    ])->assertForbidden();

    expect($workspace->users()->count())->toBe(1);
});

it('removes collaborators when the remaining paid owner tier does not include team invites', function () {
    $cancelledOwner = $this->createUser();
    $workspace = $this->createUserWorkspace($cancelledOwner);
    $liteOwner = $this->createUserOnTier('lite');
    $guest = $this->createUser();
    $workspace->users()->attach($liteOwner, ['role' => 'admin']);
    $workspace->users()->attach($guest, ['role' => 'user']);

    (new \App\Jobs\Billing\RemoveWorkspaceGuests($cancelledOwner))->handle();

    expect($workspace->users()->where('users.id', $guest->id)->exists())->toBeFalse()
        ->and($workspace->users()->where('users.id', $liteOwner->id)->exists())->toBeFalse();
});

it('allows Free workspaces to keep using non-Pro integrations like email', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'status' => 'active',
        'integration_id' => 'email',
        'logic' => null,
        'data' => [
            'send_to' => $user->email,
            'subject' => 'New submission',
            'email_content' => 'Body',
            'sender_name' => 'Formy',
            'reply_to' => $user->email,
            'include_submission_data' => true,
            'include_hidden_fields_submission_data' => false,
        ],
    ])->assertSuccessful();
});

it('strips custom email appearance on Free while preserving the basic integration', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $response = $this->postJson(route('open.forms.integrations.create', $form), [
        'status' => 'active',
        'integration_id' => 'email',
        'logic' => null,
        'data' => [
            'send_to' => $user->email,
            'subject' => 'New submission',
            'email_content' => 'Body',
            'sender_name' => 'Formy',
            'reply_to' => $user->email,
            'include_submission_data' => true,
            'include_hidden_fields_submission_data' => false,
            'logo_url' => 'https://example.com/logo.png',
            'font_family' => 'Rubik',
            'font_color' => '#112233',
            'outer_background_color' => '#445566',
            'inner_background_color' => '#778899',
        ],
    ])->assertSuccessful()
        ->assertJsonPath('plan_limit_warning.code', 'email_appearance')
        ->assertJsonPath('plan_limit_warning.target_plan', 'lite')
        ->assertJsonPath('plan_limit_warning.message', 'Custom email appearance is available from the Lite plan and up.');

    $integration = \App\Models\Integration\FormIntegration::findOrFail(
        $response->json('form_integration.id')
    );
    expect($integration->data->logo_url)->toBeNull()
        ->and($integration->data->font_family)->toBeNull()
        ->and($integration->data->font_color)->toBeNull()
        ->and($integration->data->outer_background_color)->toBe('#f0f0f0')
        ->and($integration->data->inner_background_color)->toBe('#ffffff');
});

it('allows Lite workspaces to send an email integration to multiple recipients', function () {
    $user = $this->actingAsUser($this->createUserOnTier('lite'));
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'status' => 'active',
        'integration_id' => 'email',
        'logic' => null,
        'data' => [
            'send_to' => "first@example.com\nsecond@example.com",
            'subject' => 'New submission',
            'email_content' => 'Body',
            'sender_name' => 'Formy',
            'reply_to' => $user->email,
            'include_submission_data' => true,
            'include_hidden_fields_submission_data' => false,
        ],
    ])->assertSuccessful();
});

it('caps Free form-property count at the configured limit via the property rule', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->makeForm($user, $workspace);

    $payload = (new FormResource($form))->toArray(request());
    // Inflate to one above the Free fields-per-form limit.
    $base = $payload['properties'][0];
    $payload['properties'] = [];
    for ($i = 0; $i < 31; $i++) {
        $payload['properties'][] = array_merge($base, ['name' => "Field {$i}"]);
    }

    $this->postJson(route('open.forms.store'), $payload)
        ->assertStatus(403)
        ->assertJsonPath('type', 'plan_limit')
        ->assertJsonPath('code', 'fields_per_form');
});

it('blocks a Free user from registering any custom domain', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $this->putJson(route('open.workspaces.save-custom-domains', $workspace->id), [
        'custom_domains' => ['example.test'],
    ])
        ->assertStatus(403)
        ->assertJsonPath('type', 'plan_limit')
        ->assertJsonPath('code', 'custom_domain')
        ->assertJsonPath('target_plan', 'basic');
});

it('hard-blocks publishing a draft over the active-form cap via the dashboard endpoint', function () {
    pinActiveFormCap();
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    for ($i = 0; $i < 5; $i++) {
        $this->createForm($user, $workspace, ['visibility' => 'public']);
    }
    $draft = $this->createForm($user, $workspace, ['visibility' => 'draft']);

    $this->patchJson(route('open.dashboard.forms.visibility', $draft), [
        'expected_revision' => $draft->definition_revision, 'visibility' => 'public',
    ])
        ->assertStatus(403)
        ->assertJsonPath('type', 'plan_limit')
        ->assertJsonPath('code', 'active_forms')
        ->assertJsonPath('feature', 'forms')
        ->assertJsonPath('limit', 5)
        ->assertJsonPath('target_plan', 'lite');

    expect($draft->fresh()->visibility)->toBe('draft')
        ->and($workspace->forms()->where('visibility', 'public')->count())->toBe(5);
});

it('hard-blocks flipping draft -> public via FormController::update over the cap', function () {
    pinActiveFormCap();
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    for ($i = 0; $i < 5; $i++) {
        $this->createForm($user, $workspace, ['visibility' => 'public']);
    }
    $draft = $this->createForm($user, $workspace, ['visibility' => 'draft']);

    $payload = (new FormResource($draft))->toArray(request());
    $payload['visibility'] = 'public';

    $this->putJson(route('open.forms.update', $draft), $payload, ['If-Match' => $payload['etag']])
        ->assertStatus(403)
        ->assertJsonPath('type', 'plan_limit')
        ->assertJsonPath('code', 'active_forms');

    expect($draft->fresh()->visibility)->toBe('draft');
});

it('soft-coerces a duplicate-public to draft when the workspace is at the active-form cap', function () {
    pinActiveFormCap();
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $forms = [];
    for ($i = 0; $i < 5; $i++) {
        $forms[] = $this->createForm($user, $workspace, ['visibility' => 'public']);
    }

    $response = $this->postJson(route('open.forms.duplicate', $forms[0]), ['expected_revision' => $forms[0]->definition_revision])
        ->assertSuccessful()
        ->assertJsonPath('plan_limit_warning.code', 'active_forms_soft')
        ->assertJsonPath('new_form.visibility', 'draft');

    expect($workspace->forms()->where('visibility', 'public')->count())->toBe(5)
        ->and($workspace->forms()->count())->toBe(6);
});

it('hard-blocks moving a public form into a target Free workspace that is at the active-form cap', function () {
    pinActiveFormCap();
    $user = $this->actingAsUser();
    $source = $this->createUserWorkspace($user);
    $target = $this->createUserWorkspace($user); // Free workspace #2 (already over `workspaces` cap — but the policy check happens after)
    // Force the target to look "Free with capacity used" by inserting 3 public forms.
    for ($i = 0; $i < 5; $i++) {
        $this->createForm($user, $target, ['visibility' => 'public']);
    }
    $public = $this->createForm($user, $source, ['visibility' => 'public']);

    $this->postJson(route('open.forms.workspace.update', ['form' => $public, 'workspace' => $target]), [
        'expected_revision' => $public->definition_revision,
    ])
        ->assertStatus(403)
        ->assertJsonPath('type', 'plan_limit')
        ->assertJsonPath('code', 'active_forms');

    expect($public->fresh()->workspace_id)->toBe($source->id);
});

it('allows a Pro workspace to publish unlimited forms via the dashboard endpoint', function () {
    pinActiveFormCap();
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);

    $drafts = [];
    for ($i = 0; $i < 5; $i++) {
        $drafts[] = $this->createForm($user, $workspace, ['visibility' => 'draft']);
    }
    foreach ($drafts as $form) {
        $this->patchJson(route('open.dashboard.forms.visibility', $form), [
            'expected_revision' => $form->definition_revision, 'visibility' => 'public',
        ])
            ->assertSuccessful();
    }

    expect($workspace->forms()->where('visibility', 'public')->count())->toBe(5);
});

it('grandfathers existing over-cap public forms on downgrade and blocks the next publish', function () {
    pinActiveFormCap();
    // Start as Pro, publish 5 forms, then drop the subscription -> Free.
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);

    for ($i = 0; $i < 5; $i++) {
        $this->createForm($user, $workspace, ['visibility' => 'public']);
    }
    expect($workspace->fresh()->is_pro)->toBeTrue();

    $user->subscriptions()->update(['status' => 'canceled', 'ends_at' => now()->subDay()]);
    // Through the row as it is now: the first form recorded the activation
    // event (MetaConversions), which moves users.updated_at in the database
    // only, and the attribute cache is keyed on it. Once a second boundary
    // falls between the user's creation and that form, flushing the stale
    // instance left the cached is_subscribed in place.
    $user->refresh()->flush();
    $fresh = $workspace->fresh();
    $fresh->forget('is_pro');
    expect($fresh->is_pro)->toBeFalse();

    // Existing 5 stay public.
    expect($fresh->forms()->where('visibility', 'public')->count())->toBe(5);

    // A new draft cannot be flipped to public.
    $draft = $this->createForm($user, $fresh, ['visibility' => 'draft']);
    $this->patchJson(route('open.dashboard.forms.visibility', $draft), [
        'expected_revision' => $draft->definition_revision, 'visibility' => 'public',
    ])
        ->assertStatus(403)
        ->assertJsonPath('code', 'active_forms');
});

/*
|--------------------------------------------------------------------------
| Phase B: structured plan-limit payloads on remaining hard gates
|--------------------------------------------------------------------------
|
| Every gate below was previously a hardcoded 403 / 422 / abort path. Phase B
| migrates them to `PlanLimitException` so the FE composable
| (`usePlanLimitUpgrade`) classifies each into its own scenario and opens
| the tailored upgrade modal instead of swallowing the failure as a toast.
|
*/

it('hard-blocks a signed submission when the Free signed-submission cap is reached and emits a plan_limit payload', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'public']);

    // Give the form a signature field so its submissions can be metered.
    $signatureId = 'signature_' . Str::random(6);
    $form->properties = array_merge($form->properties, [[
        'id' => $signatureId,
        'name' => 'Signature',
        'type' => 'signature',
    ]]);
    $form->save();

    // Free meters signed submissions per calendar month.
    $limit = (int) $workspace->fresh()->signed_submissions_limit;
    expect($limit)->toBe(5);

    // Saturate the signed-submission quota with completed, signed submissions.
    for ($i = 0; $i < $limit; $i++) {
        \App\Models\Forms\FormSubmission::forceCreate([
            'form_id' => $form->id,
            'status' => \App\Models\Forms\FormSubmission::STATUS_COMPLETED,
            'is_signed' => true,
            'data' => [$signatureId => \Tests\Helpers\SignatureFixtures::png()],
        ]);
    }

    // The next signed submission is blocked with a structured plan_limit payload
    // that tells the respondent only that signing is unavailable: the owner's
    // allowance, usage and the plan that would lift it are not theirs to see.
    $payload = $this->generateFormSubmissionData($form);
    $payload[$signatureId] = \Tests\Helpers\SignatureFixtures::png();

    $this->postJson(route('forms.answer', $form->slug), $payload)
        ->assertStatus(403)
        ->assertJsonPath('type', 'plan_limit')
        ->assertJsonPath('code', 'signed_submissions')
        ->assertJsonPath('message', trans('messages.public_form.signing_unavailable'))
        ->assertJsonMissingPath('limit')
        ->assertJsonMissingPath('current')
        ->assertJsonMissingPath('target_plan');
});

it('accepts independent unsigned responses at a full Free signing quota, but blocks a downstream signing chain', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $emailId = (string) Str::uuid();
    $form = $this->createForm($user, $workspace, [
        'visibility' => 'public',
        'properties' => [['id' => $emailId, 'name' => 'Email', 'type' => 'email', 'required' => true]],
    ]);
    $limit = (int) PlanPolicy::signedSubmissionsAllowance($workspace);
    for ($i = 0; $i < $limit; $i++) {
        $form->submissions()->create([
            'status' => \App\Models\Forms\FormSubmission::STATUS_COMPLETED,
            'is_signed' => true,
            'data' => [],
        ]);
    }

    foreach (['first@example.test', 'second@example.test'] as $email) {
        $this->postJson(route('forms.answer', $form->slug), $this->generateFormSubmissionData($form, [$emailId => $email]))
            ->assertSuccessful();
    }

    $responses = $form->submissions()->where('is_signed', false)->orderBy('id')->get();
    expect($responses)->toHaveCount(2)
        ->and($responses[0]->data[$emailId])->toBe('first@example.test')
        ->and($responses[1]->data[$emailId])->toBe('second@example.test')
        ->and($responses[0]->participants()->count())->toBe(0)
        ->and($responses[1]->participants()->count())->toBe(0)
        ->and(PlanPolicy::signedSubmissionsUsed($workspace->fresh()))->toBe($limit);

    $form->update(['signing_flow_enabled' => true]);
    \App\Models\Forms\FormSigningStep::factory()->forForm($form)->atOrder(1)
        ->create(['assigned_email' => 'signer@example.test']);

    $this->postJson(route('forms.answer', $form->slug), $this->generateFormSubmissionData($form->refresh(), [$emailId => 'third@example.test']))
        ->assertStatus(403)
        ->assertJsonPath('code', 'signed_submissions');

    expect($form->submissions()->count())->toBe($limit + 2);
});

it('lets Pro workspaces submit past the Free monthly cap', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'public']);

    // Pro has no cap; pile on 10 completed submissions and the next one
    // still succeeds.
    for ($i = 0; $i < 10; $i++) {
        \App\Models\Forms\FormSubmission::forceCreate([
            'form_id' => $form->id,
            'status' => \App\Models\Forms\FormSubmission::STATUS_COMPLETED,
            'data' => [],
        ]);
    }

    $payload = $this->generateFormSubmissionData($form);
    $this->postJson(route('forms.answer', $form->slug), $payload)
        ->assertSuccessful();
});

it('emits a plan_limit payload (code: pro_integration) when a Free workspace adds a Pro integration', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'status' => 'active',
        'integration_id' => 'slack',
        'logic' => null,
        'data' => ['slack_webhook_url' => 'https://hooks.slack.com/services/T/B/X'],
    ])
        ->assertStatus(403)
        ->assertJsonPath('type', 'plan_limit')
        ->assertJsonPath('code', 'pro_integration');
});

it('emits a plan_limit payload (code: custom_smtp) when a Free workspace saves SMTP settings', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $this->putJson(route('open.workspaces.save-email-settings', $workspace->id), [
        'host' => 'smtp.example.com',
        'port' => 587,
        'username' => 'mailer',
        'password' => 'secret',
        'from_address' => 'forms@example.com',
        'from_name' => 'Forms',
    ])
        ->assertStatus(403)
        ->assertJsonPath('type', 'plan_limit')
        ->assertJsonPath('code', 'custom_smtp');
});

it('emits a plan_limit payload (code: custom_code) when a Free workspace saves custom code', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $this->putJson(route('open.workspaces.save-custom-code-settings', $workspace->id), [
        'custom_code' => '<script>console.log(1)</script>',
        'custom_css' => 'body { background: red; }',
    ])
        ->assertStatus(403)
        ->assertJsonPath('type', 'plan_limit')
        ->assertJsonPath('code', 'custom_code');
});

it('emits a plan_limit payload (code: team_seats) on the invite path for a Free workspace', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    // Inviting a new email (not an existing user) hits the invite path
    // where the team_invites feature gate now throws PlanLimitException.
    $this->postJson(route('open.workspaces.users.add', ['workspace' => $workspace]), [
        'email' => 'invite-target@example.com',
        'role' => 'user',
    ])
        ->assertStatus(403)
        ->assertJsonPath('type', 'plan_limit')
        ->assertJsonPath('code', 'team_seats');
});

it('emits a plan_limit payload (code: analytics) on Free analytics endpoints', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->getJson(route('open.workspaces.form.stats', [$workspace, $form]) . '?date_from=' . now()->subDays(7)->format('Y-m-d') . '&date_to=' . now()->format('Y-m-d'))
        ->assertStatus(403)
        ->assertJsonPath('type', 'plan_limit')
        ->assertJsonPath('code', 'analytics');

    $this->getJson(route('open.workspaces.form.stats-details', [$workspace, $form]))
        ->assertStatus(403)
        ->assertJsonPath('type', 'plan_limit')
        ->assertJsonPath('code', 'analytics');
});

it('emits a plan_limit payload (code: workspaces) when a Free user creates a second workspace', function () {
    $user = $this->actingAsUser();
    // Free tier's workspaces cap is 1. Seed one before attempting to create
    // a second through the API.
    $this->createUserWorkspace($user);
    expect($user->fresh()->workspaces()->count())->toBe(1);

    $this->postJson(route('open.workspaces.create'), [
        'name' => 'Second workspace',
        'emoji' => '',
    ])
        ->assertStatus(403)
        ->assertJsonPath('type', 'plan_limit')
        ->assertJsonPath('code', 'workspaces');
});

it('allows a Pro user to create more than one workspace', function () {
    $user = $this->actingAsProUser();
    $this->createUserWorkspace($user);
    expect($user->fresh()->workspaces()->count())->toBe(1);

    $this->postJson(route('open.workspaces.create'), [
        'name' => 'Second workspace',
        'emoji' => '',
    ])->assertSuccessful();
});

/**
 * The tier prompt cap now sits at the deployment ceiling on every plan, so no
 * real tier can produce this response any more — a prompt long enough to fail
 * the plan check fails request validation first, as a 422.
 *
 * The guard is kept, and so is this test, because the mechanism is the thing
 * worth covering: if a tier ever lowers `ai_prompt_chars` again, an author on
 * it must meet the upgrade path rather than an inline validation error. The
 * limit is lowered here rather than in `config/plans.php` so the test exercises
 * the guard without asserting a pricing policy that was deliberately removed.
 */
it('emits a plan_limit payload (code: ai_prompt_chars) when a tier caps prompt length below the deployment ceiling', function () {
    $user = $this->actingAsTierUser('lite');

    $limit = 4_000;
    config()->set('plans.tiers.lite.limits.ai_prompt_chars', $limit);
    expect($limit)->toBeLessThan(AiRequestLimits::MAX_PROMPT_CHARS);

    $this->postJson(route('forms.ai.generate-fields'), [
        'fields_prompt' => str_repeat('א', $limit + 1),
    ])
        ->assertStatus(403)
        ->assertJsonPath('type', 'plan_limit')
        ->assertJsonPath('code', 'ai_prompt_chars')
        ->assertJsonPath('target_plan', 'basic');
});

/**
 * The policy this replaced: prompt length used to climb with the tier, which
 * metered the same resource twice - `ai_generations_per_month` already caps how
 * much AI an account can buy - and selected against the authors who arrive with
 * a written specification.
 */
it('lets every tier, including free, send a prompt as long as the API accepts', function () {
    foreach (array_keys(config('plans.tiers')) as $tier) {
        expect(PlanPolicy::limit($tier, 'ai_prompt_chars'))
            ->toBe(AiRequestLimits::MAX_PROMPT_CHARS, "tier {$tier} caps AI prompts below the deployment ceiling");
    }
});

/**
 * Every code the strip machinery can emit needs a sentence behind it.
 *
 * `buildStripWarnings()` resolves its `message` with
 * `trans('messages.plan_limit.' . $code)`, and Laravel returns the key itself
 * when there is no translation — so a code added to one of the coercion tables
 * without matching copy ships `messages.plan_limit.generated_ids` to the client
 * as the explanation. `generated_ids` did exactly that.
 */
it('has copy for every capability a save can strip', function () {
    $policy = new ReflectionClass(PlanPolicy::class);

    $read = function (string $name) use ($policy) {
        $constant = $policy->getReflectionConstant($name);

        return $constant === false ? [] : $constant->getValue();
    };

    $codes = [];

    // Keyed by feature; the key is the code.
    foreach (['PRO_FORM_FLAG_RULES', 'ANY_PAID_FORM_FLAG_RULES'] as $name) {
        $codes = array_merge($codes, array_keys($read($name)));
    }

    // List of [key, stripped, feature]; the *feature* is the code.
    foreach ($read('ANY_PAID_FIELD_FLAG_RULES') as [, , $feature]) {
        $codes[] = $feature;
    }

    // The FormCleaner path maps a cleaning key to [code, feature].
    foreach ($read('STRIP_SCENARIO_MAP') as [$code]) {
        $codes[] = $code;
    }

    expect($codes)->not->toBeEmpty();

    // Read the files rather than calling `trans()`: Laravel falls back to the
    // fallback locale for a missing key, so a Hebrew-first product would ship
    // an English sentence and the assertion would pass. The fallback is the
    // thing being tested against.
    foreach (['en', 'he'] as $locale) {
        $messages = require resource_path("lang/{$locale}/messages.php");

        foreach (array_unique($codes) as $code) {
            expect($messages['plan_limit'][$code] ?? null)
                ->toBeString("no {$locale} copy for stripped capability '{$code}'")
                ->not->toBe('', "empty {$locale} copy for stripped capability '{$code}'");
        }
    }
});

/**
 * The coercion tables are a closed set, and closing them is the point.
 *
 * `coerceProFormFlagsOnModel()` does not gate a write — it rewrites a form
 * that is already saved, during duplicate, workspace move and backoffice
 * copy, and the caller persists the result. That is correct for the
 * capabilities listed below: a workspace that cannot buy `no_branding` should
 * not keep it by cloning a form that had it, and `plan_stripped_features`
 * exists to tell the author what was removed.
 *
 * It is not correct for anything that protects a respondent. Every entry here
 * strips *toward less* — `enable_ip_tracking` and `enable_partial_submissions`
 * coerce to `false`, which collects less data than before, so a downgrade can
 * only ever make a form quieter. A protection setting inverts that direction:
 * resetting one would silently turn a form that promised something into a form
 * that does not, on a billing event, with no author action and no way to tell
 * afterwards that the promise had ever been made.
 *
 * So the danger is not the tables as they stand; it is the next line someone
 * adds to them. This test pins the exact membership. Adding a capability means
 * editing this list, and editing this list means someone had to read this
 * paragraph and decide the new entry strips toward less collection rather than
 * toward weaker protection.
 *
 * If you are here because this test failed after you added a privacy or
 * security setting: it must not go in these tables. Entitlement decides which
 * operations are permitted; it does not rewrite stored protection.
 */
it('keeps protection settings out of the mutating coercion tables', function () {
    $policy = new ReflectionClass(PlanPolicy::class);

    $read = function (string $name) use ($policy) {
        $constant = $policy->getReflectionConstant($name);

        return $constant === false ? [] : $constant->getValue();
    };

    // The payload keys each table is allowed to overwrite on a saved form.
    $expected = [
        'PRO_FORM_FLAG_RULES' => [
            'no_branding',
            'enable_partial_submissions',
            'enable_ip_tracking',
            'editable_submissions',
            'custom_code',
            'custom_css',
        ],
        'ANY_PAID_FORM_FLAG_RULES' => [
            'seo_meta',
            'redirect_url',
            'database_fields_update',
        ],
        'ANY_PAID_FIELD_FLAG_RULES' => [
            'secret_input',
            'file_upload',
            'generates_uuid',
            'generates_auto_increment_id',
            'auto_increment_prefix',
            'auto_increment_min_digits',
        ],
    ];

    foreach ($expected as $table => $allowed) {
        $actual = collect($read($table))->map(fn ($rule) => $rule[0])->sort()->values()->all();

        expect($actual)->toBe(collect($allowed)->sort()->values()->all(), <<<TXT
            {$table} no longer matches its reviewed membership.

            These tables are rewritten onto an already-saved form during
            duplicate, workspace move and backoffice copy. Only capabilities
            that strip toward *less* collection belong here. A privacy or
            security setting must never be added: entitlement decides which
            operations are permitted, it does not reset stored protection.

            If the new entry really is a commercial capability, add its key
            above and give it copy in the strip-warning test.
            TXT);
    }
});
