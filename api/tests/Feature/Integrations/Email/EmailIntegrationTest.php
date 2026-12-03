<?php

use App\Events\Forms\FormSubmitted;
use App\Listeners\Forms\NotifyFormSubmission;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\FormIntegrationsEvent;
use App\Notifications\Forms\FormEmailNotification;
use Illuminate\Notifications\AnonymousNotifiable;
use Illuminate\Support\Facades\Notification;

test('free user can create one email integration to their own email', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    // First email integration should succeed with user's own email
    $response = $this->postJson(route('open.forms.integrations.create', $form), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => $user->email,
            'sender_name' => 'Test Sender',
            'subject' => 'Test Subject',
            'email_content' => 'Test Content',
            'include_submission_data' => true
        ]
    ]);

    $response->assertSuccessful();
    expect(FormIntegration::where('form_id', $form->id)->count())->toBe(1);

    // Second email integration should fail
    $response = $this->postJson(route('open.forms.integrations.create', $form), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => $user->email,
            'sender_name' => 'Test Sender',
            'subject' => 'Test Subject',
            'email_content' => 'Test Content',
            'include_submission_data' => true
        ]
    ]);

    $response->assertStatus(422)
        ->assertJsonValidationErrors(['data.send_to']);
});

test('free user cannot send to other email addresses', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $response = $this->postJson(route('open.forms.integrations.create', $form), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => 'other@example.com',
            'sender_name' => 'Test Sender',
            'subject' => 'Test Subject',
            'email_content' => 'Test Content',
            'include_submission_data' => true
        ]
    ]);

    $response->assertStatus(422)
        ->assertJsonValidationErrors(['data.send_to']);

    // Check that the error message contains the expected text with user's email
    $responseData = $response->json();
    $errorMessage = $responseData['errors']['data.send_to'][0];
    expect($errorMessage)->toContain('You can only send email notification to your own email address');
    expect($errorMessage)->toContain($user->email);
    expect($errorMessage)->toContain('Upgrade to Lite to send to other email addresses.');
});

test('managed Formy mail enforces recipient limits even when the app is self hosted', function () {
    config([
        'app.self_hosted' => true,
        'formy.managed_mail_transport' => true,
    ]);
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => 'other@example.com',
            'sender_name' => 'Test Sender',
            'subject' => 'Test Subject',
            'email_content' => 'Test Content',
            'include_submission_data' => true,
        ],
    ])->assertUnprocessable()
        ->assertJsonValidationErrors(['data.send_to']);
});

test('unmanaged self hosted installs retain unrestricted email recipients', function () {
    config([
        'app.self_hosted' => true,
        'formy.managed_mail_transport' => false,
    ]);
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [[
            'id' => 'recipient_email',
            'name' => 'Recipient email',
            'type' => 'email',
            'required' => true,
        ]],
    ]);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => '<span mention="true" mention-field-id="recipient_email" mention-fallback=""></span>',
            'sender_name' => 'Test Sender',
            'subject' => 'Test Subject',
            'email_content' => 'Test Content',
            'include_submission_data' => true,
        ],
    ])->assertSuccessful();

    $integration = FormIntegration::where('form_id', $form->id)->firstOrFail();
    Notification::fake();
    $form->load('workspace', 'creator');
    NotifyFormSubmission::getIntegrationHandler(
        new FormSubmitted($form, ['recipient_email' => 'other@example.com']),
        $integration
    )->run();

    Notification::assertSentOnDemand(
        FormEmailNotification::class,
        fn ($notification, $channels, $notifiable): bool => ($notifiable->routes['mail'] ?? null) === 'other@example.com'
    );
});

test('paid users can create multiple email integrations from Lite upward', function (string $tier) {
    $user = $this->actingAsTierUser($tier);
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    // First email integration
    $response = $this->postJson(route('open.forms.integrations.create', $form), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => 'test@example.com',
            'sender_name' => 'Test Sender',
            'subject' => 'Test Subject',
            'email_content' => 'Test Content',
            'include_submission_data' => true
        ]
    ]);

    $response->assertSuccessful();

    // Second email integration should also succeed for pro users
    $response = $this->postJson(route('open.forms.integrations.create', $form), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => 'another@example.com',
            'sender_name' => 'Test Sender',
            'subject' => 'Test Subject',
            'email_content' => 'Test Content',
            'include_submission_data' => true
        ]
    ]);

    $response->assertSuccessful();
    expect(FormIntegration::where('form_id', $form->id)->count())->toBe(2);
})->with(['lite', 'basic', 'pro']);

