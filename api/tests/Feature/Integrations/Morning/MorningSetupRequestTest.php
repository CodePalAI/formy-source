<?php

use App\Mail\MorningSetupRequestMail;
use App\Models\Workspace;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\Mail;

/*
|--------------------------------------------------------------------------
| Morning setup request
|--------------------------------------------------------------------------
|
| The "ask support to connect Morning for us" button. It exists precisely for
| workspaces that do not have the integration yet, so it must survive the kill
| switch, the allowlist and a free plan — gating it on the feature it requests
| would hide it from everyone who needs it. It only sends an email, so
| workspace membership is the bar, plus a verified email (FORMY-SEC-1c:
| support sets the connection up on it); a stranger must still be refused.
|
*/

beforeEach(function () {
    Mail::fake();
    config(['formy.support_email' => 'support@formy.co.il']);
});

it('emails support with the requester and workspace context', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->postJson(
        route('open.workspaces.morning-connections.setup-request', $workspace->id),
        ['form_id' => $form->id],
    )->assertStatus(202)
        ->assertJsonPath('message', trans('messages.morning.setup_request.sent'));

    Mail::assertQueued(MorningSetupRequestMail::class, function ($mail) use ($user, $workspace, $form) {
        return $mail->hasTo('support@formy.co.il')
            && $mail->requester['email'] === $user->email
            && $mail->workspace['id'] === $workspace->id
            && $mail->context['form_id'] === $form->id;
    });
});

it('refuses the request from an account that never verified its email', function () {
    // FORMY-SEC-1c: support connects Morning on this request, so whoever
    // registered someone else's address could have their own Morning account
    // issue that owner's documents.
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $user->forceFill(['email_verified_at' => null])->save();
    $this->actingAs($user->fresh());

    $this->postJson(
        route('open.workspaces.morning-connections.setup-request', $workspace->id),
    )->assertForbidden()
        ->assertJsonPath('type', 'email_verification_required')
        ->assertJsonPath('code', 'connect_morning')
        ->assertJsonPath('feature', 'morning')
        ->assertJsonPath('message', trans('messages.email_verification.connect_morning'));

    Mail::assertNothingQueued();
    Mail::assertNothingSent();
});

it('sends even when the Morning kill switch is off', function () {
    // The whole point of the request is that this workspace cannot use Morning
    // yet. Running the availability gate here would make the button unreachable
    // for exactly the people it is for.
    config(['morning.enabled' => false]);

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $this->postJson(
        route('open.workspaces.morning-connections.setup-request', $workspace->id),
    )->assertStatus(202);

    Mail::assertQueued(MorningSetupRequestMail::class);
});

it('ignores a form id belonging to another workspace', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $stranger = $this->createUser();
    $otherWorkspace = $this->createUserWorkspace($stranger);
    $otherForm = $this->createForm($stranger, $otherWorkspace);

    $this->postJson(
        route('open.workspaces.morning-connections.setup-request', $workspace->id),
        ['form_id' => $otherForm->id],
    )->assertStatus(202);

    Mail::assertQueued(
        MorningSetupRequestMail::class,
        fn ($mail) => $mail->context['form_id'] === null,
    );
});

it('refuses a user who is not a member of the workspace', function () {
    $owner = $this->createUser();
    $workspace = $this->createUserWorkspace($owner);

    $this->actingAsUser();

    $this->postJson(
        route('open.workspaces.morning-connections.setup-request', $workspace->id),
    )->assertStatus(403);

    Mail::assertNothingQueued();
});

it('refuses a guest', function () {
    $workspace = Workspace::factory()->create();

    $this->postJson(
        route('open.workspaces.morning-connections.setup-request', $workspace->id),
    )->assertStatus(401);

    Mail::assertNothingQueued();
});

it('reports the request as unavailable when no recipient is configured', function () {
    config(['formy.support_email' => null, 'opnform.admin_emails' => []]);

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $this->postJson(
        route('open.workspaces.morning-connections.setup-request', $workspace->id),
    )->assertStatus(503);

    Mail::assertNothingQueued();
});

it('does not share its throttle counter with ordinary editor traffic', function () {
    // The regression this file exists to pin. An unnamed `throttle:x,y` keys on
    // sha1(user id) with no prefix — the *same* key the `api` middleware
    // group's own `throttle:100,1` increments on every single API call.
    // Without a distinct prefix, loading the form editor spends the request
    // budget and the user's very first click comes back 429.
    $this->withMiddleware(ThrottleRequests::class);

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    // Comfortably more ordinary calls than the endpoint's own hourly budget.
    foreach (range(1, 10) as $ignored) {
        $this->getJson(route('open.workspaces.index'))->assertSuccessful();
    }

    $this->postJson(
        route('open.workspaces.morning-connections.setup-request', $workspace->id),
    )->assertStatus(202);

    Mail::assertQueued(MorningSetupRequestMail::class);
});

it('refuses a fourth setup request within the hour', function () {
    $this->withMiddleware(ThrottleRequests::class);

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    foreach (range(1, 3) as $ignored) {
        $this->postJson(
            route('open.workspaces.morning-connections.setup-request', $workspace->id),
        )->assertStatus(202);
    }

    $this->postJson(
        route('open.workspaces.morning-connections.setup-request', $workspace->id),
    )->assertStatus(429);

    Mail::assertQueuedCount(3);
});

it('tells support which answer the owner got when connecting failed, and nothing it does not know', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $this->postJson(route('open.workspaces.morning-connections.setup-request', $workspace->id), ['reason' => 'cannot_activate'])
        ->assertStatus(202);
    Mail::assertQueued(MorningSetupRequestMail::class, fn ($mail) => $mail->context['reason'] === 'cannot_activate');

    $this->postJson(route('open.workspaces.morning-connections.setup-request', $workspace->id), ['reason' => '<b>anything</b>'])
        ->assertStatus(202);
    Mail::assertQueued(MorningSetupRequestMail::class, fn ($mail) => $mail->context['reason'] === null);
});
