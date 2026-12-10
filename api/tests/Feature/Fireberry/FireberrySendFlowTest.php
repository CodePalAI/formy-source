<?php

use App\Jobs\Fireberry\FireberryWriteBackJob;
use App\Models\Fireberry\FireberryCredential;
use App\Models\Fireberry\FireberryIdentity;
use App\Models\Fireberry\FireberryReturn;
use App\Models\Fireberry\FireberryTemplate;
use App\Models\Forms\FillLink;
use App\Models\Partners\PartnerConnection;
use App\Models\Partners\PartnerTrial;
use App\Service\Fireberry\Auth\FireberrySessionTokens;
use App\Service\Fireberry\Billing\FireberryEntitlement;
use App\Service\Fireberry\Returns\FireberryWriteBack;
use App\Service\Plans\PlanPolicy;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;

/*
|--------------------------------------------------------------------------
| From a Fireberry card and back
|--------------------------------------------------------------------------
|
| A form goes out from a card already holding what the card knows; the
| customer answers only what is missing; the answers come back to the card:
| empty fields filled, changed ones waiting for a person, never a silent
| overwrite. The first real send starts the 14-day trial; tests before it
| are free and capped; after the trial, sending locks but nothing already
| sent breaks.
|
*/

const FBF_ORIGIN = 'https://1-11111111-2222-3333-4444-555555555555.apps.fireberry.com';
const FBF_ORG = '6faa241f-590b-47d8-bff9-9f61076c8ee2';
const FBF_RECORD = '9b48a43f-1597-430e-a61d-f5a5921b376e';

beforeEach(function () {
    config([
        'fireberry.enabled' => true,
        'fireberry.org_allowlist' => [],
        'fireberry.component_origins' => [FBF_ORIGIN],
        'app.front_url' => 'https://formy.co.il',
        'formy.pricing_enabled' => true,
        'pdf.enabled' => false,
    ]);
    Mail::fake();

    $this->owner = $this->createUser(['email' => 'owner@example.test', 'email_verified_at' => now()]);
    $this->workspace = $this->createUserWorkspace($this->owner);
    $this->connection = PartnerConnection::query()->create([
        'partner' => 'fireberry', 'external_org_id' => FBF_ORG, 'workspace_id' => $this->workspace->id,
        'owner_user_id' => $this->owner->id, 'status' => 'verified', 'verified_at' => now(),
        'first_seen_at' => now(), 'session_version' => 1, 'test_completions' => 0,
    ]);
    $this->identity = FireberryIdentity::query()->create([
        'partner_connection_id' => $this->connection->id, 'fireberry_user_id' => 'a6a54dd6-9cfe-4a3e-9135-a9ffc3a662f6',
        'email' => 'owner@example.test', 'full_name' => 'תומר גל', 'role' => 'owner', 'status' => 'active',
        'user_id' => $this->owner->id, 'verified_at' => now(), 'session_version' => 1,
    ]);
    $this->form = $this->createForm($this->owner, $this->workspace, [
        'visibility' => 'public',
        'title' => 'השלמת פרטים',
        'properties' => [
            ['id' => 'fb-full-name', 'type' => 'text', 'name' => 'שם מלא', 'required' => true],
            ['id' => 'fb-id-number', 'type' => 'text', 'name' => 'ת.ז.'],
            ['id' => 'fb-mobile', 'type' => 'phone_number', 'name' => 'טלפון נייד'],
            ['id' => 'fb-email', 'type' => 'email', 'name' => 'אימייל'],
            ['id' => 'fb-city', 'type' => 'text', 'name' => 'עיר'],
        ],
    ]);
    $this->template = FireberryTemplate::query()->create([
        'partner_connection_id' => $this->connection->id, 'form_id' => $this->form->id, 'object_type' => 1,
        'starter_key' => 'details_consent', 'enabled' => true, 'position' => 0, 'mapping_health' => 'ok',
        'mapping' => ['version' => 1, 'entries' => [
            ['field' => 'fb-full-name', 'target' => 'self', 'fb_field' => 'accountname', 'fb_type' => 'text', 'fb_label' => 'שם לקוח', 'when_known' => 'confirm', 'write_back' => 'fill_empty', 'status' => 'ok'],
            ['field' => 'fb-id-number', 'target' => 'self', 'fb_field' => 'idnumber', 'fb_type' => 'text', 'fb_label' => 'ת.ז./ח.פ.', 'when_known' => 'hide', 'write_back' => 'fill_empty', 'status' => 'ok'],
            ['field' => 'fb-mobile', 'target' => 'self', 'fb_field' => 'telephone1', 'fb_type' => 'telephone', 'fb_label' => 'טלפון ראשי', 'when_known' => 'hide', 'write_back' => 'fill_empty', 'status' => 'ok'],
            ['field' => 'fb-email', 'target' => 'self', 'fb_field' => 'emailaddress1', 'fb_type' => 'emailAddress', 'fb_label' => 'דואר אלקטרוני', 'when_known' => 'hide', 'write_back' => 'fill_empty', 'status' => 'ok'],
            ['field' => 'fb-city', 'target' => 'self', 'fb_field' => 'billingcity', 'fb_type' => 'text', 'fb_label' => 'עיר', 'when_known' => 'confirm', 'write_back' => 'fill_empty', 'status' => 'ok'],
        ]],
    ]);
});