test('free user cannot add multiple emails', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $response = $this->postJson(route('open.forms.integrations.create', $form), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => "test@example.com\nanother@example.com",
            'sender_name' => 'Test Sender',
            'subject' => 'Test Subject',
            'email_content' => 'Test Content',
            'include_submission_data' => true
        ]
    ]);

    $response->assertStatus(422)
        ->assertJsonValidationErrors(['data.send_to'])
        ->assertJson([
            'errors' => [
                'data.send_to' => ['You can only send to a single email address on the free plan. Upgrade to Lite to send to multiple recipients.']
            ]
        ]);
});

test('pro user can add multiple emails', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $response = $this->postJson(route('open.forms.integrations.create', $form), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => "test@example.com\nanother@example.com\nthird@example.com",
            'sender_name' => 'Test Sender',
            'subject' => 'Test Subject',
            'email_content' => 'Test Content',
            'include_submission_data' => true
        ]
    ]);

    $response->assertSuccessful();

    $integration = FormIntegration::where('form_id', $form->id)->first();
    expect($integration)->not->toBeNull();
    expect($integration->data->send_to)->toContain('test@example.com');
    expect($integration->data->send_to)->toContain('another@example.com');
    expect($integration->data->send_to)->toContain('third@example.com');
});

test('free user can update their single email integration to their own email', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    // Create initial integration with user's email
    $response = $this->postJson(route('open.forms.integrations.create', $form), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => $user->email,
            'sender_name' => 'Test Sender',
            'subject' => 'Test Subject',
            'email_content' => 'Test Content',
            'include_submission_data' => true
        ]
    ]);

    $response->assertSuccessful();
    $integrationId = $response->json('form_integration.id');

    // Update the integration - still with user's email
    $response = $this->putJson(route('open.forms.integrations.update', [$form, $integrationId]), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => $user->email,
            'sender_name' => 'Updated Sender',
            'subject' => 'Updated Subject',
            'email_content' => 'Updated Content',
            'include_submission_data' => true
        ]
    ]);

    $response->assertSuccessful();

    $integration = FormIntegration::find($integrationId);
    expect($integration->data->send_to)->toBe($user->email);
    expect($integration->data->sender_name)->toBe('Updated Sender');
});

test('free user cannot update integration to other email addresses', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    // Create initial integration with user's email
    $response = $this->postJson(route('open.forms.integrations.create', $form), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => $user->email,
            'sender_name' => 'Test Sender',
            'subject' => 'Test Subject',
            'email_content' => 'Test Content',
            'include_submission_data' => true
        ]
    ]);

    $response->assertSuccessful();
    $integrationId = $response->json('form_integration.id');

    // Try to update to another email address - should fail
    $response = $this->putJson(route('open.forms.integrations.update', [$form, $integrationId]), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => 'other@example.com',
            'sender_name' => 'Updated Sender',
            'subject' => 'Updated Subject',
            'email_content' => 'Updated Content',
            'include_submission_data' => true
        ]
    ]);

    $response->assertStatus(422)
        ->assertJsonValidationErrors(['data.send_to']);

    // Check that the error message contains the expected text with user's email
    $responseData = $response->json();
    $errorMessage = $responseData['errors']['data.send_to'][0];
    expect($errorMessage)->toContain('You can only send email notification to your own email address');
    expect($errorMessage)->toContain($user->email);
    expect($errorMessage)->toContain('Upgrade to Lite to send to other email addresses.');
});


test('free user can create an integration but email appearance settings are stripped', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $response = $this->postJson(route('open.forms.integrations.create', $form), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => $user->email,
            'sender_name' => 'Test Sender',
            'subject' => 'Test Subject',
            'email_content' => 'Test Content',
            'include_submission_data' => true,
            'logo_url' => 'https://example.com/logo.png',
            'font_family' => 'Inter',
            'font_color' => '#1a1a1a',
            'outer_background_color' => '#f5f5f5',
            'inner_background_color' => '#ffffff',
        ],
    ]);

    $response->assertSuccessful();

    $integration = FormIntegration::where('form_id', $form->id)->first();
    expect($integration->data->logo_url)->toBeNull();

    $integrationData = $integration->data;
    $formData = $this->generateFormSubmissionData($form);
    $event = new \App\Events\Forms\FormSubmitted($form, $formData);
    $notification = new \App\Notifications\Forms\FormEmailNotification($event, $integrationData);
    $mailable = $notification->toMail(new \Illuminate\Notifications\AnonymousNotifiable());
    $mailData = $mailable->viewData;

    expect($mailData['emailAppearance'])->toBe([]);
});

