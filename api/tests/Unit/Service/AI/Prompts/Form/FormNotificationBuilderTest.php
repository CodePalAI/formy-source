<?php

use App\Models\Forms\Form;
use App\Models\User;
use App\Service\AI\Prompts\Form\FormNotificationBuilder;
use Illuminate\Config\Repository;
use Illuminate\Container\Container;
use Illuminate\Support\Facades\Facade;

/**
 * The generator only writes notification wording; who actually receives the
 * mail is decided here, against the owner's plan. Getting that wrong is the
 * worst failure this feature has - a confirmation addressed to the wrong place
 * emails a stranger the respondent's answers - so pin the recipient decisions
 * rather than trusting the assembly order.
 */
beforeEach(function () {
    $container = new Container();
    $container->singleton('config', fn () => new Repository(['app' => ['name' => 'Formy']]));
    Container::setInstance($container);
    Facade::setFacadeApplication($container);
});

afterEach(function () {
    Facade::clearResolvedInstances();
    Facade::setFacadeApplication(null);
    Container::setInstance(null);
});

/**
 * `hasFeature()` reads through to the workspace, which needs a database. Stand
 * in for the plan decision alone and leave the rest of the model real.
 */
function planForm(bool $advancedRecipients, array $properties = []): Form
{
    $form = new class () extends Form {
        public bool $advancedRecipients = false;

        public function hasFeature(string $feature): bool
        {
            return $feature === 'email_advanced_recipients' && $this->advancedRecipients;
        }
    };

    $form->advancedRecipients = $advancedRecipients;
    $form->properties = $properties;

    return $form;
}

function owner(string $email = 'owner@example.com'): User
{
    $user = new User();
    $user->email = $email;

    return $user;
}

function emailField(string $id = 'respondent_email', string $name = 'אימייל'): array
{
    return ['id' => $id, 'name' => $name, 'type' => 'email'];
}

function bothNotifications(string $fieldId = 'respondent_email'): array
{
    return [
        'owner_notification' => [
            'subject' => 'פנייה חדשה',
            'email_content' => 'התקבלה פנייה חדשה בטופס.',
        ],
        'respondent_confirmation' => [
            'email_field_id' => $fieldId,
            'subject' => 'קיבלנו את הפנייה',
            'email_content' => 'תודה, נחזור אליכם בהקדם.',
        ],
    ];
}

it('addresses the owner notification to the owner and nobody else', function () {
    $built = FormNotificationBuilder::build(
        bothNotifications(),
        planForm(false, [emailField()]),
        owner()
    );

    expect($built)->toHaveCount(1);
    expect($built[0]['integration_id'])->toBe('email');
    expect($built[0]['settings']['send_to'])->toBe('owner@example.com');
    expect($built[0]['settings']['send_to'])->not->toContain('mention-field-id');
});

it('withholds the respondent confirmation from plans that cannot address one', function () {
    // Free plans may only mail the owner's own address, so a confirmation is
    // not merely unavailable - it is unaddressable.
    $built = FormNotificationBuilder::build(
        bothNotifications(),
        planForm(false, [emailField()]),
        owner()
    );

    expect($built)->toHaveCount(1)
        ->and($built[0]['settings']['subject'])->toBe('פנייה חדשה');
});

it('never hands a free plan a mention recipient, even with no owner copy', function () {
    // Without an owner notification to occupy the single allowed slot, a
    // positional "keep the first" rule would promote the confirmation and
    // address it to a mention the plan forbids.
    $built = FormNotificationBuilder::build(
        ['respondent_confirmation' => bothNotifications()['respondent_confirmation']],
        planForm(false, [emailField()]),
        owner()
    );

    expect($built)->toBe([]);
});

it('builds both notifications when the plan allows mention recipients', function () {
    $built = FormNotificationBuilder::build(
        bothNotifications(),
        planForm(true, [emailField()]),
        owner()
    );

    expect($built)->toHaveCount(2);
    expect($built[0]['settings']['send_to'])->toBe('owner@example.com');
    expect($built[1]['settings']['send_to'])->toContain('mention-field-id="respondent_email"');
});

it('writes a mention the editor and the mailer both recognise', function () {
    $built = FormNotificationBuilder::build(
        bothNotifications(),
        planForm(true, [emailField('respondent_email', 'אימייל')]),
        owner()
    );

    // Byte-for-byte the chip `buildFieldReferenceValue()` produces in the
    // client; anything else renders as raw markup in the recipient field.
    expect($built[1]['settings']['send_to'])->toBe(
        '<span mention="true" mention-field-id="respondent_email" mention-field-name="אימייל"'
        . ' mention-fallback="" contenteditable="false" class="mention-item">אימייל</span>'
    );
});

it('truncates a long mention label exactly like the editor does', function () {
    $name = str_repeat('a', 40);

    $built = FormNotificationBuilder::build(
        bothNotifications(),
        planForm(true, [emailField('respondent_email', $name)]),
        owner()
    );

    expect($built[1]['settings']['send_to'])
        ->toContain('>' . str_repeat('a', 25) . '...</span>')
        ->toContain('mention-field-name="' . $name . '"');
});

it('drops a confirmation aimed at a field the saved form does not have', function () {
    // The blueprint round-trips through the client, so a referenced id is a
    // claim until the saved form proves it.
    $built = FormNotificationBuilder::build(
        bothNotifications('ghost_field'),
        planForm(true, [emailField()]),
        owner()
    );

    expect($built)->toHaveCount(1)
        ->and($built[0]['settings']['send_to'])->toBe('owner@example.com');
});

it('drops a confirmation aimed at a field that cannot hold an address', function () {
    $built = FormNotificationBuilder::build(
        bothNotifications('full_name'),
        planForm(true, [['id' => 'full_name', 'name' => 'שם מלא', 'type' => 'text']]),
        owner()
    );

    expect($built)->toHaveCount(1);
});

it('never echoes the answers back in the respondent confirmation', function () {
    // The confirmation lands in an inbox the respondent may share, and they
    // already know what they submitted.
    $built = FormNotificationBuilder::build(
        bothNotifications(),
        planForm(true, [emailField()]),
        owner()
    );

    expect($built[1]['settings']['include_submission_data'])->toBeFalse();
    expect($built[1]['settings']['include_hidden_fields_submission_data'])->toBeFalse();
    expect($built[0]['settings']['include_submission_data'])->toBeTrue();
});

it('produces nothing when the model wrote no usable copy', function () {
    expect(FormNotificationBuilder::build([], planForm(true, [emailField()]), owner()))->toBe([]);

    expect(FormNotificationBuilder::build(
        ['owner_notification' => ['subject' => 'נושא', 'email_content' => '']],
        planForm(true, [emailField()]),
        owner()
    ))->toBe([]);
});

it('fills every field the email integration requires', function () {
    $built = FormNotificationBuilder::build(
        bothNotifications(),
        planForm(true, [emailField()]),
        owner()
    );

    foreach ($built as $integration) {
        expect($integration['settings'])
            ->toHaveKeys(['send_to', 'sender_name', 'subject', 'email_content', 'include_submission_data'])
            ->and($integration['settings']['sender_name'])->not->toBeEmpty()
            ->and($integration['status'])->toBe('active');
    }
});