function fbfHeaders(): array
{
    $token = FireberrySessionTokens::fromConfig()->mint(test()->identity->fresh(), test()->connection->fresh())['token'];

    return ['Origin' => FBF_ORIGIN, 'X-Formy-Fireberry' => '1', FireberrySessionTokens::HEADER => $token];
}

function fbfSend(array $overrides = [])
{
    return test()->withHeaders(fbfHeaders())->postJson('/fireberry/v1/fill-links', array_replace_recursive([
        'template_id' => test()->template->id,
        'object_type' => 1,
        'record_id' => FBF_RECORD,
        'record_label' => 'שמרית נרקיס (דוגמה)',
        'card' => ['self' => ['accountname' => 'שמרית נרקיס', 'idnumber' => '333333333', 'billingcity' => 'חיפה']],
        'channel' => 'copy',
        'recipient' => ['name' => 'שמרית נרקיס'],
    ], $overrides));
}

function fbfAnswer(string $url, array $answers)
{
    $token = substr($url, strrpos($url, '/') + 1);
    $form = test()->form->fresh();

    return test()->postJson(route('forms.answer', $form->slug), array_merge($answers, [
        'fill_link_token' => $token,
        'expected_form_revision' => $form->definition_revision,
    ]));
}

it('sends from the card with the card\'s values, and starts the trial on the first real send', function () {
    expect(FireberryEntitlement::make()->state($this->connection))->toBe('pre_trial');

    $response = fbfSend()->assertCreated()
        ->assertJsonPath('trial_started', true)
        ->assertJsonPath('fill_link.status', 'sent')
        ->assertJsonPath('fill_link.sent_by', 'תומר גל')
        ->assertJsonPath('entitlement.state', 'trial')
        ->assertJsonPath('entitlement.trial.sms_allowance', 20)
        ->assertJsonPath('entitlement.plan.tier', 'basic')
        ->assertJsonPath('entitlement.plan.name', 'Basic');
    // The count starts again at the end of the window, never "this month" by assumption.
    expect($response->json('entitlement.plan.signed_resets_at'))->toBeString()
        ->and(\Illuminate\Support\Carbon::parse($response->json('entitlement.plan.signed_resets_at'))->isFuture())->toBeTrue();

    $link = FillLink::query()->firstOrFail();
    expect($link->modes())->toBe(['fb-full-name' => 'confirm', 'fb-id-number' => 'hide', 'fb-city' => 'confirm'])
        ->and($link->is_test)->toBeFalse()
        ->and($link->entitled_at_send)->toBeTrue()
        ->and($response->json('url'))->toStartWith('https://formy.co.il/r/');

    $connection = $this->connection->fresh();
    expect($connection->first_send_at)->not->toBeNull()
        ->and($connection->first_real_send_at)->not->toBeNull()
        ->and(PartnerTrial::query()->where('external_org_id', FBF_ORG)->exists())->toBeTrue();

    // The trial is Basic with phone delivery kept, and its own SMS allowance.
    $workspace = $this->workspace->fresh();
    expect(PlanPolicy::tierForWorkspace($workspace))->toBe('basic')
        ->and(PlanPolicy::workspaceHasFeature($workspace, 'phone_delivery'))->toBeTrue()
        ->and(PlanPolicy::workspaceLimit($workspace, 'messaging_credits_per_month'))->toBe(20)
        ->and(PlanPolicy::workspaceHasFeature($workspace, 'bulk_send'))->toBeFalse();
});

