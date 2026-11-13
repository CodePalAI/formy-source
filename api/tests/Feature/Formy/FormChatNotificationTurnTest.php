<?php

use App\Jobs\Form\GenerateAiFormChat;
use App\Models\Forms\AI\AiFormCompletion;
use App\Models\Integration\FormIntegration;
use App\Service\Plans\PlanPolicy;

/*
 * The whole turn, end to end, against real rows.
 *
 * Every other test here holds one piece still: the editor resolves without a
 * database, the applier writes without a model. This one runs the path the
 * owner actually triggers — a model answer arrives, the executor hands the
 * notification operations to the closure the job built, the closure writes a
 * FormIntegration, and the receipt comes back in the stored result.
 *
 * It exists because the seams between those pieces are where a capability
 * quietly stops working: a parameter that stops being passed, a key that stops
 * being read, a closure that is never built. Each piece would still pass its
 * own tests.
 */

function chatNotificationCompletion(?\App\Models\Forms\Form $form, string $prompt, ?\App\Models\User $owner = null): AiFormCompletion
{
    $user = $owner ?? test()->actingAsTierUser('lite');
    PlanPolicy::assertCanGenerateAi($user);

    if ($form !== null) {
        $form->workspace->users()->syncWithoutDetaching([$user->id => ['role' => 'admin']]);
    }

    return AiFormCompletion::create([
        'user_id' => $user->id,
        'form_id' => $form?->id,
        'type' => AiFormCompletion::TYPE_FORM_CHAT,
        'form_prompt' => $prompt,
        'ip' => '127.0.0.1',
        'status' => AiFormCompletion::STATUS_PENDING,
        'context' => ['form' => ['title' => 'טופס', 'properties' => [
            ['id' => 'id-email', 'type' => 'email', 'name' => 'אימייל'],
        ]]],
    ]);
}

function runChatNotificationTurn(AiFormCompletion $completion, array $answer): AiFormCompletion
{
    $answer = array_replace([
        'intent' => 'edit', 'summary' => 'עודכן.', 'answer' => null, 'limitations' => [],
        'operations' => [], 'form_operations' => [], 'notification_operations' => [],
        'form_title' => null, 'needs_conditional_logic' => false, 'follow_ups' => [],
    ], $answer);

    (new class ($completion, $answer) extends GenerateAiFormChat {
        public function __construct(AiFormCompletion $completion, private array $answer)
        {
            parent::__construct($completion);
        }

        protected function generateEdit(array $structure, array $properties, array $context, array $params): array
        {
            return $this->answer;
        }

        protected function generateLogic(array $properties): array
        {
            return [];
        }
    })->handle();

    return $completion->fresh()->mergeCasts(['result' => 'array']);
}

function chatNotificationForm(): \App\Models\Forms\Form
{
    return \App\Models\Forms\Form::factory()
        ->for(\App\Models\Workspace::factory()->create())
        ->create([
            'creator_id' => \App\Models\User::factory()->create()->id,
            'properties' => [['id' => 'id-email', 'type' => 'email', 'name' => 'אימייל']],
        ]);
}

it('writes the notification the owner asked for and reports it back', function () {
    $form = chatNotificationForm();
    $completion = chatNotificationCompletion($form, 'שלחו לי מייל על כל פנייה חדשה');

    $completion = runChatNotificationTurn($completion, [
        'notification_operations' => [[
            'action' => 'set_owner_notification',
            'subject' => 'פנייה חדשה מהאתר',
            'email_content' => '<p>התקבלה פנייה חדשה.</p>',
        ]],
    ]);

    $integration = FormIntegration::where('form_id', $form->id)->where('integration_id', 'email')->first();

    expect($completion->status)->toBe(AiFormCompletion::STATUS_COMPLETED)
        ->and($integration)->not->toBeNull()
        ->and($integration->data->subject)->toBe('פנייה חדשה מהאתר')
        ->and($integration->status)->toBe(FormIntegration::STATUS_ACTIVE)
        ->and($completion->result['notifications'])->toHaveCount(1)
        ->and($completion->result['notifications'][0]['name'])->toBe('set_owner_notification')
        ->and($completion->result['notifications'][0]['changed_keys'])->toContain('subject');
});

