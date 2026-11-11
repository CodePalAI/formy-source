<?php

use App\Events\Forms\FormSubmitted;
use App\Exceptions\PlanLimitException;
use App\Integrations\Handlers\MorningIntegration;
use App\Listeners\Forms\NotifyFormSubmission;
use App\Models\Forms\FormSubmission;
use App\Models\Integration\FormIntegration;
use App\Service\Morning\MorningAvailability;
use App\Service\Morning\MorningUnavailableException;
use App\Service\Plans\PlanPolicy;

/*
|--------------------------------------------------------------------------
| Morning (חשבונית ירוקה) availability gate
|--------------------------------------------------------------------------
|
| Morning issues fiscal documents that cannot be edited or deleted once
| created. Every test here pins one way the integration must stay off for
| someone who did not buy it, or must refuse to run through the duplicate-
| prone generic runner.
|
*/

it('enables the morning plan feature from Business up', function () {
    expect(PlanPolicy::feature('free', MorningAvailability::FEATURE))->toBeFalse()
        ->and(PlanPolicy::feature('lite', MorningAvailability::FEATURE))->toBeFalse()
        ->and(PlanPolicy::feature('basic', MorningAvailability::FEATURE))->toBeTrue()
        ->and(PlanPolicy::feature('pro', MorningAvailability::FEATURE))->toBeTrue()
        ->and(PlanPolicy::feature('enterprise', MorningAvailability::FEATURE))->toBeTrue()
        ->and(PlanPolicy::minimumTierForFeature(MorningAvailability::FEATURE))->toBe('basic');
});

it('defaults the morning kill switch to off', function () {
    // The shipped default must be off: turning this on is a deliberate act.
    expect((bool) (require base_path('config/morning.php'))['enabled'])->toBeFalse();
});

it('drops morning from the integration registry while the kill switch is off', function () {
    config(['morning.enabled' => false]);

    expect(FormIntegration::getAllIntegrations())->not->toHaveKey('morning')
        ->and(FormIntegration::getIntegration('morning'))->toBeNull();

    config(['morning.enabled' => true]);

    expect(FormIntegration::getAllIntegrations())->toHaveKey('morning')
        ->and(FormIntegration::getIntegration('morning'))->not->toBeNull();
});

it('keeps ungated integrations in the registry regardless of the morning flag', function () {
    config(['morning.enabled' => false]);

    expect(FormIntegration::getAllIntegrations())
        ->toHaveKeys(['email', 'slack', 'webhook', 'google_sheets']);
});

it('refuses availability on a self-hosted style install even though the tier resolves to enterprise', function () {
    // The trap this guards: PlanPolicy resolves EVERY workspace to enterprise
    // when pricing is disabled, so the plan feature alone reads true here.
    config(['formy.pricing_enabled' => false, 'morning.enabled' => false]);

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    expect(PlanPolicy::tierForWorkspace($workspace))->toBe('enterprise')
        ->and(MorningAvailability::planAllows($workspace))->toBeTrue()
        ->and(MorningAvailability::isAvailable($workspace))->toBeFalse();

    expect(fn () => MorningAvailability::assertAvailable($workspace))
        ->toThrow(MorningUnavailableException::class);
});

it('blocks a paid workspace below Business with an upgrade prompt', function () {
    config(['morning.enabled' => true]);

    $user = $this->actingAsTierUser('lite');
    $workspace = $this->createUserWorkspace($user);

    expect(MorningAvailability::deploymentEnabled())->toBeTrue()
        ->and(MorningAvailability::isAvailable($workspace))->toBeFalse();

    try {
        MorningAvailability::assertAvailable($workspace);
        $this->fail('Expected a plan-limit denial for a workspace below Business.');
    } catch (PlanLimitException $e) {
        expect($e->limitCode)->toBe('morning_integration')
            ->and($e->feature)->toBe(MorningAvailability::FEATURE)
            ->and($e->targetPlan)->toBe('basic');
    }
});

it('allows an Unlimited workspace once the kill switch is on', function () {
    config(['morning.enabled' => true]);

    $user = $this->actingAsEnterpriseUser();
    $workspace = $this->createUserWorkspace($user);

    expect(MorningAvailability::isAvailable($workspace))->toBeTrue();

    MorningAvailability::assertAvailable($workspace);
});

it('inherits the legacy-subscription grandfather, which only the allowlist contains', function () {
    // PlanPolicy::resolveUserTier grandfathers an active subscription whose
    // product id maps to no configured tier all the way up to `enterprise`.
    // That is deliberate for feature access, but it means "Unlimited" is a
    // wider set than "bought Unlimited". Pinned here so the pilot allowlist is
    // understood as the thing that actually bounds who can issue documents.
    config(['morning.enabled' => true]);

    $user = $this->createUser();
    $subscription = $user->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => \Illuminate\Support\Str::random(),
        'status' => 'active',
    ]);
    $subscription->items()->create([
        'product_id' => \Illuminate\Support\Str::random(),
        'price_id' => \Illuminate\Support\Str::random(),
        'status' => 'active',
        'quantity' => 1,
    ]);
    $user->flush();
    $workspace = $this->createUserWorkspace($user);

    expect(PlanPolicy::tierForWorkspace($workspace))->toBe('enterprise')
        ->and(MorningAvailability::isAvailable($workspace))->toBeTrue();

    config(['morning.workspace_allowlist' => [$workspace->id + 1]]);
    expect(MorningAvailability::isAvailable($workspace))->toBeFalse();
});