it('keeps tests before the trial free, capped, and out of the signed-document count', function () {
    config(['fireberry.trial.test_completions_cap' => 2]);

    foreach ([1, 2] as $n) {
        $sent = fbfSend(['channel' => 'qr'])->assertCreated()->assertJsonPath('trial_started', false)->assertJsonPath('fill_link.is_test', true);
        fbfAnswer($sent->json('url'), ['fb-full-name' => 'שמרית נרקיס', 'fb-city' => 'חיפה'])->assertSuccessful();
    }

    expect($this->connection->fresh()->test_completions)->toBe(2)
        ->and(FireberryEntitlement::make()->state($this->connection->fresh()))->toBe('pre_trial')
        ->and(PartnerTrial::query()->count())->toBe(0);

    // A test shows what would land in the card, and never writes to it.
    FireberryCredential::query()->create([
        'partner_connection_id' => $this->connection->id, 'token' => str_repeat('a', 36), 'token_fingerprint' => 'fp',
        'owner_fireberry_user_id' => 'a6a54dd6-9cfe-4a3e-9135-a9ffc3a662f6', 'owner_name' => 'תומר גל', 'status' => 'valid',
        'verified_at' => now(), 'credential_version' => 1,
    ]);
    Queue::fake();
    config(['fireberry.trial.test_completions_cap' => 3]);
    $preview = fbfSend(['channel' => 'self'])->assertCreated()->assertJsonPath('fill_link.is_test', true);
    fbfAnswer($preview->json('url'), ['fb-full-name' => 'שמרית נרקיס', 'fb-city' => 'חיפה'])->assertSuccessful();
    $return = FireberryReturn::query()->latest('id')->firstOrFail();
    expect($return->status)->toBe(FireberryReturn::STATUS_PREVIEW)
        ->and($return->isOpen())->toBeFalse()
        ->and($return->note_status)->toBe('skipped')
        ->and($return->file_status)->toBe('skipped');
    Queue::assertNotPushed(FireberryWriteBackJob::class);
    $this->withHeaders(fbfHeaders())->postJson("/fireberry/v1/returns/{$return->id}/claim")->assertStatus(409);

    config(['fireberry.trial.test_completions_cap' => 2]);
    $this->connection->forceFill(['test_completions' => 2])->save();
    fbfSend(['channel' => 'qr'])->assertStatus(402)->assertJsonPath('code', 'fireberry.send.tests_exhausted');
});

it('brings the answers back: empty fields filled, a changed one waits for a person, in the browser', function () {
    $sent = fbfSend()->assertCreated();
    fbfAnswer($sent->json('url'), [
        'fb-full-name' => 'שמרית נרקיס',
        'fb-mobile' => '+972522222222',
        'fb-email' => 'shimrit@example.com',
        'fb-city' => 'תל אביב',
    ])->assertSuccessful();

    $return = FireberryReturn::query()->firstOrFail();
    $fields = collect($return->targets[0]['fields'])->keyBy('fb_field');
    expect($return->status)->toBe('pending')
        // Known and hidden: the card's own value, never sent back.
        ->and($fields->has('idnumber'))->toBeFalse()
        ->and($fields['telephone1']['value'])->toBe('0522222222')
        ->and($fields['billingcity']['value'])->toBe('תל אביב');

    $claim = $this->withHeaders(fbfHeaders())->postJson("/fireberry/v1/returns/{$return->id}/claim")->assertOk();
    // A second component on the same card waits its turn.
    $this->withHeaders(fbfHeaders())->postJson("/fireberry/v1/returns/{$return->id}/claim")->assertStatus(409);

    $this->withHeaders(fbfHeaders())->postJson("/fireberry/v1/returns/{$return->id}/applied", [
        'claim' => $claim->json('claim'),
        'fields' => [
            ['target' => 'self', 'fb_field' => 'accountname', 'action' => 'same'],
            ['target' => 'self', 'fb_field' => 'telephone1', 'action' => 'filled'],
            ['target' => 'self', 'fb_field' => 'emailaddress1', 'action' => 'filled'],
            ['target' => 'self', 'fb_field' => 'billingcity', 'action' => 'conflict', 'old' => 'חיפה'],
        ],
        'note' => ['status' => 'created', 'id' => 'note-1'],
    ])->assertOk()->assertJsonPath('return.status', 'needs_approval')->assertJsonPath('return.open_conflicts', 1);

    expect($this->connection->fresh()->first_write_back_at)->not->toBeNull()
        ->and($this->connection->fresh()->first_completion_at)->not->toBeNull();

    $this->withHeaders(fbfHeaders())->postJson("/fireberry/v1/returns/{$return->id}/decisions", [
        'decisions' => [['target' => 'self', 'fb_field' => 'billingcity', 'decision' => 'update', 'applied' => true]],
    ])->assertOk()->assertJsonPath('return.status', 'applied');
});

