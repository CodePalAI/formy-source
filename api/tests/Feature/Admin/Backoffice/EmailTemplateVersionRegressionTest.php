<?php

use App\Models\Email\EmailMessage;
use App\Models\Email\EmailTemplate;
use App\Models\Email\EmailTemplateVersion;
use App\Models\User;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Str;

beforeEach(function () {
    config(['opnform.admin_emails' => ['template-history@example.test']]);
    $this->historyAdmin = User::factory()->create(['email' => 'template-history@example.test']);
    $this->actingAs($this->historyAdmin);
    $this->historyPayload = [
        'key' => 'lifecycle.history-regression',
        'name' => 'Template history',
        'category' => EmailMessage::CATEGORY_LIFECYCLE,
        'trigger_key' => 'user.registered',
        'default_locale' => 'he',
        'body_format' => EmailTemplate::FORMAT_BLOCKS,
        'content' => ['he' => [
            'subject' => 'Original subject',
            'blocks' => [['type' => 'paragraph', 'text' => 'Hello {{ user.first_name }} {{ unsubscribe_url }}']],
        ]],
    ];
    $this->historyImportPath = 'storage/framework/testing/template-history-'.Str::uuid().'.json';
});

afterEach(function () {
    File::delete(base_path($this->historyImportPath));
});

it('updates an API-created template and retains immutable v1 and subsequent v2 history', function () {
    $uuid = $this->postJson('/admin/email-templates', $this->historyPayload)
        ->assertCreated()->assertJsonPath('version', 1)->json('uuid');
    $url = '/admin/email-templates/'.$uuid;
    $original = $this->getJson($url.'/versions')->assertOk()->json('versions.0');

    $content = $this->historyPayload['content'];
    $content['he']['subject'] = 'Second subject';
    $this->putJson($url, ['content' => $content, 'note' => 'First update'])
        ->assertOk()->assertJsonPath('version', 2);
    expect($this->getJson($url.'/versions')->assertOk()->json('versions'))->toBe([$original]);

    $content['he']['subject'] = 'Third subject';
    $this->putJson($url, ['content' => $content])->assertOk()->assertJsonPath('version', 3);
    $history = $this->getJson($url.'/versions')->assertOk()->json('versions');

    expect(array_column($history, 'version'))->toBe([2, 1])
        ->and($history[0]['content']['he']['subject'])->toBe('Second subject')
        ->and($history[1])->toBe($original);
});

it('rolls an API-created template forward to v1 repeatedly without replacing history', function () {
    $uuid = $this->postJson('/admin/email-templates', $this->historyPayload)->assertCreated()->json('uuid');
    $url = '/admin/email-templates/'.$uuid;
    $content = $this->historyPayload['content'];
    $content['he']['subject'] = 'Mistaken subject';
    $this->putJson($url, ['content' => $content])->assertOk();

    $this->postJson($url.'/rollback', ['version' => 1])
        ->assertOk()->assertJsonPath('version', 3)
        ->assertJsonPath('content', $this->historyPayload['content']);
    $this->postJson($url.'/rollback', ['version' => 1])->assertOk()->assertJsonPath('version', 4);

    $history = $this->getJson($url.'/versions')->assertOk()->json('versions');
    expect(array_column($history, 'version'))->toBe([3, 2, 1])
        ->and($history[1]['content'])->toBe($content)
        ->and($history[2]['content'])->toBe($this->historyPayload['content'])
        ->and($history[2]['note'])->toBe('נוצר');
});

it('rolls back creation when its first snapshot cannot be saved', function () {
    Event::listen('eloquent.creating: '.EmailTemplateVersion::class, function () {
        throw new RuntimeException('Snapshot unavailable');
    });
    $this->withoutExceptionHandling();

    expect(fn () => $this->postJson('/admin/email-templates', $this->historyPayload))
        ->toThrow(RuntimeException::class, 'Snapshot unavailable');
    expect(EmailTemplate::where('key', $this->historyPayload['key'])->exists())->toBeFalse()
        ->and(EmailTemplateVersion::count())->toBe(0);
});

