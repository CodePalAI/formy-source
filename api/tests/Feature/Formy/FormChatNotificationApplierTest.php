<?php

use App\Integrations\Handlers\EmailIntegration;
use App\Models\Integration\FormIntegration;
use App\Service\AI\FormChat\FormChatNotificationApplier;
use App\Service\AI\FormChat\FormChatNotificationReader;
use App\Service\AI\FormChat\FormNotificationCatalog;

/*
 * The half that writes.
 *
 * Everything else a chat turn produces is a patch the client merges and can
 * undo; this writes a database row the moment the turn finishes. Two properties
 * carry most of the weight here:
 *
 *  - a notification is found by what it does, not by a marker we wrote on it,
 *    so "reword my notification" edits the one the owner already had — however
 *    they created it — rather than adding a second one beside it;
 *  - a notification is never deleted, only paused, because an integration is
 *    not in the undo step that the rest of the turn is.
 */

function notificationForm(): array
{
    $user = \App\Models\User::factory()->create();
    $workspace = \App\Models\Workspace::factory()->create();
    $user->workspaces()->sync([$workspace->id => ['role' => 'admin']]);

    $form = \App\Models\Forms\Form::factory()->for($workspace)->create([
        'creator_id' => $user->id,
        'properties' => [
            ['id' => 'id-email', 'type' => 'email', 'name' => 'אימייל'],
        ],
    ]);

    return [$form, $user];
}

function ownerIntent(array $settings, string $mode = 'configure'): array
{
    return [
        'operation_index' => 0,
        'action' => FormNotificationCatalog::ACTION_OWNER,
        'mode' => $mode,
        'roles' => [FormNotificationCatalog::ROLE_OWNER],
        'settings' => $settings,
        'refused' => [],
    ];
}

function emailIntegrations($form)
{
    return FormIntegration::where('form_id', $form->id)->where('integration_id', 'email')->orderBy('id')->get();
}

it('creates the owner notification at the acting user\'s own address', function () {
    [$form, $user] = notificationForm();

    $result = (new FormChatNotificationApplier($form, $user))->apply([ownerIntent([
        'subject' => 'פנייה חדשה',
        'email_content' => '<p>התקבלה פנייה.</p>',
        'include_submission_data' => true,
    ])]);

    $integration = emailIntegrations($form)->first();

    expect($result['changes'])->toHaveCount(1)
        ->and($result['outcomes'][0]['status'])->toBe('applied')
        ->and($integration->data->send_to)->toBe($user->email)
        ->and($integration->data->subject)->toBe('פנייה חדשה')
        ->and($integration->status)->toBe(FormIntegration::STATUS_ACTIVE);
});

it('edits the notification the owner already had instead of adding a second one', function () {
    // The failure this prevents is the one an owner notices only from their
    // inbox: two copies of every submission, because "change the subject line"
    // created a notification rather than finding one.
    [$form, $user] = notificationForm();

    FormIntegration::create([
        'form_id' => $form->id,
        'integration_id' => 'email',
        'status' => FormIntegration::STATUS_ACTIVE,
        'data' => [
            'send_to' => $user->email,
            'subject' => 'ישן',
            'email_content' => '<p>ישן</p>',
            'include_submission_data' => true,
        ],
        'logic' => [],
    ]);

    (new FormChatNotificationApplier($form, $user))->apply([ownerIntent(['subject' => 'חדש'])]);

    $integrations = emailIntegrations($form);

    expect($integrations)->toHaveCount(1)
        ->and($integrations->first()->data->subject)->toBe('חדש')
        ->and($integrations->first()->data->email_content)->toBe('<p>ישן</p>');
});

it('leaves an existing recipient list alone when the turn said nothing about it', function () {
    // A teammate added a colleague; the owner asked to reword the subject.
    // Rewriting send_to would drop the colleague on a turn that never
    // mentioned them, and nothing in the transcript would say so.
    [$form, $user] = notificationForm();

    FormIntegration::create([
        'form_id' => $form->id,
        'integration_id' => 'email',
        'status' => FormIntegration::STATUS_ACTIVE,
        'data' => [
            'send_to' => $user->email . "\ncolleague@example.com",
            'subject' => 'ישן',
            'email_content' => '<p>ישן</p>',
        ],
        'logic' => [],
    ]);

    (new FormChatNotificationApplier($form, $user))->apply([ownerIntent(['subject' => 'חדש'])]);

    expect(emailIntegrations($form)->first()->data->send_to)
        ->toBe($user->email . "\ncolleague@example.com");
});