it('writes back in the background with the organization\'s token, and never overwrites a filled field', function () {
    Queue::fake([FireberryWriteBackJob::class]);
    FireberryCredential::query()->create([
        'partner_connection_id' => $this->connection->id, 'token' => '11111111-1111-1111-1111-111111111111',
        'token_fingerprint' => 'x', 'status' => 'valid', 'verified_at' => now(), 'credential_version' => 1,
    ]);

    $sent = fbfSend()->assertCreated();
    fbfAnswer($sent->json('url'), ['fb-full-name' => 'שמרית נרקיס', 'fb-mobile' => '+972522222222', 'fb-city' => 'תל אביב'])->assertSuccessful();
    Queue::assertPushed(FireberryWriteBackJob::class);

    Http::fake([
        'api.fireberry.com/api/v3/query' => Http::response(['success' => true, 'data' => [[
            'accountname' => 'שמרית נרקיס', 'telephone1' => null, 'billingcity' => 'חיפה',
        ]]]),
        'api.fireberry.com/api/record/account/*' => Http::response(['success' => true, 'data' => []]),
        'api.fireberry.com/api/record/note' => Http::response(['success' => true, 'data' => ['Record' => ['noteid' => 'n-1']]]),
    ]);

    (new FireberryWriteBackJob(FireberryReturn::query()->firstOrFail()->id))->handle(app(FireberryWriteBack::class));

    Http::assertSent(fn ($request) => str_contains($request->url(), '/api/record/account/' . FBF_RECORD)
        && $request->method() === 'PUT'
        && $request->data() === ['telephone1' => '0522222222']
        && $request->header('tokenid')[0] === '11111111-1111-1111-1111-111111111111');
    Http::assertSent(fn ($request) => str_ends_with($request->url(), '/api/record/note')
        && str_contains($request['notetext'], 'השלמת פרטים')
        && $request['objecttypecode'] === 1);

    $return = FireberryReturn::query()->firstOrFail();
    $fields = collect($return->targets[0]['fields'])->keyBy('fb_field');
    expect($return->status)->toBe('needs_approval')
        ->and($return->mode)->toBe('background')
        ->and($return->note_status)->toBe('created')
        ->and($fields['telephone1']['action'])->toBe('filled')
        ->and($fields['billingcity']['action'])->toBe('conflict')
        ->and($fields['billingcity']['old'])->toBe('חיפה')
        ->and($fields['accountname']['action'])->toBe('same');
});

it('meters a send to oneself once the trial started, and still never writes it to the card', function () {
    fbfSend()->assertCreated()->assertJsonPath('trial_started', true);

    $self = fbfSend(['channel' => 'self', 'test' => true])->assertCreated()
        ->assertJsonPath('fill_link.is_test', true);
    $link = FillLink::query()->findOrFail($self->json('fill_link.id'));
    expect($link->entitled_at_send)->toBeTrue();

    // Reserved at send (so it counts like any document), and still a preview.
    fbfAnswer($self->json('url'), ['fb-full-name' => 'שמרית נרקיס'])->assertSuccessful();
    expect(FireberryReturn::query()->where('fill_link_id', $link->id)->value('status'))->toBe('preview');

    // A component cannot turn a send to a customer into a free test.
    fbfSend(['test' => true, 'recipient' => ['name' => 'שמרית', 'phone' => '0522222222']])->assertCreated()
        ->assertJsonPath('fill_link.is_test', false);
});

