<?php

use App\Mail\BulkSend\BulkFillInvitationMail;
use App\Models\BulkSend;
use App\Models\BulkSendRecipient;
use App\Models\CashCow\CashCowAutomation;
use App\Models\CashCow\CashCowOrderDispatch;
use App\Models\CashCow\CashCowStore;
use App\Notifications\CashCow\CashCowAccessLostNotification;
use App\Notifications\CashCow\CashCowAutomationPausedNotification;
use App\Service\CashCow\Api\CashCowApi;
use App\Service\CashCow\Api\CashCowApiOrder;
use App\Service\CashCow\Api\FakeCashCowApi;
use App\Service\CashCow\CashCowSessionTokens;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Notification;

/*
|--------------------------------------------------------------------------
| After a purchase: one form per paying customer, never twice, never wrong
|--------------------------------------------------------------------------
|
| CashCow's AppMarket events cannot say which store an order belongs to and
| nothing announces an order marked paid hours later, so the store's own API
| is read on a schedule and an event only makes that faster. Whatever path
| sees an order, each (order, rule) is sent at most once, only orders placed
| after the rule was switched on are ever sent anything, and a rule that
| would send something broken stops itself and says so.
|
*/

beforeEach(function () {
    config([
        'cashcow.enabled' => true,
        'cashcow.app_id' => 8,
        'cashcow.app_token' => 'feature-test-app-token',
        'cashcow.event_secret' => 'test-event-secret',
        'cashcow.store_allowlist' => [],
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
        // The merchant-facing surface is Hebrew-only, as in production.
        'app.locale' => 'he',
    ]);
    FakeCashCowApi::$extraOrders = [];
    $this->app->instance(CashCowApi::class, new FakeCashCowApi());
    Mail::fake();
    Notification::fake();

    $this->owner = $this->createUserOnTier('lite');
    $this->workspace = $this->createUserWorkspace($this->owner);
    $this->store = CashCowStore::factory()->linkedTo($this->workspace, $this->owner)->create([
        'cashcow_store_id' => FakeCashCowApi::STORE_ID,
        'name' => 'הסדנה של נועה',
        'owner_email' => 'noa@example.test',
    ]);
    $this->headers = [CashCowSessionTokens::HEADER => CashCowSessionTokens::fromConfig()->mint($this->store)['token']];
    $this->form = $this->createForm($this->owner, $this->workspace, [
        'title' => 'הצהרת בריאות לסדנה',
        'visibility' => 'public',
        'properties' => [
            ['id' => 'f_name', 'type' => 'text', 'name' => 'שם מלא'],
            ['id' => 'f_email', 'type' => 'email', 'name' => 'אימייל'],
            ['id' => 'f_order', 'type' => 'text', 'name' => 'מספר הזמנה'],
            ['id' => 'f_products', 'type' => 'text', 'name' => 'מוצרים', 'multi_lines' => true],
            ['id' => 'f_sign', 'type' => 'signature', 'name' => 'חתימה'],
        ],
    ]);
});

function cashcowRule(array $overrides = []): array
{
    return array_replace([
        'form_id' => test()->form->id,
        'mode' => 'fill',
        'statuses' => [CashCowApiOrder::STATUS_PAID],
        'field_map' => ['customer_full_name' => 'f_name', 'order_id' => 'f_order', 'products' => 'f_products', 'customer_email' => 'f_sign'],
        'delay_minutes' => 0,
    ], $overrides);
}

function paidOrder(int $id, array $overrides = []): array
{
    return array_replace(FakeCashCowApi::row(
        $id,
        CashCowApiOrder::STATUS_PAID,
        'רוני',
        'שמש',
        'roni@example.test',
        '0522345678',
        250.0,
        '+1 minute',
        [['Id' => 5101, 'Name' => 'סדנת קרמיקה למתחילים', 'Qty' => 2, 'Total' => 250]],
    ), $overrides);
}

function poll(): void
{
    test()->artisan('cashcow:poll-orders')->assertSuccessful();
}

