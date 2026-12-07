<?php

namespace Tests\Feature\Admin\Backoffice;

use App\Http\Controllers\Admin\Backoffice\FormController;
use App\Models\AdminAuditLog;
use App\Models\Forms\AI\AiFormCompletion;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;
use ReflectionMethod;

function formsListAdmin(): User
{
    Config::set('opnform.admin_emails', ['forms-admin@example.com']);
    Config::set('opnform.moderator_emails', ['forms-admin@example.com']);

    return User::factory()->create(['email' => 'forms-admin@example.com', 'name' => 'Forms Admin']);
}

/** Daily rollup rows, the way FormStatisticJob writes them. */
function seedFormStatistics(Form $form, int $views, ?string $date = null): void
{
    DB::table('form_statistics')->insert([
        'form_id' => $form->id,
        'data' => json_encode(['views' => $views, 'submissions' => 0]),
        'date' => $date ?? now()->toDateString(),
    ]);
}

function seedCompletedSubmissions(Form $form, int $count): void
{
    for ($i = 0; $i < $count; $i++) {
        $form->submissions()->create([
            'data' => ['answer' => 'value'],
            'status' => FormSubmission::STATUS_COMPLETED,
        ]);
    }
}

function findFormRow(array $payload, Form $form): ?array
{
    foreach ($payload['data'] as $row) {
        if ($row['id'] === $form->id) {
            return $row;
        }
    }

    return null;
}

it('reports real view and submission counts on the forms list', function () {
    $admin = formsListAdmin();
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);

    $used = $this->createForm($owner, $workspace, ['title' => 'Busy form']);
    $unused = $this->createForm($owner, $workspace, ['title' => 'Quiet form']);

    seedFormStatistics($used, 40, now()->subDay()->toDateString());
    seedFormStatistics($used, 2, now()->toDateString());
    DB::table('form_views')->insert([
        ['form_id' => $used->id, 'created_at' => now(), 'updated_at' => now()],
        ['form_id' => $used->id, 'created_at' => now(), 'updated_at' => now()],
    ]);
    seedCompletedSubmissions($used, 3);
    // Partial submissions are not responses: counting them would tell an
    // operator a form is collecting data when nothing has been received.
    $used->submissions()->create(['data' => ['answer' => 'x'], 'status' => FormSubmission::STATUS_PARTIAL]);

    $payload = $this->actingAs($admin)->getJson('/admin/forms')->assertSuccessful()->json();

    expect(findFormRow($payload, $used))
        ->toMatchArray(['views_count' => 44, 'submissions_count' => 3]);

    // Zero has to travel as a real 0 — the console renders it as a fact, and a
    // null would show up as "no data" for a form that genuinely has none.
    expect(findFormRow($payload, $unused))
        ->toMatchArray(['views_count' => 0, 'submissions_count' => 0]);
});

it('ignores the 15-minute usage cache when listing forms', function () {
    $admin = formsListAdmin();
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace, ['title' => 'Recently used']);

    // Prime the accessor cache with the pre-activity numbers, then create the
    // activity. An operator refreshing after telling a customer "I see no
    // submissions" must not be shown that same stale zero.
    Cache::put("form-{$form->id}-views-count", 0, 900);
    Cache::put("form-{$form->id}-submissions-count", 0, 900);

    seedFormStatistics($form, 11);
    seedCompletedSubmissions($form, 2);

    $row = findFormRow(
        $this->actingAs($admin)->getJson('/admin/forms')->assertSuccessful()->json(),
        $form,
    );

    expect($row)->toMatchArray(['views_count' => 11, 'submissions_count' => 2]);
});

it('produces usage counts without an N+1 across the statistics tables', function () {
    $admin = formsListAdmin();
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);

    foreach (range(1, 12) as $index) {
        $form = $this->createForm($owner, $workspace, ['title' => "Load form {$index}"]);
        seedFormStatistics($form, $index);
        seedCompletedSubmissions($form, 1);
    }

    $statements = [];
    DB::listen(function ($query) use (&$statements) {
        $statements[] = $query->sql;
    });

    $this->actingAs($admin)->getJson('/admin/forms?per_page=100')->assertSuccessful();

    $usageQueries = collect($statements)->filter(fn (string $sql) => str_contains($sql, 'form_statistics')
        || str_contains($sql, 'form_views')
        || str_contains($sql, 'form_submissions'))->values();

    // Exactly one: the page query, which carries both aggregates as
    // subqueries. Reading `views_count` / `submissions_count` off the model
    // per row would make this 36 for these twelve forms, and would serve them
    // from a 15-minute cache besides.
    expect($usageQueries)->toHaveCount(1);
    // Page, count, and the two eager loads — plus a little slack for the
    // framework's own bookkeeping. Flat in the number of rows either way.
    expect($statements)->toHaveCount(5);
});

