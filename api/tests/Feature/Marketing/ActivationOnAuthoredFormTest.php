<?php

use App\Http\Resources\FormResource;
use App\Jobs\Marketing\SendMetaConversion;
use App\Models\Forms\Form;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;

/*
 * The account's activation conversion reports its first authored form: never
 * a draft the editor kept by itself, and never more than once per user.
 */

beforeEach(function () {
    config([
        'app.front_url' => 'https://formy.co.il',
        'services.meta_conversions.pixel_id' => '2480682755698088',
        'services.meta_conversions.access_token' => 'test-access-token',
        'services.meta_conversions.api_version' => 'v23.0',
    ]);
    Queue::fake();
    $this->author = $this->actingAsUser();
    $this->workspace = $this->createUserWorkspace($this->author);
    $this->consent = ['X-Formy-Marketing-Consent' => 'granted'];
});

function activationPayload($test, array $overrides = []): array
{
    $data = (new FormResource($test->makeForm($test->author, $test->workspace, [
        'title' => 'טופס יצירת קשר',
        'visibility' => 'draft',
        'properties' => [
            ['id' => (string) Str::uuid(), 'name' => 'שם מלא', 'type' => 'text', 'hidden' => false, 'required' => true],
        ],
    ])))->toArray(request());

    return array_replace($data, $overrides);
}

function activationUpdate($test, Form $form, array $changes)
{
    $form->refresh();
    $data = array_replace((new FormResource($form))->toArray(request()), $changes);

    return $test->putJson(route('open.forms.update', $form), $data, ['If-Match' => $data['etag'], ...$test->consent])
        ->assertSuccessful();
}

function activationJobs(): int
{
    return Queue::pushed(SendMetaConversion::class, fn ($job) => $job->event['event_name'] === 'ActivatedAccount')->count();
}

it('does not report an untouched auto-kept draft', function () {
    $response = $this->postJson(route('open.forms.store'), activationPayload($this, ['auto_keep' => true]), $this->consent)
        ->assertSuccessful();

    expect($response->json('marketing_event'))->toBeNull()
        ->and(activationJobs())->toBe(0)
        ->and($this->author->fresh()->activation_event_recorded_at)->toBeNull();
});

it('reports the first real edit of an auto-kept draft once, with the stable id', function () {
    $response = $this->postJson(route('open.forms.store'), activationPayload($this, ['auto_keep' => true]), $this->consent)
        ->assertSuccessful();
    $form = Form::findOrFail($response->json('form.id'));

    $edited = activationUpdate($this, $form, ['title' => 'פנייה ללקוחות']);
    expect($edited->json('marketing_event.name'))->toBe('ActivatedAccount')
        ->and($edited->json('marketing_event.id'))->toBe('activation:' . $this->author->id)
        ->and(activationJobs())->toBe(1);
    Queue::assertPushed(SendMetaConversion::class, fn ($job) => $job->event['event_id'] === 'activation:' . $this->author->id);

    $again = activationUpdate($this, $form, ['title' => 'פנייה ללקוחות 2']);
    expect($again->json('marketing_event'))->toBeNull()
        ->and(activationJobs())->toBe(1);
});

it('reports the first publish of an auto-kept draft', function () {
    $response = $this->postJson(route('open.forms.store'), activationPayload($this, ['auto_keep' => true]), $this->consent)
        ->assertSuccessful();
    $form = Form::findOrFail($response->json('form.id'));

    $published = activationUpdate($this, $form, ['visibility' => 'public']);

    expect($published->json('marketing_event.id'))->toBe('activation:' . $this->author->id)
        ->and(activationJobs())->toBe(1);
});

it('reports an authored create, and never a later form', function () {
    $first = $this->postJson(route('open.forms.store'), activationPayload($this), $this->consent)->assertSuccessful();
    expect($first->json('marketing_event.id'))->toBe('activation:' . $this->author->id);

    $second = $this->postJson(route('open.forms.store'), activationPayload($this), $this->consent)->assertSuccessful();
    $keptThenEdited = $this->postJson(route('open.forms.store'), activationPayload($this, ['auto_keep' => true, 'title' => 'אחר']), $this->consent)
        ->assertSuccessful();
    $edited = activationUpdate($this, Form::findOrFail($keptThenEdited->json('form.id')), ['title' => 'עוד אחד']);

    expect($second->json('marketing_event'))->toBeNull()
        ->and($edited->json('marketing_event'))->toBeNull()
        ->and(activationJobs())->toBe(1);
});

