<?php

use App\Exceptions\PlanLimitException;
use App\Http\Middleware\IsNotSubscribed;
use App\Http\Middleware\IsSubscribed;
use App\Http\Middleware\RequireProPlan;
use App\Service\AI\AiRequestLimits;
use App\Service\Plans\PlanPolicy;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;

it('names the actual qualifying tier in localized backend gate messages', function (
    string $locale,
    string $tier,
    string $assertion,
    array $arguments,
    string $code,
    string $target
) {
    $user = $tier === 'free' ? $this->createUser() : $this->createUserOnTier($tier);
    $workspace = $this->createUserWorkspace($user);
    $this->app->setLocale($locale);

    try {
        PlanPolicy::{$assertion}($workspace, ...$arguments);
        $this->fail('Expected the plan gate to reject this request.');
    } catch (PlanLimitException $exception) {
        expect($exception->toArray())->toMatchArray([
            'type' => 'plan_limit',
            'code' => $code,
            'target_plan' => $target,
        ])->and($exception->getMessage())
            ->toContain(PlanPolicy::tierLabel($target))
            ->not->toContain(':plan', 'messages.plan_limit.');
    }
})->with(['en', 'he'])->with([
    'Lite team invites need Basic' => ['lite', 'assertCanInviteTeamMember', [], 'team_seats', 'basic'],
    'Lite first domain needs Basic' => ['lite', 'assertCanUseCustomDomain', [1], 'custom_domain', 'basic'],
    'Basic second domain needs Unlimited, not Pro' => ['basic', 'assertCanUseCustomDomain', [2], 'custom_domain', 'enterprise'],
    'Pro second domain needs Unlimited' => ['pro', 'assertCanUseCustomDomain', [2], 'custom_domain', 'enterprise'],
    'Free bulk sending needs Lite' => ['free', 'assertCanUseBulkSend', [], 'bulk_send', 'lite'],
    'Free batch fill needs Lite' => ['free', 'assertCanUseBatchFill', [], 'batch_fill', 'lite'],
    'Lite Slack delivery needs Basic' => ['lite', 'assertCanUseProIntegration', ['slack'], 'pro_integration', 'basic'],
    'Free advanced email recipients need Lite' => ['free', 'assertCanUseAdvancedEmailRecipients', [], 'email_recipients', 'lite'],
    'Lite analytics need Basic' => ['lite', 'assertCanViewAnalytics', [], 'analytics', 'basic'],
    'Basic SMTP needs Pro' => ['basic', 'assertCanUseCustomSmtp', [], 'custom_smtp', 'pro'],
    'Four signing steps need Lite' => ['free', 'assertCanConfigureSigningSteps', [4], 'signing_steps', 'lite'],
    'Six signing steps need Basic' => ['lite', 'assertCanConfigureSigningSteps', [6], 'signing_steps', 'basic'],
    'Eleven signing steps need Pro' => ['basic', 'assertCanConfigureSigningSteps', [11], 'signing_steps', 'pro'],
]);

it('does not invent upgrade targets for unavailable features or unsatisfiable limits', function () {
    expect(PlanPolicy::minimumTierForFeature('sso'))->toBeNull()
        ->and(PlanPolicy::minimumTierForFeature('unknown_feature'))->toBeNull()
        ->and(PlanPolicy::minimumTierForLimit('unknown_limit', 1))->toBeNull()
        ->and(PlanPolicy::minimumTierForLimit('ai_prompt_chars', AiRequestLimits::MAX_PROMPT_CHARS + 1))->toBeNull()
        ->and(PlanPolicy::minimumTierForLimit('file_size_bytes', 100_000_001))->toBeNull()
        ->and(PlanPolicy::minimumTierForFeature('ai_generation'))->toBe('free')
        ->and(PlanPolicy::minimumTierForFeature('signing_flows'))->toBe('free');
});