it('sorts the forms list by usage in both directions', function () {
    $admin = formsListAdmin();
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);

    $quiet = $this->createForm($owner, $workspace, ['title' => 'Zero usage']);
    $middle = $this->createForm($owner, $workspace, ['title' => 'Some usage']);
    $busy = $this->createForm($owner, $workspace, ['title' => 'Heavy usage']);

    seedFormStatistics($middle, 5);
    seedFormStatistics($busy, 90);
    seedCompletedSubmissions($middle, 1);
    seedCompletedSubmissions($busy, 4);

    $ids = fn (string $sort) => collect(
        $this->actingAs($admin)->getJson('/admin/forms?sort=' . $sort)->assertSuccessful()->json('data')
    )->pluck('id')->all();

    expect($ids('views'))->toBe([$busy->id, $middle->id, $quiet->id]);
    expect($ids('views_asc'))->toBe([$quiet->id, $middle->id, $busy->id]);
    expect($ids('submissions'))->toBe([$busy->id, $middle->id, $quiet->id]);
    expect($ids('submissions_asc'))->toBe([$quiet->id, $middle->id, $busy->id]);
});

it('accepts every advertised forms sort key', function () {
    $admin = formsListAdmin();
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);
    $this->createForm($owner, $workspace, ['title' => 'Sortable']);

    $keys = [
        'newest', 'oldest', 'title', 'title_desc', 'updated', 'updated_oldest',
        'visibility', 'visibility_desc', 'creator', 'creator_desc',
        'workspace', 'workspace_desc', 'views', 'views_asc', 'submissions', 'submissions_asc',
    ];

    foreach ($keys as $key) {
        $this->actingAs($admin)->getJson('/admin/forms?sort=' . $key)->assertSuccessful();
    }

    $this->actingAs($admin)->getJson('/admin/forms?sort=views_sideways')->assertStatus(422);
});

it('sorts by owner and workspace without an ambiguous id tie-breaker', function () {
    $admin = formsListAdmin();
    $zoe = User::factory()->create(['name' => 'Zoe', 'email' => 'zoe@example.com']);
    $adam = User::factory()->create(['name' => 'Adam', 'email' => 'adam@example.com']);
    $zoeWorkspace = $this->createUserWorkspace($zoe);
    $adamWorkspace = $this->createUserWorkspace($adam);
    $zoeWorkspace->update(['name' => 'Zulu workspace']);
    $adamWorkspace->update(['name' => 'Alpha workspace']);

    $zoeForm = $this->createForm($zoe, $zoeWorkspace, ['title' => 'Z form']);
    $adamForm = $this->createForm($adam, $adamWorkspace, ['title' => 'A form']);

    $ids = fn (string $sort) => collect(
        $this->actingAs($admin)->getJson('/admin/forms?sort=' . $sort)->assertSuccessful()->json('data')
    )->pluck('id')->all();

    expect($ids('creator'))->toBe([$adamForm->id, $zoeForm->id]);
    expect($ids('creator_desc'))->toBe([$zoeForm->id, $adamForm->id]);
    expect($ids('workspace'))->toBe([$adamForm->id, $zoeForm->id]);
    expect($ids('workspace_desc'))->toBe([$zoeForm->id, $adamForm->id]);
});

it('treats SQL wildcards in the search box as literal characters', function () {
    $admin = formsListAdmin();
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);

    $percent = $this->createForm($owner, $workspace, ['title' => 'Sale 50% off']);
    $underscore = $this->createForm($owner, $workspace, ['title' => 'report_final']);
    $this->createForm($owner, $workspace, ['title' => 'Nothing special']);

    $titles = fn (string $q) => collect(
        $this->actingAs($admin)->getJson('/admin/forms?q=' . urlencode($q))->assertSuccessful()->json('data')
    )->pluck('id')->all();

    expect($titles('50%'))->toBe([$percent->id]);
    expect($titles('report_final'))->toBe([$underscore->id]);
    // `_` is a single-character wildcard in LIKE; escaped, it matches nothing.
    expect($titles('report_x'))->toBe([]);
    // The escape character itself is escaped first, so searching for it does
    // not silently escape the wildcard that follows and match everything.
    expect($titles('!'))->toBe([]);
    expect($titles('!%'))->toBe([]);
});