it('always keeps the acting user on a recipient list it does rewrite', function () {
    [$form, $user] = notificationForm();

    (new FormChatNotificationApplier($form, $user))->apply([ownerIntent([
        'subject' => 'פנייה חדשה',
        'email_content' => '<p>התקבלה פנייה.</p>',
        'recipients' => ['office@shpak-law.com'],
    ])]);

    expect(emailIntegrations($form)->first()->data->send_to)
        ->toBe($user->email . "\noffice@shpak-law.com");
});

it('addresses a confirmation by interpolating the answer, the way delivery reads it', function () {
    [$form, $user] = notificationForm();

    (new FormChatNotificationApplier($form, $user))->apply([[
        'operation_index' => 0,
        'action' => FormNotificationCatalog::ACTION_RESPONDENT,
        'mode' => 'configure',
        'roles' => [FormNotificationCatalog::ROLE_RESPONDENT],
        'settings' => [
            'email_field' => 'id-email',
            'subject' => 'קיבלנו את פנייתך',
            'email_content' => '<p>נחזור אליך.</p>',
        ],
        'refused' => [],
    ]]);

    $sendTo = (string) emailIntegrations($form)->first()->data->send_to;

    expect(EmailIntegration::containsMention($sendTo))->toBeTrue()
        ->and($sendTo)->toContain('id-email')
        ->and(FormChatNotificationReader::roleFor($sendTo))->toBe(FormNotificationCatalog::ROLE_RESPONDENT)
        // A respondent's copy does not echo their own answers back at them:
        // that inbox is not necessarily theirs alone.
        ->and(emailIntegrations($form)->first()->data->include_submission_data)->toBeFalse();
});

it('keeps the two audiences as two separate notifications', function () {
    [$form, $user] = notificationForm();
    $applier = new FormChatNotificationApplier($form, $user);

    $applier->apply([ownerIntent([
        'subject' => 'פנייה חדשה',
        'email_content' => '<p>התקבלה פנייה.</p>',
    ])]);
    $applier->apply([[
        'operation_index' => 0,
        'action' => FormNotificationCatalog::ACTION_RESPONDENT,
        'mode' => 'configure',
        'roles' => [FormNotificationCatalog::ROLE_RESPONDENT],
        'settings' => [
            'email_field' => 'id-email',
            'subject' => 'קיבלנו את פנייתך',
            'email_content' => '<p>נחזור אליך.</p>',
        ],
        'refused' => [],
    ]]);

    $roles = emailIntegrations($form)->map(
        fn ($integration) => FormChatNotificationReader::roleFor((string) $integration->data->send_to)
    );

    expect($roles->all())->toEqualCanonicalizing([
        FormNotificationCatalog::ROLE_OWNER,
        FormNotificationCatalog::ROLE_RESPONDENT,
    ]);
});

it('never writes a notification that would not be a sendable email', function () {
    // An operation that only flips a toggle presupposes an email that does not
    // exist yet. It still produces a complete one rather than a half-written
    // row: every address, subject and body is filled in before the row is
    // saved, so nothing here can ever leave a notification that would fail to
    // send when a response comes in.
    [$form, $user] = notificationForm();

    $result = (new FormChatNotificationApplier($form, $user))->apply([ownerIntent(['attach_pdf' => true])]);
    $integration = emailIntegrations($form)->first();

    expect($result['outcomes'][0]['status'])->toBe('applied')
        ->and($integration->data->send_to)->toBe($user->email)
        ->and($integration->data->subject)->not->toBeEmpty()
        ->and($integration->data->email_content)->not->toBeEmpty()
        ->and($integration->data->attach_pdf)->toBeTrue();
});

