<?php

use App\Models\Employees\EmployeeCase;
use App\Models\Employees\EmployeeEvent;
use App\Models\Employees\EmployeeMemberRole;
use App\Models\User;
use App\Service\Employees\CaseItems;
use App\Service\Employees\EmployeeStorage;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Tests\Feature\Employees\EmployeesFixtures as F;

/*
 * The activity log: every view of a file, decision, send and settings change
 * is recorded under the person (or the hire, or the system) who made it, and
 * the meta never carries a name, an ID number, a phone, an email, a reason
 * written to the hire or anything the hire filled in. Downloads and page
 * views are recorded by the files half (Docs/DownloadNamingTest).
 */

beforeEach(function () {
    config(['messaging.driver' => 'log', 'app.front_url' => 'https://formy.test', 'employees.portal.misses_per_minute' => 1000]);
    Mail::fake();
    Storage::fake(app(EmployeeStorage::class)->diskName());

    [$this->owner, $this->workspace] = F::workspace($this);
});

function employeesCaseRoute(EmployeeCase $case, string $name): string
{
    return route('employees.' . $name, ['workspace' => $case->workspace_id, 'case' => $case->id]);
}

it('records a look at a file once per ten minutes, and only for those who see the documents', function () {
    $case = F::case($this->workspace, $this->owner);
    $viewed = fn () => EmployeeEvent::query()->where('case_id', $case->id)->where('action', 'case.viewed');

    $this->getJson(employeesCaseRoute($case, 'cases.show'))->assertOk();
    $this->getJson(employeesCaseRoute($case, 'cases.show'))->assertOk();
    expect($viewed()->count())->toBe(1);

    $event = $viewed()->sole();
    expect($event->actor_type)->toBe(EmployeeEvent::ACTOR_USER)
        ->and($event->actor_user_id)->toBe($this->owner->id)
        ->and($event->subject_type)->toBe('case')
        ->and($event->meta)->toBeNull()
        ->and($event->ip_hash)->toMatch('/^[0-9a-f]{64}$/');

    $this->travel(11)->minutes();
    $this->getJson(employeesCaseRoute($case, 'cases.show'))->assertOk();
    expect($viewed()->count())->toBe(2);

    $viewer = F::member($this, $this->workspace, User::ROLE_USER, EmployeeMemberRole::VIEWER);
    F::login($this, $viewer);
    $this->getJson(employeesCaseRoute($case, 'cases.show'))->assertOk();
    expect($viewed()->where('actor_user_id', $viewer->id)->exists())->toBeFalse();

    // Another member's look is their own entry.
    $reviewer = F::member($this, $this->workspace, User::ROLE_USER, EmployeeMemberRole::REVIEWER);
    F::login($this, $reviewer);
    $this->getJson(employeesCaseRoute($case, 'cases.show'))->assertOk();
    expect($viewed()->where('actor_user_id', $reviewer->id)->count())->toBe(1);
});

it('records every look at the summary', function () {
    $case = F::case($this->workspace, $this->owner);

    $this->getJson(employeesCaseRoute($case, 'cases.summary'))->assertOk();
    $this->getJson(employeesCaseRoute($case, 'cases.summary'))->assertOk();

    $events = EmployeeEvent::query()->where('case_id', $case->id)->where('action', 'summary.viewed')->get();
    expect($events)->toHaveCount(2)
        ->and($events->pluck('actor_user_id')->unique()->all())->toBe([$this->owner->id]);
});