test('pro user can create email integration with email appearance settings', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $response = $this->postJson(route('open.forms.integrations.create', $form), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => $user->email,
            'sender_name' => 'Test Sender',
            'subject' => 'Test Subject',
            'email_content' => 'Test Content',
            'include_submission_data' => true,
            'logo_url' => 'https://example.com/logo.png',
            'font_family' => 'Inter',
            'font_color' => '#1a1a1a',
            'outer_background_color' => '#f5f5f5',
            'inner_background_color' => '#ffffff',
        ],
    ]);

    $response->assertSuccessful();

    $integration = FormIntegration::where('form_id', $form->id)->first();
    expect($integration)->not->toBeNull();
    expect($integration->data->logo_url)->toBe('https://example.com/logo.png');
    expect($integration->data->font_family)->toBe('Inter');
    expect($integration->data->font_color)->toBe('#1a1a1a');
    expect($integration->data->outer_background_color)->toBe('#f5f5f5');
    expect($integration->data->inner_background_color)->toBe('#ffffff');
});

test('free email edits preserve a saved design without enabling or rewriting it', function (string $appearanceWrite) {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $appearance = [
        'logo_url' => 'https://example.com/BrandLogo.png',
        'font_family' => 'Rubik',
        'font_color' => '#112233',
        'outer_background_color' => '#445566',
        'inner_background_color' => '#778899',
    ];
    $content = [
        'send_to' => $user->email,
        'sender_name' => 'Test Sender',
        'subject' => 'Saved Subject',
        'email_content' => 'Saved Content',
        'include_submission_data' => true,
    ];
    $integration = FormIntegration::create([
        'form_id' => $form->id,
        'integration_id' => 'email',
        'status' => 'active',
        'data' => array_merge($content, $appearance),
    ]);
    $submittedAppearance = match ($appearanceWrite) {
        'omitted' => [],
        'modified' => array_merge($appearance, ['font_color' => '#aabbcc']),
        'case-sensitive-logo' => array_merge($appearance, ['logo_url' => 'https://example.com/brandlogo.png']),
        'removed' => array_fill_keys(array_keys($appearance), null),
        default => $appearance,
    };
    $response = $this->putJson(route('open.forms.integrations.update', [$form, $integration->id]), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => array_merge($content, $submittedAppearance, [
            'subject' => 'Free subject edit',
            'email_content' => 'Free content edit',
        ]),
    ])->assertSuccessful();

    if (in_array($appearanceWrite, ['modified', 'case-sensitive-logo', 'removed'], true)) {
        $response->assertJsonPath('plan_limit_warning.code', 'email_appearance')
            ->assertJsonPath('plan_limit_warning.target_plan', 'lite');
    } else {
        $response->assertJsonMissingPath('plan_limit_warning');
    }
    $integration->refresh();
    foreach ($appearance as $key => $value) {
        expect($integration->data->{$key})->toBe($value);
        $response->assertJsonPath('form_integration.data.' . $key, $value);
    }
    expect($integration->data->subject)->toBe('Free subject edit')
        ->and($integration->data->email_content)->toBe('Free content edit');

    $notification = new FormEmailNotification(
        new FormSubmitted($form, $this->generateFormSubmissionData($form)),
        $integration->data
    );
    expect($notification->toMail(new AnonymousNotifiable())->viewData['emailAppearance'])->toBe([]);
})->with(['unchanged', 'omitted', 'modified', 'case-sensitive-logo', 'removed']);

test('pro user email integration validates appearance settings format', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $response = $this->postJson(route('open.forms.integrations.create', $form), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => $user->email,
            'sender_name' => 'Test Sender',
            'subject' => 'Test Subject',
            'email_content' => 'Test Content',
            'include_submission_data' => true,
            'logo_url' => 'http://example.com/logo.png',
            'font_color' => 'invalid-color',
        ],
    ]);

    $response->assertStatus(422)
        ->assertJsonValidationErrors(['data.logo_url'])
        ->assertJsonValidationErrors(['data.font_color']);
});

test('pro user can update email integration with email appearance settings', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $response = $this->postJson(route('open.forms.integrations.create', $form), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => $user->email,
            'sender_name' => 'Test Sender',
            'subject' => 'Test Subject',
            'email_content' => 'Test Content',
            'include_submission_data' => true,
        ],
    ]);

    $response->assertSuccessful();
    $integrationId = $response->json('form_integration.id');

    $response = $this->putJson(route('open.forms.integrations.update', [$form, $integrationId]), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => $user->email,
            'sender_name' => 'Test Sender',
            'subject' => 'Test Subject',
            'email_content' => 'Test Content',
            'include_submission_data' => true,
            'logo_url' => 'https://example.com/updated-logo.png',
            'font_family' => 'Open Sans',
            'font_color' => '#333333',
            'outer_background_color' => '#e0e0e0',
            'inner_background_color' => '#fafafa',
        ],
    ]);

    $response->assertSuccessful();

    $integration = FormIntegration::find($integrationId);
    expect($integration->data->logo_url)->toBe('https://example.com/updated-logo.png');
    expect($integration->data->font_family)->toBe('Open Sans');
    expect($integration->data->font_color)->toBe('#333333');
    expect($integration->data->outer_background_color)->toBe('#e0e0e0');
    expect($integration->data->inner_background_color)->toBe('#fafafa');
});

