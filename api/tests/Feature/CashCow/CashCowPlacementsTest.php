<?php

use App\Models\CashCow\CashCowPlacement;
use App\Models\CashCow\CashCowStore;
use App\Service\CashCow\Api\CashCowApi;
use App\Service\CashCow\Api\CashCowApiException;
use App\Service\CashCow\Api\FakeCashCowApi;
use App\Service\CashCow\CashCowLinker;
use App\Service\CashCow\CashCowPreviewTokens;
use App\Service\CashCow\CashCowSessionTokens;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Notification;

/*
|--------------------------------------------------------------------------
| Formy forms on a CashCow storefront
|--------------------------------------------------------------------------
|
| The settings page chooses forms and where they show; the storefront loader
| reads the result from one public, cached endpoint. What that endpoint serves
| is public by nature, so it must never carry more than a public form needs.
|
*/

beforeEach(function () {
    config([
        'cashcow.enabled' => true,
        'cashcow.app_id' => 8,
        'cashcow.app_token' => 'feature-test-app-token',
        'cashcow.store_allowlist' => [],
    ]);
    $this->app->instance(CashCowApi::class, new FakeCashCowApi());
    Notification::fake();
    Cache::flush();

    $this->owner = $this->createUser();
    $this->workspace = $this->createUserWorkspace($this->owner);
    $this->store = CashCowStore::factory()->linkedTo($this->workspace, $this->owner)->create();
    $this->headers = [CashCowSessionTokens::HEADER => CashCowSessionTokens::fromConfig()->mint($this->store)['token']];
    $this->form = $this->createForm($this->owner, $this->workspace, [
        'title' => 'בקשה להצעת מחיר',
        'visibility' => 'public',
        'properties' => [
            ['id' => 'name_field', 'type' => 'text', 'name' => 'שם מלא'],
            ['id' => 'order_field', 'type' => 'text', 'name' => 'מספר הזמנה', 'hidden' => true],
            ['id' => 'heading', 'type' => 'nf-text', 'name' => 'כותרת'],
            ['id' => 'sign_field', 'type' => 'signature', 'name' => 'חתימה'],
        ],
    ]);
});

function placementPayload(array $overrides = []): array
{
    return array_replace_recursive([
        'form_id' => test()->form->id,
        'mode' => 'button',
        'pages' => ['scope' => 'all'],
        'appearance' => ['label' => 'הצעת מחיר', 'color' => 'store', 'side' => 'end'],
    ], $overrides);
}

it('lists only the linked workspace\'s forms', function () {
    $otherWorkspace = $this->createUserWorkspace($this->createUser());
    $this->createForm($this->owner, $otherWorkspace, ['title' => 'טופס של מישהו אחר']);

    $this->getJson('/cashcow/app/forms', $this->headers)
        ->assertOk()
        ->assertJsonCount(1, 'forms')
        ->assertJsonPath('forms.0.title', 'בקשה להצעת מחיר')
        ->assertJsonPath('forms.0.visibility', 'public');
});

it('describes a form\'s answerable fields without its layout blocks', function () {
    $this->getJson("/cashcow/app/forms/{$this->form->id}/fields", $this->headers)
        ->assertOk()
        ->assertJsonPath('has_signature', true)
        ->assertJsonCount(3, 'fields')
        ->assertJsonPath('fields.1.hidden', true)
        ->assertJsonPath('fields.2.prefillable', false);
});

it('refuses store endpoints until the store is linked', function () {
    CashCowLinker::make()->disconnect($this->store, null, 'test');
    $headers = [CashCowSessionTokens::HEADER => CashCowSessionTokens::fromConfig()->mint($this->store->fresh())['token']];

    $this->getJson('/cashcow/app/forms', $headers)
        ->assertStatus(409)
        ->assertJsonPath('code', 'cashcow.not_linked');
});