it('searches forms by workspace name as well as title, slug and creator', function () {
    $admin = formsListAdmin();
    $owner = User::factory()->create(['name' => 'Dana', 'email' => 'dana@example.com']);
    $workspace = $this->createUserWorkspace($owner);
    $workspace->update(['name' => 'Acme Marketing']);
    $form = $this->createForm($owner, $workspace, ['title' => 'Nothing matching here']);

    $ids = fn (string $q) => collect(
        $this->actingAs($admin)->getJson('/admin/forms?q=' . urlencode($q))->assertSuccessful()->json('data')
    )->pluck('id')->all();

    expect($ids('Acme Marketing'))->toBe([$form->id]);
    expect($ids('dana@example.com'))->toBe([$form->id]);
    expect($ids($form->slug))->toBe([$form->id]);
});

it('reports the effective lifecycle state rather than the raw visibility column', function () {
    $admin = formsListAdmin();
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);

    $public = $this->createForm($owner, $workspace, ['title' => 'Open', 'visibility' => 'public']);
    $draft = $this->createForm($owner, $workspace, ['title' => 'Draft', 'visibility' => 'draft']);
    $closed = $this->createForm($owner, $workspace, ['title' => 'Closed', 'visibility' => 'closed']);
    $expired = $this->createForm($owner, $workspace, [
        'title' => 'Expired',
        'visibility' => 'public',
        'closes_at' => now()->subDay(),
    ]);
    $capped = $this->createForm($owner, $workspace, [
        'title' => 'Capped',
        'visibility' => 'public',
        'max_submissions_count' => 2,
    ]);
    seedCompletedSubmissions($capped, 2);
    $trashed = $this->createForm($owner, $workspace, ['title' => 'Trashed', 'visibility' => 'public']);
    $trashed->delete();

    $payload = $this->actingAs($admin)->getJson('/admin/forms?state=all&per_page=100')
        ->assertSuccessful()->json();

    $states = collect($payload['data'])->pluck('effective_state', 'id');

    expect($states[$public->id])->toBe('public');
    expect($states[$draft->id])->toBe('draft');
    expect($states[$closed->id])->toBe('closed');
    expect($states[$expired->id])->toBe('closed_by_date');
    expect($states[$capped->id])->toBe('limit_reached');
    expect($states[$trashed->id])->toBe('deleted');
});

it('excludes soft-deleted forms from the default list and isolates them under state=trashed', function () {
    $admin = formsListAdmin();
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);
    $live = $this->createForm($owner, $workspace, ['title' => 'Live one']);
    $trashed = $this->createForm($owner, $workspace, ['title' => 'Gone one']);
    $trashed->delete();

    $ids = fn (string $query) => collect(
        $this->actingAs($admin)->getJson('/admin/forms' . $query)->assertSuccessful()->json('data')
    )->pluck('id')->all();

    expect($ids(''))->toBe([$live->id]);
    expect($ids('?state=trashed'))->toBe([$trashed->id]);
    expect($ids('?state=all'))->toHaveCount(2);
});

it('filters the forms list by whether anything was ever submitted', function () {
    $admin = formsListAdmin();
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);

    $used = $this->createForm($owner, $workspace, ['title' => 'Collected']);
    $unused = $this->createForm($owner, $workspace, ['title' => 'Never used']);
    $partialOnly = $this->createForm($owner, $workspace, ['title' => 'Abandoned mid-way']);

    seedCompletedSubmissions($used, 1);
    $partialOnly->submissions()->create(['data' => ['a' => 'b'], 'status' => FormSubmission::STATUS_PARTIAL]);

    $ids = fn (string $usage) => collect(
        $this->actingAs($admin)->getJson('/admin/forms?usage=' . $usage)->assertSuccessful()->json('data')
    )->pluck('id')->all();

    expect($ids('with_submissions'))->toBe([$used->id]);
    expect($ids('without_submissions'))->toEqualCanonicalizing([$unused->id, $partialOnly->id]);
    expect($ids('all'))->toHaveCount(3);
    $this->actingAs($admin)->getJson('/admin/forms?usage=maybe')->assertStatus(422);
});

it('scopes the forms list to one workspace so other tabs can deep-link into it', function () {
    $admin = formsListAdmin();
    $owner = User::factory()->create();
    $mine = $this->createUserWorkspace($owner);
    $theirs = $this->createUserWorkspace(User::factory()->create());

    $draft = $this->createForm($owner, $mine, ['title' => 'Scoped draft', 'visibility' => 'draft']);
    $public = $this->createForm($owner, $mine, ['title' => 'Scoped public', 'visibility' => 'public']);
    $elsewhere = $this->createForm($theirs->users()->first(), $theirs, ['title' => 'Scoped public']);

    $scoped = $this->actingAs($admin)
        ->getJson('/admin/forms?workspace_id=' . $mine->id)
        ->assertSuccessful()->json();

    expect(collect($scoped['data'])->pluck('id')->all())
        ->toEqualCanonicalizing([$draft->id, $public->id])
        ->not->toContain($elsewhere->id);

    // The rows cannot name the workspace when nothing matches, so the scope is
    // echoed back alongside the pagination meta rather than replacing it.
    expect($scoped['meta']['scope']['workspace'])->toBe(['id' => $mine->id, 'name' => $mine->name]);
    expect($scoped['meta'])->toHaveKey('total');

    // Composes with the other filters and with sorting rather than overriding
    // them: an operator who arrives via a deep link can keep narrowing.
    $composed = $this->actingAs($admin)
        ->getJson('/admin/forms?workspace_id=' . $mine->id . '&visibility=public&q=Scoped&sort=title')
        ->assertSuccessful()->json();

    expect(collect($composed['data'])->pluck('id')->all())->toBe([$public->id]);
});