test('email notification escapes submission html while keeping generated links clickable', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $textField = collect($form->properties)->firstWhere('name', 'Name');
    $urlField = collect($form->properties)->firstWhere('name', 'URL');

    $submissionData = [
        $textField['id'] => 'normal <b>bold</b> <img src="https://evil.test/pixel.png">',
        $urlField['id'] => 'https://example.com/path',
    ];

    $integrationData = (object) [
        'sender_name' => 'Test Sender',
        'subject' => 'Test Subject',
        'email_content' => '<p>Body: <span mention="true" mention-field-id="' . $textField['id'] . '"></span></p>',
        'include_submission_data' => true,
    ];

    $notification = new FormEmailNotification(
        new \App\Events\Forms\FormSubmitted($form, $submissionData),
        $integrationData
    );

    $html = (string) $notification->toMail(new AnonymousNotifiable())->render();

    expect($html)->toContain('normal &lt;b&gt;bold&lt;/b&gt;');
    expect($html)->toContain('evil.test/pixel.png');
    expect($html)->not->toContain('normal <b>bold</b>');
    expect($html)->not->toContain('<img src="https://evil.test/pixel.png">');
    expect($html)->toContain('href="https://example.com/path"');
    expect($html)->toContain('>https://example.com/path<');
});

/**
 * The field-service case: a technician fills the form on site and the signed
 * confirmation has to reach the *customer*, whose address is only known at
 * submission time. It is expressed by mentioning an email field in `send_to`,
 * which the handler resolves per submission. Covers the whole chain, because
 * every link in it is silent on failure: a validation rule that only lets paid
 * tiers through, mention resolution, and the run() wrapper that swallows
 * exceptions into an integration event.
 */
test('basic plan routes the notification to an email field from the submission', function () {
    $user = $this->actingAsTierUser('basic');
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'customer_email',
                'name' => 'Customer Email',
                'type' => 'email',
                'required' => true,
            ],
        ],
    ]);

    // What the @ picker in the "send to" field produces.
    $mention = '<span mention="true" mention-field-id="customer_email" mention-fallback=""></span>';

    $this->postJson(route('open.forms.integrations.create', $form), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => $mention,
            'sender_name' => 'Arbel Systems',
            'subject' => 'Service report',
            'email_content' => 'Your signed service report is attached.',
            'include_submission_data' => true,
        ],
    ])->assertSuccessful();

    $formIntegration = FormIntegration::where('form_id', $form->id)->firstOrFail();

    Notification::fake();

    $form->load('workspace', 'creator');
    $event = new FormSubmitted($form, ['customer_email' => 'customer@example.com']);
    NotifyFormSubmission::getIntegrationHandler($event, $formIntegration)->run();

    Notification::assertSentOnDemand(
        FormEmailNotification::class,
        fn ($notification, $channels, $notifiable) => ($notifiable->routes['mail'] ?? null) === 'customer@example.com'
    );

    // run() catches exceptions and records them, so a green notification
    // assertion alone would not prove the integration actually succeeded.
    expect($formIntegration->events()->latest()->first()->status)
        ->toBe(FormIntegrationsEvent::STATUS_SUCCESS);
});

test('the submitter address is not leaked to the form owner', function () {
    $user = $this->actingAsTierUser('basic');
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'customer_email',
                'name' => 'Customer Email',
                'type' => 'email',
                'required' => true,
            ],
        ],
    ]);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => '<span mention="true" mention-field-id="customer_email" mention-fallback=""></span>',
            'sender_name' => 'Arbel Systems',
            'subject' => 'Service report',
            'email_content' => 'Your signed service report is attached.',
            'include_submission_data' => true,
        ],
    ])->assertSuccessful();

    $formIntegration = FormIntegration::where('form_id', $form->id)->firstOrFail();

    Notification::fake();

    $form->load('workspace', 'creator');
    NotifyFormSubmission::getIntegrationHandler(
        new FormSubmitted($form, ['customer_email' => 'customer@example.com']),
        $formIntegration
    )->run();

    Notification::assertSentOnDemand(
        FormEmailNotification::class,
        fn ($notification, $channels, $notifiable) => ($notifiable->routes['mail'] ?? null) !== $user->email
    );
});

/**
 * A blank or malformed address must not raise, because run() would turn it into
 * a logged integration error and the operator would only find out by reading
 * the events tab.
 */
