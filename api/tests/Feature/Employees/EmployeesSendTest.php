<?php

use App\Mail\Employees\EmployeeInvitationMail;
use App\Models\Employees\EmployeeCase;
use App\Models\Employees\EmployeeEvent;
use App\Models\Employees\EmployeePortalLink;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Tests\Feature\Employees\EmployeesFixtures as F;

/*
 * Sending a file to the hire: a fresh personal link each time (older ones
 * stop working), delivered by SMS, email, a WhatsApp deep link or just
 * copied; reminders at most every 12 hours. The hire's details never reach
 * the event log.
 */

beforeEach(function () {
    config(['messaging.driver' => 'log', 'app.front_url' => 'https://formy.test']);
    Mail::fake();
});

function employeesSendUrl(EmployeeCase $case, string $action = 'send'): string
{
    return route('employees.cases.' . $action, ['workspace' => $case->workspace_id, 'case' => $case->id]);
}

function employeesTokenOf(string $url): string
{
    return substr($url, strrpos($url, '/') + 1);
}

it('issues a 48-character link stored only as its hash', function () {
    [$owner, $workspace] = F::workspace($this);
    $case = F::case($workspace, $owner);

    $response = $this->postJson(employeesSendUrl($case), ['channel' => 'copy'])
        ->assertOk()
        ->assertJsonPath('channel', 'copy')
        ->assertJsonPath('delivery.status', 'link');

    $url = $response->json('url');
    $token = employeesTokenOf($url);
    expect($url)->toBe('https://formy.test/k/' . $token)
        ->and($token)->toMatch('/^[A-Za-z0-9]{48}$/')
        ->and($response->json('expires_at'))->not->toBeNull();

    $link = EmployeePortalLink::query()->where('case_id', $case->id)->sole();
    expect($link->token_hash)->toBe(EmployeePortalLink::hashToken($token))
        ->and($link->token_hash)->toMatch('/^[0-9a-f]{64}$/')
        ->and(json_encode($link->getAttributes()))->not->toContain($token)
        ->and($link->channel)->toBe('copy')
        ->and($link->created_by)->toBe($owner->id);

    $case->refresh();
    expect($case->sent_at)->not->toBeNull()
        ->and($case->status)->toBe(EmployeeCase::STATUS_SENT);

    $event = EmployeeEvent::query()->where('case_id', $case->id)->where('action', 'case.sent')->sole();
    expect($event->meta)->toMatchArray(['channel' => 'copy', 'delivery' => 'link'])
        ->and($event->subject_type)->toBe('link')
        ->and($event->actor_user_id)->toBe($owner->id);
});

it('revokes the previous link when it issues a new one', function () {
    [$owner, $workspace] = F::workspace($this);
    $case = F::case($workspace, $owner);

    $first = employeesTokenOf($this->postJson(employeesSendUrl($case), ['channel' => 'copy'])->json('url'));
    $second = employeesTokenOf($this->postJson(employeesSendUrl($case), ['channel' => 'copy'])->json('url'));

    expect($first)->not->toBe($second)
        ->and(EmployeePortalLink::query()->where('case_id', $case->id)->whereNull('revoked_at')->count())->toBe(1);
    $this->getJson(route('employee-portal.show', ['token' => $first]))->assertNotFound();
    $this->getJson(route('employee-portal.show', ['token' => $second]))->assertOk();
});

it('answers WhatsApp with a wa.me link carrying only the first name, the organisation and the link', function () {
    [$owner, $workspace] = F::workspace($this);
    $workspace->forceFill(['name' => 'גני הילדים בע"מ'])->save();
    $case = F::case($workspace, $owner, ['full_name' => 'מיכל רוזנברג', 'id_number' => '123456782']);

    $response = $this->postJson(employeesSendUrl($case), ['channel' => 'whatsapp'])
        ->assertOk()
        ->assertJsonPath('delivery.status', 'link');

    $wa = $response->json('delivery.whatsapp_url');
    expect($wa)->toStartWith('https://wa.me/972525551234?text=');
    $text = rawurldecode(substr($wa, strpos($wa, '?text=') + 6));
    expect($text)->toContain('מיכל')
        ->toContain($response->json('url'))
        ->not->toContain('רוזנברג')
        ->not->toContain('123456782');
});

it('emails the invitation from the template', function () {
    [$owner, $workspace] = F::workspace($this);
    $case = F::case($workspace, $owner, ['email' => 'hire@example.test']);

    $response = $this->postJson(employeesSendUrl($case), ['channel' => 'email'])
        ->assertOk()
        ->assertJsonPath('delivery.status', 'sent');

    Mail::assertQueued(EmployeeInvitationMail::class, function (EmployeeInvitationMail $mail) use ($response) {
        return $mail->hasTo('hire@example.test') && $mail->portalUrl === $response->json('url');
    });
});