it('scopes the forms list to one creator so the users tab can deep-link into it', function () {
    $admin = formsListAdmin();
    $owner = User::factory()->create(['name' => 'Dana Levi', 'email' => 'dana@example.com']);
    $stranger = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);

    $mine = $this->createForm($owner, $workspace, ['title' => 'Mine']);
    $trashed = $this->createForm($owner, $workspace, ['title' => 'Mine, trashed']);
    $trashed->delete();
    $theirWorkspace = $this->createUserWorkspace($stranger);
    $theirs = $this->createForm($stranger, $theirWorkspace, ['title' => 'Theirs']);

    $scoped = $this->actingAs($admin)
        ->getJson('/admin/forms?creator_id=' . $owner->id . '&state=all')
        ->assertSuccessful()->json();

    expect(collect($scoped['data'])->pluck('id')->all())
        ->toEqualCanonicalizing([$mine->id, $trashed->id])
        ->not->toContain($theirs->id);

    // Named, not just echoed as an id: a scoped list has to be able to say
    // whose it is even when the filter matches nothing.
    expect($scoped['meta']['scope']['creator'])
        ->toBe(['id' => $owner->id, 'name' => 'Dana Levi', 'email' => 'dana@example.com']);

    // Composes with the other filters instead of overriding them.
    $composed = $this->actingAs($admin)
        ->getJson('/admin/forms?creator_id=' . $owner->id . '&state=active')
        ->assertSuccessful()->json();
    expect(collect($composed['data'])->pluck('id')->all())->toBe([$mine->id]);

    // A deleted account leaves its forms findable rather than 404ing the list.
    $orphaned = $this->actingAs($admin)
        ->getJson('/admin/forms?creator_id=' . ($owner->id + 9999))
        ->assertSuccessful()->json();
    expect($orphaned['data'])->toBeEmpty();
    expect($orphaned['meta']['scope']['creator']['id'])->toBe($owner->id + 9999);
    expect($orphaned['meta']['scope']['creator']['name'])->toBeNull();

    $this->actingAs($admin)->getJson('/admin/forms?creator_id=nope')->assertStatus(422);
    $this->actingAs($admin)->getJson('/admin/forms?creator_id=0')->assertStatus(422);
});

it('returns an empty scoped list, not an error, for a workspace that no longer exists', function () {
    $admin = formsListAdmin();
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);
    $this->createForm($owner, $workspace, ['title' => 'Still here']);

    $missing = $this->actingAs($admin)
        ->getJson('/admin/forms?workspace_id=' . ($workspace->id + 9999))
        ->assertSuccessful()->json();

    expect($missing['data'])->toBeEmpty();
    expect($missing['meta']['total'])->toBe(0);
    // The id survives so the operator can see *why* the list is empty.
    expect($missing['meta']['scope']['workspace']['id'])->toBe($workspace->id + 9999);
    expect($missing['meta']['scope']['workspace']['name'])->toBeNull();

    // An unscoped request must not carry a phantom scope.
    $unscoped = $this->actingAs($admin)->getJson('/admin/forms')->assertSuccessful()->json();
    expect($unscoped['meta'])->not->toHaveKey('scope');

    // A malformed id is a client bug, not an unknown workspace.
    $this->actingAs($admin)->getJson('/admin/forms?workspace_id=nope')->assertStatus(422);
    $this->actingAs($admin)->getJson('/admin/forms?workspace_id=0')->assertStatus(422);
});