it('is a paid-plan feature, and says so', function () {
    $free = $this->createUser();
    $freeWorkspace = $this->createUserWorkspace($free);
    $this->store->update(['workspace_id' => $freeWorkspace->id, 'linked_by' => $free->id]);
    $this->form->update(['workspace_id' => $freeWorkspace->id]);

    $this->postJson('/cashcow/app/automations', cashcowRule(), $this->headers)
        ->assertStatus(403)
        ->assertJsonPath('code', 'cashcow.plan_required');

    $this->getJson('/cashcow/app/automations', $this->headers)
        ->assertOk()
        ->assertJsonPath('plan.after_purchase', false);
});

it('keeps only fields the form can take, and refuses rules that cannot send', function () {
    $rule = $this->postJson('/cashcow/app/automations', cashcowRule(), $this->headers)->assertCreated();

    // The signature field cannot be prefilled, so that pair is dropped.
    expect($rule->json('automation.field_map'))->toBe(['customer_full_name' => 'f_name', 'order_id' => 'f_order', 'products' => 'f_products'])
        ->and($rule->json('automation.statuses'))->toBe([4]);

    $this->postJson('/cashcow/app/automations', cashcowRule(['statuses' => [2, 8]]), $this->headers)
        ->assertStatus(422)->assertJsonValidationErrors('statuses');

    $this->form->update(['visibility' => 'draft']);
    $this->postJson('/cashcow/app/automations', cashcowRule(), $this->headers)->assertStatus(422);
});

it('sends a paying customer their form once, prefilled, from the store', function () {
    $this->postJson('/cashcow/app/automations', cashcowRule(), $this->headers)->assertCreated();
    FakeCashCowApi::$extraOrders = [paidOrder(90300)];

    poll();
    poll();
    $this->postJson('/cashcow/events/test-event-secret/payment-completed', ['result' => json_encode(['Id' => 90300])])->assertOk();

    expect(CashCowOrderDispatch::query()->count())->toBe(1);
    $dispatch = CashCowOrderDispatch::query()->sole();
    expect($dispatch->status)->toBe(CashCowOrderDispatch::STATUS_SENT);

    $bulk = BulkSend::query()->sole();
    $recipient = BulkSendRecipient::query()->sole();
    expect($bulk->origin)->toBe(BulkSend::ORIGIN_CASHCOW)
        ->and($bulk->origin_context['order_number'])->toBe('90300')
        ->and($recipient->email)->toBe('roni@example.test')
        ->and($recipient->prefill_data)->toBe([
            'f_name' => 'רוני שמש',
            'f_order' => '90300',
            'f_products' => '2 × סדנת קרמיקה למתחילים',
        ]);

    Mail::assertQueued(BulkFillInvitationMail::class, fn ($mail) => $mail->orderNumber === '90300'
        && $mail->senderName === 'הסדנה של נועה'
        && $mail->senderEmail === 'noa@example.test');
    Mail::assertQueuedCount(1);

    $this->getJson('/cashcow/app/activity', $this->headers)
        ->assertOk()
        ->assertJsonPath('items.0.order.number', 90300)
        ->assertJsonPath('items.0.order.customer_name', 'רוני שמש')
        ->assertJsonPath('items.0.form.title', 'הצהרת בריאות לסדנה')
        ->assertJsonPath('items.0.status', 'sent');

    // Bulk Send's own history is for batches people sent by hand.
    $this->actingAsUser($this->owner);
    $this->getJson("/open/workspaces/{$this->workspace->id}/bulk-sends")->assertJsonCount(0, 'bulk_sends');
});

it('never sends to orders placed before the rule was switched on', function () {
    // The demo store's three seeded orders are all older than the rule.
    $this->postJson('/cashcow/app/automations', cashcowRule(['statuses' => [1, 4, 6]]), $this->headers)->assertCreated();

    poll();

    expect(CashCowOrderDispatch::query()->count())->toBe(0);
    Mail::assertNothingQueued();
});

