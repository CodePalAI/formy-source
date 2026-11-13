<?php

use App\Models\Forms\Form;
use App\Models\Integration\FormIntegration;
use App\Models\User;
use App\Service\Integrations\EmailIntegrationSpamService;
use App\Service\Admin\AdminAlertService;
use Illuminate\Support\Facades\Log;

uses(\Tests\TestCase::class);

function spamCheckFixture(string $sendTo): array
{
    config()->set('opnform.admin_emails', []);
    config()->set('opnform.moderator_emails', []);
    config()->set('services.openai.api_key', null);
    config()->set('spam.enabled', true);
    config()->set('spam.keywords', ['sign in']);
    config()->set('spam.random_check_percentage', 0);

    $creator = (new User())->forceFill([
        'id' => 123,
        'name' => 'Test User',
        'email' => 'spam-check-ci@example.test',
        'created_at' => now(),
        'blocked_at' => null,
        'meta' => [],
    ]);

    $form = (new Form())->forceFill([
        'id' => 456,
        'title' => 'Contact Form',
    ]);
    $form->setRelation('creator', $creator);

    $integration = (new FormIntegration())->forceFill([
        'id' => 789,
        'form_id' => $form->id,
        'integration_id' => 'email',
        'status' => FormIntegration::STATUS_ACTIVE,
        'data' => (object) [
            'send_to' => $sendTo,
            'subject' => 'Secure sign in required',
            'email_content' => 'Please sign in to continue.',
        ],
    ]);
    $integration->setRelation('form', $form);

    return [$form, $integration, $creator];
}

it('skips ai email integration spam checks when the openai key is missing', function () {
    [$form, $integration, $creator] = spamCheckFixture('spam-check-ci@example.test');
    expect($creator->email)->toBe('spam-check-ci@example.test');

    $alertService = Mockery::mock(AdminAlertService::class);
    $alertService->shouldNotReceive('raise');

    $result = (new EmailIntegrationSpamService($alertService))->checkForSpam($form, $integration);

    expect($result)->toBeNull();
});

/**
 * The recipient box is a contenteditable, so `send_to` is markup. Comparing the
 * raw string to the creator's address stopped matching the moment addresses
 * started rendering as chips, which silently switched the whole spam gate off.
 */
it('still runs the spam gate when the creator address is stored as a recipient chip', function () {
    $chip = '<span recipient="true" recipient-address="spam-check-ci@example.test" '
        . 'recipient-valid="true" contenteditable="false" class="recipient-item">'
        . '<bdi class="recipient-item-address">spam-check-ci@example.test</bdi>'
        . '<button type="button" recipient-remove="true">&times;</button></span>';

    [$form, $integration] = spamCheckFixture($chip);

    Log::spy();

    $alertService = Mockery::mock(AdminAlertService::class);
    $alertService->shouldNotReceive('raise');

    (new EmailIntegrationSpamService($alertService))->checkForSpam($form, $integration);

    // Reaching the missing-key warning proves the gate opened.
    Log::shouldHaveReceived('warning')
        ->withArgs(fn (string $message): bool => str_contains($message, 'OpenAI API key is not configured'))
        ->once();
});

it('skips the spam gate when the chip holds somebody else', function () {
    $chip = '<span recipient="true" recipient-address="someone-else@example.test" '
        . 'recipient-valid="true" contenteditable="false" class="recipient-item">'
        . '<bdi class="recipient-item-address">someone-else@example.test</bdi>'
        . '<button type="button" recipient-remove="true">&times;</button></span>';

    [$form, $integration] = spamCheckFixture($chip);

    Log::spy();

    $alertService = Mockery::mock(AdminAlertService::class);
    $alertService->shouldNotReceive('raise');

    (new EmailIntegrationSpamService($alertService))->checkForSpam($form, $integration);

    Log::shouldNotHaveReceived('warning');
});

it('skips the spam gate when the creator is only one of several recipients', function () {
    [$form, $integration] = spamCheckFixture('spam-check-ci@example.test other@example.test');

    Log::spy();

    $alertService = Mockery::mock(AdminAlertService::class);
    $alertService->shouldNotReceive('raise');

    (new EmailIntegrationSpamService($alertService))->checkForSpam($form, $integration);

    Log::shouldNotHaveReceived('warning');
});
