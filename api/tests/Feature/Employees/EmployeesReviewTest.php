<?php

use App\Models\Employees\EmployeeCase;
use App\Models\Employees\EmployeeCaseItem;
use App\Models\Employees\EmployeeEvent;
use App\Models\Employees\EmployeePortalLink;
use App\Models\Employees\EmployeeMemberRole;
use App\Service\Employees\CaseItems;
use App\Service\Employees\CaseStatus;
use Illuminate\Support\Facades\Mail;
use Tests\Feature\Employees\EmployeesFixtures as F;

/*
 * HR's decisions on a handed-in item: approve, return with a reason (and
 * optionally a link to fix just that item), reopen. Each is in the log under
 * the person who made it, and the review queue lists what still waits.
 */

beforeEach(function () {
    config(['messaging.driver' => 'log', 'app.front_url' => 'https://formy.test']);
    Mail::fake();

    [$this->owner, $this->workspace] = F::workspace($this);
    $this->case = F::sent(F::case($this->workspace, $this->owner, ['full_name' => 'נועה כהן']));
});

function employeesReviewUrl(EmployeeCaseItem $item, string $action): string
{
    return route('employees.items.' . $action, ['workspace' => $item->case->workspace_id, 'case' => $item->case_id, 'item' => $item->id]);
}

function employeesHandIn(EmployeeCaseItem $item): EmployeeCaseItem
{
    return app(CaseItems::class)->submit($item->fresh());
}

it('approves a handed-in item', function () {
    $bank = employeesHandIn(F::item($this->case, 'bank'));
    expect($this->case->refresh()->status)->toBe(EmployeeCase::STATUS_WAITING);

    $this->postJson(employeesReviewUrl($bank, 'approve'))
        ->assertOk()
        ->assertJsonPath('item.id', $bank->id)
        ->assertJsonPath('item.state', 'approved')
        ->assertJsonPath('item.reviewed_by.id', $this->owner->id)
        ->assertJsonPath('case.id', $this->case->id)
        ->assertJsonPath('case.progress.done', 1)
        ->assertJsonStructure(['item' => ['station', 'document_type', 'reviewed_at', 'files', 'pages'], 'case' => ['status', 'stations']]);

    expect($bank->refresh()->state)->toBe('approved')
        ->and($bank->reviewed_by)->toBe($this->owner->id);

    $event = EmployeeEvent::query()->where('case_id', $this->case->id)->where('action', 'item.approved')->sole();
    expect($event->actor_type)->toBe(EmployeeEvent::ACTOR_USER)
        ->and($event->actor_user_id)->toBe($this->owner->id)
        ->and($event->subject_type)->toBe('item')
        ->and((int) $event->subject_id)->toBe($bank->id);
});

it('refuses to approve an item nobody handed in', function () {
    $bank = F::item($this->case, 'bank');

    $this->postJson(employeesReviewUrl($bank, 'approve'))
        ->assertStatus(422)
        ->assertJsonValidationErrors('item');
    expect($bank->refresh()->state)->toBe('missing')
        ->and(EmployeeEvent::query()->where('action', 'item.approved')->exists())->toBeFalse();
});

it('returns an item with the reason the hire will read', function () {
    $bank = employeesHandIn(F::item($this->case, 'bank'));

    $this->postJson(employeesReviewUrl($bank, 'reject'), [])->assertStatus(422)->assertJsonValidationErrors('reason');
    $this->postJson(employeesReviewUrl($bank, 'reject'), ['reason' => 'א'])->assertStatus(422)->assertJsonValidationErrors('reason');
    $this->postJson(employeesReviewUrl($bank, 'reject'), ['reason' => 'הצילום חתוך', 'notify' => 'pigeon'])->assertStatus(422)->assertJsonValidationErrors('notify');

    $response = $this->postJson(employeesReviewUrl($bank, 'reject'), ['reason' => '  הצילום חתוך, חסר מספר החשבון '])
        ->assertOk()
        ->assertJsonPath('item.state', 'rejected')
        ->assertJsonPath('item.rejection_reason', 'הצילום חתוך, חסר מספר החשבון')
        ->assertJsonPath('item.rejection_count', 1)
        ->assertJsonPath('case.status', EmployeeCase::STATUS_RETURNED);
    expect($response->json())->not->toHaveKey('fix_link');

    $event = EmployeeEvent::query()->where('case_id', $this->case->id)->where('action', 'item.rejected')->sole();
    expect($event->actor_user_id)->toBe($this->owner->id)
        ->and(json_encode($event->meta, JSON_UNESCAPED_UNICODE))->not->toContain('הצילום חתוך');
});