it('never reports a user the old create-time conversion already reported', function () {
    $this->author->forceFill(['activation_event_recorded_at' => now()->subWeek()])->save();

    $response = $this->postJson(route('open.forms.store'), activationPayload($this), $this->consent)->assertSuccessful();

    expect($response->json('marketing_event'))->toBeNull()
        ->and(activationJobs())->toBe(0);
});

it('still claims the activation without consent, so it is never reported later', function () {
    $response = $this->postJson(route('open.forms.store'), activationPayload($this))->assertSuccessful();

    expect($response->json('marketing_event.id'))->toBe('activation:' . $this->author->id)
        ->and(activationJobs())->toBe(0)
        ->and($this->author->fresh()->activation_event_recorded_at)->not->toBeNull();
});

it('backfills everyone the old create-time conversion already reported, and nobody else', function () {
    $withForms = $this->author;
    $earliest = $this->createForm($withForms, $this->workspace);
    $this->createForm($withForms, $this->workspace);
    $trashed = \App\Models\User::factory()->create();
    $trashedForm = $this->createForm($trashed, $this->createUserWorkspace($trashed));
    $trashedForm->delete();
    $without = \App\Models\User::factory()->create();
    \Illuminate\Support\Facades\DB::table('users')->update(['activation_event_recorded_at' => null]);
    \Illuminate\Support\Facades\DB::table('forms')->where('id', $earliest->id)->update(['created_at' => '2026-09-01 10:00:00']);

    $migration = require database_path('migrations/2026_10_27_130000_add_activation_event_recorded_at_to_users_table.php');
    $migration->up();
    $migration->up();

    expect((string) $withForms->fresh()->activation_event_recorded_at)->toBe('2026-09-01 10:00:00')
        ->and($trashed->fresh()->activation_event_recorded_at)->not->toBeNull()
        ->and($without->fresh()->activation_event_recorded_at)->toBeNull();
});

it('does not report or claim the creator\'s activation from a collaborator\'s edit', function () {
    $response = $this->postJson(route('open.forms.store'), activationPayload($this, ['auto_keep' => true]), $this->consent)
        ->assertSuccessful();
    $form = Form::findOrFail($response->json('form.id'));
    $colleague = \App\Models\User::factory()->create();
    $this->workspace->users()->attach($colleague->id, ['role' => \App\Models\User::ROLE_USER]);

    $this->actingAs($colleague, 'api');
    $edited = activationUpdate($this, $form, ['title' => 'נערך על ידי עמית']);

    expect($edited->json('marketing_event'))->toBeNull()
        ->and($form->fresh()->auto_kept_at)->toBeNull()
        ->and(activationJobs())->toBe(0)
        ->and($this->author->fresh()->activation_event_recorded_at)->toBeNull();
});

it('keeps the saved form when reporting the activation fails, and reports the failure', function () {
    \Illuminate\Support\Facades\Exceptions::fake();
    $response = $this->postJson(route('open.forms.store'), activationPayload($this, ['auto_keep' => true]), $this->consent)
        ->assertSuccessful();
    $form = Form::findOrFail($response->json('form.id'));
    \Illuminate\Support\Facades\DB::listen(function ($query) {
        if (str_contains($query->sql, 'activation_event_recorded_at') && str_starts_with(strtolower($query->sql), 'update')) {
            throw new \RuntimeException('claim failed');
        }
    });

    $edited = activationUpdate($this, $form, ['title' => 'פנייה ללקוחות']);

    expect($edited->json('marketing_event'))->toBeNull()
        ->and($form->fresh()->title)->toBe('פנייה ללקוחות');
    \Illuminate\Support\Facades\Exceptions::assertReported(fn (\RuntimeException $e) => $e->getMessage() === 'claim failed');
});

it('does not report the creator\'s activation when a collaborator copies their draft', function () {
    $response = $this->postJson(route('open.forms.store'), activationPayload($this, ['auto_keep' => true]), $this->consent)
        ->assertSuccessful();
    $form = Form::findOrFail($response->json('form.id'));
    $colleague = \App\Models\User::factory()->create();
    $this->workspace->users()->attach($colleague->id, ['role' => \App\Models\User::ROLE_USER]);

    $this->actingAs($colleague, 'api');
    $copy = $this->postJson(route('open.forms.duplicate', $form->id), [
        'expected_revision' => $form->definition_revision,
    ], $this->consent)->assertSuccessful();

    expect($copy->json('marketing_event'))->toBeNull()
        ->and(activationJobs())->toBe(0)
        ->and($this->author->fresh()->activation_event_recorded_at)->toBeNull();
});
