<?php

use App\Http\Resources\FormResource;
use App\Models\Forms\Form;
use App\Models\User;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/*
 * The editor keeps a template, starter or generated form as a draft the moment
 * it opens (FormEditor onMounted). Such a draft is not the author's work until
 * they edit or publish it, must not be counted as a built form, and opening the
 * same start again must not keep another identical copy.
 */

beforeEach(function () {
    $this->author = $this->actingAsUser();
    $this->workspace = $this->createUserWorkspace($this->author);
});

function autoKeepPayload($test, array $overrides = []): array
{
    $data = (new FormResource($test->makeForm($test->author, $test->workspace, [
        'title' => 'טופס יצירת קשר',
        'visibility' => 'draft',
        'properties' => [
            ['id' => (string) Str::uuid(), 'name' => 'שם מלא', 'type' => 'text', 'hidden' => false, 'required' => true],
            ['id' => (string) Str::uuid(), 'name' => 'אימייל', 'type' => 'email', 'hidden' => false, 'required' => false],
        ],
    ])))->toArray(request());

    return array_replace($data, $overrides);
}

function templateStart(string $slug = 'contact-us-form'): array
{
    return ['template_source' => ['contract' => 'template-origin-v1', 'slug' => $slug]];
}

function storeForm($test, array $payload): Form
{
    $response = $test->postJson(route('open.forms.store'), $payload)->assertSuccessful();

    return Form::findOrFail($response->json('form.id'));
}

function updateForm($test, Form $form, array $changes): Form
{
    $form->refresh();
    $data = array_replace((new FormResource($form))->toArray(request()), $changes);
    $test->putJson(route('open.forms.update', $form), $data, ['If-Match' => $data['etag']])->assertSuccessful();

    return $form->refresh();
}

it('keeps an auto-kept create unauthored, and a user save authored', function () {
    $kept = storeForm($this, autoKeepPayload($this, [...templateStart(), 'auto_keep' => true]));
    $saved = storeForm($this, autoKeepPayload($this, templateStart('another-template')));

    expect($kept->auto_kept_at)->not->toBeNull()
        ->and($kept->toArray())->not->toHaveKey('auto_kept_at')
        ->and($kept->auto_keep_key)->toBe('template:contact-us-form')
        ->and($kept->toArray())->not->toHaveKey('auto_keep_key')
        ->and($saved->auto_kept_at)->toBeNull()
        ->and($saved->authoredTime())->not->toBeNull()
        ->and($saved->auto_keep_key)->toBeNull();
});

it('reuses the untouched draft when the same template is opened again', function () {
    $first = storeForm($this, autoKeepPayload($this, [...templateStart(), 'auto_keep' => true]));
    $second = storeForm($this, autoKeepPayload($this, [...templateStart(), 'auto_keep' => true]));

    expect($second->id)->toBe($first->id)
        ->and(Form::where('creator_id', $this->author->id)->count())->toBe(1);

    $other = storeForm($this, autoKeepPayload($this, [...templateStart('another-template'), 'auto_keep' => true]));
    expect($other->id)->not->toBe($first->id);
});

it('reuses an untouched built-in starter whose field ids were made up afresh', function () {
    $first = storeForm($this, autoKeepPayload($this, ['auto_keep' => true]));
    $second = storeForm($this, autoKeepPayload($this, ['auto_keep' => true]));
    $different = storeForm($this, autoKeepPayload($this, ['auto_keep' => true, 'title' => 'טופס אחר']));

    expect($second->id)->toBe($first->id)
        ->and($different->id)->not->toBe($first->id)
        ->and($first->auto_keep_key)->toStartWith('start:');
});

it('does not reuse or become a draft another user, a workspace or a user save owns', function () {
    $kept = storeForm($this, autoKeepPayload($this, [...templateStart(), 'auto_keep' => true]));

    $userSave = storeForm($this, autoKeepPayload($this, templateStart()));
    expect($userSave->id)->not->toBe($kept->id);

    $otherWorkspace = $this->createUserWorkspace($this->author);
    $elsewhere = storeForm($this, autoKeepPayload($this, [
        ...templateStart(), 'auto_keep' => true, 'workspace_id' => $otherWorkspace->id,
    ]));
    expect($elsewhere->id)->not->toBe($kept->id);
});

