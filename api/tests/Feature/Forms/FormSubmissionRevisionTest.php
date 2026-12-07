<?php

use App\Events\Models\FormSubmissionSaved;
use App\Exceptions\SubmissionRevisionException;
use App\Models\Forms\FormSubmission;
use App\Service\Forms\Submissions\SubmissionJsonPreserver;
use App\Service\Forms\Submissions\SubmissionRevision;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;

beforeEach(function () {
    $this->responseUser = $this->createUser();
    $this->responseWorkspace = $this->createUserWorkspace($this->responseUser);
    $this->responseForm = $this->createForm($this->responseUser, $this->responseWorkspace);
    $this->response = $this->responseForm->submissions()->create([
        'data' => ['answer' => 'A'], 'status' => 'completed',
    ])->refresh();
});

it('initializes a distinct response version without repurposing signing passes', function () {
    expect($this->response->submission_revision)->toBe(1)
        ->and($this->response->revision)->toBe(0)
        ->and($this->response->submissionEtag())->toBe('"submission-'.$this->responseForm->id.'-'.$this->response->id.'-v1"');
    $this->response->update(['data' => ['answer' => 'B']]);
    $this->response->update(['data' => ['answer' => 'A']]);
    expect($this->response->fresh()->submission_revision)->toBe(3)
        ->and($this->response->fresh()->revision)->toBe(0);
});

it('does not allow a stale quiet save or delete after an ABA edit', function () {
    $stale = $this->response->fresh();
    $this->response->update(['data' => ['answer' => 'B']]);
    $this->response->update(['data' => ['answer' => 'A']]);
    $stale->data = ['answer' => 'C'];
    expect(fn () => $stale->saveQuietly())->toThrow(SubmissionRevisionException::class)
        ->and(fn () => $stale->delete())->toThrow(SubmissionRevisionException::class);
    expect($this->response->fresh()->data)->toBe(['answer' => 'A']);
});

it('keeps a canonical no-op silent and its actual revision unchanged', function () {
    $this->response->update(['data' => ['a' => ['z' => 1, 'x' => null], 'b' => []]]);
    $before = $this->response->getAttributes();
    Event::fake([FormSubmissionSaved::class]);
    $this->response->data = ['b' => [], 'a' => ['x' => null, 'z' => 1]];
    $this->response->submission_revision = 999;
    expect($this->response->save())->toBeTrue()
        ->and($this->response->fresh()->getAttributes())->toBe($before);
    Event::assertNotDispatched(FormSubmissionSaved::class);
});

it('distinguishes absent null list order and meaningful metadata', function () {
    $this->response->update(['data' => ['answer' => null]]);
    $this->response->update(['data' => []]);
    $this->response->update(['data' => ['answer' => ['a', 'b']]]);
    $this->response->update(['data' => ['answer' => ['b', 'a']]]);
    $this->response->update(['meta' => ['repeaters' => ['version' => 1]]]);
    expect($this->response->fresh()->submission_revision)->toBe(6);
});

it('does not version PDF and analytics observations but still fences stale writes', function () {
    $stale = $this->response->fresh();
    $this->response->update(['pdf_path' => 'owned/example.pdf', 'meta' => ['ip_address' => '127.0.0.1']]);
    expect($this->response->fresh()->submission_revision)->toBe(1);
    $this->response->update(['data' => ['answer' => 'Changed']]);
    $stale->pdf_path = 'owned/stale.pdf';
    expect(fn () => $stale->save())->toThrow(SubmissionRevisionException::class);
});

it('rejects completed-to-partial regression and identity reassignment', function () {
    $this->response->status = 'partial';
    expect(fn () => $this->response->save())->toThrow(LogicException::class);
    $this->response->refresh();
    $this->response->form_id = $this->responseForm->id + 1;
    expect(fn () => $this->response->save())->toThrow(LogicException::class)
        ->and(fn () => $this->response->replicate())->toThrow(LogicException::class);
});

it('initializes a public UUID without saving a resource-mutated answer model', function () {
    $this->response->data = ['answer' => 'Unpersisted display value'];
    $uuid = $this->response->initializePublicIdentifier();
    expect(\Illuminate\Support\Str::isUuid($uuid))->toBeTrue()
        ->and($this->response->fresh()->data)->toBe(['answer' => 'A'])
        ->and($this->response->fresh()->submission_revision)->toBe(1)
        ->and($this->response->initializePublicIdentifier())->toBe($uuid);
});