it('reports no change rather than a change when nothing actually moved', function () {
    [$form, $user] = notificationForm();

    FormIntegration::create([
        'form_id' => $form->id,
        'integration_id' => 'email',
        'status' => FormIntegration::STATUS_ACTIVE,
        'data' => ['send_to' => $user->email, 'subject' => 'זהה', 'email_content' => '<p>זהה</p>'],
        'logic' => [],
    ]);

    $result = (new FormChatNotificationApplier($form, $user))->apply([ownerIntent(['subject' => 'זהה'])]);

    expect($result['changes'])->toBe([])
        ->and($result['outcomes'][0]['status'])->toBe('no_change');
});

it('pauses a notification without losing the wording the owner wrote', function () {
    // Pausing is what the assistant has instead of deleting, and the reason is
    // the wording: the owner can undo the sentence, and everything they wrote
    // is still there.
    [$form, $user] = notificationForm();

    FormIntegration::create([
        'form_id' => $form->id,
        'integration_id' => 'email',
        'status' => FormIntegration::STATUS_ACTIVE,
        'data' => ['send_to' => $user->email, 'subject' => 'נוסח שנכתב בעמל', 'email_content' => '<p>טקסט</p>'],
        'logic' => [],
    ]);

    $applier = new FormChatNotificationApplier($form, $user);
    $applier->apply([ownerIntent([], 'pause')]);

    expect(emailIntegrations($form)->first()->status)->toBe(FormIntegration::STATUS_INACTIVE)
        ->and(emailIntegrations($form)->first()->data->subject)->toBe('נוסח שנכתב בעמל');

    $applier->apply([ownerIntent([], 'resume')]);

    expect(emailIntegrations($form)->first()->status)->toBe(FormIntegration::STATUS_ACTIVE)
        ->and(emailIntegrations($form)->first()->data->subject)->toBe('נוסח שנכתב בעמל');
});

it('does not report a missing confirmation when "stop everything" stopped something', function () {
    // A form with only an owner notification did exactly what was asked. Naming
    // the confirmation that never existed would read as a failure.
    [$form, $user] = notificationForm();

    FormIntegration::create([
        'form_id' => $form->id,
        'integration_id' => 'email',
        'status' => FormIntegration::STATUS_ACTIVE,
        'data' => ['send_to' => $user->email, 'subject' => 'נושא', 'email_content' => '<p>טקסט</p>'],
        'logic' => [],
    ]);

    $result = (new FormChatNotificationApplier($form, $user))->apply([[
        'operation_index' => 0,
        'action' => FormNotificationCatalog::ACTION_PAUSE,
        'mode' => 'pause',
        'roles' => [FormNotificationCatalog::ROLE_OWNER, FormNotificationCatalog::ROLE_RESPONDENT],
        'settings' => [],
        'refused' => [],
    ]]);

    expect($result['outcomes'])->toHaveCount(1)
        ->and($result['outcomes'][0]['status'])->toBe('applied');
});

it('reports a pause that had nothing at all to pause', function () {
    [$form, $user] = notificationForm();

    $result = (new FormChatNotificationApplier($form, $user))->apply([ownerIntent([], 'pause')]);

    expect($result['outcomes'][0]['reason'])->toBe('notification_missing')
        ->and($result['changes'])->toBe([]);
});

it('never deletes an integration, whatever it was asked', function () {
    [$form, $user] = notificationForm();
    $applier = new FormChatNotificationApplier($form, $user);

    $applier->apply([ownerIntent(['subject' => 'נושא', 'email_content' => '<p>טקסט</p>'])]);
    $applier->apply([ownerIntent([], 'pause')]);

    expect(emailIntegrations($form))->toHaveCount(1);
});

it('carries a refused key through beside the part that did apply', function () {
    [$form, $user] = notificationForm();

    $result = (new FormChatNotificationApplier($form, $user))->apply([array_replace(
        ownerIntent(['subject' => 'נושא', 'email_content' => '<p>טקסט</p>']),
        ['refused' => ['unvouched_recipient' => ['recipients']]],
    )]);

    expect($result['outcomes'])->toHaveCount(2)
        ->and($result['outcomes'][0]['status'])->toBe('applied')
        ->and($result['outcomes'][1]['reason'])->toBe('unvouched_recipient');
});

