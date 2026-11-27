<?php

use App\Events\Forms\FormSaved;
use App\Events\Models\FormCreated;
use App\Http\Resources\FormResource;
use App\Models\Forms\Form;
use App\Models\Forms\FormVersion;
use App\Service\Forms\FormDefinitionOperations;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Validation\ValidationException;

beforeEach(function () {
    config(['app.self_hosted' => false]);
    $this->creationActor = $this->createUser();
    $this->creationWorkspace = $this->createUserWorkspace($this->creationActor);
    $this->definitions = app(FormDefinitionOperations::class);
    $this->creationInput = [
        'title' => '  New blank form  ',
        'visibility' => 'draft',
        'properties' => [],
    ];
    Queue::fake();
    Http::preventStrayRequests();
});

it('prepares a native blank creation without writes, saved identity, events or provider work', function () {
    $events = [];
    Event::listen(FormCreated::class, function () use (&$events): void {
        $events[] = 'created';
    });
    Event::listen(FormSaved::class, function () use (&$events): void {
        $events[] = 'saved';
    });
    $writes = [];
    DB::listen(function (QueryExecuted $query) use (&$writes): void {
        if (preg_match('/^\s*(insert|update|delete|replace|create|alter|drop|truncate)\b/i', $query->sql)) {
            $writes[] = $query->sql;
        }
    });
    $input = $this->creationInput;
    $preview = $this->definitions->previewCreate($this->creationActor, $this->creationWorkspace, $input);
    $repeated = $this->definitions->previewCreate($this->creationActor, $this->creationWorkspace, $input);

    expect(array_keys($preview))->toBe([
        'data', 'cleanings', 'warnings', 'plan_limit_warning', 'email_verification_warning',
    ])->and($preview)->toBe($repeated)
        ->and($input)->toBe($this->creationInput)
        ->and($preview['data'])->toMatchArray([
            'title' => 'New blank form', 'visibility' => 'draft', 'properties' => [],
            'language' => 'he', 'theme' => 'default', 'presentation_style' => 'classic',
            'width' => 'centered', 'size' => 'md', 'border_radius' => 'small',
            'dark_mode' => 'auto', 'color' => '#3B82F6', 'uppercase_labels' => true,
            'no_branding' => false, 'transparent_background' => false,
        ])->and($preview['data'])->not->toHaveKeys([
            'id', 'creator_id', 'workspace_id', 'definition_revision', 'etag', 'published_at',
        ])->and($preview['cleanings'])->toBe([])
        ->and($preview['warnings'])->toBe([])
        ->and($preview['plan_limit_warning'])->toBeNull()
        ->and($preview['email_verification_warning'])->toBeNull()
        ->and($events)->toBe([])
        ->and($writes)->toBe([])
        ->and(Form::withTrashed()->count())->toBe(0)
        ->and(FormVersion::count())->toBe(0)
        ->and(DB::table('form_email_events')->count())->toBe(0);
    Queue::assertNothingPushed();
    Http::assertNothingSent();
});

it('uses the same native defaults and overrides for preview and a real created draft', function (array $overrides) {
    $input = array_replace($this->creationInput, $overrides);
    $preview = $this->definitions->previewCreate($this->creationActor, $this->creationWorkspace, $input);
    $saved = $this->definitions->create($this->creationActor, $this->creationWorkspace, $input);
    $form = $saved['form'];

    foreach ($preview['data'] as $key => $value) {
        expect($form->getAttribute($key))->toEqual($value);
    }
    expect($form->exists)->toBeTrue()
        ->and($form->wasRecentlyCreated)->toBeTrue()
        ->and($form->id)->toBeInt()->toBeGreaterThan(0)
        ->and(Form::findOrFail($form->id)->getAttributes())->toBe($form->getAttributes())
        ->and($form->workspace_id)->toBe($this->creationWorkspace->id)
        ->and($form->creator_id)->toBe($this->creationActor->id)
        ->and($form->published_at)->toBeNull()
        ->and($form->pdf_settings['include_signature_certificate'])->toBeTrue()
        ->and($saved['status'])->toBe('created')
        ->and($saved['definition_revision'])->toBe(1)
        ->and($saved['etag'])->toBe('"form-'.$form->id.'-v1"')
        ->and($saved['cleanings'])->toEqual($preview['cleanings'])
        ->and($saved['warnings'])->toBe($preview['warnings'])
        ->and($saved['plan_limit_warning'])->toBe($preview['plan_limit_warning'])
        ->and($saved['email_verification_warning'])->toBe($preview['email_verification_warning'])
        ->and(Form::count())->toBe(1)
        ->and(FormVersion::count())->toBe(0);
})->with([
    'native defaults' => [[]],
    'explicit native customization' => [[
        'presentation_style' => 'focused', 'size' => 'lg',
        'dark_mode' => 'light', 'uppercase_labels' => false, 'layout_rtl' => false,
    ]],
]);