it('rejects silent persistence cancellation without consuming its reviewed model base', function (string $event) {
    $cancel = true;
    $dispatcher = FormSubmission::getEventDispatcher();
    $isolated = clone $dispatcher;
    FormSubmission::setEventDispatcher($isolated);
    $isolated->listen('eloquent.'.$event.': '.FormSubmission::class, function () use (&$cancel) {
        return $cancel ? false : null;
    });
    $this->response->data = ['answer' => 'Requested'];
    try {
        expect(fn () => $this->response->save())->toThrow(RuntimeException::class, 'Response persistence was cancelled.')
            ->and($this->response->getRawOriginal('submission_revision'))->toBe(1)
            ->and($this->response->submission_revision)->toBe(1)
            ->and($this->response->fresh()->data)->toBe(['answer' => 'A']);
        $cancel = false;
        expect($this->response->save())->toBeTrue()
            ->and($this->response->fresh()->submission_revision)->toBe(2)
            ->and($this->response->fresh()->data)->toBe(['answer' => 'Requested']);
    } finally {
        FormSubmission::setEventDispatcher($dispatcher);
    }
})->with(['saving', 'updating']);

it('does not expose a created identity after a cancelled insertion', function () {
    $dispatcher = FormSubmission::getEventDispatcher();
    $isolated = clone $dispatcher;
    FormSubmission::setEventDispatcher($isolated);
    $isolated->listen('eloquent.creating: '.FormSubmission::class, fn () => false);
    $candidate = $this->responseForm->submissions()->make(['data' => [], 'status' => 'completed']);
    try {
        expect(fn () => $candidate->save())->toThrow(RuntimeException::class, 'Response persistence was cancelled.')
            ->and($candidate->exists)->toBeFalse()
            ->and($candidate->getKey())->toBeNull()
            ->and($this->responseForm->submissions()->count())->toBe(1);
    } finally {
        FormSubmission::setEventDispatcher($dispatcher);
    }
});

it('rolls back a cancelled deletion and keeps the loaded target reusable', function () {
    $dispatcher = FormSubmission::getEventDispatcher();
    $isolated = clone $dispatcher;
    FormSubmission::setEventDispatcher($isolated);
    $isolated->listen('eloquent.deleting: '.FormSubmission::class, fn () => false);
    try {
        expect(fn () => $this->response->delete())->toThrow(RuntimeException::class, 'Response deletion was cancelled.')
            ->and($this->response->exists)->toBeTrue()
            ->and($this->response->fresh()->submission_revision)->toBe(1);
    } finally {
        FormSubmission::setEventDispatcher($dispatcher);
    }
    expect($this->response->delete())->toBeTrue();
});

it('does not recreate a hard-deleted response identity', function () {
    $id = $this->response->id;
    $this->response->delete();
    $replacement = $this->responseForm->submissions()->make(['data' => [], 'status' => 'completed']);
    $replacement->id = $id;
    expect(fn () => $replacement->save())->toThrow(LogicException::class)
        ->and($this->responseForm->submissions()->count())->toBe(0);
});

it('resets isolated E2E fixtures through the native permanent form cascade', function () {
    \Illuminate\Support\Facades\Storage::fake();
    \Illuminate\Support\Facades\Queue::fake();
    \Illuminate\Support\Facades\Mail::fake();
    \Illuminate\Support\Facades\Http::preventStrayRequests();
    $this->seed(\Database\Seeders\E2ETestSeeder::class);
    $firstIds = FormSubmission::query()->pluck('id')->all();
    expect($firstIds)->toHaveCount(5);
    $this->seed(\Database\Seeders\E2ETestSeeder::class);
    expect(FormSubmission::query()->count())->toBe(5)
        ->and(FormSubmission::query()->whereKey($firstIds)->exists())->toBeFalse()
        ->and(FormSubmission::query()->pluck('submission_revision')->unique()->all())->toBe([1]);
});

it('never rewrites observed completion evidence or infers it for legacy completed rows', function () {
    $this->response->completed_at = now();
    expect(fn () => $this->response->save())->toThrow(LogicException::class);
    $completed = $this->responseForm->submissions()->make(['data' => [], 'status' => 'completed']);
    $completed->completed_at = now()->subDay();
    $completed->save();
    $observed = $completed->getRawOriginal('completed_at');
    expect($observed)->not->toBeNull();
    $completed->completed_at = null;
    expect(fn () => $completed->save())->toThrow(LogicException::class)
        ->and($completed->fresh()->getRawOriginal('completed_at'))->toBe($observed);
});