it('makes the draft authored on its first real edit, and stops reusing it', function () {
    $kept = storeForm($this, autoKeepPayload($this, [...templateStart(), 'auto_keep' => true]));

    $edited = updateForm($this, $kept, ['title' => 'טופס יצירת קשר למשרד']);
    expect($edited->auto_kept_at)->toBeNull()
        ->and($edited->authored_at)->not->toBeNull()
        ->and($edited->auto_keep_key)->toBeNull();

    $reopened = storeForm($this, autoKeepPayload($this, [...templateStart(), 'auto_keep' => true]));
    expect($reopened->id)->not->toBe($kept->id)
        ->and($reopened->auto_kept_at)->not->toBeNull();
});

it('does not author the draft on a save that changes nothing', function () {
    $kept = storeForm($this, autoKeepPayload($this, [...templateStart(), 'auto_keep' => true]));

    expect(updateForm($this, $kept, [])->auto_kept_at)->not->toBeNull();
});

it('makes the draft authored when it is published', function () {
    $kept = storeForm($this, autoKeepPayload($this, [...templateStart(), 'auto_keep' => true]));

    $published = updateForm($this, $kept, ['visibility' => 'public']);
    expect($published->visibility)->toBe('public')
        ->and($published->auto_kept_at)->toBeNull()
        ->and($published->authored_at)->not->toBeNull();
});

it('treats a create that publishes as the author\'s own even when flagged', function () {
    $form = storeForm($this, autoKeepPayload($this, [...templateStart(), 'auto_keep' => true, 'visibility' => 'public']));

    expect($form->visibility)->toBe('public')
        ->and($form->auto_kept_at)->toBeNull()
        ->and($form->auto_keep_key)->toBeNull();
});

it('authors a copy of an untouched draft', function () {
    $kept = storeForm($this, autoKeepPayload($this, [...templateStart(), 'auto_keep' => true]));

    $response = $this->postJson(route('open.forms.duplicate', $kept->id), [
        'expected_revision' => $kept->definition_revision,
    ])->assertSuccessful();
    $copy = Form::findOrFail($response->json('new_form.id'));

    expect($copy->auto_kept_at)->toBeNull()
        ->and($copy->auto_keep_key)->toBeNull();
});

it('counts authored forms in the admin user list and names untouched drafts beside them', function () {
    storeForm($this, autoKeepPayload($this, [...templateStart(), 'auto_keep' => true]));
    storeForm($this, autoKeepPayload($this, [...templateStart('another-template'), 'auto_keep' => true]));
    storeForm($this, autoKeepPayload($this));

    Config::set('opnform.admin_emails', ['auto-keep-admin@example.com']);
    $admin = User::factory()->create(['email' => 'auto-keep-admin@example.com']);

    $row = collect($this->actingAs($admin)->getJson('/admin/users?q=' . urlencode($this->author->email))
        ->assertSuccessful()->json('data'))->firstWhere('id', $this->author->id);
    expect($row['forms_count'])->toBe(1)
        ->and($row['auto_kept_drafts_count'])->toBe(2);

    $this->actingAs($admin)->getJson('/admin/users/' . $this->author->id)
        ->assertSuccessful()
        ->assertJsonPath('data.forms_count', 1)
        ->assertJsonPath('data.auto_kept_drafts_count', 2);
});