it('publishes the actual higher tier on the monthly AI usage endpoint', function (
    string $tier,
    int $limit,
    string $target
) {
    $tier === 'free' ? $this->actingAsUser() : $this->actingAsTierUser($tier);

    $this->getJson(route('forms.ai.usage'))
        ->assertSuccessful()
        ->assertJsonPath('ai_usage.used', 0)
        ->assertJsonPath('ai_usage.limit', $limit)
        ->assertJsonPath('ai_usage.remaining', $limit)
        ->assertJsonPath('ai_usage.target_plan', $target);
})->with([
    'Free to Lite' => ['free', 10, 'lite'],
    'Lite to Basic' => ['lite', 100, 'basic'],
    'Basic to Pro' => ['basic', 400, 'pro'],
    'Pro to Unlimited' => ['pro', 1500, 'enterprise'],
]);

it('does not recommend a lower tier when a deployment customizes a numeric limit', function () {
    config(['plans.tiers.lite.limits.ai_prompt_chars' => 4_000]);

    expect(PlanPolicy::minimumTierForLimit('ai_prompt_chars', 4_001, 'lite'))->toBe('basic')
        ->and(PlanPolicy::minimumTierForLimit('custom_domains', 2, 'basic'))->toBe('enterprise');
});

it('asks for a shorter AI prompt when no plan raises the ceiling', function (string $locale) {
    $user = $this->createUserOnTier('pro');
    $this->app->setLocale($locale);

    try {
        PlanPolicy::assertAiPromptLength($user, str_repeat('א', AiRequestLimits::MAX_PROMPT_CHARS + 1));
        $this->fail('Expected the prompt limit to reject this request.');
    } catch (PlanLimitException $exception) {
        expect($exception->targetPlan)->toBeNull()
            ->and($exception->getMessage())->toBe(trans('messages.plan_limit.ai_prompt_chars', [
                'limit' => AiRequestLimits::MAX_PROMPT_CHARS,
            ]))->not->toContain('Upgrade', 'שדרגו', ':limit');
    }
})->with(['en', 'he']);

it('rejects deployment-ceiling prompts as validation errors rather than paid upgrades', function (
    string $tier,
    string $routeName,
    string $promptKey
) {
    $user = $tier === 'free' ? $this->actingAsUser() : $this->actingAsTierUser($tier);

    $this->postJson(route($routeName), [
        $promptKey => str_repeat('א', AiRequestLimits::MAX_PROMPT_CHARS + 1),
        'current_form_structure' => ['properties' => []],
    ])->assertUnprocessable()
        ->assertJsonValidationErrors([$promptKey])
        ->assertJsonMissingPath('target_plan')
        ->assertJsonMissingPath('code');

    expect(PlanPolicy::aiGenerationsUsed($user))->toBe(0);
})->with(['free', 'lite', 'basic', 'pro'])->with([
    'form generation' => ['forms.ai.generate', 'form_prompt'],
    'field generation' => ['forms.ai.generate-fields', 'fields_prompt'],
    'formula generation' => ['forms.ai.generate-formula', 'formula_prompt'],
    'form chat' => ['forms.ai.chat', 'chat_prompt'],
]);

it('does not sell guests a paid plan to access an authenticated Free AI feature', function (string $locale) {
    $this->app->setLocale($locale);

    try {
        PlanPolicy::assertCanUseAiGeneration(null);
        $this->fail('Expected an unauthenticated request to be rejected.');
    } catch (PlanLimitException $exception) {
        expect($exception->targetPlan)->toBeNull()
            ->and($exception->getMessage())->toBe(trans('messages.workspace.unauthenticated'));
    }
})->with(['en', 'he']);

it('derives the AI target from configured entitlements instead of assuming Lite', function () {
    config([
        'plans.tiers.free.features.ai_generation' => false,
        'plans.tiers.lite.features.ai_generation' => false,
    ]);

    try {
        PlanPolicy::assertCanUseAiGeneration($this->createUser());
        $this->fail('Expected the configured AI gate to reject this request.');
    } catch (PlanLimitException $exception) {
        expect($exception->targetPlan)->toBe('basic')
            ->and($exception->getMessage())->toContain('Basic');
    }
});