it('fences every unreviewed builder update', function (string $method, array $args) {
    expect(fn () => FormSubmission::whereKey($this->response->id)->{$method}(...$args))
        ->toThrow(LogicException::class);
    expect($this->response->fresh()->submission_revision)->toBe(1);
})->with([
    ['update', [['data' => '{"answer":"Bypass"}']]],
    ['update', [['meta->computed' => []]]],
    ['update', [['pdf_path' => 'bypass.pdf']]],
    ['increment', ['submission_revision']],
    ['decrement', ['revision']],
    ['incrementEach', [['revision' => 1]]],
    ['decrementEach', [['revision' => 1]]],
    ['upsert', [[['id' => 1, 'data' => '{}']], ['id'], ['data']]],
    ['delete', []],
    ['forceDelete', []],
    ['insert', [[['form_id' => 1, 'data' => '{}']]]],
    ['insertGetId', [['form_id' => 1, 'data' => '{}']]],
    ['insertOrIgnore', [[['form_id' => 1, 'data' => '{}']]]],
    ['insertUsing', [['form_id'], 'select 1']],
    ['insertOrIgnoreUsing', [['form_id'], 'select 1']],
    ['updateOrInsert', [['id' => 1], ['data' => '{}']]],
    ['truncate', []],
]);

it('requires an authorized caller to provide one exact target-bound precondition', function () {
    $request = Request::create('/', 'PUT');
    expect(fn () => SubmissionRevision::fromOwnerRequest($request, $this->responseForm, $this->response))
        ->toThrow(SubmissionRevisionException::class);
    $request->headers->set('If-Match', $this->response->submissionEtag());
    expect(SubmissionRevision::fromOwnerRequest($request, $this->responseForm, $this->response))->toBe(1);
    $this->response->initializePublicIdentifier();
    $request->headers->set('If-Match', SubmissionRevision::publicEtag($this->response));
    expect(SubmissionRevision::fromPublicRequest($request, $this->responseForm, $this->response))->toBe(1)
        ->and(fn () => SubmissionRevision::fromOwnerRequest($request, $this->responseForm, $this->response))
        ->toThrow(SubmissionRevisionException::class);
});

it('rejects invalid revision values', function ($value) {
    expect(fn () => SubmissionRevision::parse($value))->toThrow(SubmissionRevisionException::class);
})->with([null, false, true, 0, -1, 1.5, '01', '1.0', '1e1', ' 1', '9007199254740992', [[]]]);

it('rejects exhausted revisions without persisting changes', function () {
    DB::table('form_submissions')->where('id', $this->response->id)
        ->update(['submission_revision' => SubmissionRevision::MAX]);
    $this->response->refresh();
    $this->response->data = ['answer' => 'Overflow'];
    expect(fn () => $this->response->save())->toThrow(SubmissionRevisionException::class)
        ->and($this->response->fresh()->data)->toBe(['answer' => 'A']);
});

it('preserves raw untouched decimals nested cells and empty objects', function () {
    $raw = '{"amount":12345678901234567890.123456789,"group":[{"price":999999999999999999.999999999,"text":"before","object":{}}]}';
    DB::table('form_submissions')->where('id', $this->response->id)->update(['data' => $raw]);
    $this->response->refresh();
    $data = $this->response->data;
    $data['group'][0]['text'] = 'after';
    $this->response->data = $data;
    $this->response->save();
    $stored = $this->response->fresh()->getRawOriginal('data');
    expect($stored)->toContain('12345678901234567890.123456789', '999999999999999999.999999999', '"object":{}', '"text":"after"');
    $data = $this->response->data;
    $data['group'][] = ['text' => 'new'];
    $this->response->data = $data;
    $this->response->save();
    expect($this->response->fresh()->getRawOriginal('data'))->toContain('999999999999999999.999999999', '"object":{}');
});

it('uses bound JSON paths and never treats field names as SQL', function () {
    $key = "quote' and -> path";
    $before = json_encode([$key => ['price' => '12.34', 'name' => 'old']], JSON_THROW_ON_ERROR);
    $after = json_encode([$key => ['price' => '12.34', 'name' => 'new']], JSON_THROW_ON_ERROR);
    $result = SubmissionJsonPreserver::preserve(DB::connection(), $before, $after);
    expect(json_decode($result, true))->toBe([$key => ['price' => '12.34', 'name' => 'new']]);
});

it('rejects ambiguous browser-rounded integers instead of replacing precise stored answers', function (string $before, string $after) {
    expect(fn () => SubmissionJsonPreserver::preserve(DB::connection(), $before, $after))
        ->toThrow(\Illuminate\Validation\ValidationException::class);
})->with([
    ['{"amount":9007199254740993}', '{"amount":9007199254740992}'],
    ['{"amount":9223372036854775807}', '{"amount":9223372036854776000}'],
]);