it('gives a brand-new notification the product\'s own wording when the turn supplied none', function () {
    // "תשלחו לי מייל על כל פנייה" is a complete request that names no subject
    // and no body. Refusing it would leave the owner with a message they
    // cannot act on, because nothing in it says what was missing.
    [$form, $user] = notificationForm();
    $form->update(['title' => 'פנייה למשרד']);

    $result = (new FormChatNotificationApplier($form, $user))->apply([ownerIntent([])]);
    $integration = emailIntegrations($form)->first();

    expect($result['outcomes'][0]['status'])->toBe('applied')
        ->and($integration->data->subject)->toContain('פנייה למשרד')
        ->and($integration->data->email_content)->toContain('פנייה למשרד');
});

it('escapes the form title in the fallback HTML, for the owner and the respondent', function () {
    [$form, $user] = notificationForm();
    $form->update(['title' => 'Tom & Jerry <img src=x onerror=alert(1)>']);

    (new FormChatNotificationApplier($form, $user))->apply([
        ownerIntent([]),
        [
            'operation_index' => 1,
            'action' => FormNotificationCatalog::ACTION_RESPONDENT,
            'mode' => 'configure',
            'roles' => [FormNotificationCatalog::ROLE_RESPONDENT],
            'settings' => ['email_field' => 'id-email'],
            'refused' => [],
        ],
    ]);

    $integrations = emailIntegrations($form);
    expect($integrations)->toHaveCount(2);
    foreach ($integrations as $integration) {
        expect($integration->data->email_content)->not->toContain('<img')
            ->and($integration->data->email_content)->toContain('Tom &amp; Jerry')
            ->and($integration->data->subject)->toContain('Tom & Jerry');
    }
});

it('keeps the assistant\'s wording wherever it wrote any', function () {
    [$form, $user] = notificationForm();

    (new FormChatNotificationApplier($form, $user))->apply([ownerIntent(['subject' => 'נושא משלנו'])]);
    $integration = emailIntegrations($form)->first();

    expect($integration->data->subject)->toBe('נושא משלנו')
        ->and($integration->data->email_content)->not->toBeEmpty();
});

it('does not overwrite an existing notification with the fallback wording', function () {
    // The fallback is a creation-time affordance. Reaching an existing row with
    // it would silently replace copy the owner wrote, on a turn that only asked
    // to change something else.
    [$form, $user] = notificationForm();
    $applier = new FormChatNotificationApplier($form, $user);

    $applier->apply([ownerIntent(['subject' => 'נושא ידני', 'email_content' => '<p>גוף ידני</p>'])]);
    $applier->apply([ownerIntent(['reply_to_field' => null])]);

    $integration = emailIntegrations($form)->first();

    expect($integration->data->subject)->toBe('נושא ידני')
        ->and($integration->data->email_content)->toBe('<p>גוף ידני</p>');
});

it('sets a notification up and starts it again in one turn, listed either way round', function () {
    // "Turn the emails back on, with the new wording" is one request. The model
    // has no reason to know that resuming a row the same turn creates has to
    // come second, so the order it happened to list them in must not decide
    // whether the owner's form sends anything.
    [$form, $user] = notificationForm();
    $applier = new FormChatNotificationApplier($form, $user);

    $applier->apply([
        array_replace(ownerIntent([], 'resume'), ['operation_index' => 0]),
        array_replace(ownerIntent(['subject' => 'נוסח חדש']), ['operation_index' => 1]),
    ]);

    $integration = emailIntegrations($form)->first();

    expect(emailIntegrations($form))->toHaveCount(1)
        ->and($integration->status)->toBe(FormIntegration::STATUS_ACTIVE)
        ->and($integration->data->subject)->toBe('נוסח חדש');
});

it('leaves a paused notification paused when the turn only reworded it', function () {
    // The other half of the rule above: rewording is not a request to start
    // sending again, and the owner paused it on purpose.
    [$form, $user] = notificationForm();
    $applier = new FormChatNotificationApplier($form, $user);

    $applier->apply([ownerIntent(['subject' => 'נוסח ראשון', 'email_content' => '<p>גוף</p>'])]);
    $applier->apply([ownerIntent([], 'pause')]);
    $applier->apply([ownerIntent(['subject' => 'נוסח שני'])]);

    $integration = emailIntegrations($form)->first();

    expect($integration->status)->toBe(FormIntegration::STATUS_INACTIVE)
        ->and($integration->data->subject)->toBe('נוסח שני');
});