it('sends the hire a link to fix just that item', function () {
    $bank = employeesHandIn(F::item($this->case, 'bank'));
    $caseToken = F::token($this->case);

    $response = $this->postJson(employeesReviewUrl($bank, 'reject'), ['reason' => 'הצילום חתוך', 'notify' => 'whatsapp'])
        ->assertOk()
        ->assertJsonPath('fix_link.delivery.status', 'link')
        ->assertJsonStructure(['fix_link' => ['url', 'expires_at', 'delivery' => ['status', 'whatsapp_url']]]);

    $url = $response->json('fix_link.url');
    $token = substr($url, strrpos($url, '/') + 1);
    expect($url)->toStartWith('https://formy.test/k/')
        ->and(urldecode($response->json('fix_link.delivery.whatsapp_url')))->toContain($url)->toContain('נועה')->not->toContain('כהן');

    $link = EmployeePortalLink::query()->where('token_hash', EmployeePortalLink::hashToken($token))->sole();
    expect($link->scope)->toBe(EmployeePortalLink::SCOPE_ITEM)
        ->and($link->item_id)->toBe($bank->id);

    // The fix link opens that one item; the case link still works.
    $this->getJson(route('employee-portal.show', ['token' => $token]))
        ->assertOk()
        ->assertJsonPath('scoped_item_id', $bank->id)
        ->assertJsonCount(1, 'items');
    $this->getJson(route('employee-portal.show', ['token' => $caseToken]))->assertOk();

    $sent = EmployeeEvent::query()->where('case_id', $this->case->id)->where('action', 'case.sent')->sole();
    expect($sent->meta)->toBe(['channel' => 'whatsapp', 'scope' => 'item', 'delivery' => 'link'])
        ->and($sent->subject_type)->toBe('link');
});

it('emails the fix link and copies it when asked', function () {
    $bank = employeesHandIn(F::item($this->case, 'bank'));
    $this->postJson(employeesReviewUrl($bank, 'reject'), ['reason' => 'הצילום חתוך', 'notify' => 'email'])
        ->assertOk()
        ->assertJsonPath('fix_link.delivery.status', 'sent');
    Mail::assertQueued(\App\Mail\Employees\EmployeeInvitationMail::class);

    $form = employeesHandIn(F::item($this->case, 'form_101'));
    $this->postJson(employeesReviewUrl($form, 'reject'), ['reason' => 'חסרה חתימת המעסיק', 'notify' => 'copy'])
        ->assertOk()
        ->assertJsonPath('fix_link.delivery.status', 'link');

    $this->postJson(employeesReviewUrl($form, 'reopen'))->assertOk();
    $this->postJson(employeesReviewUrl($form, 'reject'), ['reason' => 'חסרה חתימת המעסיק', 'notify' => 'none'])
        ->assertOk()
        ->assertJsonMissingPath('fix_link')
        ->assertJsonPath('item.rejection_count', 2);

    expect(EmployeePortalLink::query()->where('case_id', $this->case->id)->where('scope', 'item')->count())->toBe(2);
});

it('still returns the item when the fix link cannot be delivered', function () {
    $this->case->forceFill(['email' => null])->save();
    $bank = employeesHandIn(F::item($this->case, 'bank'));

    $this->postJson(employeesReviewUrl($bank, 'reject'), ['reason' => 'הצילום חתוך', 'notify' => 'email'])
        ->assertOk()
        ->assertJsonPath('item.state', 'rejected')
        ->assertJsonPath('fix_link.delivery.status', 'failed')
        ->assertJsonPath('fix_link.delivery.reason_code', 'no_email')
        ->assertJsonStructure(['fix_link' => ['url']]);
});

it('reopens a decision', function () {
    EmployeeCaseItem::query()->where('case_id', $this->case->id)->update(['state' => 'approved']);
    $bank = F::item($this->case, 'bank');
    $bank->forceFill(['state' => 'review', 'submitted_at' => now()])->save();
    $this->postJson(employeesReviewUrl($bank, 'approve'))->assertOk()->assertJsonPath('case.status', EmployeeCase::STATUS_COMPLETED);

    $this->postJson(employeesReviewUrl($bank, 'reopen'))
        ->assertOk()
        ->assertJsonPath('item.state', 'review')
        ->assertJsonPath('case.status', EmployeeCase::STATUS_REVIEW);

    // Reopening an item already waiting is refused.
    $this->postJson(employeesReviewUrl($bank, 'reopen'))->assertStatus(422)->assertJsonValidationErrors('item');

    expect(EmployeeEvent::query()->where('case_id', $this->case->id)->where('action', 'item.reopened')->sole()->actor_user_id)
        ->toBe($this->owner->id);
});

