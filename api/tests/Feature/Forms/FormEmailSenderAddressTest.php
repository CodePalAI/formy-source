<?php

use App\Notifications\Forms\FormEmailNotification;
use Illuminate\Notifications\AnonymousNotifiable;
use Illuminate\Support\Facades\Notification;

/**
 * Regression cover for the production outage where every notification a
 * workspace sent was rejected by SES with "Email address is not verified",
 * because a user-supplied From address was handed to a shared transport that
 * is only authorised for the platform's own domain.
 */
function submitAndCaptureFrom($test, $form): array
{
    $formData = $test->generateFormSubmissionData($form);

    Notification::fake();

    $test->postJson(route('forms.answer', $form->slug), $formData)
        ->assertSuccessful();

    $captured = [];

    Notification::assertSentTo(
        new AnonymousNotifiable(),
        FormEmailNotification::class,
        function (FormEmailNotification $notification, $channels, $notifiable) use (&$captured) {
            $captured = $notification->toMail($notifiable)->from;

            return true;
        }
    );

    return $captured;
}

it('ignores an integration sender email the shared transport cannot authorise', function () {
    config([
        'app.self_hosted' => true,
        'formy.managed_mail_transport' => true,
        'mail.from.address' => 'noreply@formy.co.il',
    ]);

    $user = $this->actingAsTierUser('basic');
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->createFormIntegration('email', $form->id, [
        'send_to' => 'customer@example.com',
        'sender_name' => 'Formy',
        'sender_email' => 'test@test.com',
        'subject' => 'New form submission',
        'email_content' => 'Hello there',
        'include_submission_data' => true,
        'include_hidden_fields_submission_data' => false,
    ]);

    $from = submitAndCaptureFrom($this, $form);

    expect($from[0])->toBe('noreply@formy.co.il');
});

it('honours any sender email once the workspace brings its own SMTP transport', function () {
    config([
        'app.self_hosted' => true,
        'formy.managed_mail_transport' => true,
        'mail.from.address' => 'noreply@formy.co.il',
    ]);

    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->putJson(route('open.workspaces.save-email-settings', $workspace), [
        'host' => 'custom.smtp.host',
        'port' => '587',
        'username' => 'custom_username',
        'password' => 'custom_password',
        'sender_address' => 'reports@arbel.co.il',
    ])->assertSuccessful();

    $this->createFormIntegration('email', $form->id, [
        'send_to' => 'customer@example.com',
        'sender_name' => 'Arbel',
        'subject' => 'New form submission',
        'email_content' => 'Hello there',
        'include_submission_data' => true,
        'include_hidden_fields_submission_data' => false,
    ]);

    $from = submitAndCaptureFrom($this, $form);

    expect($from[0])->toBe('reports@arbel.co.il');
});

it('ignores a workspace sender address that has no SMTP transport behind it', function () {
    config([
        'app.self_hosted' => true,
        'formy.managed_mail_transport' => true,
        'mail.from.address' => 'noreply@formy.co.il',
    ]);

    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);

    // Bypass the request validation on purpose: this is the half-configured
    // shape that already exists in production data.
    $workspace->settings = array_merge($workspace->settings ?? [], [
        'email_settings' => ['sender_address' => 'test@test.com'],
    ]);
    $workspace->save();

    $form = $this->createForm($user, $workspace);

    $this->createFormIntegration('email', $form->id, [
        'send_to' => 'customer@example.com',
        'sender_name' => 'Arbel',
        'subject' => 'New form submission',
        'email_content' => 'Hello there',
        'include_submission_data' => true,
        'include_hidden_fields_submission_data' => false,
    ]);

    $from = submitAndCaptureFrom($this, $form);

    expect($from[0])->toBe('noreply@formy.co.il');
});

it('keeps upstream self-hosted behaviour when the transport is not managed', function () {
    config([
        'app.self_hosted' => true,
        'formy.managed_mail_transport' => false,
        'mail.from.address' => 'noreply@formy.co.il',
    ]);

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->createFormIntegration('email', $form->id, [
        'send_to' => 'customer@example.com',
        'sender_name' => 'Operator',
        'sender_email' => 'anything@elsewhere.test',
        'subject' => 'New form submission',
        'email_content' => 'Hello there',
        'include_submission_data' => true,
        'include_hidden_fields_submission_data' => false,
    ]);

    $from = submitAndCaptureFrom($this, $form);

    expect($from[0])->toBe('anything@elsewhere.test');
});

it('does not persist a workspace sender address without a complete SMTP transport', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);

    $this->putJson(route('open.workspaces.save-email-settings', $workspace), [
        'host' => '',
        'port' => '',
        'username' => '',
        'password' => '',
        'sender_address' => '',
    ])->assertSuccessful();

    $workspace->refresh();

    expect($workspace->settings['email_settings'])->not->toHaveKey('sender_address');
});

it('does not let a tenant send as another address on the platform sending domain', function () {
    // Same domain as the platform From, so it would pass SPF/DKIM/DMARC and
    // land looking exactly like official Formy mail.
    config([
        'app.self_hosted' => true,
        'formy.managed_mail_transport' => true,
        'mail.from.address' => 'noreply@formy.co.il',
    ]);

    $user = $this->actingAsTierUser('basic');
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->createFormIntegration('email', $form->id, [
        'send_to' => 'customer@example.com',
        'sender_name' => 'Formy Support',
        'sender_email' => 'support@formy.co.il',
        'subject' => 'Action required on your account',
        'email_content' => 'Hello there',
        'include_submission_data' => true,
        'include_hidden_fields_submission_data' => false,
    ]);

    $from = submitAndCaptureFrom($this, $form);

    expect($from[0])->toBe('noreply@formy.co.il');
});
