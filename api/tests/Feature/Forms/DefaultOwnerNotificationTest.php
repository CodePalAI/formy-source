<?php

use App\Http\Resources\FormResource;
use App\Models\Integration\FormIntegration;
use App\Service\Forms\DefaultOwnerNotification;

/**
 * Every new form emails its owner on each new response, from the start, and
 * nothing about existing forms changes.
 */
function storeNewForm($test, $user, $workspace, array $extra = [])
{
    $payload = (new FormResource($test->makeForm($user, $workspace)))->toArray(request());

    return $test->postJson(route('open.forms.store'), array_merge($payload, [
        'workspace_id' => $workspace->id,
    ], $extra));
}

it('gives a new form one owner email notification, on by default', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $formId = storeNewForm($this, $user, $workspace, ['title' => 'הרשמה לחוג'])
        ->assertSuccessful()
        ->json('form.id');

    $integrations = FormIntegration::where('form_id', $formId)->get();

    expect($integrations)->toHaveCount(1);

    $integration = $integrations->first();

    expect($integration->integration_id)->toBe('email')
        ->and($integration->status)->toBe(FormIntegration::STATUS_ACTIVE)
        ->and($integration->data->send_to)->toBe($user->email)
        ->and($integration->data->include_submission_data)->toBeTrue()
        ->and($integration->data->subject)->toContain('הרשמה לחוג')
        ->and(DefaultOwnerNotification::isDefault($integration))->toBeTrue();
});

it('escapes the form title inside the notification HTML', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $formId = storeNewForm($this, $user, $workspace, ['title' => 'Tom & Jerry <img src=x onerror=alert(1)>'])
        ->assertSuccessful()
        ->json('form.id');

    $data = FormIntegration::where('form_id', $formId)->firstOrFail()->data;

    expect($data->email_content)->not->toContain('<img')
        ->and($data->email_content)->toContain('Tom &amp; Jerry')
        ->and($data->subject)->toContain('Tom & Jerry');
});

it('lets the owner turn the default notification off', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $formId = storeNewForm($this, $user, $workspace)->assertSuccessful()->json('form.id');
    $integration = FormIntegration::where('form_id', $formId)->firstOrFail();
    $form = \App\Models\Forms\Form::findOrFail($formId);

    $this->deleteJson(route('open.forms.integrations.destroy', [$form, $integration->id]), [
        'expected_revision' => $form->definition_revision,
    ])->assertSuccessful();

    expect(FormIntegration::where('form_id', $formId)->count())->toBe(0);
});

it('does not add a notification to a form that already exists', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $payload = (new FormResource($form))->toArray(request());
    $payload['title'] = 'שם חדש';
    $this->putJson(route('open.forms.update', $form), $payload, ['If-Match' => $payload['etag']])
        ->assertSuccessful();

    expect(FormIntegration::where('form_id', $form->id)->count())->toBe(0);
});

it('can be switched off for an install that cannot send mail', function () {
    config(['formy.forms.default_owner_notification' => false]);

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $formId = storeNewForm($this, $user, $workspace)->assertSuccessful()->json('form.id');

    expect(FormIntegration::where('form_id', $formId)->count())->toBe(0);
});

it('lets the AI owner notification take the default one\'s place', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $formId = storeNewForm($this, $user, $workspace)->assertSuccessful()->json('form.id');

    $this->postJson("/forms/{$formId}/ai/notifications", [
        'notifications' => [
            'owner_notification' => ['subject' => 'פנייה חדשה מהאתר', 'email_content' => 'התקבלה פנייה חדשה.'],
        ],
    ])->assertSuccessful()->assertJsonPath('created', 1);

    $integrations = FormIntegration::where('form_id', $formId)->get();

    expect($integrations)->toHaveCount(1)
        ->and($integrations->first()->data->subject)->toBe('פנייה חדשה מהאתר')
        ->and(DefaultOwnerNotification::isDefault($integrations->first()))->toBeFalse();
});

it('keeps the default when the generator wrote no owner notification', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $formId = storeNewForm($this, $user, $workspace)->assertSuccessful()->json('form.id');

    $this->postJson("/forms/{$formId}/ai/notifications", [
        'notifications' => ['owner_notification' => null],
    ])->assertSuccessful()->assertJsonPath('created', 0);

    $integrations = FormIntegration::where('form_id', $formId)->get();

    expect($integrations)->toHaveCount(1)
        ->and(DefaultOwnerNotification::isDefault($integrations->first()))->toBeTrue();
});

it('never replaces a notification the owner set up themselves', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $formId = storeNewForm($this, $user, $workspace)->assertSuccessful()->json('form.id');
    $integration = FormIntegration::where('form_id', $formId)->firstOrFail();
    $data = (array) $integration->data;
    unset($data[DefaultOwnerNotification::MARKER]);
    $data['subject'] = 'הנושא שלי';
    $integration->update(['data' => $data]);

    $this->postJson("/forms/{$formId}/ai/notifications", [
        'notifications' => [
            'owner_notification' => ['subject' => 'פנייה חדשה מהאתר', 'email_content' => 'התקבלה פנייה חדשה.'],
        ],
    ])->assertSuccessful()->assertJsonPath('created', 0);

    expect(FormIntegration::where('form_id', $formId)->sole()->data->subject)->toBe('הנושא שלי');
});