it('never uses the organization\'s token for a request a sender made', function () {
    Queue::fake([FireberryWriteBackJob::class]);
    FireberryCredential::query()->create([
        'partner_connection_id' => $this->connection->id, 'token' => '11111111-1111-1111-1111-111111111111',
        'token_fingerprint' => 'x', 'status' => 'valid', 'verified_at' => now(), 'credential_version' => 1,
    ]);
    $this->identity->forceFill(['role' => 'sender'])->save();

    $sent = fbfSend()->assertCreated();
    fbfAnswer($sent->json('url'), ['fb-full-name' => 'שמרית נרקיס', 'fb-mobile' => '+972522222222'])->assertSuccessful();

    // Not queued, and a job queued anyway (a token connected later) writes nothing.
    Queue::assertNotPushed(FireberryWriteBackJob::class);
    Http::fake();
    (new FireberryWriteBackJob(FireberryReturn::query()->firstOrFail()->id))->handle(app(FireberryWriteBack::class));
    Http::assertNothingSent();
    expect(FireberryReturn::query()->firstOrFail()->status)->toBe('pending');
});

it('locks sending softly after the trial, while forms already sent still complete', function () {
    $sent = fbfSend()->assertCreated()->assertJsonPath('entitlement.state', 'trial');

    $this->travel(15)->days();
    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();
    $this->owner->flushCache();

    expect(FireberryEntitlement::make()->state($this->connection->fresh()))->toBe('locked');
    fbfSend()->assertStatus(402)->assertJsonPath('code', 'fireberry.send.locked')->assertJsonPath('entitlement.reason', 'trial_ended');

    // The link sent during the trial still opens and completes.
    fbfAnswer($sent->json('url'), ['fb-full-name' => 'שמרית נרקיס', 'fb-city' => 'חיפה'])->assertSuccessful();
    expect(FillLink::query()->firstOrFail()->status)->toBe('completed');

    // History stays readable.
    $this->withHeaders(fbfHeaders())->getJson('/fireberry/v1/records/1/' . FBF_RECORD)
        ->assertOk()->assertJsonPath('requests.0.status', 'completed')->assertJsonPath('entitlement.state', 'locked');
});

it('gives each organization and each account one trial, ever', function () {
    fbfSend()->assertCreated()->assertJsonPath('trial_started', true);
    $this->travel(15)->days();
    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();

    // The same owner connecting a second organization is not given another.
    $other = PartnerConnection::query()->create([
        'partner' => 'fireberry', 'external_org_id' => '00000000-1111-2222-3333-444444444444',
        'workspace_id' => $this->workspace->id, 'owner_user_id' => $this->owner->id, 'status' => 'verified',
        'session_version' => 1, 'test_completions' => 0,
    ]);

    expect(FireberryEntitlement::make()->state($other))->toBe('locked');
});

it('refuses to send a template whose mapping no longer fits Fireberry', function () {
    $this->template->forceFill(['mapping_health' => 'broken', 'mapping_issues' => [['field' => 'fb-city', 'code' => 'fireberry_field_missing', 'severity' => 'blocking']]])->save();

    fbfSend()->assertStatus(409)->assertJsonPath('code', 'fireberry.send.mapping_broken')->assertJsonPath('issues.0.field', 'fb-city');
    expect(FillLink::query()->count())->toBe(0);
});

