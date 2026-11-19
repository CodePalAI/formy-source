<?php

use App\Models\Forms\Form;
use App\Models\Journey\JourneyContext;
use App\Models\Journey\JourneyVisit;
use App\Models\User;
use App\Service\Journey\JourneyCollector;
use App\Service\Journey\JourneyFormProof;
use App\Service\Journey\JourneyParentLease;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Tests\Helpers\JourneyIngress;

beforeEach(function () {
    JourneyIngress::configure();
    Queue::fake();
    $this->travelTo(now()->startOfSecond());
});

it('extracts the signed target without querying or treating it as current authorization', function () {
    $owner = $this->createUser();
    $form = $this->createForm($owner, $this->createUserWorkspace($owner), ['visibility' => 'public']);
    $fixture = JourneyIngress::fixture($form);
    $form->delete();
    DB::enableQueryLog();
    DB::flushQueryLog();
    try {
        expect(app(JourneyFormProof::class)->targetId($fixture['event']['form_context']))->toBe($form->id)
            ->and(DB::getQueryLog())->toBe([]);
    } finally {
        DB::disableQueryLog();
    }
    $this->postJson('/journey/events', JourneyIngress::payload($fixture))->assertStatus(422);
    expect(JourneyVisit::count())->toBe(0)
        ->and(Form::withTrashed()->findOrFail($form->id)->definition_revision)->toBe(2);
});

it('rejects a forged signed root without persisting any part of a collection batch', function () {
    $owner = $this->createUser();
    $form = $this->createForm($owner, $this->createUserWorkspace($owner), ['visibility' => 'public']);
    $fixture = JourneyIngress::fixture($form);
    $before = JourneyContext::firstOrFail()->getAttributes();
    $proof = $fixture['event']['form_context'];
    $fixture['event']['form_context'] = substr($proof, 0, -1).(str_ends_with($proof, '0') ? '1' : '0');
    $this->postJson('/journey/events', JourneyIngress::payload($fixture, [
        'events' => [JourneyIngress::visit(), $fixture['event']], 'close' => true,
    ]))->assertStatus(422);
    expect(JourneyVisit::count())->toBe(0)
        ->and(JourneyContext::firstOrFail()->getAttributes())->toBe($before);
});

it('keeps cross-account revocation ahead of malformed or unrelated form references', function () {
    $owner = $this->createUser();
    $form = $this->createForm($owner, $this->createUserWorkspace($owner));
    $fixture = JourneyIngress::fixture($form, $owner, 'authoring');
    $other = $this->createUser();
    JourneyIngress::authenticate($other);
    $fixture['event']['form_context'] = 'not-a-signed-proof';
    $this->postJson('/journey/events', JourneyIngress::payload($fixture))->assertStatus(409);
    $context = JourneyContext::firstOrFail();
    expect($context->user_id)->toBe($owner->id)
        ->and($context->closed_at)->not->toBeNull()
        ->and(JourneyVisit::count())->toBe(0);
});

it('does not substitute a claimed context owner as the guest visitor', function () {
    $owner = $this->createUser();
    $form = $this->createForm($owner, $this->createUserWorkspace($owner), ['visibility' => 'public']);
    $fixture = JourneyIngress::fixture($form);
    $this->postJson('/journey/events', JourneyIngress::payload($fixture))->assertStatus(202);
    $this->travel(1)->seconds();
    JourneyIngress::authenticate($owner);
    $this->postJson('/journey/events', JourneyIngress::payload($fixture, ['associate' => true, 'events' => []]))
        ->assertStatus(202);
    JourneyIngress::authenticate(null);
    $fixture['event']['active_ms'] = 2000;
    $this->postJson('/journey/events', JourneyIngress::payload($fixture))->assertStatus(202);
    expect(JourneyContext::firstOrFail()->user_id)->toBe($owner->id)
        ->and(JourneyVisit::firstOrFail()->actor_id)->toBeNull()
        ->and(JourneyVisit::firstOrFail()->active_ms)->toBe(2000);
});

it('closes without expanding unrelated historical parents after privacy withdrawal', function () {
    $owner = $this->createUser();
    $form = $this->createForm($owner, $this->createUserWorkspace($owner), ['visibility' => 'public']);
    $fixture = JourneyIngress::fixture($form);
    $this->postJson('/journey/events', JourneyIngress::payload($fixture))->assertStatus(202);
    $form->update(['privacy_preset' => 'protected']);
    $before = $form->fresh()->getAttributes();
    $this->postJson('/journey/events', JourneyIngress::payload($fixture, ['events' => [], 'close' => true]))
        ->assertStatus(202);
    expect(JourneyContext::firstOrFail()->closed_at)->not->toBeNull()
        ->and($form->fresh()->getAttributes())->toBe($before);
});

