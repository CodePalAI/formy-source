<?php

use App\Mail\IntegrationRequestMail;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Mail;

/*
|--------------------------------------------------------------------------
| "We couldn't find the integration we need"
|--------------------------------------------------------------------------
|
| The catalogue lists what we already built; this endpoint is how a customer
| tells us what we didn't. It is authenticated on purpose — the requester is
| read off the session so the panel can ask for the tool name and nothing
| else — which also means the request must never accept an anonymous caller.
*/

beforeEach(function () {
    Mail::fake();
});

it('emails requests only to the Formy integration inbox by default', function () {
    Config::set('opnform.admin_emails', ['admin@formy.test']);
    $this->actingAsUser();

    $this->postJson(route('open.integrations.request'), [
        'tool' => 'Monday.com',
    ])->assertStatus(202);

    Mail::assertQueued(
        IntegrationRequestMail::class,
        fn ($mail) => $mail->hasTo('tomer@formy.co.il') && count($mail->to) === 1,
    );
});

it('emails a valid request to the configured recipient', function () {
    Config::set('formy.integrations.request_recipient', 'integrations@formy.test');
    $user = $this->actingAsUser();
    $workspace = createUserWorkspace($user);
    $form = createForm($user, $workspace);

    $response = $this->postJson(route('open.integrations.request'), [
        'tool' => 'Monday.com',
        'details' => 'ליצור פריט חדש בלוח בכל פעם שמתקבלת תגובה.',
        'form_id' => $form->id,
    ]);

    $response->assertStatus(202);
    $response->assertJsonStructure(['message']);

    Mail::assertQueued(IntegrationRequestMail::class, function ($mail) use ($user, $form) {
        return $mail->hasTo('integrations@formy.test')
            && $mail->payload['tool'] === 'Monday.com'
            && $mail->requester['email'] === $user->email
            && $mail->requester['form_id'] === $form->id;
    });
});

it('accepts a request with only the tool name', function () {
    $this->actingAsUser();

    $this->postJson(route('open.integrations.request'), [
        'tool' => 'Airtable',
    ])->assertStatus(202);

    Mail::assertQueued(
        IntegrationRequestMail::class,
        fn ($mail) => $mail->payload['details'] === '' && $mail->requester['form_id'] === null,
    );
});

it('drops form context the requester cannot access', function () {
    $owner = $this->createUser();
    $foreignForm = createForm($owner, createUserWorkspace($owner));

    $this->actingAsUser();

    $this->postJson(route('open.integrations.request'), [
        'tool' => 'HubSpot',
        'form_id' => $foreignForm->id,
    ])->assertStatus(202);

    Mail::assertQueued(
        IntegrationRequestMail::class,
        fn ($mail) => $mail->requester['form_id'] === null,
    );
});

it('rejects anonymous requests', function () {
    $this->postJson(route('open.integrations.request'), [
        'tool' => 'Monday.com',
    ])->assertStatus(401);

    Mail::assertNothingQueued();
});

it('rejects a request with no tool name', function () {
    $this->actingAsUser();

    $this->postJson(route('open.integrations.request'), [
        'tool' => '',
        'details' => 'משהו שיתחבר למערכת שלנו',
    ])->assertStatus(422);

    Mail::assertNothingQueued();
});

it('falls back to ADMIN_EMAILS when no integrations recipient is configured', function () {
    Config::set('formy.integrations.request_recipient', null);
    Config::set('opnform.admin_emails', ['admin@formy.test']);

    $this->actingAsUser();

    $this->postJson(route('open.integrations.request'), [
        'tool' => 'Salesforce',
    ])->assertStatus(202);

    Mail::assertQueued(IntegrationRequestMail::class, fn ($mail) => $mail->hasTo('admin@formy.test'));
});

it('returns 503 when no recipient is configured at all', function () {
    Config::set('formy.integrations.request_recipient', null);
    Config::set('opnform.admin_emails', []);

    $this->actingAsUser();

    $this->postJson(route('open.integrations.request'), [
        'tool' => 'Salesforce',
    ])->assertStatus(503);

    Mail::assertNothingQueued();
});