it('answers the operator questions on the form detail page', function () {
    $admin = formsListAdmin();
    $owner = User::factory()->create(['name' => 'Owner', 'email' => 'owner@example.com']);
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace, [
        'title' => 'Support ticket generator',
        'visibility' => 'public',
        'password' => 'hunter2',
        'use_captcha' => true,
        'max_submissions_count' => 10,
        'closes_at' => now()->addWeek(),
        'properties' => [
            ['id' => 'a', 'name' => 'Name', 'type' => 'text', 'required' => true],
            ['id' => 'b', 'name' => 'Email', 'type' => 'email', 'required' => false],
            ['id' => 'c', 'name' => 'Page 2', 'type' => 'nf-page-break'],
            ['id' => 'd', 'name' => 'Notes', 'type' => 'text', 'required' => false],
        ],
    ]);

    seedFormStatistics($form, 16);
    seedCompletedSubmissions($form, 2);

    $admin_block = $this->actingAs($admin)->getJson('/admin/forms/' . $form->slug)
        ->assertSuccessful()->json('admin');

    expect($admin_block['usage']['views'])->toBe(16);
    expect($admin_block['usage']['submissions'])->toBe(2);
    expect($admin_block['usage']['completion_rate'])->toBe(12.5);
    expect($admin_block['usage']['last_submission_at'])->not->toBeNull();
    expect($admin_block['usage']['series'])->toHaveCount($admin_block['usage']['window_days']);

    expect($admin_block['state'])->toMatchArray([
        'effective' => 'public',
        'visibility' => 'public',
        'closed_by_date' => false,
        'limit_reached' => false,
        'has_password' => true,
        'use_captcha' => true,
        'max_submissions_count' => 10,
    ]);
    // The password value itself never leaves the API, only the fact it is set.
    expect($admin_block['state'])->not->toHaveKey('password');

    expect($admin_block['ownership']['creator']['email'])->toBe('owner@example.com');
    expect($admin_block['ownership']['workspace']['id'])->toBe($workspace->id);

    expect($admin_block['structure'])->toMatchArray([
        'blocks' => 4,
        'fields' => 3,
        'required_fields' => 1,
        'pages' => 2,
    ]);
});

it('returns the complete linked conversation without model context or form payloads', function () {
    $admin = formsListAdmin();
    $owner = User::factory()->create(['name' => 'Owner', 'email' => 'owner@example.com']);
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace);
    $otherForm = $this->createForm($owner, $workspace);

    AiFormCompletion::create([
        'form_id' => $form->id,
        'user_id' => $owner->id,
        'form_prompt' => 'צרו טופס יצירת קשר',
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'type' => AiFormCompletion::TYPE_FORM,
        'context' => ['private' => 'whole form snapshot'],
        'result' => json_encode(['private' => 'model output']),
        'ip' => '127.0.0.1',
    ]);
    AiFormCompletion::create([
        'form_id' => $form->id,
        'user_id' => $owner->id,
        'form_prompt' => 'הוסיפו שדה טלפון',
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'type' => AiFormCompletion::TYPE_FORM_CHAT,
        'result' => json_encode([
            'summary' => 'הוספתי שדה טלפון.',
            'answer' => 'הגדרתי אותו כשדה חובה.',
            'changes' => [
                ['type' => 'added', 'id' => 'private-id', 'name' => 'טלפון', 'field_type' => 'phone_number'],
            ],
            'limitations' => ['לא נוסף אימות SMS.'],
            'properties' => [['name' => 'Private form content']],
        ]),
        'ip' => '127.0.0.1',
    ]);
    AiFormCompletion::create([
        'form_id' => $otherForm->id,
        'user_id' => $owner->id,
        'form_prompt' => 'שנו טופס אחר',
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'type' => AiFormCompletion::TYPE_FORM_CHAT,
        'ip' => '127.0.0.1',
    ]);
    AiFormCompletion::create([
        'user_id' => $owner->id,
        'form_prompt' => 'הנחיה שטרם קושרה',
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'type' => AiFormCompletion::TYPE_FORM,
        'ip' => '127.0.0.1',
    ]);

    $history = $this->actingAs($admin)
        ->getJson('/admin/forms/' . $form->slug)
        ->assertSuccessful()
        ->json('admin.ai');

    expect($history['total'])->toBe(2)
        ->and(array_column($history['items'], 'prompt'))->toBe([
            'הוסיפו שדה טלפון',
            'צרו טופס יצירת קשר',
        ])
        ->and($history['items'][0]['actor']['email'])->toBe('owner@example.com')
        ->and($history['items'][0]['assistant'])->toBe([
            'summary' => 'הוספתי שדה טלפון.',
            'answer' => 'הגדרתי אותו כשדה חובה.',
            'changes' => [
                ['type' => 'added', 'name' => 'טלפון', 'field_type' => 'phone_number'],
            ],
            'limitations' => ['לא נוסף אימות SMS.'],
        ])
        ->and($history['items'][1]['assistant'])->toBeNull()
        ->and($history['items'][0])->not->toHaveKey('context')
        ->and($history['items'][0])->not->toHaveKey('result')
        ->and(json_encode($history))->not->toContain('Private form content')
        ->and($history['items'][0])->not->toHaveKey('ip');
});