test('an empty email field sends to nobody instead of failing', function () {
    $user = $this->actingAsTierUser('basic');
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'customer_email',
                'name' => 'Customer Email',
                'type' => 'email',
                'required' => false,
            ],
        ],
    ]);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => '<span mention="true" mention-field-id="customer_email" mention-fallback=""></span>',
            'sender_name' => 'Arbel Systems',
            'subject' => 'Service report',
            'email_content' => 'Your signed service report is attached.',
            'include_submission_data' => true,
        ],
    ])->assertSuccessful();

    $formIntegration = FormIntegration::where('form_id', $form->id)->firstOrFail();

    Notification::fake();

    $form->load('workspace', 'creator');
    NotifyFormSubmission::getIntegrationHandler(
        new FormSubmitted($form, ['customer_email' => null]),
        $formIntegration
    )->run();

    Notification::assertNothingSent();
    expect($formIntegration->events()->latest()->first()->status)
        ->toBe(FormIntegrationsEvent::STATUS_SKIPPED);
});

/**
 * The realistic office setup: the customer gets their copy and the office
 * keeps one, from a single integration. `send_to` is a contenteditable
 * field, so the second recipient arrives as a sibling element rather than
 * a literal "\n" and has to survive the HTML-to-text conversion.
 */
test('a mention and a fixed address can be combined in one send to', function () {
    $user = $this->actingAsTierUser('basic');
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'customer_email',
                'name' => 'Customer Email',
                'type' => 'email',
                'required' => true,
            ],
        ],
    ]);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => '<div><span mention="true" mention-field-id="customer_email" mention-fallback=""></span></div>'
                . '<div>office@arbel.example</div>',
            'sender_name' => 'Arbel Systems',
            'subject' => 'Service report',
            'email_content' => 'Your signed service report is attached.',
            'include_submission_data' => true,
        ],
    ])->assertSuccessful();

    $formIntegration = FormIntegration::where('form_id', $form->id)->firstOrFail();

    Notification::fake();

    $form->load('workspace', 'creator');
    NotifyFormSubmission::getIntegrationHandler(
        new FormSubmitted($form, ['customer_email' => 'customer@example.com']),
        $formIntegration
    )->run();

    $recipients = [];
    Notification::assertSentOnDemand(
        FormEmailNotification::class,
        function ($notification, $channels, $notifiable) use (&$recipients) {
            $recipients[] = $notifiable->routes['mail'] ?? null;

            return true;
        }
    );

    expect($recipients)->toContain('customer@example.com')
        ->and($recipients)->toContain('office@arbel.example');
});

/**
 * Owners routinely paste a comma-separated list of addresses on a single line.
 * Splitting on newlines only turned the whole line into one invalid address and
 * silently dropped every recipient.
 */
test('recipients separated by commas or semicolons on one line are all notified', function () {
    $user = $this->actingAsTierUser('basic');
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => 'first@example.com, second@example.com; first@example.com',
            'sender_name' => 'Arbel Systems',
            'subject' => 'Service report',
            'email_content' => 'Body',
            'include_submission_data' => true,
        ],
    ])->assertSuccessful();

    $formIntegration = FormIntegration::where('form_id', $form->id)->firstOrFail();

    Notification::fake();

    $form->load('workspace', 'creator');
    NotifyFormSubmission::getIntegrationHandler(
        new FormSubmitted($form, []),
        $formIntegration
    )->run();

    $recipients = [];
    Notification::assertSentOnDemand(
        FormEmailNotification::class,
        function ($notification, $channels, $notifiable) use (&$recipients) {
            $recipients[] = $notifiable->routes['mail'] ?? null;

            return true;
        }
    );

    expect($recipients)->toBe(['first@example.com', 'second@example.com']);
});

/**
 * Mentions are inserted at the caret, so an address the owner already typed and
 * the field they then pick end up on the same line with nothing between them.
 * Resolving that produced one glued token that is not a valid address, and
 * *every* recipient was dropped — the office lost its copy too.
 */
test('an address glued to a mention still reaches both recipients', function () {
    $user = $this->actingAsTierUser('basic');
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'customer_email',
                'name' => 'Customer Email',
                'type' => 'email',
                'required' => true,
            ],
        ],
    ]);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => 'office@arbel.example'
                . '<span mention="true" mention-field-id="customer_email" mention-fallback=""></span>',
            'sender_name' => 'Arbel Systems',
            'subject' => 'Service report',
            'email_content' => 'Body',
            'include_submission_data' => true,
        ],
    ])->assertSuccessful();

    $formIntegration = FormIntegration::where('form_id', $form->id)->firstOrFail();

    Notification::fake();

    $form->load('workspace', 'creator');
    NotifyFormSubmission::getIntegrationHandler(
        new FormSubmitted($form, ['customer_email' => 'customer@example.com']),
        $formIntegration
    )->run();

    $recipients = [];
    Notification::assertSentOnDemand(
        FormEmailNotification::class,
        function ($notification, $channels, $notifiable) use (&$recipients) {
            $recipients[] = $notifiable->routes['mail'] ?? null;

            return true;
        }
    );

    expect($recipients)->toContain('office@arbel.example')
        ->and($recipients)->toContain('customer@example.com');
    expect($formIntegration->events()->latest()->first()->status)
        ->toBe(FormIntegrationsEvent::STATUS_SUCCESS);
});