it('counts unanswered tests against the cap, so no number of them gets past it', function () {
    config(['fireberry.trial.test_completions_cap' => 2]);

    $first = fbfSend(['channel' => 'qr'])->assertCreated()->assertJsonPath('entitlement.tests.used', 1);
    fbfSend(['channel' => 'qr'])->assertCreated()->assertJsonPath('entitlement.tests.used', 2);
    fbfSend(['channel' => 'qr'])->assertStatus(402)->assertJsonPath('code', 'fireberry.send.tests_exhausted');
    fbfSend(['channel' => 'self'])->assertStatus(402)->assertJsonPath('code', 'fireberry.send.tests_exhausted');

    // An answered test still counts; an expired one gives its place back.
    fbfAnswer($first->json('url'), ['fb-full-name' => 'שמרית נרקיס'])->assertSuccessful();
    fbfSend(['channel' => 'qr'])->assertStatus(402);
    FillLink::query()->where('status', '!=', FillLink::STATUS_COMPLETED)->update(['expires_at' => now()->subMinute()]);
    fbfSend(['channel' => 'qr'])->assertCreated()->assertJsonPath('entitlement.tests.used', 2);
    expect(PartnerTrial::query()->count())->toBe(0);
});

it('checks the last free test again under the lock, where the link is made', function () {
    config(['fireberry.trial.test_completions_cap' => 1]);
    $raced = false;
    // Another request's test lands between the first check and the lock.
    \Illuminate\Support\Facades\DB::listen(function ($query) use (&$raced) {
        if ($raced || ! str_contains($query->sql, 'fill_links') || ! str_contains($query->sql, 'is_test')) {
            return;
        }
        $raced = true;
        FillLink::query()->create([
            'form_id' => test()->form->id, 'workspace_id' => test()->workspace->id, 'token_hash' => FillLink::hashToken(\Illuminate\Support\Str::random(32)),
            'status' => FillLink::STATUS_SENT, 'channel' => 'qr', 'is_test' => true, 'expires_at' => now()->addDays(30),
            'partner_connection_id' => test()->connection->id, 'external_partner' => 'fireberry',
        ]);
    });

    fbfSend(['channel' => 'qr'])->assertStatus(402)->assertJsonPath('code', 'fireberry.send.tests_exhausted');
    expect($raced)->toBeTrue()
        ->and(FillLink::query()->count())->toBe(1);
});

it('sends a test to oneself only to one\'s own address', function () {
    $self = fbfSend(['channel' => 'self', 'recipient' => ['name' => 'שמרית', 'email' => 'shimrit@example.test', 'phone' => '0546518740']])
        ->assertCreated()->assertJsonPath('fill_link.is_test', true);

    $link = FillLink::query()->findOrFail($self->json('fill_link.id'));
    expect($link->recipient_email)->toBe('owner@example.test')
        ->and($link->recipient_phone)->toBeNull();
    Mail::assertQueued(\App\Mail\Fireberry\FillLinkInvitationMail::class, fn ($mail) => $mail->hasTo('owner@example.test'));
    Mail::assertNotQueued(\App\Mail\Fireberry\FillLinkInvitationMail::class, fn ($mail) => $mail->hasTo('shimrit@example.test'));
});

it('treats an address as a test only where the link goes to it', function () {
    // The card's email is mine, but the link goes out by WhatsApp: a real send.
    fbfSend(['channel' => 'whatsapp_me', 'recipient' => ['name' => 'שמרית', 'email' => 'owner@example.test', 'phone' => '0546518740']])
        ->assertCreated()->assertJsonPath('fill_link.is_test', false)->assertJsonPath('trial_started', true);

    // An email to my own address is a test.
    fbfSend(['channel' => 'email', 'recipient' => ['name' => 'תומר', 'email' => 'Owner@Example.test']])
        ->assertCreated()->assertJsonPath('fill_link.is_test', true);
});

it('never fails the customer\'s saved answer, nor skips what follows it, when the card side fails', function () {
    \Illuminate\Support\Facades\Event::fake([\App\Events\Forms\FormSubmitted::class]);
    $sent = fbfSend()->assertCreated();
    $link = FillLink::query()->findOrFail($sent->json('fill_link.id'));
    $failures = 0;
    // The card side breaks: the connection cannot be read, and the return cannot be built.
    \Illuminate\Support\Facades\DB::listen(function ($query) use (&$failures) {
        if ($failures < 2 && (str_contains($query->sql, '"partner_connections"."id" = ?') || str_contains($query->sql, 'from "fireberry_templates"'))) {
            $failures++;
            throw new RuntimeException('card side down');
        }
    });

    fbfAnswer($sent->json('url'), ['fb-full-name' => 'שמרית נרקיס', 'fb-city' => 'חיפה'])->assertSuccessful();

    expect($failures)->toBe(2)
        ->and($link->fresh()->status)->toBe(FillLink::STATUS_COMPLETED)
        ->and($link->fresh()->submission_id)->not->toBeNull();
    \Illuminate\Support\Facades\Event::assertDispatched(\App\Events\Forms\FormSubmitted::class);
});