it('does not count someone who only opened templates as having built a form', function () {
    storeForm($this, autoKeepPayload($this, [...templateStart(), 'auto_keep' => true]));

    Config::set('opnform.admin_emails', ['auto-keep-admin@example.com']);
    $admin = User::factory()->create(['email' => 'auto-keep-admin@example.com']);

    $without = collect($this->actingAs($admin)->getJson('/admin/users?usage=without_forms&per_page=100')
        ->assertSuccessful()->json('data'))->pluck('id');
    $with = collect($this->actingAs($admin)->getJson('/admin/users?usage=with_forms&per_page=100')
        ->assertSuccessful()->json('data'))->pluck('id');
    expect($without)->toContain($this->author->id)
        ->and($with)->not->toContain($this->author->id);

    $product = $this->actingAs($admin)->getJson('/admin/analytics/summary?range=30d&refresh=true')
        ->assertSuccessful()->json('product.forms_created');
    expect($product['total_in_range'])->toBe(0)
        ->and($product['untouched_auto_drafts_in_range'])->toBe(1);
});

it('counts a template draft in the built-form funnel once the author edits it', function () {
    $this->author->forceFill(['email' => 'auto-keep-author@business.test', 'email_verified_at' => now()])->save();
    $kept = storeForm($this, autoKeepPayload($this, [...templateStart(), 'auto_keep' => true]));

    Config::set('opnform.admin_emails', ['auto-keep-admin@example.com']);
    $admin = User::factory()->create(['email' => 'auto-keep-admin@example.com', 'created_at' => now()->subYear()]);
    $funnel = fn () => $this->actingAs($admin)->getJson('/admin/analytics/summary?range=30d&refresh=true')
        ->assertSuccessful()->json('funnel');

    $before = $funnel();
    expect($before['totals']['built_form'])->toBe(0);

    $this->actingAs($this->author, 'api');
    updateForm($this, $kept, ['title' => 'טופס יצירת קשר למשרד']);

    expect($funnel()['totals']['built_form'])->toBe(1);
});

it('counts a form an older release creates mid-rollout as authored', function () {
    $form = $this->createForm($this->author, $this->workspace, ['visibility' => 'draft']);
    DB::table('forms')->where('id', $form->id)->update(['auto_kept_at' => null, 'authored_at' => null]);

    expect(Form::query()->authored()->whereKey($form->id)->exists())->toBeTrue()
        ->and($form->fresh()->authoredTime()?->equalTo($form->created_at))->toBeTrue();
});

it('backfill marks only untouched drafts kept since the auto-keep shipped', function () {
    $legacy = $this->createForm($this->author, $this->workspace, ['visibility' => 'draft']);
    $published = $this->createForm($this->author, $this->workspace, ['visibility' => 'public']);
    $untouched = $this->createForm($this->author, $this->workspace, ['visibility' => 'draft']);
    $edited = $this->createForm($this->author, $this->workspace, ['visibility' => 'draft']);
    $answered = $this->createForm($this->author, $this->workspace, ['visibility' => 'draft']);
    DB::table('forms')->update(['auto_kept_at' => null, 'authored_at' => null]);
    DB::table('forms')->where('id', $legacy->id)->update(['created_at' => '2026-09-01 10:00:00', 'definition_revision' => 1]);
    DB::table('forms')->whereIn('id', [$published->id, $untouched->id, $edited->id, $answered->id])
        ->update(['created_at' => '2026-10-10 10:00:00', 'definition_revision' => 1]);
    DB::table('forms')->where('id', $edited->id)->update(['definition_revision' => 3]);
    DB::table('form_submissions')->insert(['form_id' => $answered->id, 'data' => '{}', 'created_at' => now(), 'updated_at' => now()]);

    $migration = require database_path('migrations/2026_10_27_120000_add_authored_at_to_forms_table.php');
    $migration->up();
    $migration->up();

    $marked = fn (Form $form) => DB::table('forms')->where('id', $form->id)->value('auto_kept_at');
    expect($marked($legacy))->toBeNull()
        ->and($marked($published))->toBeNull()
        ->and($marked($edited))->toBeNull()
        ->and($marked($answered))->toBeNull()
        ->and((string) $marked($untouched))->toStartWith('2026-10-10 10:00:00')
        ->and(Form::query()->untouchedAutoKept()->pluck('id')->all())->toBe([$untouched->id]);
});