test('two addresses separated only by a space are both notified', function () {
    $user = $this->actingAsTierUser('basic');
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => 'first@example.com second@example.com',
            'sender_name' => 'Arbel Systems',
            'subject' => 'Service report',
            'email_content' => 'Body',
            'include_submission_data' => true,
        ],
    ])->assertSuccessful();

    $formIntegration = FormIntegration::where('form_id', $form->id)->firstOrFail();

    Notification::fake();

    $form->load('workspace', 'creator');
    NotifyFormSubmission::getIntegrationHandler(
        new FormSubmitted($form, []),
        $formIntegration
    )->run();

    $recipients = [];
    Notification::assertSentOnDemand(
        FormEmailNotification::class,
        function ($notification, $channels, $notifiable) use (&$recipients) {
            $recipients[] = $notifiable->routes['mail'] ?? null;

            return true;
        }
    );

    expect($recipients)->toBe(['first@example.com', 'second@example.com']);
});

test('a successful delivery records how many recipients it reached', function () {
    $user = $this->actingAsTierUser('basic');
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => 'first@example.com, second@example.com',
            'sender_name' => 'Arbel Systems',
            'subject' => 'Service report',
            'email_content' => 'Body',
            'include_submission_data' => true,
        ],
    ])->assertSuccessful();

    $formIntegration = FormIntegration::where('form_id', $form->id)->firstOrFail();

    Notification::fake();
    $form->load('workspace', 'creator');
    NotifyFormSubmission::getIntegrationHandler(
        new FormSubmitted($form, []),
        $formIntegration
    )->run();

    $event = $formIntegration->events()->latest()->first();

    expect($event->status)->toBe(FormIntegrationsEvent::STATUS_SUCCESS)
        ->and($event->data->recipient_count)->toBe(2);
});

test('a typo in the only recipient is rejected instead of silently sending nothing', function () {
    $user = $this->actingAsTierUser('basic');
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => 'office@arbel',
            'sender_name' => 'Arbel Systems',
            'subject' => 'Service report',
            'email_content' => 'Body',
            'include_submission_data' => true,
        ],
    ])->assertStatus(422)->assertJsonValidationErrors('data.send_to');

    expect(FormIntegration::where('form_id', $form->id)->count())->toBe(0);
});

test('an empty recipient input is rejected', function () {
    $user = $this->actingAsTierUser('basic');
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => '<br>&nbsp;',
            'sender_name' => 'Arbel Systems',
            'subject' => 'Service report',
            'email_content' => 'Body',
            'include_submission_data' => true,
        ],
    ])->assertStatus(422)->assertJsonValidationErrors('data.send_to');
});

test('email notification renders plain submission values exactly once', function () {
    // `FormSubmissionFormatter` escapes plain values itself when links are being
    // generated. Unless it also flags the result as HTML, the mail view escapes it a
    // second time and Hebrew gershayim (צה"ל) reach the recipient as entity soup.
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $textField = collect($form->properties)->firstWhere('name', 'Name');
    $submissionData = [
        $textField['id'] => 'דוח צה"ל & <b>נספח</b>',
    ];

    $integrationData = (object) [
        'sender_name' => 'Test Sender',
        'subject' => 'Test Subject',
        'email_content' => '<p>Body</p>',
        'include_submission_data' => true,
    ];

    $notification = new FormEmailNotification(
        new \App\Events\Forms\FormSubmitted($form, $submissionData),
        $integrationData
    );

    $html = (string) $notification->toMail(new AnonymousNotifiable())->render();

    expect($html)->toContain('דוח צה');
    expect($html)->toContain('&lt;b&gt;נספח&lt;/b&gt;');
    expect($html)->not->toContain('&amp;quot;');
    expect($html)->not->toContain('&amp;amp;');
    expect($html)->not->toContain('&amp;lt;b&amp;gt;');
    expect($html)->not->toContain('דוח צה"ל & <b>נספח</b>');
});

/**
 * A workspace that downgrades keeps its integrations, but the free plan does not
 * resolve field mentions. That used to drop the recipient without a trace.
 */
