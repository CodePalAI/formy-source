<?php

use App\Models\Forms\FormSubmission;
use App\Models\Integration\FormIntegration;
use App\Notifications\Forms\FormEmailNotification;
use App\Service\Plans\PlanPolicy;
use Illuminate\Http\Client\Request as HttpRequest;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Storage;

it('qualifies independent unsigned leads and captures the configured handoff boundary', function (string $tier) {
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
        'formy.managed_mail_transport' => true,
        'pdf.enabled' => false,
        'queue.default' => 'sync',
    ]);
    Mail::fake();
    Notification::fake();
    Storage::fake('local');
    Http::preventStrayRequests();
    $webhookUrl = 'https://93.184.216.34/typeform-lead-fixture';
    // Capture the app's outbound payload, not a real CRM or delivered email.
    Http::fake([$webhookUrl => Http::sequence()
        ->push(['received_by_fixture' => true])
        ->push(['received_by_fixture' => true])
        ->push(['fixture_error' => 'receiver unavailable'], 500)]);

    $owner = $this->createUser(['email' => "typeform-owner-$tier@business.test"]);
    $tier === 'free' ? $this->actingAsUser($owner) : $this->actingAsTierUser($tier, $owner);
    $workspace = $this->createUserWorkspace($owner);
    $ready = [
        'identifier' => 'ready',
        'value' => [
            'operator' => 'is_checked',
            'property_meta' => ['id' => 'ready', 'type' => 'checkbox'],
        ],
    ];
    $qualification = [
        'operatorIdentifier' => 'and',
        'children' => [
            $ready,
            [
                'identifier' => 'budget',
                'value' => [
                    'operator' => 'greater_than_or_equal_to',
                    'property_meta' => ['id' => 'budget', 'type' => 'number'],
                    'value' => 5000,
                ],
            ],
            [
                'identifier' => 'timing',
                'value' => [
                    'operator' => 'equals',
                    'property_meta' => ['id' => 'timing', 'type' => 'select'],
                    'value' => 'בתוך 30 יום',
                ],
            ],
        ],
    ];
    $conditionalField = [
        'hidden' => true,
        'required' => false,
        'logic' => ['conditions' => $ready, 'actions' => ['show-block', 'require-answer']],
    ];
    $form = $this->createForm($owner, $workspace, [
        'layout_rtl' => true,
        'properties' => [
            ['id' => 'name', 'name' => 'שם / Name', 'type' => 'text', 'required' => true],
            ['id' => 'email', 'name' => 'Email', 'type' => 'email', 'required' => true],
            ['id' => 'company', 'name' => 'חברה', 'type' => 'text', 'required' => true],
            ['id' => 'request', 'name' => 'צורך', 'type' => 'text', 'required' => true],
            ['id' => 'role', 'name' => 'תפקיד', 'type' => 'text'],
            ['id' => 'ready', 'name' => 'מעוניינים בהצעה כעת', 'type' => 'checkbox'],
            ['id' => 'budget', 'name' => 'תקציב', 'type' => 'number', ...$conditionalField],
            [
                'id' => 'timing', 'name' => 'מועד', 'type' => 'select',
                'select' => ['options' => [
                    ['id' => 'soon', 'name' => 'בתוך 30 יום'],
                    ['id' => 'later', 'name' => 'מאוחר יותר'],
                ]],
                ...$conditionalField,
            ],
        ],
    ]);
    expect($form->properties)->toHaveCount(8)
        ->and($form->signingSteps()->count())->toBe(0)
        ->and($form->hasFeature('remove_branding'))->toBe($tier !== 'free')
        ->and($form->hasFeature('analytics'))->toBe($tier === 'basic');

    $destination = $tier === 'free' ? $owner->email : 'sales@business.test';
    foreach ([
        ['integration_id' => 'email', 'data' => [
            'send_to' => $destination,
            'sender_name' => 'Lead trial',
            'subject' => 'Qualified inquiry',
            'email_content' => 'Review the request before contacting this lead.',
            'include_submission_data' => true,
            'include_hidden_fields_submission_data' => true,
        ]],
        ['integration_id' => 'webhook', 'data' => ['webhook_url' => $webhookUrl]],
    ] as $integration) {
        $this->postJson(route('open.forms.integrations.create', $form), [
            ...$integration, 'status' => 'active', 'logic' => $qualification,
        ])->assertSuccessful();
    }

    $stats = $this->getJson(route('open.workspaces.form.stats-details', [$workspace, $form]));
    $tier === 'basic'
        ? $stats->assertSuccessful()->assertJsonStructure(['views', 'submissions', 'completion_rate', 'meta_stats'])
        : $stats->assertForbidden();

    $this->actingAsGuest();
    $this->assertGuest();
    $base = [
        'name' => 'דנה לוי / Dana Levi',
        'email' => 'lead-first@business.test',
        'company' => 'Sample Agency',
        'request' => 'Landing page campaign',
        'role' => 'Marketing',
        'ready' => true,
    ];
    $this->postJson(route('forms.answer', $form->slug), $base + ['expected_form_revision' => $form->definition_revision])
        ->assertUnprocessable()->assertJsonValidationErrors(['budget', 'timing']);
    expect($form->submissions()->count())->toBe(0);
    Http::assertNothingSent();
    Notification::assertNothingSent();

    $cases = [
        [
            'email' => 'lead-first@business.test', 'ready' => true,
            'budget' => 6000, 'timing' => 'בתוך 30 יום',
            'tracking_parameters' => ['utm_source' => 'trial', 'utm_campaign' => 'lead-check'],
        ],
        ['email' => 'lead-exploring@business.test', 'ready' => false],
        ['email' => 'lead-low@business.test', 'ready' => true, 'budget' => 4999, 'timing' => 'בתוך 30 יום'],
        ['email' => 'lead-later@business.test', 'ready' => true, 'budget' => 6000, 'timing' => 'מאוחר יותר'],
        ['email' => 'lead-boundary@business.test', 'ready' => true, 'budget' => 5000, 'timing' => 'בתוך 30 יום'],
    ];
    $first = null;
    foreach ($cases as $index => $values) {
        $this->assertGuest();
        $this->postJson(route('forms.answer', $form->slug), [
            ...$base, 'name' => $index === 0 ? $base['name'] : "Independent lead $index", ...$values, 'expected_form_revision' => $form->definition_revision,
        ])->assertSuccessful();
        $submission = $form->submissions()->latest('id')->firstOrFail();
        expect($submission->status)->toBe(FormSubmission::STATUS_COMPLETED)
            ->and($submission->is_signed)->toBeFalse()
            ->and($submission->data['email'])->toBe($values['email'])
            ->and($submission->meta['attribution'] ?? [])->toBe($values['tracking_parameters'] ?? [])
            ->and($submission->data)->not->toHaveKey('tracking_parameters')
            ->and(PlanPolicy::signedSubmissionsUsed($workspace))->toBe(0);
        if ($first === null) {
            $first = $submission;
        } else {
            expect($submission->id)->not->toBe($first->id)
                ->and($first->fresh()->data)->toBe($first->data)
                ->and($first->fresh()->meta)->toBe($first->meta);
        }
    }
    expect($form->submissions()->count())->toBe(5);
    Http::assertSentCount(2);
    Notification::assertSentOnDemandTimes(FormEmailNotification::class, 2);
    foreach (['lead-first@business.test', 'lead-boundary@business.test'] as $email) {
        $attribution = $email === 'lead-first@business.test'
            ? ['utm_source' => 'trial', 'utm_campaign' => 'lead-check'] : [];
        Http::assertSent(function (HttpRequest $request) use ($email, $attribution, $webhookUrl) {
            return $request->url() === $webhookUrl
                && $request['data']['email']['value'] === $email
                && $request['data']['budget']['value'] >= 5000
                && $request['data']['timing']['value'] === 'בתוך 30 יום'
                && ($request['attribution'] ?? []) === $attribution;
        });
        Notification::assertSentOnDemand(
            FormEmailNotification::class,
            fn ($notification, $channels, $notifiable) => $notifiable->routes['mail'] === $destination
                && $notification->event->data['email'] === $email
                && $notification->event->data['budget'] >= 5000
                && $notification->event->data['timing'] === 'בתוך 30 יום',
        );
    }
    foreach (FormIntegration::where('form_id', $form->id)->get() as $integration) {
        expect($integration->events()->where('status', 'success')->count())->toBe(2)
            ->and($integration->events()->where('status', 'skipped')->count())->toBe(3)
            ->and($integration->events()->where('status', 'error')->count())->toBe(0);
    }

    $this->postJson(route('forms.answer', $form->slug), [
        ...$base, 'email' => 'lead-receiver-failed@business.test',
        'budget' => 6000, 'timing' => 'בתוך 30 יום', 'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();
    $webhook = FormIntegration::where('form_id', $form->id)->where('integration_id', 'webhook')->firstOrFail();
    expect($form->submissions()->count())->toBe(6)
        ->and($webhook->events()->where('status', 'success')->count())->toBe(2)
        ->and($webhook->events()->where('status', 'error')->count())->toBe(1)
        ->and(PlanPolicy::signedSubmissionsUsed($workspace))->toBe(0);
    Http::assertSentCount(3);
})->with(['free', 'lite', 'basic']);