it('never sends a template whose form moved to another workspace', function () {
    $elsewhere = $this->createUserWorkspace($this->createUser());
    $this->form->forceFill(['workspace_id' => $elsewhere->id])->save();

    fbfSend()->assertStatus(422)->assertJsonPath('code', 'fireberry.send.template_unavailable');
    expect(FillLink::query()->count())->toBe(0);

    $templates = $this->withHeaders(fbfHeaders())->getJson('/fireberry/v1/templates')->assertOk()->json('templates');
    expect(collect($templates)->pluck('id')->all())->not->toContain($this->template->id);
    $this->withHeaders(fbfHeaders())->putJson('/fireberry/v1/templates/' . $this->template->id, ['enabled' => false])->assertNotFound();
    $state = $this->withHeaders(fbfHeaders())->getJson('/fireberry/v1/state')->assertOk();
    expect(collect($state->json('templates'))->pluck('id')->all())->not->toContain($this->template->id);
});

it('decides a free test again under the lock, against a trial that started meanwhile', function () {
    $started = false;
    // Another person's first real send starts the trial between this test's first check and the lock.
    \Illuminate\Support\Facades\DB::listen(function ($query) use (&$started) {
        if ($started || ! str_contains($query->sql, 'fill_links') || ! str_contains($query->sql, 'is_test')) {
            return;
        }
        $started = true;
        \App\Service\Fireberry\Billing\PartnerTrialService::make()->start(test()->connection->fresh());
    });

    fbfSend(['channel' => 'qr'])->assertStatus(402)->assertJsonPath('code', 'fireberry.send.tests_exhausted');
    expect($started)->toBeTrue()
        ->and(FillLink::query()->where('is_test', true)->count())->toBe(0);
});

/** Send, answer and claim a return, then report it written in the browser: the phone filled, the rest already there. */
function fbfWrittenInBrowser(?array $note = null, ?callable $beforeReport = null): \Illuminate\Testing\TestResponse
{
    $sent = fbfSend()->assertCreated();
    fbfAnswer($sent->json('url'), ['fb-full-name' => 'שמרית נרקיס', 'fb-mobile' => '+972522222222'])->assertSuccessful();
    $return = FireberryReturn::query()->latest('id')->firstOrFail();

    $claim = test()->withHeaders(fbfHeaders())->postJson("/fireberry/v1/returns/{$return->id}/claim")->assertOk();
    // The browser no longer writes the note, so it is not handed one.
    expect($claim->json())->not->toHaveKey('note_html');

    $fields = collect($return->targets[0]['fields'])->map(fn (array $field) => [
        'target' => 'self',
        'fb_field' => $field['fb_field'],
        'action' => $field['fb_field'] === 'telephone1' ? 'filled' : 'same',
    ])->values()->all();

    if ($beforeReport !== null) {
        $beforeReport($return);
    }

    return test()->withHeaders(fbfHeaders())->postJson("/fireberry/v1/returns/{$return->id}/applied", array_filter([
        'claim' => $claim->json('claim'),
        'fields' => $fields,
        'note' => $note,
    ], fn ($value) => $value !== null));
}

function fbfToken(): FireberryCredential
{
    return FireberryCredential::query()->create([
        'partner_connection_id' => test()->connection->id, 'token' => '11111111-1111-1111-1111-111111111111',
        'token_fingerprint' => 'x', 'status' => 'valid', 'verified_at' => now(), 'credential_version' => 1,
    ]);
}

