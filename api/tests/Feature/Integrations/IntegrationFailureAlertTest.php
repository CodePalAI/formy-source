<?php

declare(strict_types=1);

/*
| The "integration failed" alert an owner actually receives.
|
| It used to render one hardcoded sentence regardless of what went wrong, so a
| rejected sender address, an oversized attachment and an unreachable webhook
| all produced the same unactionable email — the stored `reason` was written to
| the database and then never shown to anyone. These tests pin that the reason
| now reaches the owner, translated into guidance they can act on.
*/

use App\Mail\Forms\FormIntegrationsEventCreationConfirmationMail;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\FormIntegrationsEvent;
use App\Service\Forms\IntegrationFailureExplainer;

function makeFailedEvent(object $test, ?string $reason): FormIntegrationsEvent
{
    $user = $test->actingAsTierUser('basic');
    $workspace = $test->createUserWorkspace($user);
    $form = $test->createForm($user, $workspace);

    $integration = FormIntegration::create([
        'form_id' => $form->id,
        'integration_id' => 'email',
        'status' => FormIntegration::STATUS_ACTIVE,
        'data' => ['send_to' => 'owner@example.com'],
    ]);

    return $integration->events()->create([
        'integration_id' => $integration->id,
        'status' => FormIntegrationsEvent::STATUS_ERROR,
        'data' => array_filter([
            'message' => 'delivery failed',
            'reason' => $reason,
        ], fn ($value) => $value !== null),
    ]);
}

function renderAlert(FormIntegrationsEvent $event): string
{
    return (new FormIntegrationsEventCreationConfirmationMail($event))->render();
}

it('explains an oversized attachment instead of repeating a generic failure', function () {
    $event = makeFailedEvent(
        $this,
        "Request to AWS SES API failed. Reason: Message length is more than 10485760 bytes long: '15829465'.."
    );

    $body = renderAlert($event);

    expect($body)->toContain(trans('messages.integration.failure.attachment_too_large', [], 'he'));
    // The raw vendor string stays available for support, just not as the headline.
    expect($body)->toContain('15829465');
});

it('explains an unverified sender address', function () {
    $event = makeFailedEvent(
        $this,
        'Expected response code "250" but got code "554", with message "554 Message rejected: Email address is not verified."'
    );

    expect(renderAlert($event))
        ->toContain(trans('messages.integration.failure.sender_not_verified', [], 'he'));
});

it('falls back to generic guidance when nothing was recorded', function () {
    $event = makeFailedEvent($this, null);

    $body = renderAlert($event);

    expect($body)->toContain(trans('messages.integration.failure.generic', [], 'he'));
    expect($body)->not->toContain(trans('messages.mail.integration_issue.technical_detail', [], 'he'));
});

it('still shows an unrecognised reason as technical detail', function () {
    $event = makeFailedEvent($this, 'Something nobody has a pattern for yet');

    $body = renderAlert($event);

    expect($body)->toContain(trans('messages.integration.failure.generic', [], 'he'));
    expect($body)->toContain('Something nobody has a pattern for yet');
});

it('classifies the failure reasons it knows about', function (string $reason, string $key) {
    expect(app(IntegrationFailureExplainer::class)->explain($reason)['summary'])
        ->toBe(trans('messages.integration.failure.' . $key));
})->with([
    ["Message length is more than 10485760 bytes long: '15829465'", 'attachment_too_large'],
    ['554 Message rejected: Email address is not verified.', 'sender_not_verified'],
    ['Recipient address rejected: User unknown', 'recipient_rejected'],
    ['Maximum sending rate exceeded', 'rate_limited'],
    ['cURL error 6: Could not resolve host: hooks.example.test', 'endpoint_unreachable'],
    ['cURL error 28: Operation timed out after 30000 milliseconds', 'endpoint_unreachable'],
]);

it('treats a blank reason as no reason at all', function () {
    $explained = app(IntegrationFailureExplainer::class)->explain('   ');

    expect($explained['summary'])->toBe(trans('messages.integration.failure.generic'));
    expect($explained['detail'])->toBeNull();
});
