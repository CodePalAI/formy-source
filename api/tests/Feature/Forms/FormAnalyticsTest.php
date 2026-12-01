<?php

use App\Http\Resources\FormResource;

/** Connects forms.example.com to the workspace, as the workspace's domain settings would. */
function connectFormAnalyticsDomain($workspace): void
{
    config()->set('custom-domains.enabled', true);
    $workspace->forceFill(['custom_domains' => ['forms.example.com']])->save();
}

/**
 * Tests for form analytics feature
 */
describe('Form Analytics Validation', function () {
    it('can create form with valid meta pixel analytics', function () {
        $user = $this->actingAsBusinessUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->makeForm($user, $workspace, [
            'analytics' => [
                'provider' => 'meta_pixel',
                'tracking_id' => '1234567890123456',
            ],
        ]);
        $formData = (new FormResource($form))->toArray(request());

        $response = $this->postJson(route('open.forms.store', $formData))
            ->assertSuccessful()
            ->assertJson([
                'type' => 'success',
                'message' => 'Form created.',
            ]);

        $createdForm = \App\Models\Forms\Form::find($response->json('form.id'));
        expect($createdForm->analytics)->toBeArray();
        expect($createdForm->analytics['provider'])->toBe('meta_pixel');
        expect($createdForm->analytics['tracking_id'])->toBe('1234567890123456');
    });

    it('can create form with valid google analytics', function () {
        $user = $this->actingAsBusinessUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->makeForm($user, $workspace, [
            'analytics' => [
                'provider' => 'google_analytics',
                'tracking_id' => 'G-ABC123XYZ9',
            ],
        ]);
        $formData = (new FormResource($form))->toArray(request());

        $response = $this->postJson(route('open.forms.store', $formData))
            ->assertSuccessful()
            ->assertJson([
                'type' => 'success',
                'message' => 'Form created.',
            ]);

        $createdForm = \App\Models\Forms\Form::find($response->json('form.id'));
        expect($createdForm->analytics['provider'])->toBe('google_analytics');
        expect($createdForm->analytics['tracking_id'])->toBe('G-ABC123XYZ9');
    });

    it('can create form with valid gtm analytics', function () {
        $user = $this->actingAsBusinessUser();
        $workspace = $this->createUserWorkspace($user);
        connectFormAnalyticsDomain($workspace);
        $form = $this->makeForm($user, $workspace, [
            'custom_domain' => 'forms.example.com',
            'analytics' => [
                'provider' => 'gtm',
                'tracking_id' => 'GTM-ABC1234',
            ],
        ]);
        $formData = (new FormResource($form))->toArray(request());

        $response = $this->postJson(route('open.forms.store', $formData))
            ->assertSuccessful()
            ->assertJson([
                'type' => 'success',
                'message' => 'Form created.',
            ]);

        $createdForm = \App\Models\Forms\Form::find($response->json('form.id'));
        expect($createdForm->analytics['provider'])->toBe('gtm');
        expect($createdForm->analytics['tracking_id'])->toBe('GTM-ABC1234');
    });

    it('rejects tracking id with special characters', function () {
        $user = $this->actingAsBusinessUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->makeForm($user, $workspace, [
            'analytics' => [
                'provider' => 'meta_pixel',
                'tracking_id' => '<script>alert("xss")</script>',
            ],
        ]);
        $formData = (new FormResource($form))->toArray(request());

        $response = $this->postJson(route('open.forms.store', $formData))
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['analytics.tracking_id']);

        expect($response->json('errors')['analytics.tracking_id'][0])
            ->toBe('The analytics tracking ID may contain only Latin letters, numbers, hyphens, underscores, and dots.');
    });

    it('rejects tracking id with quotes', function () {
        $user = $this->actingAsBusinessUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->makeForm($user, $workspace, [
            'analytics' => [
                'provider' => 'google_analytics',
                'tracking_id' => 'G-123"onload="alert(1)',
            ],
        ]);
        $formData = (new FormResource($form))->toArray(request());

        $this->postJson(route('open.forms.store', $formData))
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['analytics.tracking_id']);
    });

    it('rejects tracking id with spaces', function () {
        $user = $this->actingAsBusinessUser();
        $workspace = $this->createUserWorkspace($user);
        connectFormAnalyticsDomain($workspace);
        $form = $this->makeForm($user, $workspace, [
            'custom_domain' => 'forms.example.com',
            'analytics' => [
                'provider' => 'gtm',
                'tracking_id' => 'GTM ABC1234',
            ],
        ]);
        $formData = (new FormResource($form))->toArray(request());

        $this->postJson(route('open.forms.store', $formData))
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['analytics.tracking_id']);
    });

    it('rejects tracking id exceeding max length', function () {
        $user = $this->actingAsBusinessUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->makeForm($user, $workspace, [
            'analytics' => [
                'provider' => 'meta_pixel',
                'tracking_id' => str_repeat('A', 51), // 51 characters, max is 50
            ],
        ]);
        $formData = (new FormResource($form))->toArray(request());

        $this->postJson(route('open.forms.store', $formData))
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['analytics.tracking_id']);
    });

    it('rejects invalid analytics provider', function () {
        $user = $this->actingAsBusinessUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->makeForm($user, $workspace, [
            'analytics' => [
                'provider' => 'invalid_provider',
                'tracking_id' => '12345',
            ],
        ]);
        $formData = (new FormResource($form))->toArray(request());

        $response = $this->postJson(route('open.forms.store', $formData))
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['analytics.provider']);

        expect($response->json('errors')['analytics.provider'][0])
            ->toBe('The selected analytics provider is unavailable. Choose a provider again, or clear the selection to turn analytics off.');
    });

    it('requires tracking id when provider is set', function () {
        $user = $this->actingAsBusinessUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->makeForm($user, $workspace, [
            'analytics' => [
                'provider' => 'meta_pixel',
                'tracking_id' => null,
            ],
        ]);
        $formData = (new FormResource($form))->toArray(request());

        $response = $this->postJson(route('open.forms.store', $formData))
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['analytics.tracking_id']);

        expect($response->json('errors')['analytics.tracking_id'][0])
            ->toBe('An analytics provider is selected, but its tracking ID is missing. Enter the ID from your account, or clear the provider to turn analytics off.');
    });

    it('ships the same actionable validation guidance in Hebrew', function () {
        $customMessages = trans('validation.custom', [], 'he');

        expect($customMessages['analytics.tracking_id']['required_if'])
            ->toBe('נבחרה מערכת אנליטיקה, אבל חסר מזהה מעקב. הזינו את המזהה מהחשבון שלכם או נקו את בחירת המערכת כדי לכבות אנליטיקה.');
        expect($customMessages['analytics.provider']['in'])
            ->toBe('מערכת האנליטיקה שנבחרה אינה זמינה. בחרו מערכת מחדש או נקו את הבחירה כדי לכבות אנליטיקה.');
    });

    it('allows empty analytics configuration', function () {
        $user = $this->actingAsBusinessUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->makeForm($user, $workspace, [
            'analytics' => [],
        ]);
        $formData = (new FormResource($form))->toArray(request());

        $this->postJson(route('open.forms.store', $formData))
            ->assertSuccessful()
            ->assertJson([
                'type' => 'success',
                'message' => 'Form created.',
            ]);
    });

    it('allows null analytics configuration', function () {
        $user = $this->actingAsBusinessUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->makeForm($user, $workspace, [
            'analytics' => null,
        ]);
        $formData = (new FormResource($form))->toArray(request());

        $this->postJson(route('open.forms.store', $formData))
            ->assertSuccessful()
            ->assertJson([
                'type' => 'success',
                'message' => 'Form created.',
            ]);
    });

    it('rejects an id outside its provider\'s shape', function (string $provider, string $trackingId) {
        $user = $this->actingAsBusinessUser();
        $workspace = $this->createUserWorkspace($user);
        connectFormAnalyticsDomain($workspace);
        $form = $this->makeForm($user, $workspace, [
            'custom_domain' => 'forms.example.com',
            'analytics' => ['provider' => $provider, 'tracking_id' => $trackingId],
        ]);
        $formData = (new FormResource($form))->toArray(request());

        $response = $this->postJson(route('open.forms.store', $formData))
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['analytics.tracking_id']);

        expect($response->json('errors')['analytics.tracking_id'][0])
            ->toBe(trans("validation.form_analytics.tracking_id_format.{$provider}"));
    })->with([
        'GA4 with an underscore and dots' => ['google_analytics', 'G-ABC_123.XYZ-789'],
        'a Universal Analytics id' => ['google_analytics', 'UA-12345-1'],
        'a short GA4 id' => ['google_analytics', 'G-ABC'],
        'a container id under Google Analytics' => ['google_analytics', 'GTM-ABC1234'],
        'a bare Google Ads prefix' => ['google_analytics', 'AW-'],
        'a Google tag id with a dot' => ['google_analytics', 'GT-ABC.1234'],
        'an unknown Google prefix' => ['google_analytics', 'GX-ABC1234'],
        'garbage' => ['google_analytics', 'not-an-id'],
        'a pixel id with letters' => ['meta_pixel', 'abc1234567'],
        'a short pixel id' => ['meta_pixel', '123456789'],
        'a long container id' => ['gtm', 'GTM-ABCDEFGHIJKLM'],
    ]);

    it('accepts every id gtag.js loads, trimmed and upper-cased', function (string $typed, string $stored) {
        $user = $this->actingAsBusinessUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->makeForm($user, $workspace, [
            'analytics' => ['provider' => 'google_analytics', 'tracking_id' => $typed],
        ]);
        $formData = (new FormResource($form))->toArray(request());

        $response = $this->postJson(route('open.forms.store', $formData))->assertSuccessful();

        expect(\App\Models\Forms\Form::find($response->json('form.id'))->analytics)
            ->toBe(['provider' => 'google_analytics', 'tracking_id' => $stored]);
    })->with([
        'a GA4 measurement id' => ['G-ABC123XYZ9', 'G-ABC123XYZ9'],
        'a Google tag id' => ['GT-ABCD1234', 'GT-ABCD1234'],
        'a Google Ads id' => ['AW-123456789', 'AW-123456789'],
        'a Google tag id in lower case with spaces' => [' gt-abcd1234 ', 'GT-ABCD1234'],
        'a Google Ads id in lower case with spaces' => ["\taw-123456789 ", 'AW-123456789'],
    ]);

    it('stores a GA4 id typed in lower case in its own shape', function () {
        $user = $this->actingAsBusinessUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->makeForm($user, $workspace, [
            'analytics' => ['provider' => 'google_analytics', 'tracking_id' => ' g-abc123xyz9 '],
        ]);
        $formData = (new FormResource($form))->toArray(request());

        $response = $this->postJson(route('open.forms.store', $formData))->assertSuccessful();

        expect(\App\Models\Forms\Form::find($response->json('form.id'))->analytics['tracking_id'])->toBe('G-ABC123XYZ9');
    });

    it('refuses Google Tag Manager on a form without a custom domain', function () {
        $user = $this->actingAsBusinessUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->makeForm($user, $workspace, [
            'custom_domain' => null,
            'analytics' => ['provider' => 'gtm', 'tracking_id' => 'GTM-ABC1234'],
        ]);
        $formData = (new FormResource($form))->toArray(request());

        $response = $this->postJson(route('open.forms.store', $formData))
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['analytics.provider']);

        expect($response->json('errors')['analytics.provider'][0])
            ->toBe(trans('validation.form_analytics.gtm_custom_domain_only'));
    });

    it('allows Google Tag Manager without a custom domain on a self-hosted instance that runs custom code', function () {
        config()->set('app.self_hosted', true);
        config()->set('opnform.custom_code.enable_self_hosted', true);
        $user = $this->actingAsBusinessUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->makeForm($user, $workspace, [
            'custom_domain' => null,
            'analytics' => ['provider' => 'gtm', 'tracking_id' => 'GTM-ABC1234'],
        ]);
        $formData = (new FormResource($form))->toArray(request());

        $this->postJson(route('open.forms.store', $formData))->assertSuccessful();
    });

    it('still saves other edits to a form whose stored analytics predate these rules', function (array $analytics) {
        config()->set('app.self_hosted', false);
        $user = $this->actingAsBusinessUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace, ['custom_domain' => null, 'analytics' => $analytics]);

        $form->title = 'A new title';
        $formData = (new FormResource($form))->toArray(request());

        $this->putJson(route('open.forms.update', $form->id), $formData, ['If-Match' => $formData['etag']])
            ->assertSuccessful();

        $form->refresh();
        expect($form->title)->toBe('A new title')
            ->and($form->analytics)->toBe($analytics);
    })->with([
        'Tag Manager without a custom domain' => [['provider' => 'gtm', 'tracking_id' => 'GTM-ABC1234']],
        'a Universal Analytics id' => [['provider' => 'google_analytics', 'tracking_id' => 'UA-12345-1']],
        'a short pixel id' => [['provider' => 'meta_pixel', 'tracking_id' => '12345']],
    ]);

    it('judges a changed Tag Manager setting even when one was stored before', function () {
        config()->set('app.self_hosted', false);
        $user = $this->actingAsBusinessUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace, [
            'custom_domain' => null,
            'analytics' => ['provider' => 'gtm', 'tracking_id' => 'GTM-ABC1234'],
        ]);

        $form->analytics = ['provider' => 'gtm', 'tracking_id' => 'GTM-XYZ9876'];
        $formData = (new FormResource($form))->toArray(request());

        $this->putJson(route('open.forms.update', $form->id), $formData, ['If-Match' => $formData['etag']])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['analytics.provider']);
    });

    it('can update form analytics', function () {
        $user = $this->actingAsBusinessUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace, [
            'analytics' => [
                'provider' => 'meta_pixel',
                'tracking_id' => '1234567890',
            ],
        ]);

        $form->analytics = [
            'provider' => 'google_analytics',
            'tracking_id' => 'G-NEWTRACKID',
        ];
        $formData = (new FormResource($form))->toArray(request());

        $this->putJson(route('open.forms.update', $form->id), $formData, ['If-Match' => $formData['etag']])
            ->assertSuccessful()
            ->assertJson([
                'type' => 'success',
                'message' => 'Form updated.',
            ]);

        $form->refresh();
        expect($form->analytics['provider'])->toBe('google_analytics');
        expect($form->analytics['tracking_id'])->toBe('G-NEWTRACKID');
    });
});