it('saves a placement in its canonical shape and serves it to the storefront', function () {
    $response = $this->postJson('/cashcow/app/placements', placementPayload([
        'appearance' => ['label' => '  <b>הצעת</b>   מחיר  ', 'color' => '#ABCDEF', 'side' => 'start'],
        'secret' => 'ignored',
    ]), $this->headers)->assertCreated();

    expect($response->json('placement.appearance'))->toBe(['label' => 'הצעת מחיר', 'color' => '#abcdef', 'side' => 'start'])
        ->and($response->json('placement.live'))->toBeTrue()
        ->and($response->json('placement.pages.scope'))->toBe('all');

    $config = $this->getJson('/cashcow/storefront/v1/config?store='.$this->store->cashcow_store_id)
        ->assertOk()
        ->assertHeader('Cache-Control', 'max-age=60, public, stale-while-revalidate=600');

    expect($config->json('placements'))->toHaveCount(1)
        ->and($config->json('placements.0.form'))->toBe(['slug' => $this->form->slug, 'title' => 'בקשה להצעת מחיר'])
        ->and($config->json('placements.0.url'))->toEndWith('/forms/'.$this->form->slug)
        ->and(json_encode($config->json()))->not->toContain('account_token')
        // Nothing names the workspace. (Matching its id as text was order-dependent:
        // with a small id, any value ending in the same digits matched.)
        ->and(json_encode($config->json()))->not->toContain('workspace');
});

it('answers an unchanged config with 304', function () {
    $this->postJson('/cashcow/app/placements', placementPayload(), $this->headers)->assertCreated();

    $etag = $this->getJson('/cashcow/storefront/v1/config?store='.$this->store->cashcow_store_id)->headers->get('ETag');

    $this->getJson('/cashcow/storefront/v1/config?store='.$this->store->cashcow_store_id, ['If-None-Match' => $etag])
        ->assertStatus(304);
});

it('only adds forms a stranger can open', function (string $visibility) {
    $this->form->update(['visibility' => $visibility]);

    $this->postJson('/cashcow/app/placements', placementPayload(), $this->headers)
        ->assertStatus(422);
})->with(['draft', 'closed']);

it('keeps inline forms to pages that have room for them', function () {
    $this->postJson('/cashcow/app/placements', placementPayload([
        'mode' => 'inline',
        'pages' => ['scope' => 'all', 'home' => true],
    ]), $this->headers)->assertStatus(422);

    $created = $this->postJson('/cashcow/app/placements', placementPayload([
        'mode' => 'inline',
        'pages' => ['scope' => 'all', 'thank_you' => true],
        'prefill' => ['order_id' => 'order_field', 'total' => 'bad field id!'],
    ]), $this->headers)->assertCreated();

    expect($created->json('placement.pages.scope'))->toBe('some')
        ->and($created->json('placement.pages.thank_you'))->toBeTrue()
        ->and($created->json('placement.prefill'))->toBe(['order_id' => 'order_field']);
});

it('keeps popup timing within sensible bounds', function () {
    $created = $this->postJson('/cashcow/app/placements', placementPayload([
        'mode' => 'popup',
        'trigger' => ['kind' => 'delay', 'seconds' => 9999],
        'frequency' => ['kind' => 'days', 'days' => 0],
    ]), $this->headers)->assertCreated();

    expect($created->json('placement.trigger'))->toBe(['kind' => 'delay', 'seconds' => 120, 'percent' => 50])
        ->and($created->json('placement.frequency'))->toBe(['kind' => 'days', 'days' => 1]);
});

it('hides paused placements from visitors and shows them in the merchant\'s preview', function () {
    $id = $this->postJson('/cashcow/app/placements', placementPayload(['status' => 'paused']), $this->headers)
        ->assertCreated()->json('placement.id');

    $this->getJson('/cashcow/storefront/v1/config?store='.$this->store->cashcow_store_id)
        ->assertJsonCount(0, 'placements');

    $preview = $this->postJson('/cashcow/app/placements/preview', [], $this->headers)->assertOk();
    parse_str((string) parse_url($preview->json('url'), PHP_URL_QUERY), $query);

    $this->getJson('/cashcow/storefront/v1/config?store='.$this->store->cashcow_store_id.'&preview='.urlencode($query['formy_preview']))
        ->assertOk()
        ->assertHeader('Cache-Control', 'no-store, private')
        ->assertJsonPath('preview', true)
        ->assertJsonPath('placements.0.id', $id)
        ->assertJsonPath('placements.0.paused', true);

    // A token for another store previews nothing.
    $other = CashCowStore::factory()->create();
    $foreign = CashCowPreviewTokens::fromConfig()->mint($other)['token'];
    $this->getJson('/cashcow/storefront/v1/config?store='.$this->store->cashcow_store_id.'&preview='.urlencode($foreign))
        ->assertJsonPath('preview', false)
        ->assertJsonCount(0, 'placements');
});