it('keeps hard denials and soft warnings aligned with live feature tiers', function (string $locale) {
    config(['plans.tiers.lite.features.email_appearance' => false]);
    $this->app->setLocale($locale);

    $expected = (new PlanLimitException(
        limitCode: 'email_appearance',
        feature: 'email_appearance',
        targetPlan: 'basic',
    ))->toArray();
    $warning = PlanPolicy::buildLimitWarning('email_appearance', 'email_appearance');

    expect($warning)->toBe($expected)
        ->and($warning['message'])->toContain(PlanPolicy::tierLabel('basic'))
        ->not->toContain(':plan', 'messages.plan_limit.')
        ->and(PlanPolicy::buildStripWarnings([[
            'code' => 'email_appearance',
            'feature' => 'email_appearance',
        ]]))->toBe([$expected]);
})->with(['en', 'he']);

it('provides neutral localized guidance instead of a fabricated plan or missing translation', function (string $locale) {
    $this->app->setLocale($locale);
    $warning = PlanPolicy::buildLimitWarning('unknown_feature', 'unknown_feature');
    $sso = PlanPolicy::buildLimitWarning('sso', 'sso');

    expect($warning['target_plan'])->toBeNull()
        ->and($warning['message'])->toBe(trans('messages.plan_limit.unavailable'))
        ->and($sso['target_plan'])->toBeNull()
        ->and($sso['message'])->toBe(trans('messages.plan_limit.sso'))
        ->and(trans('messages.integration.email_temporarily_blocked'))
        ->not->toContain('Pro', 'Lite', 'Upgrade', 'upgrade', 'שדרגו');
})->with(['en', 'he']);

it('keeps legacy validation and plan-required copy consistent with the minimum entitlement', function (string $locale) {
    $this->app->setLocale($locale);

    foreach ([
        'messages.workspace_user.pro_required_invite' => 'team_invites',
        'messages.integration.pro_required' => 'pro_integrations',
        'validation.email_integration.single_recipient_only' => 'email_advanced_recipients',
        'validation.email_integration.own_address_only' => 'email_advanced_recipients',
    ] as $key => $feature) {
        expect(trans($key, ['email' => 'owner@example.test']))
            ->toContain(PlanPolicy::tierLabel(PlanPolicy::minimumTierForFeature($feature)));
    }

    $fieldLimit = PlanPolicy::limit('free', 'fields_per_form');
    $target = PlanPolicy::minimumTierForLimit('fields_per_form', $fieldLimit + 1);
    expect(trans('validation.form_properties.fields_limit', [
        'limit' => $fieldLimit,
        'count' => $fieldLimit + 1,
    ]))->toContain(PlanPolicy::tierLabel($target));
})->with(['en', 'he']);

it('does not call every subscription Pro in middleware responses', function (string $locale) {
    $this->app->setLocale($locale);
    $request = Request::create('/billing', 'GET');
    $request->headers->set('Accept', 'application/json');
    $next = fn () => response()->json(['allowed' => true]);

    $request->setUserResolver(fn () => (object) ['is_subscribed' => true]);
    $alreadySubscribed = (new IsNotSubscribed())->handle($request, $next);
    expect($alreadySubscribed->getStatusCode())->toBe(401)
        ->and($alreadySubscribed->getContent())->not->toContain('Pro');

    $request->setUserResolver(fn () => (object) ['is_subscribed' => false]);
    $notSubscribed = (new IsSubscribed())->handle($request, $next);
    expect($notSubscribed->getStatusCode())->toBe(401)
        ->and($notSubscribed->getContent())->not->toContain('Pro');

    Auth::shouldReceive('user')->once()->andReturn((object) ['is_pro' => false]);
    $paidWorkspaceRequired = (new RequireProPlan())->handle($request, $next);
    expect($paidWorkspaceRequired->getStatusCode())->toBe(402)
        ->and($paidWorkspaceRequired->getData(true)['message'])
        ->toBe(trans('messages.workspace.pro_required'))
        ->not->toContain('Pro');
})->with(['en', 'he']);
