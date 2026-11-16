<?php

use App\Exceptions\PlanLimitException;
use App\Service\Payments\PaymentsAvailability;
use App\Service\Payments\PaymentsUnavailableException;
use App\Service\Plans\PlanPolicy;

/*
|--------------------------------------------------------------------------
| Who can take payments in forms
|--------------------------------------------------------------------------
|
| Off for everyone until the kill switch is on. Then allowlisted (staff and
| pilot) workspaces first, and every workspace on Lite and up once the
| customer switch is on. Nothing a customer can buy turns on a switch that
| is off, so "off" is a 404, not an upgrade prompt.
|
*/

it('sells payments from Lite up', function () {
    expect(PlanPolicy::feature('free', PlanPolicy::FORM_PAYMENTS_FEATURE))->toBeFalse()
        ->and(PlanPolicy::feature('lite', PlanPolicy::FORM_PAYMENTS_FEATURE))->toBeTrue()
        ->and(PlanPolicy::feature('basic', PlanPolicy::FORM_PAYMENTS_FEATURE))->toBeTrue()
        ->and(PlanPolicy::feature('pro', PlanPolicy::FORM_PAYMENTS_FEATURE))->toBeTrue()
        ->and(PlanPolicy::feature('enterprise', PlanPolicy::FORM_PAYMENTS_FEATURE))->toBeTrue()
        ->and(PlanPolicy::minimumTierForFeature(PlanPolicy::FORM_PAYMENTS_FEATURE))->toBe('lite');
});

it('is off for an Unlimited workspace while the kill switch is off, even when allowlisted', function () {
    $user = $this->createEnterpriseUser();
    $workspace = $this->createUserWorkspace($user);
    config([
        'payments.cardcom.enabled' => false,
        'payments.cardcom.customers_enabled' => true,
        'payments.cardcom.workspace_allowlist' => [$workspace->id],
    ]);

    expect(PaymentsAvailability::stateFor($workspace))->toBe(PaymentsAvailability::STATE_OFF)
        ->and(PaymentsAvailability::launchedForCustomers())->toBeFalse();
});

it('opens only to allowlisted workspaces before launch, whatever their plan', function () {
    $free = $this->createUserWorkspace($this->createUser());
    $unlimited = $this->createUserWorkspace($this->createEnterpriseUser());
    config([
        'payments.cardcom.enabled' => true,
        'payments.cardcom.customers_enabled' => false,
        'payments.cardcom.workspace_allowlist' => [$free->id],
    ]);

    expect(PaymentsAvailability::stateFor($free))->toBe(PaymentsAvailability::STATE_AVAILABLE)
        ->and(PaymentsAvailability::stateFor($unlimited))->toBe(PaymentsAvailability::STATE_OFF)
        ->and(PaymentsAvailability::launchedForCustomers())->toBeFalse();
});

it('asks a Free workspace to upgrade once launched, and lets Lite in', function () {
    config(['payments.cardcom.enabled' => true, 'payments.cardcom.customers_enabled' => true]);

    $free = $this->createUserWorkspace($this->createUser());
    $lite = $this->createUserWorkspace($this->createUserOnTier('lite'));

    expect(PaymentsAvailability::stateFor($free))->toBe(PaymentsAvailability::STATE_PLAN_REQUIRED)
        ->and(PaymentsAvailability::requiresPlanUpgrade($free))->toBeTrue()
        ->and(PaymentsAvailability::stateFor($lite))->toBe(PaymentsAvailability::STATE_AVAILABLE)
        ->and(PaymentsAvailability::launchedForCustomers())->toBeTrue();
});

it('answers off with a 404 the client already understands', function () {
    $workspace = $this->createUserWorkspace($this->createEnterpriseUser());

    try {
        PaymentsAvailability::assertAvailable($workspace);
        $this->fail('Expected payments to be unavailable.');
    } catch (PaymentsUnavailableException $e) {
        $response = $e->render(request());

        expect($response->getStatusCode())->toBe(404)
            ->and($response->getData(true))->toMatchArray([
                'type' => 'integration_unavailable',
                'integration_id' => 'cardcom',
            ])
            ->and($response->getData(true)['message'])->toBe(__('messages.payments.unavailable'))
            ->and(__('messages.payments.unavailable'))->not->toBe('messages.payments.unavailable');
    }
});

it('answers a missing plan with the upgrade prompt for Lite', function () {
    config(['payments.cardcom.enabled' => true, 'payments.cardcom.customers_enabled' => true]);
    $workspace = $this->createUserWorkspace($this->createUser());

    try {
        PaymentsAvailability::assertAvailable($workspace);
        $this->fail('Expected a plan-limit denial.');
    } catch (PlanLimitException $e) {
        expect($e->limitCode)->toBe('form_payments')
            ->and($e->feature)->toBe('form_payments')
            ->and($e->targetPlan)->toBe('lite');
    }
});

it('keeps the shared test terminal to staff and listed testers', function () {
    config([
        'opnform.admin_emails' => ['admin@formy.test'],
        'opnform.moderator_emails' => ['moderator@formy.test'],
    ]);
    $admin = $this->createUser(['email' => 'admin@formy.test']);
    $moderator = $this->createUser(['email' => 'moderator@formy.test']);
    $tester = $this->createUser();
    $customer = $this->createUser();
    config(['payments.cardcom.test_terminal_user_ids' => [$tester->id]]);

    expect(PaymentsAvailability::canUseTestTerminal(null))->toBeFalse()
        ->and(PaymentsAvailability::canUseTestTerminal($admin))->toBeTrue()
        ->and(PaymentsAvailability::canUseTestTerminal($moderator))->toBeTrue()
        ->and(PaymentsAvailability::canUseTestTerminal($tester))->toBeTrue()
        ->and(PaymentsAvailability::canUseTestTerminal($customer))->toBeFalse();
});

it('does not trust a staff address nobody verified', function () {
    config(['opnform.admin_emails' => ['admin@formy.test']]);
    $unverified = $this->createUser(['email' => 'admin@formy.test', 'email_verified_at' => null]);

    expect(PaymentsAvailability::canUseTestTerminal($unverified))->toBeFalse();
});

it('recognizes the shared test terminal however it is written', function () {
    expect(PaymentsAvailability::isTestTerminal(1000))->toBeTrue()
        ->and(PaymentsAvailability::isTestTerminal('1000'))->toBeTrue()
        ->and(PaymentsAvailability::isTestTerminal('01000'))->toBeTrue()
        ->and(PaymentsAvailability::isTestTerminal('123456'))->toBeFalse()
        ->and(PaymentsAvailability::isTestTerminal('1000x'))->toBeFalse();
});