it('waits for the right status and sends when the order gets there', function () {
    $this->postJson('/cashcow/app/automations', cashcowRule(), $this->headers)->assertCreated();
    FakeCashCowApi::$extraOrders = [paidOrder(90301, ['OrderStatus' => CashCowApiOrder::STATUS_PHONE_OR_TRANSFER])];

    poll();
    expect(CashCowOrderDispatch::query()->count())->toBe(0);

    // The bank transfer cleared and the merchant marked it "שולם".
    FakeCashCowApi::$extraOrders = [paidOrder(90301)];
    poll();

    expect(CashCowOrderDispatch::query()->sole()->status)->toBe(CashCowOrderDispatch::STATUS_SENT);
});

it('sends only for the chosen products', function () {
    $this->postJson('/cashcow/app/automations', cashcowRule(['product_filter' => ['ids' => ['5102']]]), $this->headers)->assertCreated();
    FakeCashCowApi::$extraOrders = [
        paidOrder(90302),
        paidOrder(90303, ['Products' => [['Id' => 5102, 'Name' => 'סדנת אובניים', 'Qty' => 1, 'Total' => 420]]]),
    ];

    poll();

    expect(CashCowOrderDispatch::query()->count())->toBe(1)
        ->and(BulkSendRecipient::query()->sole()->prefill_data['f_order'])->toBe('90303');
});

it('says why a customer without an email got nothing', function () {
    $this->postJson('/cashcow/app/automations', cashcowRule(), $this->headers)->assertCreated();
    FakeCashCowApi::$extraOrders = [paidOrder(90304, ['Email' => ''])];

    poll();

    $this->getJson('/cashcow/app/activity', $this->headers)
        ->assertJsonPath('items.0.status', 'skipped')
        ->assertJsonPath('items.0.reason', 'no_email')
        ->assertJsonPath('items.0.reason_message', 'בהזמנה אין כתובת מייל של הלקוח. אם תוסיפו אותה להזמנה בקאשקאו, אפשר לשלוח שוב.');
});

it('treats the event as a nudge: wrong secret, garbage and strangers get nowhere', function () {
    $this->postJson('/cashcow/app/automations', cashcowRule(), $this->headers)->assertCreated();

    $this->postJson('/cashcow/events/not-the-secret-0123456/payment-completed', ['result' => '{"Id":1}'])->assertNotFound();
    $this->postJson('/cashcow/events/test-event-secret/payment-completed', ['result' => 'nonsense'])->assertStatus(400);

    // A forged event for an order no store has does nothing.
    $this->postJson('/cashcow/events/test-event-secret/payment-completed', ['result' => '{"Id":777,"Email":"victim@example.test"}'])->assertOk();
    expect(CashCowOrderDispatch::query()->count())->toBe(0);

    // A real one, as CashCow sends it: form-encoded, unquoted keys tolerated.
    FakeCashCowApi::$extraOrders = [paidOrder(90305)];
    $this->post('/cashcow/events/test-event-secret/payment-completed', ['result' => '{Id:90305,OrderStatus:4,OrderDate:"\/Date(1407966419361)\/"}'])->assertOk();

    // Contact details came from the store's API, not from the event body.
    expect(BulkSendRecipient::query()->sole()->email)->toBe('roni@example.test');
});

it('pauses itself and tells the admins when the form is no longer published', function () {
    $id = $this->postJson('/cashcow/app/automations', cashcowRule(), $this->headers)->assertCreated()->json('automation.id');
    $this->form->update(['visibility' => 'draft']);
    FakeCashCowApi::$extraOrders = [paidOrder(90306), paidOrder(90307)];

    poll();

    $rule = CashCowAutomation::query()->findOrFail($id);
    expect($rule->status)->toBe(CashCowAutomation::STATUS_PAUSED)
        ->and($rule->pause_reason)->toBe(CashCowAutomation::PAUSE_FORM_UNAVAILABLE)
        ->and(CashCowOrderDispatch::query()->where('status', 'failed')->count())->toBe(1);
    Notification::assertSentToTimes($this->owner, CashCowAutomationPausedNotification::class, 1);
    Mail::assertNothingQueued();

    $this->getJson('/cashcow/app/automations', $this->headers)
        ->assertJsonPath('automations.0.status', 'paused')
        ->assertJsonPath('automations.0.pause_message', fn ($message) => str_contains($message, 'פרסמו אותו שוב'));

    // The order that did not go out is counted where the page opens.
    $this->getJson('/cashcow/app/state', $this->headers)->assertJsonPath('state.connection.attention', 1);
});