it('still returns the link when the SMS cannot go out', function () {
    [$owner, $workspace] = F::workspace($this);
    $case = F::case($workspace, $owner);

    $response = $this->postJson(employeesSendUrl($case), ['channel' => 'sms'])
        ->assertOk()
        ->assertJsonPath('delivery.status', 'failed')
        ->assertJsonPath('delivery.reason_code', 'sms_unavailable');

    expect($response->json('delivery.reason'))->toBe(trans('employees.send.sms_unavailable'))
        ->and($response->json('url'))->toStartWith('https://formy.test/k/');
    $this->getJson(route('employee-portal.show', ['token' => employeesTokenOf($response->json('url'))]))->assertOk();

    expect(EmployeeEvent::query()->where('case_id', $case->id)->where('action', 'case.sent')->sole()->meta)
        ->toMatchArray(['channel' => 'sms', 'delivery' => 'failed', 'reason' => 'sms_unavailable']);
});

it('sends the SMS through the messaging provider when one is configured', function () {
    config([
        'messaging.driver' => 'twilio',
        'messaging.twilio.account_sid' => 'AC0123456789', 'messaging.twilio.auth_token' => 'secret', 'messaging.twilio.sms_from' => 'Formy',
    ]);
    Http::fake(['api.twilio.com/*' => Http::response(['sid' => 'SM0123456789'], 201)]);
    [$owner, $workspace] = F::workspace($this, tier: 'pro');
    $case = F::case($workspace, $owner, ['full_name' => 'מיכל רוזנברג']);

    $response = $this->postJson(employeesSendUrl($case), ['channel' => 'sms'])
        ->assertOk()
        ->assertJsonPath('delivery.status', 'sent');

    Http::assertSent(function ($request) use ($response) {
        $body = urldecode((string) $request->body());

        return str_contains($body, 'מיכל') && str_contains($body, $response->json('url')) && ! str_contains($body, 'רוזנברג');
    });
});

it('needs the contact detail the channel uses', function () {
    [$owner, $workspace] = F::workspace($this);
    $case = F::case($workspace, $owner, ['phone' => null, 'email' => null]);

    $this->postJson(employeesSendUrl($case), ['channel' => 'sms'])->assertStatus(422)->assertJsonValidationErrors('channel');
    $this->postJson(employeesSendUrl($case), ['channel' => 'email'])->assertStatus(422)->assertJsonValidationErrors('channel');
    $this->postJson(employeesSendUrl($case), ['channel' => 'pigeon'])->assertStatus(422)->assertJsonValidationErrors('channel');
    expect(EmployeePortalLink::query()->where('case_id', $case->id)->count())->toBe(0);
});

it('sends on create when asked to', function () {
    [, $workspace] = F::workspace($this);
    $type = F::contractType($workspace);

    $response = $this->postJson(route('employees.cases.store', ['workspace' => $workspace->id]), [
        'full_name' => 'רותם שמש', 'id_number' => '123456782', 'phone' => '052-555-1234',
        'contract_type_id' => $type->id, 'send' => 'whatsapp',
    ])->assertCreated();

    expect($response->json('send.delivery.whatsapp_url'))->toStartWith('https://wa.me/')
        ->and($response->json('send.url'))->toStartWith('https://formy.test/k/');
});

it('reminds at most every 12 hours unless forced', function () {
    [$owner, $workspace] = F::workspace($this);
    $case = F::case($workspace, $owner);
    $this->postJson(employeesSendUrl($case), ['channel' => 'copy'])->assertOk();

    $this->postJson(employeesSendUrl($case, 'remind'), ['channel' => 'whatsapp'])->assertOk()->assertJsonPath('delivery.status', 'link');
    expect($case->refresh()->last_reminded_at)->not->toBeNull();

    $this->postJson(employeesSendUrl($case, 'remind'), ['channel' => 'whatsapp'])
        ->assertStatus(429)
        ->assertJsonPath('retry_after_hours', 12)
        ->assertJsonPath('message', trans('employees.send.too_soon', ['hours' => 12]));

    $this->postJson(employeesSendUrl($case, 'remind'), ['channel' => 'whatsapp', 'force' => true])->assertOk();

    $this->travel(13)->hours();
    $this->postJson(employeesSendUrl($case, 'remind'))->assertOk()->assertJsonPath('channel', 'whatsapp');

    expect(EmployeeEvent::query()->where('case_id', $case->id)->where('action', 'case.reminded')->count())->toBe(3);
});

it('does not start the 12 hours when the reminder failed to go out', function () {
    [$owner, $workspace] = F::workspace($this);
    $case = F::sent(F::case($workspace, $owner));

    $this->postJson(employeesSendUrl($case, 'remind'), ['channel' => 'sms'])->assertOk()->assertJsonPath('delivery.status', 'failed');
    expect($case->refresh()->last_reminded_at)->toBeNull();
    $this->postJson(employeesSendUrl($case, 'remind'), ['channel' => 'whatsapp'])->assertOk();
});

it('does not remind a completed file', function () {
    [$owner, $workspace] = F::workspace($this);
    $case = F::sent(F::case($workspace, $owner));
    $case->items()->update(['state' => 'approved']);
    \App\Service\Employees\CaseStatus::refresh($case->refresh());

    $this->postJson(employeesSendUrl($case, 'remind'), ['channel' => 'whatsapp'])->assertStatus(422)->assertJsonValidationErrors('channel');
});