it('pauses, edits and deletes, and the storefront follows at once', function () {
    $id = $this->postJson('/cashcow/app/placements', placementPayload(), $this->headers)->json('placement.id');
    $configUrl = '/cashcow/storefront/v1/config?store='.$this->store->cashcow_store_id;

    $this->getJson($configUrl)->assertJsonCount(1, 'placements');

    $this->putJson("/cashcow/app/placements/{$id}", ['status' => 'paused'], $this->headers)
        ->assertOk()->assertJsonPath('placement.live', false);
    $this->getJson($configUrl)->assertJsonCount(0, 'placements');

    $this->putJson("/cashcow/app/placements/{$id}", placementPayload(['status' => 'active', 'mode' => 'popup']), $this->headers)
        ->assertOk()->assertJsonPath('placement.mode', 'popup');
    $this->getJson($configUrl)->assertJsonPath('placements.0.mode', 'popup');

    $this->deleteJson("/cashcow/app/placements/{$id}", [], $this->headers)->assertOk();
    $this->getJson($configUrl)->assertJsonCount(0, 'placements');
});

it('stops serving placements when the form closes, the store disconnects or the switch is off', function () {
    $this->postJson('/cashcow/app/placements', placementPayload(), $this->headers)->assertCreated();
    $configUrl = '/cashcow/storefront/v1/config?store='.$this->store->cashcow_store_id;

    $this->form->update(['visibility' => 'closed']);
    Cache::flush();
    $this->getJson($configUrl)->assertJsonCount(0, 'placements');

    $this->form->update(['visibility' => 'public']);
    Cache::flush();
    $this->getJson($configUrl)->assertJsonCount(1, 'placements');

    config(['cashcow.enabled' => false]);
    $this->getJson($configUrl)->assertJsonCount(0, 'placements');
    config(['cashcow.enabled' => true]);

    CashCowLinker::make()->disconnect($this->store, null, 'test');
    $this->getJson($configUrl)->assertJsonCount(0, 'placements');
});

it('answers an unknown store with an empty list and a bad one with 422', function () {
    $this->getJson('/cashcow/storefront/v1/config?store=987654')->assertOk()->assertJsonCount(0, 'placements');
    $this->getJson('/cashcow/storefront/v1/config?store=abc')->assertStatus(422);
});

it('reads the store\'s products for the pickers, and degrades when CashCow will not say', function () {
    $this->getJson('/cashcow/app/catalog/products', $this->headers)
        ->assertOk()
        ->assertJsonPath('available', true)
        ->assertJsonPath('products.0.name', 'סדנת קרמיקה למתחילים');

    Cache::flush();
    $this->app->instance(CashCowApi::class, new class extends FakeCashCowApi {
        public function products(string $accountToken, int $storeId, int $page = 1, int $pageSize = 50): array
        {
            throw new CashCowApiException(CashCowApiException::NOT_FOUND, 'Products/GetProducts', 404);
        }
    });

    $this->getJson('/cashcow/app/catalog/products', $this->headers)
        ->assertOk()
        ->assertJsonPath('available', false)
        ->assertJsonCount(0, 'products');
});

it('caps a store at twenty placements', function () {
    CashCowPlacement::query()->insert(collect(range(1, 20))->map(fn ($i) => [
        'cashcow_store_id' => $this->store->id,
        'form_id' => $this->form->id,
        'mode' => 'button',
        'status' => 'paused',
        'position' => $i,
        'pages' => json_encode(['scope' => 'all']),
        'created_at' => now(),
        'updated_at' => now(),
    ])->all());

    $this->postJson('/cashcow/app/placements', placementPayload(), $this->headers)->assertStatus(422);
});
