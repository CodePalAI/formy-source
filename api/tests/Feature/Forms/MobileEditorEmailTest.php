<?php

declare(strict_types=1);

/*
| Formy — "carry on editing from a computer".
|
| The client asks for this nudge every time the editor mounts on a phone, and
| its own guard is a component ref that a page reload resets. Three visits in an
| afternoon produced three identical emails, all addressed to whoever created
| the form rather than to whoever was holding the phone.
|
| These tests pin both halves: one message per person per form inside the
| window, and the message goes to the person who opened the editor.
*/

use App\Models\Forms\Form;
use App\Models\User;
use App\Notifications\Forms\MobileEditorEmail;
use Illuminate\Support\Facades\Notification;

beforeEach(function () {
    Notification::fake();
});

function mobileEditorForm(User $creator): Form
{
    $workspace = test()->createUserWorkspace($creator);

    return test()->createForm($creator, $workspace, ['title' => 'טופס']);
}

it('sends the nudge once inside the cooldown window', function () {
    $user = $this->createUser();
    $form = mobileEditorForm($user);
    $this->actingAsUser($user);

    $first = $this->getJson(route('open.forms.mobile-editor-email', $form->id));
    $second = $this->getJson(route('open.forms.mobile-editor-email', $form->id));

    $first->assertSuccessful()->assertJsonPath('sent', true);
    // The second call is a success, not an error: the caller fires and forgets,
    // and nothing went wrong — we simply had already said it.
    $second->assertSuccessful()->assertJsonPath('sent', false);

    Notification::assertSentToTimes($user, MobileEditorEmail::class, 1);
});

it('sends again once the cooldown has passed', function () {
    $user = $this->createUser();
    $form = mobileEditorForm($user);
    $this->actingAsUser($user);

    $this->getJson(route('open.forms.mobile-editor-email', $form->id))->assertSuccessful();

    $this->travel(25)->hours();

    $this->getJson(route('open.forms.mobile-editor-email', $form->id))
        ->assertSuccessful()
        ->assertJsonPath('sent', true);

    Notification::assertSentToTimes($user, MobileEditorEmail::class, 2);
});

it('keeps the cooldown per person rather than per form', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $first = $this->createForm($user, $workspace, ['title' => 'ראשון']);
    $second = $this->createForm($user, $workspace, ['title' => 'שני']);
    $this->actingAsUser($user);

    $this->getJson(route('open.forms.mobile-editor-email', $first->id))->assertSuccessful();
    $this->getJson(route('open.forms.mobile-editor-email', $second->id))
        ->assertSuccessful()
        // Not an error. The request did exactly what it should; there was
        // simply nothing left to tell this person.
        ->assertJsonPath('sent', false);

    // The cooldown used to carry the form id, which made it a property of the
    // form rather than of the inbox. Somebody tidying up two forms on their
    // phone one morning got two of these — and the guard reported itself as
    // working the entire time, because per-form it was.
    //
    // This is the reported case, not a hypothetical one: an account received
    // two of these within the same hour.
    Notification::assertSentToTimes($user, MobileEditorEmail::class, 1);
});

it('emails the person holding the phone, not the form creator', function () {
    $creator = $this->createUser();
    $form = mobileEditorForm($creator);

    $teammate = $this->createUser();
    $form->workspace->users()->syncWithoutDetaching([$teammate->id => ['role' => 'admin']]);
    $this->actingAsUser($teammate);

    $this->getJson(route('open.forms.mobile-editor-email', $form->id))->assertSuccessful();

    Notification::assertSentTo($teammate, MobileEditorEmail::class);
    Notification::assertNotSentTo($creator, MobileEditorEmail::class);
});

it('sends every time when the cooldown is switched off', function () {
    config(['formy.mobile_editor_email.cooldown_hours' => 0]);

    $user = $this->createUser();
    $form = mobileEditorForm($user);
    $this->actingAsUser($user);

    $this->getJson(route('open.forms.mobile-editor-email', $form->id))->assertSuccessful();
    $this->getJson(route('open.forms.mobile-editor-email', $form->id))->assertSuccessful();

    Notification::assertSentToTimes($user, MobileEditorEmail::class, 2);
});