it('reminds many files, skipping each one that cannot be reminded with its reason', function () {
    [$owner, $workspace] = F::workspace($this);
    $ok = F::sent(F::case($workspace, $owner, ['full_name' => 'אחת']));
    $recent = F::sent(F::case($workspace, $owner, ['full_name' => 'שתיים', 'id_number' => F::validId(1100000)]));
    $recent->forceFill(['last_reminded_at' => now()->subHour()])->save();
    $noPhone = F::sent(F::case($workspace, $owner, ['full_name' => 'שלוש', 'id_number' => F::validId(1200000), 'phone' => null]));
    $done = F::sent(F::case($workspace, $owner, ['full_name' => 'ארבע', 'id_number' => F::validId(1300000)]));
    $done->items()->update(['state' => 'approved']);
    \App\Service\Employees\CaseStatus::refresh($done->refresh());
    [$otherOwner, $other] = F::workspace($this, false);
    $foreign = F::case($other, $otherOwner);

    $response = $this->postJson(route('employees.cases.remind-many', ['workspace' => $workspace->id]), [
        'case_ids' => [$ok->id, $recent->id, $noPhone->id, $done->id, $foreign->id],
        'channel' => 'whatsapp',
    ])->assertOk();

    expect($response->json('sent'))->toBe(1)
        ->and($response->json('whatsapp_urls'))->toHaveCount(1)
        ->and($response->json('whatsapp_urls.0.id'))->toBe($ok->id)
        ->and(collect($response->json('skipped'))->pluck('reason', 'id')->all())->toBe([
            $recent->id => 'recently_reminded',
            $noPhone->id => 'no_phone',
            $done->id => 'completed',
            $foreign->id => 'archived',
        ]);
    expect(EmployeePortalLink::query()->where('case_id', $foreign->id)->count())->toBe(0);

    $this->postJson(route('employees.cases.remind-many', ['workspace' => $workspace->id]), ['case_ids' => range(1, 201)])
        ->assertStatus(422)->assertJsonValidationErrors('case_ids');
});

it('revokes every link of a file', function () {
    [$owner, $workspace] = F::workspace($this);
    $case = F::case($workspace, $owner);
    $token = employeesTokenOf($this->postJson(employeesSendUrl($case), ['channel' => 'copy'])->json('url'));

    $this->postJson(employeesSendUrl($case, 'links.revoke'))->assertOk()->assertExactJson(['revoked' => 1]);
    $this->getJson(route('employee-portal.show', ['token' => $token]))->assertNotFound();
    expect(EmployeeEvent::query()->where('case_id', $case->id)->where('action', 'case.links_revoked')->sole()->meta)
        ->toMatchArray(['count' => 1]);
});

it('keeps the hire\'s details and the link out of the event log', function () {
    config([
        'messaging.driver' => 'twilio',
        'messaging.twilio.account_sid' => 'AC0123456789', 'messaging.twilio.auth_token' => 'secret', 'messaging.twilio.sms_from' => 'Formy',
    ]);
    Http::fake(['api.twilio.com/*' => Http::response(['sid' => 'SM0123456789'], 201)]);
    [$owner, $workspace] = F::workspace($this);
    $case = F::case($workspace, $owner, ['full_name' => 'מיכל רוזנברג', 'id_number' => '123456782', 'email' => 'michal@example.test']);

    $urls = [];
    foreach (['copy', 'sms', 'email', 'whatsapp'] as $channel) {
        $urls[] = $this->postJson(employeesSendUrl($case), ['channel' => $channel])->assertOk()->json('url');
    }
    $urls[] = $this->postJson(employeesSendUrl($case, 'remind'), ['channel' => 'sms', 'force' => true])->assertOk()->json('url');
    $this->postJson(employeesSendUrl($case, 'links.revoke'))->assertOk();

    $meta = EmployeeEvent::query()->where('case_id', $case->id)->pluck('meta')->map(fn ($m) => json_encode($m, JSON_UNESCAPED_UNICODE))->implode("\n");
    foreach (['מיכל', 'רוזנברג', '123456782', '525551234', 'michal@example.test', 'https://', ...array_map('employeesTokenOf', $urls)] as $secret) {
        expect($meta)->not->toContain($secret);
    }
});

it('never messages a sample hire, but still gives the link', function (string $channel) {
    [$owner, $workspace] = F::workspace($this);
    $case = F::case($workspace, $owner);
    $case->forceFill(['is_sample' => true])->save();

    $response = $this->postJson(employeesSendUrl($case), ['channel' => $channel])
        ->assertOk()
        ->assertJsonPath('delivery.status', 'failed')
        ->assertJsonPath('delivery.reason_code', 'sample');

    expect($response->json('url'))->toStartWith('https://formy.test/k/');
    Mail::assertNothingSent();
    Mail::assertNothingQueued();
})->with(['sms', 'email']);