it('honours the pilot allowlist', function () {
    config(['morning.enabled' => true]);

    $user = $this->actingAsEnterpriseUser();
    $workspace = $this->createUserWorkspace($user);

    config(['morning.workspace_allowlist' => [$workspace->id + 1]]);
    expect(MorningAvailability::workspaceAllowlisted($workspace))->toBeFalse()
        ->and(MorningAvailability::isAvailable($workspace))->toBeFalse();

    config(['morning.workspace_allowlist' => [$workspace->id]]);
    expect(MorningAvailability::workspaceAllowlisted($workspace))->toBeTrue()
        ->and(MorningAvailability::isAvailable($workspace))->toBeTrue();

    config(['morning.workspace_allowlist' => []]);
    expect(MorningAvailability::workspaceAllowlisted($workspace))->toBeTrue();
});

it('rejects an API attempt to configure morning on a workspace below Business', function () {
    config(['morning.enabled' => true]);

    $user = $this->actingAsTierUser('lite');
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->postJson(route('open.forms.integrations.create', $form->id), [
        'status' => 'active',
        'integration_id' => 'morning',
        'logic' => null,
        'data' => ['connection_id' => 1, 'document_type' => 305],
    ])
        ->assertStatus(403)
        ->assertJson([
            'type' => 'plan_limit',
            'code' => 'morning_integration',
            'target_plan' => 'basic',
        ]);

    expect(FormIntegration::where('form_id', $form->id)->count())->toBe(0);
});

it('rejects an API attempt to configure morning while the kill switch is off', function () {
    config(['morning.enabled' => false]);

    $user = $this->actingAsEnterpriseUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    // The registry no longer contains the id at all, so the request never
    // reaches a plan check — it fails as an unknown integration.
    $this->postJson(route('open.forms.integrations.create', $form->id), [
        'status' => 'active',
        'integration_id' => 'morning',
        'logic' => null,
        'data' => ['connection_id' => 1, 'document_type' => 305],
    ]);

    expect(FormIntegration::where('form_id', $form->id)->count())->toBe(0);
});

it('restricts configurable document types to the non-payment set', function () {
    config(['morning.enabled' => true]);

    $user = $this->actingAsEnterpriseUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    // 320/400 carry payment rows and are deliberately out of V1.
    $this->postJson(route('open.forms.integrations.create', $form->id), [
        'status' => 'active',
        'integration_id' => 'morning',
        'logic' => null,
        'data' => ['connection_id' => 1, 'document_type' => 320],
    ])->assertStatus(422);

    expect(FormIntegration::where('form_id', $form->id)->count())->toBe(0);
});

it('never runs morning through the duplicate-prone generic submission runner', function () {
    config(['morning.enabled' => true]);

    $user = $this->actingAsEnterpriseUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $integration = FormIntegration::create([
        'form_id' => $form->id,
        'status' => FormIntegration::STATUS_ACTIVE,
        'integration_id' => 'morning',
        'data' => ['connection_id' => 1, 'document_type' => 305],
        'logic' => [],
    ]);

    $submission = $form->submissions()->create([
        'form_id' => $form->id,
        'data' => [],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    // The generic runner must skip it entirely: no handler run, and therefore
    // no integration event recorded either way.
    (new NotifyFormSubmission())->handle(
        new FormSubmitted($form, ['submission_id' => $submission->id])
    );

    expect($integration->events()->count())->toBe(0);
});

it('throws rather than issuing a document if the generic handler is ever invoked', function () {
    config(['morning.enabled' => true]);

    $user = $this->actingAsEnterpriseUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $integration = FormIntegration::create([
        'form_id' => $form->id,
        'status' => FormIntegration::STATUS_ACTIVE,
        'integration_id' => 'morning',
        'data' => ['connection_id' => 1, 'document_type' => 305],
        'logic' => [],
    ]);

    $handler = new MorningIntegration(
        new FormSubmitted($form, ['submission_id' => 1]),
        $integration,
        FormIntegration::getIntegration('morning'),
    );

    expect(fn () => $handler->handle())->toThrow(LogicException::class);
});

it('propagates the kill switch to the client feature-flag payload', function () {
    config(['morning.enabled' => false]);
    $this->getJson(route('content.feature-flags'))
        ->assertSuccessful()
        ->assertJsonPath('integrations.morning', false);

    config(['morning.enabled' => true]);
    $this->getJson(route('content.feature-flags'))
        ->assertSuccessful()
        ->assertJsonPath('integrations.morning', true);
});