it('exposes bounded execution evidence without returning the generated form or assuming persistence', function () {
    $admin = formsListAdmin();
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace);
    AiFormCompletion::create([
        'form_id' => $form->id, 'user_id' => $owner->id,
        'form_prompt' => 'הוסיפו תאריך',
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'type' => AiFormCompletion::TYPE_FORM_CHAT,
        'result' => json_encode([
            'summary' => 'Private model text',
            'answer' => 'Safe user-facing answer',
            'properties' => [['name' => 'Private form content']],
            'execution' => [
                'contract_version' => 1, 'status' => 'partial',
                'counts' => ['applied' => 1, 'no_change' => 0, 'rejected' => 1],
                'reason_codes' => ['unsupported_type', 'private freeform text'],
                'persistence' => 'saved',
                'private' => 'Must not reach the backoffice',
            ],
        ]),
        'ip' => '127.0.0.1',
    ]);

    $item = $this->actingAs($admin)->getJson('/admin/forms/' . $form->slug)
        ->assertSuccessful()->json('admin.ai.items.0');

    expect($item['execution'])->toBe([
        'contract_version' => 1, 'status' => 'partial',
        'counts' => ['applied' => 1, 'no_change' => 0, 'rejected' => 1],
        'reason_codes' => ['unsupported_type'],
        'persistence' => 'not_observed',
    ])->and($item['assistant'])->toBe([
        'summary' => 'Private model text',
        'answer' => 'Safe user-facing answer',
        'changes' => [],
        'limitations' => [],
    ])->and($item)->not->toHaveKeys(['result', 'summary', 'properties'])
        ->and(json_encode($item))->not->toContain('Private form content');
});

it('does not truncate a long linked AI conversation', function () {
    $admin = formsListAdmin();
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace);

    $rows = [];
    for ($index = 0; $index < 105; $index++) {
        $rows[] = [
            'form_id' => $form->id,
            'user_id' => $owner->id,
            'form_prompt' => 'תור ' . $index,
            'status' => AiFormCompletion::STATUS_COMPLETED,
            'type' => AiFormCompletion::TYPE_FORM_CHAT,
            'result' => json_encode(['summary' => 'תשובה ' . $index]),
            'ip' => '127.0.0.1',
            'created_at' => now()->addSeconds($index),
            'updated_at' => now()->addSeconds($index + 1),
        ];
    }
    AiFormCompletion::insert($rows);

    $history = $this->actingAs($admin)
        ->getJson('/admin/forms/' . $form->slug)
        ->assertSuccessful()
        ->json('admin.ai');

    expect($history['total'])->toBe(105)
        ->and($history['items'])->toHaveCount(105)
        ->and($history['items'][0]['prompt'])->toBe('תור 104')
        ->and($history['items'][104]['prompt'])->toBe('תור 0');
});

it('answers a missing slug with a 404 an operator can act on', function () {
    $admin = formsListAdmin();

    $this->actingAs($admin)->getJson('/admin/forms/no-such-form-anywhere')
        ->assertStatus(404)
        ->assertJson(['reason' => 'form_missing']);
});

it('keeps a trashed form inspectable and marks it deleted on the detail page', function () {
    $admin = formsListAdmin();
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace, ['title' => 'Removed form']);
    $form->delete();

    $payload = $this->actingAs($admin)->getJson('/admin/forms/' . $form->slug)
        ->assertSuccessful()->json();

    expect($payload['admin']['state']['effective'])->toBe('deleted');
    expect($payload['admin']['state']['deleted_at'])->not->toBeNull();
});

it('derives the clone slug from the copy title, not the customer title', function () {
    $admin = formsListAdmin();
    $owner = User::factory()->create();
    $ownerWorkspace = $this->createUserWorkspace($owner);
    $this->createUserWorkspace($admin);
    $form = $this->createForm($owner, $ownerWorkspace, ['title' => 'Quarterly refund requests']);

    $payload = $this->actingAs($admin)
        ->postJson('/admin/forms/' . $form->slug . '/clone', [
            'expected_revision' => $form->definition_revision,
        ])
        ->assertSuccessful()->json();

    $clone = Form::findOrFail($payload['new_form']['id']);

    expect($clone->slug)->not->toBe($form->slug);
    // The slug follows the copy's own title, so a customer form name is not
    // baked into an admin-owned URL.
    expect($clone->slug)->toStartWith(str()->slug($clone->title));
    expect($form->fresh()->slug)->toBe($form->slug);
});