it('preserves exact whole-valued decimals through browser integer normalization', function () {
    $raw = '{"amount":12.00,"exponent":1e3,"nested":[1.0,-0.0],"text":"before"}';
    DB::table('form_submissions')->where('id', $this->response->id)->update(['data' => $raw]);
    $this->response->refresh();
    $before = $this->response->getAttributes();
    $answers = ['amount' => 12, 'exponent' => 1000, 'nested' => [1, 0], 'text' => 'before'];
    $this->response->data = $answers;
    $this->response->save();
    expect($this->response->fresh()->getAttributes())->toBe($before);
    $answers['text'] = 'after';
    $this->response->data = $answers;
    $this->response->save();
    expect($this->response->fresh()->getRawOriginal('data'))->toContain(
        '"amount":12.00',
        '"exponent":1e3',
        '"nested":[1.0,-0.0]',
        '"text":"after"',
    )->and($this->response->fresh()->submission_revision)->toBe(2);
});

it('preserves exact moved and extended list entries while changing a nested answer', function () {
    $raw = '{"group":[{"price":12345678901234567890.123456789,"label":"first"},{"price":999999999999999999.999999999,"label":"second"}]}';
    $after = json_decode($raw, true);
    $after['group'] = array_reverse($after['group']);
    $moved = SubmissionJsonPreserver::preserve(DB::connection(), $raw, json_encode($after));
    expect($moved)->toContain('999999999999999999.999999999,"label":"second"', '12345678901234567890.123456789,"label":"first"');
    $after = json_decode($moved, true);
    $after['group'][0]['label'] = 'edited';
    $after['group'][] = ['label' => 'third'];
    $extended = SubmissionJsonPreserver::preserve(DB::connection(), $moved, json_encode($after));
    expect($extended)->toContain('999999999999999999.999999999,"label":"edited"', '12345678901234567890.123456789,"label":"first"');
});

it('rejects ambiguous rounded list origins instead of selecting a different precise value', function () {
    $raw = '[0,12345678901234567890.1,12345678901234567890.2]';
    $candidate = json_encode([json_decode($raw)[1]]);
    expect(fn () => SubmissionJsonPreserver::preserve(DB::connection(), $raw, $candidate))
        ->toThrow(\Illuminate\Validation\ValidationException::class);
});

it('rejects a moved and edited imprecise cell until its source can be reviewed', function () {
    $raw = '{"rows":[{"amount":12345678901234567890.123456789,"label":"first"},{"amount":999999999999999999.999999999,"label":"second"}]}';
    $after = json_decode($raw, true);
    $after['rows'] = array_reverse($after['rows']);
    $after['rows'][0]['label'] = 'edited after moving';
    expect(fn () => SubmissionJsonPreserver::preserve(DB::connection(), $raw, json_encode($after)))
        ->toThrow(\Illuminate\Validation\ValidationException::class);
});

it('allows moved and edited cells whose numbers have an exact native representation', function () {
    $raw = '{"rows":[{"amount":12.25,"label":"first"},{"amount":123.5,"label":"second"}]}';
    $after = json_decode($raw, true);
    $after['rows'] = array_reverse($after['rows']);
    $after['rows'][0]['label'] = 'edited after moving';
    $saved = SubmissionJsonPreserver::preserve(DB::connection(), $raw, json_encode($after));
    expect(json_decode($saved, true))->toBe($after);
});

it('preserves numeric object keys and safely handles exotic JSON paths', function () {
    $key = 'tricky \\ and [0].x and	tab';
    $before = '{"0":{"price":12345678901234567890.123456789},"'.substr(json_encode($key), 1, -1).'":"before"}';
    $after = json_decode($before, true);
    $after[$key] = 'after';
    $result = SubmissionJsonPreserver::preserve(DB::connection(), $before, json_encode($after));
    expect($result)->toContain('12345678901234567890.123456789')
        ->and(json_decode($result, true)[$key])->toBe('after');
});

it('handles quoted JSON path keys wherever the driver can address them', function () {
    $key = 'quotes " and \\ and [0].x';
    $before = '{"0":{"price":12345678901234567890.123456789},"'.substr(json_encode($key), 1, -1).'":"before"}';
    $after = json_decode($before, true);
    $after[$key] = 'after';
    $preserve = fn () => SubmissionJsonPreserver::preserve(DB::connection(), $before, json_encode($after));

    // SQLite gained escaped JSON path labels in 3.46; older builds cannot
    // address such a key at all, so the refusal must be explicit.
    if (!SubmissionJsonPreserver::addressable(DB::connection(), $key)) {
        expect($preserve)->toThrow(LogicException::class);

        return;
    }

    $result = $preserve();
    expect($result)->toContain('12345678901234567890.123456789')
        ->and(json_decode($result, true)[$key])->toBe('after');
});