it('preserves native title normalization including string zero and Unicode', function (string $title, string $normalized) {
    $input = array_replace($this->creationInput, ['title' => $title]);
    $preview = $this->definitions->previewCreate($this->creationActor, $this->creationWorkspace, $input);
    $saved = $this->definitions->create($this->creationActor, $this->creationWorkspace, $input);

    expect($preview['data']['title'])->toBe($normalized)
        ->and($saved['form']->title)->toBe($normalized)
        ->and($input['title'])->toBe($title);
})->with([
    ['  0  ', '0'],
    ["  \u{05D8}\u{05D5}\u{05E4}\u{05E1}  ", "\u{05D8}\u{05D5}\u{05E4}\u{05E1}"],
    [str_repeat("\u{1F600}", 256), str_repeat("\u{1F600}", 255)],
]);

it('shares native normalization, cleaning and entitlement warnings instead of duplicating them', function () {
    $input = array_replace($this->creationInput, [
        'no_branding' => true,
        'properties' => [
            ['id' => 'name', 'type' => 'text', 'name' => ' <b>Name</b> ', 'help' => '<p>Help</p><script>alert(1)</script>'],
        ],
    ]);
    $preview = $this->definitions->previewCreate($this->creationActor, $this->creationWorkspace, $input);
    expect($preview['data']['no_branding'])->toBeFalse()
        ->and($preview['data']['properties'][0]['name'])->toBe('Name')
        ->and($preview['data']['properties'][0]['help'])->not->toContain('<script')
        ->and($preview['warnings'])->not->toBeEmpty()
        ->and(Form::count())->toBe(0);

    $saved = $this->definitions->create($this->creationActor, $this->creationWorkspace, $input);
    expect($saved['form']->no_branding)->toBeFalse()
        ->and($saved['form']->properties)->toBe($preview['data']['properties'])
        ->and($saved['warnings'])->toBe($preview['warnings'])
        ->and($saved['cleanings'])->toEqual($preview['cleanings']);
});

it('previews the existing publication coercion without activating or consuming a draft slot', function (string $condition) {
    if ($condition === 'unverified') {
        $this->creationActor->forceFill(['email_verified_at' => null])->save();
    } else {
        config(['plans.tiers.free.limits.forms' => 0]);
    }
    $public = array_replace($this->creationInput, [
        'visibility' => 'public',
        'properties' => [['id' => 'name', 'name' => 'Name', 'type' => 'text']],
    ]);
    $preview = $this->definitions->previewCreate($this->creationActor, $this->creationWorkspace, $public);
    $draft = $this->definitions->previewCreate($this->creationActor, $this->creationWorkspace, $this->creationInput);

    expect($preview['data']['visibility'])->toBe('draft')
        ->and($preview[$condition === 'unverified' ? 'email_verification_warning' : 'plan_limit_warning'])->toBeArray()
        ->and($draft['data']['visibility'])->toBe('draft')
        ->and($draft['plan_limit_warning'])->toBeNull()
        ->and($draft['email_verification_warning'])->toBeNull()
        ->and(Form::count())->toBe(0);

    $saved = $this->definitions->create($this->creationActor, $this->creationWorkspace, $public);
    expect($saved['form']->visibility)->toBe($preview['data']['visibility'])
        ->and($saved['form']->published_at)->toBeNull()
        ->and($saved['plan_limit_warning'])->toBe($preview['plan_limit_warning'])
        ->and($saved['email_verification_warning'])->toBe($preview['email_verification_warning']);
})->with(['unverified', 'active cap']);

it('preserves native validation errors in preview and creation without inserting a form', function (array $invalid) {
    $input = array_replace($this->creationInput, $invalid);
    $failures = [];
    foreach (['previewCreate', 'create'] as $method) {
        try {
            $this->definitions->{$method}($this->creationActor, $this->creationWorkspace, $input);
            $this->fail('Invalid native creation input was accepted.');
        } catch (ValidationException $exception) {
            $failures[] = $exception->errors();
        }
    }
    expect($failures)->toHaveCount(2)
        ->and($failures[0])->not->toBeEmpty()
        ->and($failures[1])->toBe($failures[0])
        ->and(Form::count())->toBe(0);
})->with([
    [['title' => '   ']],
    [['title' => 0]],
    [['visibility' => 'public', 'properties' => []]],
    [['language' => 'en']],
]);