it('never lets two clones of the same form collide on a slug', function () {
    $admin = formsListAdmin();
    $owner = User::factory()->create();
    $ownerWorkspace = $this->createUserWorkspace($owner);
    $this->createUserWorkspace($admin);
    $form = $this->createForm($owner, $ownerWorkspace, ['title' => 'Duplicate me']);

    $first = $this->actingAs($admin)->postJson('/admin/forms/' . $form->slug . '/clone', [
        'expected_revision' => $form->definition_revision,
    ])
        ->assertSuccessful()->json('new_form.slug');
    $second = $this->actingAs($admin)->postJson('/admin/forms/' . $form->slug . '/clone', [
        'expected_revision' => $form->definition_revision,
    ])
        ->assertSuccessful()->json('new_form.slug');

    expect($first)->not->toBe($second);
    expect(Form::where('slug', $first)->count())->toBe(1);
    expect(Form::where('slug', $second)->count())->toBe(1);
});

it('drops the data a clone must not inherit and leaves the source intact', function () {
    $admin = formsListAdmin();
    $owner = User::factory()->create();
    $ownerWorkspace = $this->createUserWorkspace($owner);
    $this->createUserWorkspace($admin);
    $form = $this->createForm($owner, $ownerWorkspace, [
        'title' => 'Live customer form',
        'visibility' => 'public',
        'password' => 'customer-secret',
        'custom_domain' => 'forms.customer.test',
        'analytics' => ['measurement_id' => 'G-CUSTOMER'],
        'auto_increment_sequence' => 42,
    ]);
    seedFormStatistics($form, 17);
    seedCompletedSubmissions($form, 2);

    $payload = $this->actingAs($admin)
        ->postJson('/admin/forms/' . $form->slug . '/clone', [
            'expected_revision' => $form->definition_revision,
        ])
        ->assertSuccessful()->json();

    $clone = Form::findOrFail($payload['new_form']['id']);

    expect($clone->visibility)->toBe('draft');
    expect($clone->password)->toBeNull();
    expect($clone->custom_domain)->toBeNull();
    // The customer's measurement id would otherwise collect every pageview and
    // test submission the admin makes on the copy. It has to be cleared with an
    // empty structure rather than null: `forms.analytics` is NOT NULL, and a
    // column default only applies to an omitted column, never to an explicit
    // null — so `= null` here fails the insert outright on the stricter
    // drivers while looking harmless in review.
    expect($clone->analytics)->toBeEmpty();
    $storedAnalytics = DB::table('forms')->where('id', $clone->id)->value('analytics');
    expect($storedAnalytics)->not->toBeNull();
    expect(json_decode((string) $storedAnalytics, true))->toBeEmpty();
    expect($clone->auto_increment_sequence)->toBe(0);
    expect($clone->submissions()->count())->toBe(0);
    expect(DB::table('form_statistics')->where('form_id', $clone->id)->count())->toBe(0);
    expect(DB::table('form_views')->where('form_id', $clone->id)->count())->toBe(0);
    expect($clone->properties)->toEqual($form->properties);

    $source = $form->fresh();
    expect($source->visibility)->toBe('public');
    expect($source->password)->not->toBeNull();
    expect($source->submissions()->count())->toBe(2);
    expect($source->analytics)->toEqual(['measurement_id' => 'G-CUSTOMER']);
});

it('audit-logs a refused clone, not just the successful ones', function () {
    $admin = formsListAdmin();
    $owner = User::factory()->create();
    $ownerWorkspace = $this->createUserWorkspace($owner);
    $this->createUserWorkspace($admin);
    $stranger = User::factory()->create();
    $strangerWorkspace = $this->createUserWorkspace($stranger);
    $form = $this->createForm($owner, $ownerWorkspace, ['title' => 'Not yours to place']);

    $this->actingAs($admin)
        ->postJson('/admin/forms/' . $form->slug . '/clone', ['workspace_id' => $strangerWorkspace->id])
        ->assertStatus(403);

    $log = AdminAuditLog::where('action', 'form.admin_clone')->latest('id')->first();

    expect($log)->not->toBeNull();
    expect($log->status)->toBe('failure');
    expect($log->meta['reason'])->toBe('not_a_member');
    expect(Form::where('workspace_id', $strangerWorkspace->id)->count())->toBe(0);
});

it('audit-logs a successful clone with both sides of the copy', function () {
    $admin = formsListAdmin();
    $owner = User::factory()->create();
    $ownerWorkspace = $this->createUserWorkspace($owner);
    $adminWorkspace = $this->createUserWorkspace($admin);
    $form = $this->createForm($owner, $ownerWorkspace, ['title' => 'Auditable']);

    $slug = $this->actingAs($admin)->postJson('/admin/forms/' . $form->slug . '/clone', [
        'expected_revision' => $form->definition_revision,
    ])
        ->assertSuccessful()->json('new_form.slug');

    $log = AdminAuditLog::where('action', 'form.admin_clone')->latest('id')->first();

    expect($log->status)->toBe('success');
    expect($log->meta)->toMatchArray([
        'source_form_id' => $form->id,
        'source_slug' => $form->slug,
        'clone_slug' => $slug,
        'clone_workspace_id' => $adminWorkspace->id,
    ]);
});

