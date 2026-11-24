<?php

use App\Models\Forms\Form;
use App\Services\Evidence\Admission\CustomCodeTrigger;

/*
| Evidence admission reads whether customer code runs from the same rule the
| runtime uses (FormCustomDomainPolicy), so the evidence profile never claims
| more protection than the page has.
*/

function triggerForm(array $attributes = []): Form
{
    $user = test()->createProUser();
    $workspace = test()->createUserWorkspace($user);

    return test()->createForm($user, $workspace, $attributes + ['custom_domain' => null]);
}

beforeEach(function (): void {
    config([
        'app.self_hosted' => true,
        'opnform.custom_code.enable_self_hosted' => false,
        'formy.allow_public_registration' => false,
    ]);
});

it('counts form JS as running on a self-hosted instance that allows custom code, with no domain', function (): void {
    config(['opnform.custom_code.enable_self_hosted' => true]);

    expect(app(CustomCodeTrigger::class)->evaluate(triggerForm(['custom_code' => '<script>x()</script>']))['js'])->toBeTrue();
});

it('does not count form JS without a domain when the instance does not allow custom code', function (): void {
    expect(app(CustomCodeTrigger::class)->evaluate(triggerForm(['custom_code' => '<script>x()</script>']))['js'])->toBeFalse();
});

it('never counts the hosted service as a self-hosted instance that runs custom code', function (): void {
    config(['opnform.custom_code.enable_self_hosted' => true, 'formy.allow_public_registration' => true]);

    expect(app(CustomCodeTrigger::class)->evaluate(triggerForm(['custom_code' => '<script>x()</script>']))['js'])->toBeFalse()
        ->and(\App\Service\Forms\FormCustomDomainPolicy::selfHostedRunsCustomCode())->toBeFalse();
});
