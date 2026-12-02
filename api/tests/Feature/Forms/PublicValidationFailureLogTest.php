<?php

use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;

// A refused public submission or audit beacon leaves one line in the log,
// naming the form, the field keys and the rules that failed, never a value.

function requiredEmailForm($test)
{
    $user = $test->actingAsUser();
    $form = $test->createForm($user, $test->createUserWorkspace($user), [
        'properties' => [
            ['id' => 'contact_email', 'name' => 'Email', 'type' => 'email', 'hidden' => false, 'required' => true],
        ],
    ]);
    auth()->logout();

    return $form;
}

beforeEach(function () {
    Cache::flush();
});

it('logs a refused submission with its form, fields and rule names only', function () {
    $form = requiredEmailForm($this);
    Log::spy();

    $this->postJson(route('forms.answer', $form->slug), ['contact_email' => 'typed-secret-value'])
        ->assertStatus(422);

    Log::shouldHaveReceived('warning')->withArgs(function ($message, $context) use ($form) {
        if (! str_starts_with($message, 'PublicValidationFailed:')) {
            return false;
        }
        expect($context['route'])->toBe('forms.answer')
            ->and($context['form_id'])->toBe($form->id)
            ->and($context['fields'])->toBe(['contact_email'])
            ->and($context['rules']['contact_email'])->toContain('Email')
            ->and(json_encode($context))->not->toContain('typed-secret-value')
            ->and(json_encode($context))->not->toContain($form->slug);

        return true;
    })->once();
});

it('logs the same failure once every ten minutes', function () {
    $form = requiredEmailForm($this);
    Log::spy();

    foreach (range(1, 3) as $attempt) {
        $this->postJson(route('forms.answer', $form->slug), ['contact_email' => "not-an-email-{$attempt}"])->assertStatus(422);
    }
    $this->postJson(route('forms.answer', $form->slug), [])->assertStatus(422);

    $logged = 0;
    Log::shouldHaveReceived('warning')->withArgs(function ($message) use (&$logged) {
        if (str_starts_with($message, 'PublicValidationFailed:')) {
            $logged++;
        }

        return true;
    });
    // Three typos are one shape, a missing answer is another.
    expect($logged)->toBe(2);
});

it('leaves precognitive checks out', function () {
    $form = requiredEmailForm($this);
    Log::spy();

    $this->withHeaders(['Precognition' => 'true', 'Precognition-Validate-Only' => 'contact_email'])
        ->postJson(route('forms.answer', $form->slug), ['contact_email' => 'not-an-email'])
        ->assertStatus(422);

    Log::shouldNotHaveReceived('warning', fn ($message) => str_starts_with((string) $message, 'PublicValidationFailed:'));
});

it('logs a refused audit beacon', function () {
    config(['audit.enabled' => true, 'audit.tracking.enabled' => true]);
    Log::spy();

    $this->postJson('/audit/events', [])->assertStatus(422);

    Log::shouldHaveReceived('warning')->withArgs(fn ($message, $context = []) => str_starts_with($message, 'PublicValidationFailed:')
        && $context['route'] === 'audit.track'
        && $context['form_id'] === null
        && in_array('event', $context['fields'], true))->once();
});