it('rolls back a newly inserted history row when an API update fails', function () {
    $uuid = $this->postJson('/admin/email-templates', $this->historyPayload)->assertCreated()->json('uuid');
    $url = '/admin/email-templates/'.$uuid;
    $this->putJson($url, ['name' => 'Second version'])->assertOk();
    Event::listen('eloquent.updating: '.EmailTemplate::class, function () {
        throw new RuntimeException('Template unavailable');
    });
    $this->withoutExceptionHandling();

    expect(fn () => $this->putJson($url, ['name' => 'Not saved']))
        ->toThrow(RuntimeException::class, 'Template unavailable');
    $template = EmailTemplate::where('uuid', $uuid)->firstOrFail();
    expect($template->version)->toBe(2)
        ->and($template->name)->toBe('Second version')
        ->and($template->versions()->pluck('version')->all())->toBe([1]);
});

it('imports updates over an API-created snapshot without overwriting that snapshot', function () {
    $uuid = $this->postJson('/admin/email-templates', $this->historyPayload)->assertCreated()->json('uuid');
    $template = EmailTemplate::where('uuid', $uuid)->firstOrFail();
    $original = $template->versions()->first()->getAttributes();
    File::ensureDirectoryExists(dirname(base_path($this->historyImportPath)));

    $document = $this->historyPayload;
    $document['content']['he']['subject'] = 'Imported subject';
    File::put(base_path($this->historyImportPath), json_encode($document, JSON_THROW_ON_ERROR));
    $this->artisan('email:templates:import', ['--path' => $this->historyImportPath])->assertSuccessful();

    expect($template->fresh()->version)->toBe(2)
        ->and($template->fresh()->content)->toBe($document['content'])
        ->and($template->versions()->first()->getAttributes())->toBe($original);

    $document['content']['he']['subject'] = 'Reimported subject';
    File::put(base_path($this->historyImportPath), json_encode($document, JSON_THROW_ON_ERROR));
    $this->artisan('email:templates:import', ['--path' => $this->historyImportPath])->assertSuccessful();

    expect($template->fresh()->version)->toBe(3)
        ->and($template->versions()->pluck('version')->all())->toBe([2, 1])
        ->and($template->versions()->first()->content['he']['subject'])->toBe('Imported subject');
});

it('rolls back a snapshot and content when an import save fails', function () {
    $uuid = $this->postJson('/admin/email-templates', $this->historyPayload)->assertCreated()->json('uuid');
    $this->putJson('/admin/email-templates/'.$uuid, ['name' => 'Second version'])->assertOk();
    File::ensureDirectoryExists(dirname(base_path($this->historyImportPath)));
    File::put(base_path($this->historyImportPath), json_encode($this->historyPayload, JSON_THROW_ON_ERROR));
    Event::listen('eloquent.updating: '.EmailTemplate::class, function () {
        throw new RuntimeException('Template unavailable');
    });

    $this->artisan('email:templates:import', ['--path' => $this->historyImportPath])->assertFailed();
    $template = EmailTemplate::where('uuid', $uuid)->firstOrFail();
    expect($template->version)->toBe(2)
        ->and($template->name)->toBe('Second version')
        ->and($template->versions()->pluck('version')->all())->toBe([1]);
});

it('recovers an insert race inside a transaction without modifying the winning snapshot', function () {
    $uuid = $this->postJson('/admin/email-templates', $this->historyPayload)->assertCreated()->json('uuid');
    $this->putJson('/admin/email-templates/'.$uuid, ['name' => 'Second version'])->assertOk();
    $template = EmailTemplate::where('uuid', $uuid)->firstOrFail();
    $raced = false;

    // Insert after firstOrCreate has read an empty result but before it inserts.
    DB::listen(function (QueryExecuted $query) use ($template, &$raced) {
        if (! $raced && str_starts_with($query->sql, 'select')
            && str_contains($query->sql, 'email_template_versions')) {
            $raced = true;
            $template->snapshot(note: 'Winning snapshot');
        }
    });

    DB::transaction(function () use ($template) {
        $snapshot = $template->snapshot(note: 'Losing snapshot');
        expect($snapshot->note)->toBe('Winning snapshot');
        $template->update(['name' => 'Transaction still usable']);
    });

    expect($raced)->toBeTrue()
        ->and($template->fresh()->name)->toBe('Transaction still usable')
        ->and($template->versions()->where('version', 2)->count())->toBe(1)
        ->and($template->versions()->first()->content)->toBe($this->historyPayload['content']);
});