it('completes the file when the last item is approved', function () {
    EmployeeCaseItem::query()->where('case_id', $this->case->id)->update(['state' => 'approved']);
    $bank = F::item($this->case, 'bank');
    $bank->forceFill(['state' => 'review', 'submitted_at' => now()])->save();
    CaseStatus::refresh($this->case);

    $this->postJson(employeesReviewUrl($bank, 'approve'))
        ->assertOk()
        ->assertJsonPath('case.status', EmployeeCase::STATUS_COMPLETED);
    expect($this->case->refresh()->completed_at)->not->toBeNull();
});

it('scopes the item to the case and the case to the workspace', function () {
    $other = F::sent(F::case($this->workspace, $this->owner, ['id_number' => F::validId(3300000)]));
    $foreign = employeesHandIn(F::item($other, 'bank'));

    $this->postJson(route('employees.items.approve', ['workspace' => $this->workspace->id, 'case' => $this->case->id, 'item' => $foreign->id]))
        ->assertNotFound();

    [, $elsewhere] = F::workspace($this, false);
    $this->postJson(route('employees.items.approve', ['workspace' => $elsewhere->id, 'case' => $other->id, 'item' => $foreign->id]))
        ->assertForbidden();

    expect($foreign->refresh()->state)->toBe('review');
});

it('lets a reviewer decide and keeps a coordinator out', function () {
    $bank = employeesHandIn(F::item($this->case, 'bank'));

    $coordinator = F::member($this, $this->workspace, role: EmployeeMemberRole::COORDINATOR);
    F::login($this, $coordinator);
    $this->postJson(employeesReviewUrl($bank, 'approve'))->assertForbidden();

    $reviewer = F::member($this, $this->workspace, role: EmployeeMemberRole::REVIEWER);
    F::login($this, $reviewer);
    $this->postJson(employeesReviewUrl($bank, 'approve'))->assertOk()->assertJsonPath('item.reviewed_by.id', $reviewer->id);
});

it('queues handed-in items, oldest first, with filters', function () {
    $second = F::sent(F::case($this->workspace, $this->owner, ['full_name' => 'אורי לוי', 'id_number' => F::validId(4400000)]));

    $this->travel(-3)->days();
    $old = employeesHandIn(F::item($this->case, 'bank'));
    $this->travelBack();
    $this->travel(-1)->days();
    $newer = employeesHandIn(F::item($second, 'id_card'));
    $this->travelBack();
    employeesHandIn(F::item($second, 'contract'));
    F::filedPage($old);

    $url = fn (array $query = []) => route('employees.review.queue', ['workspace' => $this->workspace->id] + $query);
    $this->getJson($url())
        ->assertOk()
        ->assertJsonPath('total', 2)
        ->assertJsonPath('data.0.item_id', $old->id)
        ->assertJsonPath('data.0.case.full_name', 'נועה כהן')
        ->assertJsonPath('data.0.station.key', 'bank')
        ->assertJsonPath('data.0.waiting_days', 3)
        ->assertJsonCount(1, 'data.0.pages')
        ->assertJsonPath('data.1.item_id', $newer->id)
        ->assertJsonStructure(['data' => [['item_id', 'case' => ['id', 'full_name', 'id_number', 'contract_type_name'], 'station', 'submitted_at', 'waiting_days', 'data', 'pages', 'warnings', 'signed', 'signature_url', 'confirmed_at']], 'total']);

    $this->getJson($url(['q' => 'אורי']))->assertOk()->assertJsonPath('total', 1)->assertJsonPath('data.0.item_id', $newer->id);
    $this->getJson($url(['document_type_id' => $old->document_type_id]))->assertOk()->assertJsonPath('total', 1)->assertJsonPath('data.0.item_id', $old->id);
    $this->getJson($url(['contract_type_id' => 999999]))->assertOk()->assertJsonPath('total', 0);

    $this->case->forceFill(['archived_at' => now()])->save();
    $this->getJson($url())->assertOk()->assertJsonPath('total', 1);
});

it('shows the reviewer the drawn signature through a short-lived link', function () {
    $relatives = F::item($this->case, 'relatives');
    $storage = app(\App\Service\Employees\EmployeeStorage::class);
    $path = $storage->casePrefix($this->case) . '/signatures/' . $relatives->id . '.png';
    $storage->put($path, base64_decode(substr(F::signature(), strlen('data:image/png;base64,'))));
    $relatives->forceFill(['signature_path' => $path, 'signed_at' => now()])->save();
    employeesHandIn($relatives);

    $queued = $this->getJson(route('employees.review.queue', ['workspace' => $this->workspace->id]))
        ->assertOk()->json('data.0');
    expect($queued['signed'])->toBeTrue()
        ->and($queued['signature_url'])->toBeString();

    $item = collect($this->getJson(route('employees.cases.show', ['workspace' => $this->workspace->id, 'case' => $this->case->id]))
        ->assertOk()->json('items'))->firstWhere('id', $relatives->id);
    expect($item['signature_url'])->toBeString();
});