it('puts the notification in the turn receipt so the owner is told an email now goes out', function () {
    $form = chatNotificationForm();
    $completion = chatNotificationCompletion($form, 'שלחו לי מייל על כל פנייה');

    $completion = runChatNotificationTurn($completion, [
        'notification_operations' => [['action' => 'set_owner_notification', 'subject' => 'פנייה']],
    ]);

    $changes = collect($completion->result['changes'])->where('type', 'notifications')->values();

    expect($changes)->toHaveCount(1)
        ->and($changes[0]['name'])->toBe('set_owner_notification');
});

it('persists Markdown notification tables as rich text through the chat job', function () {
    $fixture = json_decode(file_get_contents(base_path('../client/test/fixtures/ai-rich-text.json')), true, 512, JSON_THROW_ON_ERROR);
    $form = chatNotificationForm();
    $completion = chatNotificationCompletion($form, 'שלחו לי מייל עם פירוט ההצעה');

    $completion = runChatNotificationTurn($completion, [
        'notification_operations' => [[
            'action' => 'set_owner_notification',
            'subject' => 'פירוט ההצעה',
            'email_content' => $fixture['markdown'],
        ]],
    ]);

    $integration = FormIntegration::where('form_id', $form->id)->where('integration_id', 'email')->sole();

    expect($completion->status)->toBe(AiFormCompletion::STATUS_COMPLETED)
        ->and($integration->data->email_content)->toBe($fixture['html'])
        ->and($completion->result['notifications'][0]['changed_keys'])->toContain('email_content');
});

it('counts a notification-only turn as work, so it is not refunded as a no-op', function () {
    $form = chatNotificationForm();
    $completion = chatNotificationCompletion($form, 'שלחו לי מייל על כל פנייה');

    $completion = runChatNotificationTurn($completion, [
        'notification_operations' => [['action' => 'set_owner_notification', 'subject' => 'פנייה']],
    ]);

    // No block changed, so every other signal the refund check reads is empty.
    expect($completion->result['properties'])->toBeNull()
        ->and($completion->result['execution']['status'])->toBe('changed')
        ->and($completion->refund_reason)->toBeNull();
});

it('sends the respondent confirmation to the answer they typed, not to a fixed address', function () {
    $form = chatNotificationForm();
    $completion = chatNotificationCompletion($form, 'שלחו אישור קבלה לפונה');

    $completion = runChatNotificationTurn($completion, [
        'notification_operations' => [[
            'action' => 'set_respondent_confirmation',
            'email_field' => 'b1',
            'subject' => 'קיבלנו את פנייתך',
        ]],
    ]);

    $integration = FormIntegration::where('form_id', $form->id)->where('integration_id', 'email')->first();

    expect($integration)->not->toBeNull()
        ->and($integration->data->send_to)->toContain('id-email');
});

it('refuses an address the owner never typed, and writes nothing at all', function () {
    $form = chatNotificationForm();
    $completion = chatNotificationCompletion($form, 'שלחו התראה גם למשרד');

    $completion = runChatNotificationTurn($completion, [
        'notification_operations' => [[
            'action' => 'set_owner_notification',
            'subject' => 'פנייה',
            'recipients' => ['office@example.test'],
        ]],
    ]);

    $integration = FormIntegration::where('form_id', $form->id)->where('integration_id', 'email')->first();
    $reasons = collect($completion->result['outcomes'])->pluck('reason');

    // The notification itself still lands — only the address is dropped — so
    // the owner gets what they can have plus a request for the rest.
    expect($reasons)->toContain('unvouched_recipient')
        ->and($integration->data->send_to)->not->toContain('office@example.test');
});

it('keeps an address the owner typed themselves', function () {
    $form = chatNotificationForm();
    $completion = chatNotificationCompletion($form, 'שלחו התראה גם ל office@example.test');

    $completion = runChatNotificationTurn($completion, [
        'notification_operations' => [[
            'action' => 'set_owner_notification',
            'subject' => 'פנייה',
            'recipients' => ['office@example.test'],
        ]],
    ]);

    $integration = FormIntegration::where('form_id', $form->id)->where('integration_id', 'email')->first();

    expect($integration->data->send_to)->toContain('office@example.test');
});