describe('Form Analytics Pro Feature Gating', function () {
    it('warns about unavailable analytics without claiming Pro on create and update', function (string $action) {
        $user = $this->actingAsUser(); // Free tier user
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace, [
            'analytics' => [
                'provider' => 'meta_pixel',
                'tracking_id' => '1234567890123456',
            ],
        ]);
        $formData = (new FormResource($form))->toArray(request());

        // Form is created with analytics (stored in DB), but response indicates cleaning will happen when shared
        $response = $action === 'create'
            ? $this->postJson(route('open.forms.store'), $formData)
            : $this->putJson(route('open.forms.update', $form), $formData, ['If-Match' => $formData['etag']]);
        $response->assertSuccessful();

        expect($response->json('message'))->toContain('some features you used are unavailable')
            ->not->toContain('Pro', 'Enterprise')
            ->and(collect($response->json('plan_strip_warnings'))->firstWhere('code', 'analytics')['target_plan'])
            ->toBe('basic');
    })->with(['create', 'update']);

    it('cleans analytics when public form is fetched for non-pro user', function () {
        $user = $this->actingAsUser(); // Free tier user
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace, [
            'analytics' => [
                'provider' => 'meta_pixel',
                'tracking_id' => '1234567890123456',
            ],
            'visibility' => 'public', // Must be public to be fetched via public endpoint
        ]);

        // Logout to access as guest (public form endpoint)
        $this->actingAsGuest();

        // Public endpoint cleans pro features
        $response = $this->getJson(route('forms.show', $form->slug))
            ->assertSuccessful();

        // Analytics should be cleaned (empty) in response
        expect($response->json('analytics'))->toBeEmpty();
    });

    it('preserves analytics when public form is fetched for pro user', function () {
        $user = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($user);
        connectFormAnalyticsDomain($workspace);
        $form = $this->createForm($user, $workspace, [
            'custom_domain' => 'forms.example.com',
            'analytics' => [
                'provider' => 'gtm',
                'tracking_id' => 'GTM-PROACC01',
            ],
            'visibility' => 'public',
        ]);

        // Logout to access as guest (public form endpoint)
        $this->actingAsGuest();

        // Public endpoint should preserve analytics for pro workspace
        $response = $this->getJson(route('forms.show', $form->slug))
            ->assertSuccessful();

        expect($response->json('analytics'))->toBeArray();
        expect($response->json('analytics.provider'))->toBe('gtm');
        expect($response->json('analytics.tracking_id'))->toBe('GTM-PROACC01');
    });

    it('serves only analytics the public page may load', function (?string $customDomain, array $stored, array $served) {
        config()->set('app.self_hosted', false);
        $user = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($user);
        connectFormAnalyticsDomain($workspace);
        $form = $this->createForm($user, $workspace, [
            'custom_domain' => $customDomain,
            'analytics' => $stored,
            'visibility' => 'public',
        ]);
        $this->actingAsGuest();

        $response = $this->getJson(route('forms.show', $form->slug))->assertSuccessful();

        expect($response->json('analytics'))->toBe($served);
        $form->refresh();
        expect($form->analytics)->toBe($stored);
    })->with([
        'Tag Manager without a custom domain' => [null, ['provider' => 'gtm', 'tracking_id' => 'GTM-ABC1234'], ['provider' => null, 'tracking_id' => null]],
        'a container id under Google Analytics without a custom domain' => [null, ['provider' => 'google_analytics', 'tracking_id' => 'GTM-ABC1234'], ['provider' => null, 'tracking_id' => null]],
        'a container id under Google Analytics with a custom domain' => ['forms.example.com', ['provider' => 'google_analytics', 'tracking_id' => 'GTM-ABC1234'], ['provider' => 'gtm', 'tracking_id' => 'GTM-ABC1234']],
        'a Universal Analytics id' => [null, ['provider' => 'google_analytics', 'tracking_id' => 'UA-12345-1'], ['provider' => null, 'tracking_id' => null]],
        'a short pixel id' => [null, ['provider' => 'meta_pixel', 'tracking_id' => '12345'], ['provider' => null, 'tracking_id' => null]],
        'a GA4 id stored in lower case' => [null, ['provider' => 'google_analytics', 'tracking_id' => 'g-abc123xyz9'], ['provider' => 'google_analytics', 'tracking_id' => 'G-ABC123XYZ9']],
        'a Google tag id' => [null, ['provider' => 'google_analytics', 'tracking_id' => 'GT-ABCD1234'], ['provider' => 'google_analytics', 'tracking_id' => 'GT-ABCD1234']],
        'a Google Ads id stored in lower case with spaces' => [null, ['provider' => 'google_analytics', 'tracking_id' => ' aw-123456789 '], ['provider' => 'google_analytics', 'tracking_id' => 'AW-123456789']],
        'a Google id with an unknown prefix' => [null, ['provider' => 'google_analytics', 'tracking_id' => 'GX-ABC1234'], ['provider' => null, 'tracking_id' => null]],
        'a pixel id' => [null, ['provider' => 'meta_pixel', 'tracking_id' => '1234567890123456'], ['provider' => 'meta_pixel', 'tracking_id' => '1234567890123456']],
    ]);

    it('leaves one trace, by reason and form id only, when the public page goes without its analytics', function () {
        config()->set('app.self_hosted', false);
        \Illuminate\Support\Facades\Cache::flush();
        $user = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($user);
        connectFormAnalyticsDomain($workspace);
        $dropped = $this->createForm($user, $workspace, [
            'custom_domain' => null,
            'analytics' => ['provider' => 'gtm', 'tracking_id' => 'GTM-ABC1234'],
            'visibility' => 'public',
        ]);
        $kept = $this->createForm($user, $workspace, [
            'custom_domain' => null,
            'analytics' => ['provider' => 'google_analytics', 'tracking_id' => 'G-ABC123XYZ9'],
            'visibility' => 'public',
        ]);
        $this->actingAsGuest();
        \Illuminate\Support\Facades\Log::spy();

        $this->getJson(route('forms.show', $dropped->slug))->assertSuccessful();
        $this->getJson(route('forms.show', $dropped->slug))->assertSuccessful();
        $this->getJson(route('forms.show', $kept->slug))->assertSuccessful();

        $traces = [];
        \Illuminate\Support\Facades\Log::shouldHaveReceived('warning')->withArgs(function ($message, $context = []) use (&$traces) {
            if (str_starts_with((string) $message, 'PublicFormFeatureDropped:')) {
                $traces[] = $context;
            }

            return true;
        });
        expect($traces)->toBe([[
            'event' => 'PublicFormFeatureDropped',
            'form_id' => $dropped->id,
            'reasons' => ['analytics_domain'],
        ]]);
    });

    it('preserves analytics in database for non-pro users', function () {
        $user = $this->actingAsUser(); // Free tier user
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace, [
            'analytics' => [
                'provider' => 'meta_pixel',
                'tracking_id' => '1234567890123456',
            ],
        ]);

        // Re-fetch from DB to verify it's persisted (cleaning only affects response, not storage)
        $form->refresh();
        expect($form->analytics)->toBeArray();
        expect($form->analytics['provider'])->toBe('meta_pixel');
        expect($form->analytics['tracking_id'])->toBe('1234567890123456');
    });
});

it('keeps the prefix of a Hebrew id-format message readable in right-to-left text', function () {
    $messages = trans('validation.form_analytics.tracking_id_format', [], 'he');

    expect($messages['google_analytics'])->toContain("בקידומת G-\u{200E},")
        ->and($messages['google_analytics'])->toContain("(GT-\u{200E})")->toContain("(AW-\u{200E})")
        ->and($messages['gtm'])->toContain("בקידומת GTM-\u{200E},");
});