test('a field recipient that the plan can no longer resolve is reported, not ignored', function () {
    $user = $this->actingAsTierUser('basic');
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'customer_email',
                'name' => 'Customer Email',
                'type' => 'email',
                'required' => true,
            ],
        ],
    ]);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => '<span mention="true" mention-field-id="customer_email" mention-fallback=""></span>',
            'sender_name' => 'Arbel Systems',
            'subject' => 'Service report',
            'email_content' => 'Body',
            'include_submission_data' => true,
        ],
    ])->assertSuccessful();

    $formIntegration = FormIntegration::where('form_id', $form->id)->firstOrFail();

    // Downgrade: the subscription lapses and the workspace drops to free.
    $user->subscriptions()->delete();
    // Through the rows as they are now: the first form recorded the activation
    // event (MetaConversions), which moves users.updated_at in the database
    // only, and the attribute cache is keyed on it.
    $user->refresh()->flush();
    $workspace->refresh()->flush();

    Notification::fake();
    $form->load('workspace', 'creator');
    NotifyFormSubmission::getIntegrationHandler(
        new FormSubmitted($form, ['customer_email' => 'customer@example.com']),
        $formIntegration
    )->run();

    Notification::assertNothingSent();
    $event = $formIntegration->events()->latest()->first();

    expect($event->status)->toBe(FormIntegrationsEvent::STATUS_SKIPPED)
        ->and($event->data->reason)->toBe('recipients_require_upgrade');
});

test('recipients typed on separate lines are saved and all notified', function () {
    // The recipient box is a contenteditable: pressing Enter yields `<div>` or
    // `<p>` at least as often as `<br>`. Stripping those without a separator
    // glued two addresses into one unusable token, which rejected the save
    // outright and — on plans without mention support — sent to nobody.
    $user = $this->actingAsTierUser('basic');
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => '<div>first@example.com</div><div>second@example.com</div><p>third@example.com</p>',
            'sender_name' => 'Arbel Systems',
            'subject' => 'Service report',
            'email_content' => 'Body',
            'include_submission_data' => true,
        ],
    ])->assertSuccessful();

    $formIntegration = FormIntegration::where('form_id', $form->id)->firstOrFail();

    Notification::fake();

    $form->load('workspace', 'creator');
    NotifyFormSubmission::getIntegrationHandler(
        new FormSubmitted($form, []),
        $formIntegration
    )->run();

    $recipients = [];
    Notification::assertSentOnDemand(
        FormEmailNotification::class,
        function ($notification, $channels, $notifiable) use (&$recipients) {
            $recipients[] = $notifiable->routes['mail'] ?? null;

            return true;
        }
    );

    sort($recipients);

    expect($recipients)->toBe(['first@example.com', 'second@example.com', 'third@example.com']);
});

test('a bulleted recipient list is not glued into one invalid address', function () {
    $user = $this->actingAsTierUser('basic');
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => '<ul><li>first@example.com</li><li>second@example.com</li></ul>',
            'sender_name' => 'Arbel Systems',
            'subject' => 'Service report',
            'email_content' => 'Body',
            'include_submission_data' => true,
        ],
    ])->assertSuccessful();

    expect(FormIntegration::where('form_id', $form->id)->count())->toBe(1);
});

/**
 * The recipient box chips each fixed address so the owner can see it was read
 * and accepted. The chip renders a remove glyph and carries the address in an
 * attribute; every reader here strips tags, so without expanding the chips first
 * the glyph is glued onto the address and two adjacent chips become one token.
 */
function recipientChip(string $address, bool $valid = true): string
{
    return '<span recipient="true" recipient-address="' . $address . '" recipient-valid="' . ($valid ? 'true' : 'false') . '"'
        . ' contenteditable="false" class="recipient-item" title="' . $address . '">'
        . '<bdi class="recipient-item-address">' . $address . '</bdi>'
        . '<button type="button" tabindex="-1" contenteditable="false" data-recipient-remove="true"'
        . ' class="recipient-item-remove" aria-label="Remove ' . $address . '">×</button></span>';
}

test('a chipped address is saved and notified exactly as the loose text was', function () {
    $user = $this->actingAsTierUser('basic');
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => recipientChip('office@arbel.example'),
            'sender_name' => 'Arbel Systems',
            'subject' => 'Service report',
            'email_content' => 'Body',
            'include_submission_data' => true,
        ],
    ])->assertSuccessful();

    $formIntegration = FormIntegration::where('form_id', $form->id)->firstOrFail();

    Notification::fake();

    $form->load('workspace', 'creator');
    NotifyFormSubmission::getIntegrationHandler(
        new FormSubmitted($form, []),
        $formIntegration
    )->run();

    $recipients = [];
    Notification::assertSentOnDemand(
        FormEmailNotification::class,
        function ($notification, $channels, $notifiable) use (&$recipients) {
            $recipients[] = $notifiable->routes['mail'] ?? null;

            return true;
        }
    );

    expect($recipients)->toBe(['office@arbel.example']);
});