it('requires the same workspace ownership and writable role before preview or creation', function (string $role) {
    $actor = $this->createUser();
    if ($role === 'readonly') {
        $actor->workspaces()->attach($this->creationWorkspace->id, ['role' => 'readonly']);
    }
    foreach (['previewCreate', 'create'] as $method) {
        expect(fn () => $this->definitions->{$method}($actor, $this->creationWorkspace, $this->creationInput))
            ->toThrow(AuthorizationException::class);
    }
    expect(Form::count())->toBe(0);
})->with(['readonly', 'outsider']);

it('does not turn a prepared candidate into authority after workspace access is revoked', function () {
    $preview = $this->definitions->previewCreate($this->creationActor, $this->creationWorkspace, $this->creationInput);
    $this->creationActor->workspaces()->detach($this->creationWorkspace->id);

    expect(fn () => $this->definitions->create($this->creationActor, $this->creationWorkspace, $preview['data']))
        ->toThrow(AuthorizationException::class);
    expect(Form::count())->toBe(0);
});

it('rejects a real native create veto and rolls back writes made by the vetoing listener', function (string $event) {
    $before = $this->creationWorkspace->fresh()->getAttributes();
    $attempts = 0;
    $candidate = null;
    Event::listen('eloquent.'.$event.': '.Form::class, function (Form $form) use (&$attempts, &$candidate): bool {
        $attempts++;
        $candidate = $form;
        DB::table('workspaces')->where('id', $form->workspace_id)->update(['name' => 'Must roll back']);

        return false;
    });
    $level = DB::transactionLevel();
    expect(fn () => $this->definitions->create(
        $this->creationActor,
        $this->creationWorkspace,
        $this->creationInput,
        ['contract' => 'template-origin-v1', 'status' => 'not_selected'],
    ))->toThrow(RuntimeException::class, 'The native form save did not persist the new form.');

    expect($attempts)->toBe(1)
        ->and($candidate->definition_revision)->toBe(1)
        ->and($candidate->exists)->toBeFalse()
        ->and($candidate->templateSourceContext)->toBeNull()
        ->and(DB::transactionLevel())->toBe($level)
        ->and($this->creationWorkspace->fresh()->getAttributes())->toBe($before)
        ->and(Form::withTrashed()->count())->toBe(0)
        ->and(FormVersion::count())->toBe(0)
        ->and(DB::table('form_email_events')->count())->toBe(0);
    Queue::assertNothingPushed();
    Http::assertNothingSent();
})->with(['saving', 'creating']);

it('requires a persisted new-model identity even when the native save returns true', function (string $lost) {
    $candidate = null;
    Event::listen('eloquent.saved: '.Form::class, function (Form $form) use ($lost, &$candidate): void {
        $candidate = $form;
        if ($lost === 'id') {
            $form->setAttribute('id', null);
        } else {
            $form->{$lost} = false;
        }
    });

    expect(fn () => $this->definitions->create($this->creationActor, $this->creationWorkspace, $this->creationInput))
        ->toThrow(RuntimeException::class, 'The native form save did not persist the new form.');
    expect($candidate)->toBeInstanceOf(Form::class)
        ->and($candidate->templateSourceContext)->toBeNull()
        ->and(Form::withTrashed()->count())->toBe(0);
})->with(['exists', 'wasRecentlyCreated', 'id']);

it('keeps an outer native batch atomic when the second creation is vetoed', function () {
    $attempts = 0;
    Event::listen('eloquent.creating: '.Form::class, function () use (&$attempts): ?bool {
        return ++$attempts === 2 ? false : null;
    });
    expect(fn () => DB::transaction(function (): void {
        $this->definitions->create($this->creationActor, $this->creationWorkspace, $this->creationInput);
        $this->definitions->create($this->creationActor, $this->creationWorkspace, [
            ...$this->creationInput, 'title' => 'Second draft',
        ]);
    }))->toThrow(RuntimeException::class, 'The native form save did not persist the new form.');
    expect($attempts)->toBe(2)
        ->and(Form::withTrashed()->count())->toBe(0)
        ->and(FormVersion::count())->toBe(0);
});

it('does not return a successful native HTTP creation receipt after a save veto', function () {
    $this->withExceptionHandling()->actingAs($this->creationActor, 'api');
    Event::listen('eloquent.saving: '.Form::class, fn () => false);
    $payload = (new FormResource($this->makeForm(
        $this->creationActor,
        $this->creationWorkspace,
        $this->creationInput,
    )))->toArray(request());

    $this->postJson(route('open.forms.store'), $payload)
        ->assertStatus(500)
        ->assertJsonMissingPath('form.id');
    expect(Form::withTrashed()->count())->toBe(0);
    Queue::assertNothingPushed();
    Http::assertNothingSent();
});