it('leases only visits belonging to the presented context', function () {
    $owner = $this->createUser();
    $form = $this->createForm($owner, $this->createUserWorkspace($owner), ['visibility' => 'public']);
    $fixture = JourneyIngress::fixture($form);
    $this->postJson('/journey/events', JourneyIngress::payload($fixture))->assertStatus(202);
    $other = $this->postJson('/journey/contexts')->assertOk()->json('token');
    $before = JourneyVisit::firstOrFail()->getAttributes();
    $this->postJson('/journey/events', ['context_token' => $other, 'events' => [[
        'type' => 'click', 'id' => (string) Str::uuid(), 'visit_id' => $fixture['event']['id'],
        'at' => now()->toIso8601String(), 'action' => 'button',
    ]]])->assertStatus(409);
    expect(JourneyVisit::firstOrFail()->getAttributes())->toBe($before);
});

it('retains same-batch admission and the existing expired-proof heartbeat exception', function () {
    $owner = $this->createUser();
    $form = $this->createForm($owner, $this->createUserWorkspace($owner), ['visibility' => 'public']);
    $fixture = JourneyIngress::fixture($form);
    $old = $fixture['event']['form_context'];
    $this->travel(31)->minutes();
    $fresh = $this->getJson('/forms/'.$form->slug)->assertOk()->json('journey_context');
    $event = JourneyIngress::visit([
        'path' => '/forms/[form]', 'route' => 'forms-slug', 'form_context' => $fresh,
    ]);
    $heartbeat = array_replace($event, ['form_context' => $old, 'active_ms' => 2000]);
    $this->postJson('/journey/events', JourneyIngress::payload($fixture, ['events' => [$event, $heartbeat]]))
        ->assertStatus(202);
    expect(JourneyVisit::count())->toBe(1)->and(JourneyVisit::firstOrFail()->active_ms)->toBe(2000)
        ->and($form->fresh()->definition_revision)->toBe(1);
});

it('rechecks the actual actors existing eligibility after acquiring the actor root', function () {
    $owner = $this->createUser();
    $form = $this->createForm($owner, $this->createUserWorkspace($owner));
    $fixture = JourneyIngress::fixture($form, $owner, 'authoring');
    $stale = User::findOrFail($owner->id);
    $owner->update(['blocked_at' => now()]);
    $error = null;
    try {
        app(JourneyCollector::class)->events(JourneyIngress::payload($fixture), $stale);
    } catch (HttpExceptionInterface $exception) {
        $error = $exception->getStatusCode();
    }
    expect($error)->toBe(403)->and(JourneyVisit::count())->toBe(0)
        ->and(JourneyContext::firstOrFail()->closed_at)->toBeNull();
});

it('rejects deleted actor context creation without inserting a dangling user reference', function () {
    $user = $this->createUser();
    $stale = User::findOrFail($user->id);
    $user->delete();
    JourneyIngress::authenticate($stale);
    $error = null;
    try {
        app(JourneyCollector::class)->create(Request::create('/journey/contexts', 'POST'));
    } catch (HttpExceptionInterface $exception) {
        $error = $exception->getStatusCode();
    }
    expect($error)->toBe(409)->and(JourneyContext::count())->toBe(0);
});

it('enforces finite referenced-root bounds before any collection callback', function (string $kind) {
    $ran = false;
    $error = null;
    try {
        app(JourneyParentLease::class)->withContext(
            str_repeat('a', 64),
            null,
            $kind === 'proofs' ? array_fill(0, 51, 'not-a-proof') : [],
            $kind === 'visits' ? array_fill(0, 51, (string) Str::uuid()) : [],
            function () use (&$ran): void {
                $ran = true;
            },
        );
    } catch (HttpExceptionInterface $exception) {
        $error = $exception->getStatusCode();
    }
    expect($error)->toBe(422)->and($ran)->toBeFalse()->and(JourneyContext::count())->toBe(0);
})->with(['proofs', 'visits']);

it('accepts the existing fifty-event boundary without expanding it into history', function () {
    $owner = $this->createUser();
    $form = $this->createForm($owner, $this->createUserWorkspace($owner), ['visibility' => 'public']);
    $fixture = JourneyIngress::fixture($form);
    $events = array_map(fn () => JourneyIngress::visit([
        'path' => '/forms/[form]', 'route' => 'forms-slug',
        'form_context' => $fixture['event']['form_context'],
    ]), range(1, 50));
    $this->postJson('/journey/events', JourneyIngress::payload($fixture, ['events' => $events]))->assertStatus(202);
    expect(JourneyVisit::count())->toBe(50)->and($form->fresh()->definition_revision)->toBe(1);
    $this->postJson('/journey/events', JourneyIngress::payload($fixture, ['events' => [...$events, $events[0]]]))
        ->assertStatus(422);
    expect(JourneyVisit::count())->toBe(50);
});
