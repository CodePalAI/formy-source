<?php

use App\Events\Forms\FormSubmitted;
use App\Integrations\Handlers\DiscordIntegration;
use App\Integrations\Handlers\SlackIntegration;
use App\Integrations\Handlers\TelegramIntegration;
use App\Models\Integration\FormIntegration;

/**
 * Slack, Discord and Telegram take text, not HTML.
 */
function chatNotificationPayload(string $handlerClass, $form, FormIntegration $integration, array $submissionData): array
{
    $handler = new $handlerClass(new FormSubmitted($form, $submissionData), $integration, ['name' => 'Chat']);

    return (new ReflectionMethod($handler, 'getWebhookData'))->invoke($handler);
}

dataset('chat integrations', [
    'slack' => ['slack', SlackIntegration::class, ['slack_webhook_url' => 'https://hooks.slack.com/services/test/test/test'], fn (array $payload) => collect($payload['blocks'])->pluck('text.text')->implode("\n")],
    'discord' => ['discord', DiscordIntegration::class, ['discord_webhook_url' => 'https://discord.com/api/webhooks/test/test'], fn (array $payload) => $payload['content'] . "\n" . collect($payload['embeds'])->pluck('description')->implode("\n") . collect($payload['embeds'])->pluck('fields')->flatten(1)->pluck('value')->implode("\n")],
    'telegram' => ['telegram', TelegramIntegration::class, [], fn (array $payload) => $payload['text']],
]);

// The notification message is typed into a MentionInput, a contenteditable
// that stores each new line as a `<div>`, so a two-line message used to
// arrive with its tags printed in it.
it('sends a multi-line message as lines, not markup', function (string $integrationId, string $handlerClass, array $data, Closure $text) {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $nameField = collect($form->properties)->firstWhere('name', 'Name');

    $integration = FormIntegration::factory()->make([
        'form_id' => $form->id,
        'integration_id' => $integrationId,
        'data' => $data + [
            'message' => 'טופס חדש התקבל<div>שם: <span mention="true" mention-field-id="' . $nameField['id'] . '"></span></div><div><br></div><div>תודה</div>',
            'include_submission_data' => false,
        ],
    ]);

    $message = $text(chatNotificationPayload($handlerClass, $form, $integration, [$nameField['id'] => 'דנה']));

    expect($message)->not->toContain('<div>')
        ->and($message)->not->toContain('<br>')
        ->and($message)->toContain("טופס חדש התקבל\nשם: ")
        ->and($message)->toContain('דנה')
        ->and($message)->toContain("\nתודה");
})->with('chat integrations');

// A rich-text answer reaches the formatter as HTML, so it used to arrive as
// "<p>…</p>" with its tags printed (escaped, and still shown, in Slack).
it('prints a rich-text answer as text, not as its markup', function (string $integrationId, string $handlerClass, array $data, Closure $text) {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [['id' => 'story', 'name' => 'Story', 'type' => 'rich_text', 'hidden' => false, 'required' => false]],
    ]);

    $integration = FormIntegration::factory()->make([
        'form_id' => $form->id,
        'integration_id' => $integrationId,
        'data' => $data + [
            'message' => 'Story: <span mention="true" mention-field-id="story"></span>',
            'include_submission_data' => true,
        ],
    ]);

    $message = $text(chatNotificationPayload($handlerClass, $form, $integration, ['story' => '<p>שלום <strong>עולם</strong></p>']));

    expect($message)->toContain('עולם')
        ->and($message)->not->toContain('<p>')
        ->and($message)->not->toContain('&lt;p&gt;')
        ->and($message)->not->toContain('strong');
})->with('chat integrations');