it('adds the note over REST for answers a component wrote, with the token a manager\'s request may use', function () {
    Queue::fake([FireberryWriteBackJob::class]);
    fbfToken();
    Http::fake(['api.fireberry.com/api/record/note' => Http::response(['success' => true, 'data' => ['Record' => ['noteid' => 'n-7']]])]);

    fbfWrittenInBrowser()->assertOk()
        ->assertJsonPath('return.note_status', 'created')
        ->assertJsonPath('return.status', 'applied');

    // One note, on the card the form was sent from, counting only what was written.
    Http::assertSentCount(1);
    Http::assertSent(fn ($request) => str_ends_with($request->url(), '/api/record/note')
        && $request->header('tokenid')[0] === '11111111-1111-1111-1111-111111111111'
        && $request['objectid'] === FBF_RECORD
        && $request['objecttypecode'] === 1
        && str_contains($request['notetext'], 'השלמת פרטים')
        && str_contains($request['notetext'], 'שדה אחד עודכן בכרטיס'));

    $return = FireberryReturn::query()->latest('id')->firstOrFail();
    expect($return->mode)->toBe('in_app')
        ->and($return->fb_note_id)->toBe('n-7')
        ->and($return->claim_token_hash)->toBeNull();
});

it('adds no note, and claims none, where Formy has no token it may use', function () {
    Queue::fake([FireberryWriteBackJob::class]);
    Http::fake();

    // No token at all: the component's answers are in the card, without a note.
    fbfWrittenInBrowser()->assertOk()
        ->assertJsonPath('return.note_status', 'skipped')
        ->assertJsonPath('return.status', 'applied');

    // A token, but a request a sender made: the token writes only what a manager sent.
    fbfToken();
    $this->identity->forceFill(['role' => 'sender'])->save();
    fbfWrittenInBrowser()->assertOk()
        ->assertJsonPath('return.note_status', 'skipped')
        ->assertJsonPath('return.status', 'applied');

    // Nor when the component's development guard refused the card.
    $this->identity->forceFill(['role' => 'owner'])->save();
    fbfWrittenInBrowser(['status' => 'skipped'])->assertOk()->assertJsonPath('return.note_status', 'skipped');

    Http::assertNothingSent();
});

it('says the note was not added when Fireberry refuses it, and stops using a token that no longer works', function () {
    Queue::fake([FireberryWriteBackJob::class]);
    $credential = fbfToken();
    Http::fake(['api.fireberry.com/api/record/note' => Http::response(['Message' => 'Unauthorized'], 401)]);

    // An older build reports its own failed attempt; Formy tries over REST all the same.
    fbfWrittenInBrowser(['status' => 'failed'])->assertOk()
        ->assertJsonPath('return.note_status', 'failed')
        ->assertJsonPath('return.status', 'partially_applied');

    Http::assertSentCount(1);
    expect($credential->fresh()->status)->toBe(FireberryCredential::STATUS_INVALID)
        ->and(FireberryReturn::query()->latest('id')->firstOrFail()->last_error)->toBe('unauthorized');
});

it('leaves the note to whoever took the return over from a component too slow to keep its claim', function () {
    Queue::fake([FireberryWriteBackJob::class]);
    fbfToken();
    Http::fake();
    $taken = false;

    fbfWrittenInBrowser(null, function (FireberryReturn $return) use (&$taken) {
        // The component's claim runs out while it uploads the PDF; the job
        // takes the return over right after the component's report is saved.
        \Illuminate\Support\Facades\DB::listen(function ($query) use ($return, &$taken) {
            if ($taken || ! str_contains($query->sql, 'update "fireberry_returns"') || ! str_contains($query->sql, '"targets"')) {
                return;
            }
            $taken = true;
            FireberryReturn::query()->whereKey($return->id)->update([
                'claim_token_hash' => hash('sha256', 'the job'), 'claim_expires_at' => now()->addMinutes(5),
            ]);
        });
    })->assertOk()->assertJsonPath('return.note_status', 'pending');

    // No second note: the job, holding the return now, adds it once.
    expect($taken)->toBeTrue();
    Http::assertNothingSent();
    expect(FireberryReturn::query()->latest('id')->firstOrFail()->claim_token_hash)->toBe(hash('sha256', 'the job'));
});