test('two chips written side by side are not glued into one address', function () {
    $user = $this->actingAsTierUser('basic');
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => recipientChip('first@example.com') . recipientChip('second@example.com'),
            'sender_name' => 'Arbel Systems',
            'subject' => 'Service report',
            'email_content' => 'Body',
            'include_submission_data' => true,
        ],
    ])->assertSuccessful();

    $formIntegration = FormIntegration::where('form_id', $form->id)->firstOrFail();

    Notification::fake();

    $form->load('workspace', 'creator');
    NotifyFormSubmission::getIntegrationHandler(
        new FormSubmitted($form, []),
        $formIntegration
    )->run();

    $recipients = [];
    Notification::assertSentOnDemand(
        FormEmailNotification::class,
        function ($notification, $channels, $notifiable) use (&$recipients) {
            $recipients[] = $notifiable->routes['mail'] ?? null;

            return true;
        }
    );

    sort($recipients);

    expect($recipients)->toBe(['first@example.com', 'second@example.com']);
});

test('a chip and a mention in one field both reach their recipient', function () {
    $user = $this->actingAsTierUser('basic');
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'customer_email',
                'name' => 'Customer Email',
                'type' => 'email',
                'required' => true,
            ],
        ],
    ]);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => recipientChip('office@arbel.example')
                . '<span mention="true" mention-field-id="customer_email" mention-fallback=""></span>',
            'sender_name' => 'Arbel Systems',
            'subject' => 'Service report',
            'email_content' => 'Body',
            'include_submission_data' => true,
        ],
    ])->assertSuccessful();

    $formIntegration = FormIntegration::where('form_id', $form->id)->firstOrFail();

    Notification::fake();

    $form->load('workspace', 'creator');
    NotifyFormSubmission::getIntegrationHandler(
        new FormSubmitted($form, ['customer_email' => 'customer@example.com']),
        $formIntegration
    )->run();

    $recipients = [];
    Notification::assertSentOnDemand(
        FormEmailNotification::class,
        function ($notification, $channels, $notifiable) use (&$recipients) {
            $recipients[] = $notifiable->routes['mail'] ?? null;

            return true;
        }
    );

    expect($recipients)->toContain('office@arbel.example')
        ->and($recipients)->toContain('customer@example.com');
});

test('a mention for a field named "Recipient" is not mistaken for a chip', function () {
    // Chip expansion runs before mentions are resolved. A pattern loose enough to
    // match the word "recipient" anywhere in the tag would swallow this mention,
    // and — finding no address attribute — drop the recipient silently.
    $user = $this->actingAsTierUser('basic');
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'recipient',
                'name' => 'Recipient email',
                'type' => 'email',
                'required' => true,
            ],
        ],
    ]);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => recipientChip('office@arbel.example')
                . '<span mention="true" mention-field-id="recipient" mention-field-name="Recipient email" mention-fallback=""></span>',
            'sender_name' => 'Arbel Systems',
            'subject' => 'Service report',
            'email_content' => 'Body',
            'include_submission_data' => true,
        ],
    ])->assertSuccessful();

    $formIntegration = FormIntegration::where('form_id', $form->id)->firstOrFail();

    Notification::fake();

    $form->load('workspace', 'creator');
    NotifyFormSubmission::getIntegrationHandler(
        new FormSubmitted($form, ['recipient' => 'customer@example.com']),
        $formIntegration
    )->run();

    $recipients = [];
    Notification::assertSentOnDemand(
        FormEmailNotification::class,
        function ($notification, $channels, $notifiable) use (&$recipients) {
            $recipients[] = $notifiable->routes['mail'] ?? null;

            return true;
        }
    );

    expect($recipients)->toContain('customer@example.com');
});

test('a chipped typo is rejected just like the loose text it replaced', function () {
    $user = $this->actingAsTierUser('basic');
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => recipientChip('office@arbel', false),
            'sender_name' => 'Arbel Systems',
            'subject' => 'Service report',
            'email_content' => 'Body',
            'include_submission_data' => true,
        ],
    ])->assertStatus(422)->assertJsonValidationErrors('data.send_to');

    expect(FormIntegration::where('form_id', $form->id)->count())->toBe(0);
});

test('a chip cannot claim an address the plan does not allow', function () {
    // The address lives in an attribute the client writes, so a chip must not be
    // a way around the free-plan restriction that loose text is subject to.
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => recipientChip('other@example.com'),
            'sender_name' => 'Arbel Systems',
            'subject' => 'Service report',
            'email_content' => 'Body',
            'include_submission_data' => true,
        ],
    ])->assertStatus(422)->assertJsonValidationErrors(['data.send_to']);
});