it('records each decision under its reviewer', function () {
    $case = F::sent(F::case($this->workspace, $this->owner));
    $reviewer = F::member($this, $this->workspace, User::ROLE_USER, EmployeeMemberRole::REVIEWER);
    F::login($this, $reviewer);
    $items = app(CaseItems::class);
    $bank = $items->submit(F::item($case, 'bank'));
    $form = $items->submit(F::item($case, 'form_101'));
    $url = fn ($item, $action) => route('employees.items.' . $action, ['workspace' => $this->workspace->id, 'case' => $case->id, 'item' => $item->id]);

    $this->postJson($url($bank, 'approve'))->assertOk();
    $this->postJson($url($form, 'reject'), ['reason' => 'חסרה חתימת המעסיק'])->assertOk();
    $this->postJson($url($bank, 'reopen'))->assertOk();

    foreach (['item.approved' => $bank, 'item.rejected' => $form, 'item.reopened' => $bank] as $action => $item) {
        $event = EmployeeEvent::query()->where('case_id', $case->id)->where('action', $action)->sole();
        expect($event->actor_type)->toBe(EmployeeEvent::ACTOR_USER, $action)
            ->and($event->actor_user_id)->toBe($reviewer->id, $action)
            ->and($event->subject_type)->toBe('item')
            ->and((int) $event->subject_id)->toBe($item->id)
            ->and($event->meta)->toHaveKeys(['document', 'index_number']);
    }

    $submitted = EmployeeEvent::query()->where('case_id', $case->id)->where('action', 'item.submitted')->get();
    expect($submitted)->toHaveCount(2)
        ->and($submitted->pluck('actor_type')->unique()->all())->toBe([EmployeeEvent::ACTOR_HIRE])
        ->and($submitted->pluck('actor_user_id')->filter()->all())->toBe([]);
});

it('keeps the hire\'s details and answers out of the log', function () {
    $secrets = [
        'name' => 'זיוה מרגלית',
        'first' => 'זיוה',
        'id' => F::validId(31415926),
        'phone' => '+972525551234',
        'local_phone' => '0525551234',
        'email' => 'ziva.margalit@example.test',
        'reason' => 'הצילום מטושטש מאוד',
        'relative' => 'יורם מרגלית',
        'fund' => 'קרן הפנסיה של זיוה',
    ];

    $created = $this->postJson(route('employees.cases.store', ['workspace' => $this->workspace->id]), [
        'full_name' => $secrets['name'],
        'id_number' => $secrets['id'],
        'phone' => '052-555-1234',
        'email' => $secrets['email'],
        'contract_type_id' => F::contractType($this->workspace)->id,
        'start_date' => now()->addDays(10)->toDateString(),
    ])->assertCreated();
    $case = EmployeeCase::query()->findOrFail($created->json('case.case.id'));

    $this->patchJson(employeesCaseRoute($case, 'cases.update'), ['phone' => '052-555-1235', 'email' => 'z.m@example.test', 'site' => 'גן זיוה'])->assertOk();
    foreach (['sms', 'email', 'whatsapp', 'copy'] as $channel) {
        $this->postJson(employeesCaseRoute($case, 'cases.send'), ['channel' => $channel])->assertOk();
    }
    $this->patchJson(employeesCaseRoute($case, 'cases.update'), ['phone' => '052-555-1234', 'email' => $secrets['email']])->assertOk();
    $this->postJson(employeesCaseRoute($case, 'cases.remind'), ['channel' => 'whatsapp', 'force' => true])->assertOk();
    $this->getJson(employeesCaseRoute($case, 'cases.show'))->assertOk();
    $this->getJson(employeesCaseRoute($case, 'cases.summary'))->assertOk();

    // The hire fills in a few items through the portal.
    $token = F::token($case);
    $portal = fn (string $key) => route('employee-portal.items.submit', ['token' => $token, 'item' => F::item($case, $key)->id]);
    $this->getJson(route('employee-portal.show', ['token' => $token]))->assertOk();
    $this->postJson(route('employee-portal.items.draft', ['token' => $token, 'item' => F::item($case, 'relatives')->id]), ['draft' => ['relatives' => [['name' => $secrets['relative']]]]])->assertOk();
    $this->postJson($portal('relatives'), [
        'answers' => ['has_relatives' => 'כן', 'relatives' => [['name' => $secrets['relative'], 'relation' => 'אח/ות', 'unit' => 'גן רימון']], 'declare' => true],
        'signature' => F::signature(),
    ])->assertOk();
    $this->postJson($portal('pension'), ['mode' => 'choose', 'fund_name' => $secrets['fund']])->assertOk();
    $this->postJson($portal('contract'), ['confirmed' => true])->assertOk();
    $this->getJson(route('employee-portal.show', ['token' => str_repeat('x', 48)]))->assertNotFound();

    $relatives = F::item($case, 'relatives');
    $this->postJson(route('employees.items.reject', ['workspace' => $this->workspace->id, 'case' => $case->id, 'item' => $relatives->id]), [
        'reason' => $secrets['reason'], 'notify' => 'sms',
    ])->assertOk();
    $this->postJson(employeesCaseRoute($case, 'cases.links.revoke'))->assertOk();
    $this->deleteJson(employeesCaseRoute($case, 'cases.destroy'))->assertOk();

    $events = EmployeeEvent::query()->where('workspace_id', $this->workspace->id)->get();
    expect($events->pluck('action')->unique()->values()->all())->toContain(
        'case.created',
        'case.updated',
        'case.sent',
        'case.reminded',
        'case.viewed',
        'summary.viewed',
        'portal.opened',
        'item.submitted',
        'item.rejected',
        'case.links_revoked',
        'case.archived',
        'case.status_changed',
    );

    $logged = json_encode($events->map(fn (EmployeeEvent $e) => [$e->action, $e->subject_type, $e->subject_id, $e->meta])->all(), JSON_UNESCAPED_UNICODE);
    foreach ($secrets as $what => $secret) {
        expect($logged)->not->toContain($secret, "the log carries the hire's {$what}");
    }
    expect($logged)->not->toContain('גן רימון')
        ->and($logged)->not->toContain('גן זיוה')
        ->and($logged)->not->toContain('z.m@example.test')
        ->and($logged)->not->toContain($token);

    foreach ($events as $event) {
        match ($event->actor_type) {
            EmployeeEvent::ACTOR_USER => expect($event->actor_user_id)->toBe($this->owner->id, $event->action),
            EmployeeEvent::ACTOR_HIRE, EmployeeEvent::ACTOR_SYSTEM => expect($event->actor_user_id)->toBeNull($event->action),
        };
    }
});