it('lets the merchant retry a failure once it is fixed, and never resends a delivered form', function () {
    $id = $this->postJson('/cashcow/app/automations', cashcowRule(), $this->headers)->json('automation.id');
    $this->form->update(['visibility' => 'draft']);
    FakeCashCowApi::$extraOrders = [paidOrder(90308)];
    poll();

    $dispatch = CashCowOrderDispatch::query()->sole();
    $this->postJson("/cashcow/app/activity/{$dispatch->id}/retry", [], $this->headers)
        ->assertStatus(409)->assertJsonPath('code', 'cashcow.rule_paused');

    $this->form->update(['visibility' => 'public']);
    $this->putJson("/cashcow/app/automations/{$id}", ['status' => 'active'], $this->headers)->assertOk();
    $this->postJson("/cashcow/app/activity/{$dispatch->id}/retry", [], $this->headers)->assertOk();

    expect($dispatch->fresh()->status)->toBe(CashCowOrderDispatch::STATUS_SENT);

    $this->postJson("/cashcow/app/activity/{$dispatch->id}/retry", [], $this->headers)
        ->assertStatus(409)->assertJsonPath('code', 'cashcow.cannot_retry');
    expect(BulkSendRecipient::query()->count())->toBe(1);
});

it('skips a customer who already filled the form on the thank-you page', function () {
    $this->postJson('/cashcow/app/automations', cashcowRule(), $this->headers)->assertCreated();
    $this->form->submissions()->create(['data' => ['f_order' => '90309', 'f_name' => 'רוני'], 'status' => 'completed']);
    FakeCashCowApi::$extraOrders = [paidOrder(90309)];

    poll();

    expect(CashCowOrderDispatch::query()->sole()->status)->toBe(CashCowOrderDispatch::STATUS_COMPLETED_ON_STORE);
    Mail::assertNothingQueued();
});

it('notices when CashCow stops granting access and tells the admins once', function () {
    $this->postJson('/cashcow/app/automations', cashcowRule(), $this->headers)->assertCreated();
    $this->store->update(['account_token' => 'revoked-token']);

    poll();
    poll();

    expect($this->store->fresh()->status)->toBe(CashCowStore::STATUS_ACCESS_LOST);
    Notification::assertSentToTimes($this->owner, CashCowAccessLostNotification::class, 1);
});

it('texts the invitation only after the merchant attests to consent, and records consent per order', function () {
    $this->postJson('/cashcow/app/automations', cashcowRule(['send_sms' => true]), $this->headers)
        ->assertStatus(422)->assertJsonValidationErrors('send_sms');

    $this->postJson('/cashcow/app/sms-attestation', ['accepted' => true], $this->headers)->assertOk();
    $this->postJson('/cashcow/app/automations', cashcowRule(['send_sms' => true]), $this->headers)
        ->assertCreated()->assertJsonPath('automation.send_sms', true);
    FakeCashCowApi::$extraOrders = [paidOrder(90310)];

    poll();

    $bulk = BulkSend::query()->sole();
    expect($bulk->delivery_channel)->toBe(BulkSend::DELIVERY_SMS)
        ->and(BulkSendRecipient::query()->sole()->phone_delivery)->not->toBeNull()
        ->and(\App\Models\Messaging\MessagingConsent::query()->where('workspace_id', $this->workspace->id)->where('channel', 'sms')->value('source'))
        ->toStartWith('cashcow-attestation:store:'.FakeCashCowApi::STORE_ID.':order:90310');
    Mail::assertQueued(BulkFillInvitationMail::class);
});

