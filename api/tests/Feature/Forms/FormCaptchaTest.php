<?php

use App\Service\Forms\CaptchaConfig;
use Illuminate\Log\Events\MessageLogged;
use Illuminate\Support\Facades\Event;

beforeEach(function () {
    config([
        'services.h_captcha.site_key' => 'h-site-key',
        'services.h_captcha.secret_key' => 'h-secret-key',
        'services.re_captcha.site_key' => 're-site-key',
        'services.re_captcha.secret_key' => 're-secret-key',
    ]);
});

it('create form with hcaptcha and raise validation issue', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'use_captcha' => true,
        'captcha_provider' => 'hcaptcha',
    ]);

    $this->postJson(route('forms.answer', $form->slug), [])
        ->assertStatus(422)
        ->assertJson([
            'message' => 'Please complete the captcha.',
            'errors' => [
                'h-captcha-response' => [
                    'Please complete the captcha.',
                ],
            ],
        ]);
});

it('create form with recaptcha and raise validation issue', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'use_captcha' => true,
        'captcha_provider' => 'recaptcha',
    ]);

    $this->postJson(route('forms.answer', $form->slug), [])
        ->assertStatus(422)
        ->assertJson([
            'message' => 'Please complete the captcha.',
            'errors' => [
                'g-recaptcha-response' => [
                    'Please complete the captcha.',
                ],
            ],
        ]);
});

/**
 * Without a secret key the API cannot verify a token, so every submission
 * would be rejected - including correctly solved ones - while blocking no bot
 * the form was not already blocking. The form must stay submittable.
 */
it('does not demand a captcha token when the provider cannot be verified', function ($provider, $field) {
    config([
        'services.h_captcha.secret_key' => null,
        'services.re_captcha.secret_key' => null,
    ]);

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'use_captcha' => true,
        'captcha_provider' => $provider,
    ]);

    $this->postJson(route('forms.answer', $form->slug), [])
        ->assertJsonMissingPath("errors.$field");
})->with([
    ['recaptcha', 'g-recaptcha-response'],
    ['hcaptcha', 'h-captcha-response'],
]);

it('still enforces the captcha when only the API site key is missing', function () {
    config(['services.re_captcha.site_key' => null]);

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'use_captcha' => true,
        'captcha_provider' => 'recaptcha',
    ]);

    $this->postJson(route('forms.answer', $form->slug), [])
        ->assertStatus(422)
        ->assertJsonPath('errors.g-recaptcha-response.0', 'Please complete the captcha.');
});

it('serves the site key to the respondent so the widget can always render', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'use_captcha' => true,
        'captcha_provider' => 'recaptcha',
    ]);

    $this->getJson(route('forms.show', $form->slug))
        ->assertSuccessful()
        ->assertJsonPath('captcha_site_keys.recaptcha', 're-site-key')
        ->assertJsonPath('captcha_site_keys.hcaptcha', 'h-site-key');
});

it('does not serve a site key for a provider it cannot verify', function () {
    config(['services.re_captcha.secret_key' => null]);

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'use_captcha' => true,
        'captcha_provider' => 'recaptcha',
    ]);

    $this->getJson(route('forms.show', $form->slug))
        ->assertSuccessful()
        ->assertJsonMissingPath('captcha_site_keys.recaptcha')
        ->assertJsonPath('captcha_site_keys.hcaptcha', 'h-site-key');
});

it('logs a loud warning when a captcha is enforced but no site key can be served', function () {
    config(['services.re_captcha.site_key' => null]);

    $messages = [];
    Event::listen(MessageLogged::class, function (MessageLogged $event) use (&$messages) {
        $messages[] = $event;
    });

    CaptchaConfig::warnIfUnrenderable('recaptcha', 'health-declaration');

    $warning = collect($messages)->firstWhere('level', 'warning');

    expect($warning)->not->toBeNull()
        ->and($warning->message)->toContain('no site key is configured')
        ->and($warning->context['missing_env'])->toBe('RE_CAPTCHA_SITE_KEY')
        ->and($warning->context['form'])->toBe('health-declaration');
});

it('stays quiet when the captcha can both be verified and rendered', function () {
    $messages = [];
    Event::listen(MessageLogged::class, function (MessageLogged $event) use (&$messages) {
        $messages[] = $event;
    });

    CaptchaConfig::warnIfUnrenderable('recaptcha', 'health-declaration');

    expect(collect($messages)->firstWhere('level', 'warning'))->toBeNull();
});