it('lists the log newest first, per case, inside the workspace', function () {
    $case = F::case($this->workspace, $this->owner, ['full_name' => 'רון שגיא']);
    $other = F::case($this->workspace, $this->owner, ['id_number' => F::validId(2718281)]);
    $this->travel(1)->minutes();
    $this->postJson(employeesCaseRoute($case, 'cases.send'), ['channel' => 'copy'])->assertOk();
    $this->travel(1)->minutes();
    $this->getJson(route('employee-portal.show', ['token' => F::token($case)]))->assertOk();

    [$stranger, $elsewhere] = F::workspace($this, false);
    F::case($elsewhere, $stranger, ['id_number' => F::validId(1414213)]);

    $url = fn (array $query = []) => route('employees.events.index', ['workspace' => $this->workspace->id] + $query);
    $all = $this->getJson($url())
        ->assertOk()
        ->assertJsonStructure(['data' => [['id', 'action', 'actor' => ['type', 'name'], 'subject_type', 'subject_id', 'meta', 'created_at', 'case']], 'meta' => ['current_page', 'last_page', 'per_page', 'total']])
        ->assertJsonPath('meta.per_page', 50);

    expect(collect($all->json('data'))->pluck('case.id')->unique()->sort()->values()->all())->toBe(collect([$case->id, $other->id])->sort()->values()->all());
    $times = collect($all->json('data'))->pluck('created_at')->all();
    expect($times)->toBe(collect($times)->sortDesc()->values()->all());

    $mine = $this->getJson($url(['case_id' => $case->id]))->assertOk()->json('data');
    expect(collect($mine)->pluck('case.id')->unique()->all())->toBe([$case->id])
        ->and(collect($mine)->firstWhere('action', 'portal.opened')['actor'])->toBe(['type' => 'hire', 'name' => 'רון שגיא'])
        ->and(collect($mine)->last()['action'])->toBe('case.created');

    $sent = collect($mine)->firstWhere('action', 'case.sent');
    expect($sent['actor'])->toBe(['type' => 'user', 'name' => $this->owner->name])
        ->and($sent['meta'])->toMatchArray(['channel' => 'copy']);

    $status = collect($mine)->firstWhere('action', 'case.status_changed');
    expect($status['actor'])->toBe(['type' => 'system', 'name' => null]);

    $this->getJson($url(['case_id' => 'abc']))->assertStatus(422);
});

it('keeps the log from anyone outside the workspace', function () {
    F::case($this->workspace, $this->owner);
    F::login($this, $this->createUser());

    $this->getJson(route('employees.events.index', ['workspace' => $this->workspace->id]))->assertForbidden();
});