it('makes a fresh clone immediately discoverable on the admin list', function () {
    $admin = formsListAdmin();
    $owner = User::factory()->create();
    $ownerWorkspace = $this->createUserWorkspace($owner);
    $this->createUserWorkspace($admin);
    $form = $this->createForm($owner, $ownerWorkspace, ['title' => 'Find the copy']);

    $slug = $this->actingAs($admin)->postJson('/admin/forms/' . $form->slug . '/clone', [
        'expected_revision' => $form->definition_revision,
    ])
        ->assertSuccessful()->json('new_form.slug');

    $found = collect(
        $this->actingAs($admin)->getJson('/admin/forms?q=' . urlencode($slug))
            ->assertSuccessful()->json('data')
    )->pluck('slug')->all();

    expect($found)->toBe([$slug]);

    $this->actingAs($admin)->getJson('/admin/forms/' . $slug)->assertSuccessful();
});

it('rejects a clone request for a form that does not exist', function () {
    $admin = formsListAdmin();
    Workspace::factory()->create();

    $this->actingAs($admin)
        ->postJson('/admin/forms/there-is-no-such-form/clone')
        ->assertStatus(404);
});

it('searches case-insensitively on postgres, where LIKE is not', function () {
    // Postgres' `LIKE` is case-sensitive; SQLite's is not (for ASCII). A
    // behavioural test on the test driver therefore passes either way and
    // proves nothing, so this asserts on the SQL the controller generates.
    //
    // The probe connection is never opened: `toSql()` only needs the grammar,
    // which comes from the config, not from a live PDO handle.
    Config::set('database.connections.pgsql_probe', array_merge(
        Config::get('database.connections.pgsql', []),
        ['driver' => 'pgsql', 'database' => 'probe', 'host' => '127.0.0.1', 'username' => 'probe', 'password' => 'probe']
    ));

    $whereLike = new ReflectionMethod(FormController::class, 'whereLike');
    $sqlFor = fn (?string $connection) => $whereLike->invoke(
        null,
        Form::on($connection)->newQuery(),
        'forms.title',
        '%acme%'
    )->toSql();

    expect($sqlFor('pgsql_probe'))->toContain("ilike ? escape '!'");
    // The wildcard escaping the operator sits next to must survive the switch.
    expect($sqlFor(null))->toContain("like ? escape '!'")
        ->and($sqlFor(null))->not->toContain('ilike');
});

it('routes every searchable column through the driver-aware operator', function () {
    // Guards the next column somebody adds: a hand-rolled `like` here would be
    // invisible on SQLite and case-sensitive in production.
    $admin = formsListAdmin();
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);
    $this->createForm($owner, $workspace, ['title' => 'Contact Form']);

    $operator = DB::connection()->getDriverName() === 'pgsql' ? 'ilike' : 'like';
    $statements = [];
    DB::listen(function ($query) use (&$statements) {
        $statements[] = $query->sql;
    });

    $this->actingAs($admin)->getJson('/admin/forms?q=Contact')->assertSuccessful();

    $search = collect($statements)->first(fn ($sql) => str_contains($sql, 'forms.title '));
    expect($search)->not->toBeNull();

    foreach (['forms.title', 'forms.slug', 'users.email', 'users.name', 'workspaces.name'] as $column) {
        expect($search)->toContain($column . ' ' . $operator . " ? escape '!'");
    }
    // No column may fall back to a bare, case-sensitive LIKE on postgres.
    expect(substr_count($search, " like ? escape '!'"))
        ->toBe($operator === 'like' ? 5 : 0);
});

it('finds a form whose title the operator pasted in a different case', function () {
    // Passes on either driver, but documents the behaviour the SQL assertions
    // above exist to protect.
    $admin = formsListAdmin();
    $owner = User::factory()->create(['name' => 'Dana Levi', 'email' => 'dana@example.com']);
    $workspace = $this->createUserWorkspace($owner);
    $workspace->update(['name' => 'Acme Marketing']);
    $form = $this->createForm($owner, $workspace, ['title' => 'Contact Form']);

    $ids = fn (string $q) => collect(
        $this->actingAs($admin)->getJson('/admin/forms?q=' . urlencode($q))->assertSuccessful()->json('data')
    )->pluck('id')->all();

    expect($ids('CONTACT form'))->toBe([$form->id]);
    expect($ids('DANA'))->toBe([$form->id]);
    expect($ids('acme MARKETING'))->toBe([$form->id]);
});