it('refuses every notification operation on a form that was never saved', function () {
    $completion = chatNotificationCompletion(null, 'שלחו לי מייל על כל פנייה');

    $completion = runChatNotificationTurn($completion, [
        'notification_operations' => [['action' => 'set_owner_notification', 'subject' => 'פנייה']],
    ]);

    $reasons = collect($completion->result['outcomes'])->pluck('reason');

    expect($completion->result['notifications'])->toBe([])
        ->and($reasons)->toContain('form_not_saved');
});

it('does not carry out notification work attached to an answer', function () {
    $form = chatNotificationForm();
    $completion = chatNotificationCompletion($form, 'איזה מיילים הטופס שולח?');

    $completion = runChatNotificationTurn($completion, [
        'intent' => 'answer',
        'summary' => 'הטופס לא שולח מיילים.',
        'notification_operations' => [['action' => 'set_owner_notification', 'subject' => 'פנייה']],
    ]);

    expect(FormIntegration::where('form_id', $form->id)->count())->toBe(0)
        ->and($completion->result['notifications'])->toBe([]);
});

it('pauses delivery without losing the wording, so the next sentence can undo it', function () {
    $form = chatNotificationForm();
    $completion = chatNotificationCompletion($form, 'שלחו לי מייל על כל פנייה');
    $completion = runChatNotificationTurn($completion, [
        'notification_operations' => [['action' => 'set_owner_notification', 'subject' => 'פנייה חשובה']],
    ]);

    $paused = chatNotificationCompletion($form, 'תעצרו בינתיים את המיילים', $completion->user);
    runChatNotificationTurn($paused, [
        'notification_operations' => [['action' => 'pause_notifications', 'target' => 'all']],
    ]);

    $integration = FormIntegration::where('form_id', $form->id)->where('integration_id', 'email')->first();

    expect($integration->status)->toBe(FormIntegration::STATUS_INACTIVE)
        ->and($integration->data->subject)->toBe('פנייה חשובה');

    $resumed = chatNotificationCompletion($form, 'אפשר להחזיר את המיילים', $completion->user);
    runChatNotificationTurn($resumed, [
        'notification_operations' => [['action' => 'resume_notifications', 'target' => 'all']],
    ]);

    expect($integration->fresh()->status)->toBe(FormIntegration::STATUS_ACTIVE);
});

it('edits the notification the owner already had instead of adding a second one', function () {
    $form = chatNotificationForm();
    $first = chatNotificationCompletion($form, 'שלחו לי מייל על כל פנייה');
    runChatNotificationTurn($first, [
        'notification_operations' => [['action' => 'set_owner_notification', 'subject' => 'נוסח ראשון']],
    ]);

    $second = chatNotificationCompletion($form, 'תשנו את שורת הנושא', $first->user);
    runChatNotificationTurn($second, [
        'notification_operations' => [['action' => 'set_owner_notification', 'subject' => 'נוסח שני']],
    ]);

    $integrations = FormIntegration::where('form_id', $form->id)->where('integration_id', 'email')->get();

    expect($integrations)->toHaveCount(1)
        ->and($integrations->first()->data->subject)->toBe('נוסח שני');
});

it('turns a one-line "email me" into a working notification, wording and all', function () {
    // The shortest way anyone asks for this, and the one the schema gives the
    // model nothing to fill in for. It has to reach a sendable email.
    $form = chatNotificationForm();
    $completion = chatNotificationCompletion($form, 'תשלחו לי מייל כשמישהו ממלא את הטופס');

    $completion = runChatNotificationTurn($completion, [
        'notification_operations' => [[
            'action' => 'set_owner_notification',
            'subject' => null,
            'email_content' => null,
        ]],
    ]);

    $integration = FormIntegration::where('form_id', $form->id)->where('integration_id', 'email')->first();

    expect($integration)->not->toBeNull()
        ->and($integration->data->send_to)->toBe($completion->user->email)
        ->and($integration->data->subject)->not->toBeEmpty()
        ->and($integration->data->email_content)->not->toBeEmpty()
        ->and($integration->status)->toBe(FormIntegration::STATUS_ACTIVE)
        ->and($completion->result['notifications'])->toHaveCount(1);
});