it('stops every rule when the store disconnects, so a relinked store starts from a review', function () {
    $this->postJson('/cashcow/app/automations', cashcowRule(), $this->headers)->assertCreated();

    $this->deleteJson('/cashcow/app/connection', [], $this->headers)->assertOk();

    expect(CashCowAutomation::query()->sole())
        ->status->toBe(CashCowAutomation::STATUS_PAUSED)
        ->pause_reason->toBe(CashCowAutomation::PAUSE_DISCONNECTED);
});

it('shows sample values from the store\'s latest orders', function () {
    $this->getJson('/cashcow/app/orders/recent', $this->headers)
        ->assertOk()
        ->assertJsonPath('available', true)
        ->assertJsonPath('orders.0.values.customer_full_name', 'דנה כהן')
        ->assertJsonPath('orders.0.values.order_total', '189')
        ->assertJsonPath('orders.0.status_label', 'שולם');
});

it('sends a sample to the merchant, never to a customer', function () {
    $id = $this->postJson('/cashcow/app/automations', cashcowRule(), $this->headers)->json('automation.id');

    $this->postJson("/cashcow/app/automations/{$id}/test", [], $this->headers)
        ->assertOk()
        ->assertJsonPath('sent_to', $this->owner->email);

    Mail::assertQueued(BulkFillInvitationMail::class, fn ($mail) => $mail->hasTo($this->owner->email));
    expect(CashCowOrderDispatch::query()->count())->toBe(0);
});

it('asks before turning a form into a document to sign, then adds one step', function () {
    $this->postJson('/cashcow/app/automations', cashcowRule(['mode' => 'sign']), $this->headers)
        ->assertStatus(422)->assertJsonPath('code', 'cashcow.sign_needs_step');

    $created = $this->postJson('/cashcow/app/automations', cashcowRule(['mode' => 'sign', 'add_recipient_step' => true]), $this->headers)
        ->assertCreated();

    expect($this->form->fresh()->signingSteps()->count())->toBe(1)
        ->and($created->json('automation.mode'))->toBe('sign');
});

it('lets the local harness place an order and follow it all the way, and only there', function () {
    config(['cashcow.driver' => 'fake']);
    $this->postJson('/cashcow/app/automations', cashcowRule(), $this->headers)->assertCreated();
    $this->travel(2)->minutes();

    $this->artisan('cashcow:dev-order', ['--email' => 'harness@example.test'])->assertSuccessful();

    $dispatch = CashCowOrderDispatch::query()->sole();
    expect($dispatch->status)->toBe(CashCowOrderDispatch::STATUS_SENT)
        ->and((int) $dispatch->order->cashcow_order_id)->toBe(90301)
        ->and($dispatch->order->source)->toBe('event');
    Mail::assertQueued(BulkFillInvitationMail::class, fn ($mail) => $mail->hasTo('harness@example.test'));

    config(['cashcow.driver' => 'http']);
    $this->artisan('cashcow:dev-order')->assertFailed();
});

it('forgets unmatched orders after ninety days and activity after thirteen months', function () {
    $this->postJson('/cashcow/app/automations', cashcowRule(), $this->headers)->assertCreated();
    FakeCashCowApi::$extraOrders = [paidOrder(90320)];
    poll();

    $matched = CashCowOrderDispatch::query()->sole()->order;
    $unmatched = \App\Models\CashCow\CashCowOrder::query()->whereKeyNot($matched->id)->get();
    expect($unmatched)->not->toBeEmpty();

    $this->travel(91)->days();
    $this->artisan('cashcow:prune')->assertSuccessful();
    expect(\App\Models\CashCow\CashCowOrder::query()->pluck('id')->all())->toBe([$matched->id]);

    $this->travel(305)->days();
    $this->artisan('cashcow:prune')->assertSuccessful();
    expect(\App\Models\CashCow\CashCowOrder::query()->count())->toBe(0)
        ->and(CashCowOrderDispatch::query()->count())->toBe(0)
        ->and(BulkSend::query()->count())->toBe(1);
});
