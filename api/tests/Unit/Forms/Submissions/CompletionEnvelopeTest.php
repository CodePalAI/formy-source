<?php

declare(strict_types=1);

use App\Models\Forms\SubmissionFileObject;
use App\Models\User;
use App\Service\Forms\Submissions\Completion\CompletionEnvelope;
use App\Service\Forms\Submissions\Completion\CompletionException;
use App\Service\Forms\Submissions\Completion\CompletionFailure;
use App\Service\Forms\Submissions\Completion\CompletionFamily;
use App\Service\Forms\Submissions\Completion\CompletionFileEvidence;
use App\Service\Forms\Submissions\Completion\CompletionLimits;
use App\Service\Forms\Submissions\Completion\CompletionReceipt;
use App\Service\Forms\Submissions\Completion\PotentialCompletionAdmission;
use App\Service\Storage\FileUploadPathService;
use Illuminate\Http\Request;
use Tests\Unit\Forms\Submissions\CompletionFixtures as F;

it('C0-01 freezes potential and accepted descriptions without issuing authority or persistence', function () {
    $input = F::potential();
    $potential = PotentialCompletionAdmission::fromValue($input, F::limits());
    $snapshot = F::envelope($potential);
    $envelope = CompletionEnvelope::fromValue($snapshot, $potential, F::limits());

    expect($potential->value())->toEqual($input)
        ->and($envelope->value())->toEqual($snapshot)
        ->and($envelope->digest())->toBe(hash('sha256', $envelope->encoded()))
        ->and($envelope->value()->identity->original_submission_revision)->toBe(7)
        ->and($envelope->value()->accepted->submission_revision)->toBe(8);
    $input->identity->actor_id = 100;
    $snapshot->accepted->submission_revision = 200;
    $copy = $envelope->value();
    $copy->identity->entitlement_witness->owners[0]->entitlement_revision = 500;
    expect($potential->value()->identity->actor_id)->toBe(7)
        ->and($envelope->value()->accepted->submission_revision)->toBe(8)
        ->and($envelope->value()->identity->entitlement_witness->owners[0]->entitlement_revision)->toBe(9);
    foreach (['persist', 'publish', 'admitClaim', 'assertCurrentInScope', 'readOwner', 'issue'] as $method) {
        expect(method_exists($envelope, $method))->toBeFalse();
    }
    expect(fn () => json_encode($envelope, JSON_THROW_ON_ERROR))->toThrow(LogicException::class)
        ->and(fn () => serialize($potential))->toThrow(LogicException::class)
        ->and(fn () => serialize($envelope))->toThrow(LogicException::class)
        ->and($envelope->__debugInfo())->toHaveKeys(['stage', 'bytes'])
        ->and($envelope->__debugInfo())->not->toHaveKey('identity');
});

it('C0-02 preserves lawful raw content including secret-looking question names and exact large numbers', function () {
    $potential = PotentialCompletionAdmission::fromValue(F::potential(), F::limits());
    $snapshot = F::envelope($potential);
    $raw = ' { "password":"token", "token":"a lawful saved answer", "large":123456789012345678901234567890, "n":1.0, "tiny":1e-90, "empty":{}, "list":[] } ';
    $snapshot->answers_json = $raw;
    $snapshot->accepted->answers_sha256 = hash('sha256', $raw);
    $snapshot->schema_json = '[{"id":"password","name":"token","type":"text"}]';
    $snapshot->meta_json = ' null ';
    $envelope = CompletionEnvelope::fromValue($snapshot, $potential, F::limits());
    expect($envelope->value()->answers_json)->toBe($raw)
        ->and($envelope->value()->schema_json)->toBe($snapshot->schema_json)
        ->and($envelope->value()->meta_json)->toBe(' null ')
        ->and(CompletionEnvelope::fromValue($envelope->value(), $potential, F::limits())->encoded())->toBe($envelope->encoded());
});

it('C0-03 binds raw shape scalar type numeric precision and array order rather than normalizing them', function (string $first, string $second) {
    $potential = PotentialCompletionAdmission::fromValue(F::potential(), F::limits());
    $digests = [];
    foreach ([$first, $second] as $raw) {
        $snapshot = F::envelope($potential);
        $snapshot->answers_json = $raw;
        $snapshot->accepted->answers_sha256 = hash('sha256', $raw);
        $digests[] = CompletionEnvelope::fromValue($snapshot, $potential, F::limits())->digest();
    }
    expect($digests[0])->not->toBe($digests[1]);
})->with([
    'object versus list' => ['{"cell":{}}', '{"cell":[]}'],
    'integer versus float' => ['{"cell":1}', '{"cell":1.0}'],
    'integer versus string' => ['{"cell":1}', '{"cell":"1"}'],
    'list order' => ['[1,2]', '[2,1]'],
    'large integer neighbor' => ['{"cell":9007199254740992}', '{"cell":9007199254740993}'],
    'raw whitespace' => ['{"cell":1}', '{ "cell":1 }'],
]);

it('C0-04 rejects non-record inputs without serializing or invoking supplied objects', function (Closure $make) {
    $input = $make();
    expect(fn () => PotentialCompletionAdmission::fromValue($input, F::limits()))->toThrow(CompletionException::class);
})->with([
    'null' => [fn () => null],
    'array' => [fn () => []],
    'associative array' => [fn () => ['format_version' => 1]],
    'raw control JSON' => [fn () => '{"format_version":1}'],
    'boolean' => [fn () => true],
    'User' => [fn () => (new ReflectionClass(User::class))->newInstanceWithoutConstructor()],
    'Request' => [fn () => (new ReflectionClass(Request::class))->newInstanceWithoutConstructor()],
    'Throwable' => [fn () => new RuntimeException('must not reach a receipt')],
    'executable' => [fn () => static fn () => throw new RuntimeException('must not execute')],
]);

it('C0-05 rejects extra control metadata instead of accepting credentials or executable handler configuration', function (Closure $change) {
    [$potential, $snapshot] = F::notificationPair();
    $change($snapshot);
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))->toThrow(CompletionException::class);
})->with([
    'OAuth token' => [fn ($v) => $v->access_token = 'not-allowed'],
    'claimed approval' => [fn ($v) => $v->approved = true],
    'User authority' => [fn ($v) => $v->identity->user = (new ReflectionClass(User::class))->newInstanceWithoutConstructor()],
    'handler class' => [fn ($v) => $v->effects[0]->handler = 'Any\\Handler'],
    'callback' => [fn ($v) => $v->effects[0]->callback = static fn () => null],
    'provider secret' => [fn ($v) => $v->integrations[0]->settings->api_key = 'not-allowed'],
    'raw provider config' => [fn ($v) => $v->integrations[0]->settings->configuration = (object) ['anything' => true]],
    'destination bearer URL' => [fn ($v) => $v->effects[0]->destination->url = 'https://example.test/secret'],
    'live file grant' => [fn ($v) => $v->read_authority = (object) ['all_fields' => true]],
    'future format' => [fn ($v) => $v->format_version = 2],
    'prospective is not accepted' => [fn ($v) => $v->stage = 'potential'],
    'coerced revision' => [fn ($v) => $v->accepted->submission_revision = '8'],
]);

it('C0-06 never invokes JsonSerializable hidden in a control value or Drive map', function () {
    $object = new class implements JsonSerializable
    {
        public bool $called = false;

        public function jsonSerialize(): mixed
        {
            $this->called = true;
            throw new RuntimeException('untrusted callback');
        }
    };
    expect(fn () => CompletionLimits::encode((object) ['nested' => $object]))->toThrow(CompletionException::class)
        ->and($object->called)->toBeFalse();
    [$potential, $snapshot] = F::notificationPair();
    $snapshot->integrations[0]->settings->body = $object;
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))->toThrow(CompletionException::class)
        ->and($object->called)->toBeFalse();
    $snapshot = F::envelope($potential);
    $snapshot->effects = [];
    $snapshot->delivery_context->drive_delivery_ids = (object) ['31' => $object];
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))->toThrow(CompletionException::class)
        ->and($object->called)->toBeFalse();
});

it('C0-07 requires an explicit finite integer preparation allowance', function (mixed $value) {
    expect(fn () => CompletionLimits::fromPreparationAllowance($value))->toThrow(CompletionException::class);
})->with([[null], [0], [-1], [101], ['1'], [1.0], [true]]);

it('C0-08 enforces every frozen cardinality ceiling at the exact boundary', function (string $field, int $maximum) {
    $counts = F::bounds(['effects' => 256, 'file_occurrences' => 100, 'managed_occurrences' => 100]);
    $counts->{$field} = $maximum;
    expect(F::limits()->counts($counts)->{$field})->toBe($maximum);
    $counts->{$field}++;
    expect(fn () => F::limits()->counts($counts))
        ->toThrow(CompletionException::class, CompletionFailure::LimitExceeded->value);
})->with([
    ['responses', 1], ['integrations', 32], ['lifecycle_definitions', 32], ['lifecycle_runs', 128],
    ['destinations', 100], ['effects', 256], ['managed_occurrences', 100], ['new_preparations', 100],
    ['diagnostics', 64], ['audits', 256],
]);

it('C0-09 separates one new preparation allowance from one hundred immutable managed occurrences', function () {
    $limits = F::limits(1);
    $input = F::potential();
    $input->preparation_allowance = 1;
    $input->bounds->file_occurrences = 100;
    $input->bounds->managed_occurrences = 100;
    $input->bounds->new_preparations = 1;
    $potential = PotentialCompletionAdmission::fromValue($input, $limits);
    $snapshot = F::envelope($potential);
    for ($i = 0; $i < 100; $i++) {
        $snapshot->files[] = F::file($i, $i === 0 ? 'new_preparation' : 'retained_same_response');
    }
    F::bindFiles($snapshot);
    $value = CompletionEnvelope::fromValue($snapshot, $potential, $limits)->value();
    expect($value->files)->toHaveCount(100)
        ->and($value->files[1]->source->object->actor_id)->toBe(19)
        ->and($value->files[1]->source->object->submission_revision)->toBe(3)
        ->and($value->files[1]->source->object->expires_at)->toBe('2026-09-01T08:00:00.000000Z')
        ->and($value->identity->actor_id)->toBe(7)
        ->and($value->accepted->submission_revision)->toBe(8);
    $snapshot->files[1] = F::file(1, 'new_preparation');
    F::bindFiles($snapshot);
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, $limits))
        ->toThrow(CompletionException::class, CompletionFailure::LimitExceeded->value);
});

it('C0-10 rejects file occurrence substitution while retaining legal same-row collector history', function (Closure $change) {
    $input = F::potential();
    $input->bounds->file_occurrences = 1;
    $input->bounds->managed_occurrences = 1;
    $input->bounds->new_preparations = 1;
    $potential = PotentialCompletionAdmission::fromValue($input, F::limits());
    $snapshot = F::envelope($potential);
    $snapshot->files = [F::file(0, 'new_preparation')];
    F::bindFiles($snapshot);
    $change($snapshot->files[0]);
    F::refreshFileBindings($snapshot);
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))->toThrow(CompletionException::class);
})->with([
    'generation' => [fn ($f) => $f->source->object->generation = F::uuid(999)],
    'object' => [fn ($f) => $f->source->object->id = F::uuid(999)],
    'wrong row' => [fn ($f) => $f->source->adopted_submission_id = 100],
    'new actor replacement' => [fn ($f) => $f->source->object->actor_id = 19],
    'postwrite CAS is not staging CAS' => [fn ($f) => $f->source->object->submission_revision = 8],
    'form CAS replacement' => [fn ($f) => $f->source->object->form_revision = 5],
    'new preparation already expired' => [fn ($f) => $f->source->object->expires_at = '2026-09-22T08:00:01.000000Z'],
    'storage path' => [fn ($f) => $f->path = '/tmp/anything'],
    'download permit' => [fn ($f) => $f->download_url = 'https://example.test/file'],
]);

it('C0-11 retains public collector provenance without manufacturing a public reader or a new actor', function () {
    $input = F::potential();
    $input->bounds->file_occurrences = 1;
    $input->bounds->managed_occurrences = 1;
    $potential = PotentialCompletionAdmission::fromValue($input, F::limits());
    $snapshot = F::envelope($potential);
    $file = F::file();
    $file->source->object->principal_kind = 'public_answer';
    $file->source->object->actor_id = null;
    $file->source->object->submission_id = null;
    $file->source->object->submission_revision = null;
    $snapshot->files = [$file];
    F::bindFiles($snapshot);
    $value = CompletionEnvelope::fromValue($snapshot, $potential, F::limits())->value();
    expect($value->files[0]->source->object)->toEqual($file->source->object)
        ->and($value->files[0])->not->toHaveProperty('authority')
        ->and($value->files[0])->not->toHaveProperty('url');
});

it('C0-12 rejects duplicate reordered or conflicting file positions without sorting them', function () {
    $input = F::potential();
    $input->bounds->file_occurrences = 2;
    $input->bounds->managed_occurrences = 2;
    $potential = PotentialCompletionAdmission::fromValue($input, F::limits());
    $snapshot = F::envelope($potential);
    $snapshot->files = [F::file(0), F::file(1)];
    F::bindFiles($snapshot);
    expect(CompletionEnvelope::fromValue($snapshot, $potential, F::limits())->value()->files[1]->accepted_slot->attachment_index)->toBe(1);
    [$first, $second] = $snapshot->files;
    $snapshot->files = [$second, $first];
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))->toThrow(CompletionException::class);
    $snapshot->files = [$first, $first];
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))->toThrow(CompletionException::class);
});

it('C0-13 counts exact component JSON bytes at and above each raw payload ceiling', function (string $field, int $maximum) {
    $potential = PotentialCompletionAdmission::fromValue(F::potential(), F::limits());
    $snapshot = F::envelope($potential);
    $raw = '["'.str_repeat('x', $maximum - 4).'"]';
    $snapshot->{$field} = $raw;
    if ($field === 'answers_json') {
        $snapshot->accepted->answers_sha256 = hash('sha256', $raw);
    }
    expect(strlen($raw))->toBe($maximum)
        ->and(CompletionEnvelope::fromValue($snapshot, $potential, F::limits())->value()->{$field})->toBe($raw);
    $raw = '["'.str_repeat('x', $maximum - 3).'"]';
    $snapshot->{$field} = $raw;
    if ($field === 'answers_json') {
        $snapshot->accepted->answers_sha256 = hash('sha256', $raw);
    }
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))
        ->toThrow(CompletionException::class, CompletionFailure::LimitExceeded->value);
})->with([
    ['answers_json', 1_048_576], ['meta_json', 65_536], ['schema_json', 524_288],
]);

it('C0-14 counts escaping and UTF8 bytes in the aggregate rather than just raw field lengths', function () {
    $potential = PotentialCompletionAdmission::fromValue(F::potential(), F::limits());
    $snapshot = F::envelope($potential);
    $raw = '["'.str_repeat('\\"', intdiv(CompletionLimits::ANSWER_BYTES - 4, 2)).'"]';
    $snapshot->answers_json = $raw;
    $snapshot->accepted->answers_sha256 = hash('sha256', $raw);
    expect(strlen($raw))->toBe(CompletionLimits::ANSWER_BYTES)
        ->and(json_validate($raw, 32))->toBeTrue();
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))
        ->toThrow(CompletionException::class, CompletionFailure::LimitExceeded->value);
    $multibyte = (object) ['text' => "\xD7\x90"];
    expect(strlen(CompletionLimits::encode($multibyte)))->toBe(13)
        ->and(CompletionLimits::encode($multibyte))->toBe("{\"text\":\"\xD7\x90\"}");
});

it('C0-15 enforces the same exact final encoding counter for aggregate audit and item receipt limits', function (int $maximum) {
    $value = (object) ['value' => ''];
    $overhead = strlen(CompletionLimits::encode($value));
    $value->value = str_repeat('x', $maximum - $overhead);
    expect(strlen(CompletionLimits::encode($value, $maximum)))->toBe($maximum);
    $value->value .= 'x';
    expect(fn () => CompletionLimits::encode($value, $maximum))
        ->toThrow(CompletionException::class, CompletionFailure::LimitExceeded->value);
})->with([[2_097_152], [65_536], [16_384]]);

it('C0-16 rejects invalid scalar invalid UTF8 and overdepth raw document JSON', function (string $raw) {
    expect(fn () => CompletionLimits::rawJson($raw, CompletionLimits::ANSWER_BYTES))->toThrow(CompletionException::class);
})->with([
    'scalar' => ['1'],
    'null answer' => ['null'],
    'trailing input' => ['{} []'],
    'syntax' => ['{"a":}'],
    'invalid UTF8' => ["[\"\xff\"]"],
    'depth over ceiling' => [str_repeat('[', 33).'0'.str_repeat(']', 33)],
]);

it('C0-17 retains deep valid JSON and does not decode numbers to PHP floats', function () {
    $raw = str_repeat('[', 31).'123456789012345678901234567890'.str_repeat(']', 31);
    expect(CompletionLimits::rawJson($raw, CompletionLimits::ANSWER_BYTES))->toBe($raw);
});

it('C0-18 enforces integration settings encoded bytes and refuses opaque extra configuration', function () {
    [$potential, $snapshot] = F::notificationPair();
    $settings = $snapshot->integrations[0]->settings;
    $settings->body = '';
    $settings->body = str_repeat('x', CompletionLimits::SETTINGS_BYTES - strlen(CompletionLimits::encode($settings)));
    expect(strlen(CompletionLimits::encode($settings)))->toBe(16_384)
        ->and(CompletionEnvelope::fromValue($snapshot, $potential, F::limits())->value()->integrations[0]->settings)->toEqual($settings);
    $settings->body .= 'x';
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))
        ->toThrow(CompletionException::class, CompletionFailure::LimitExceeded->value);
});

it('C0-19 binds immutable original deadlines at the exact 24 hour 14 day and 90 day ceilings', function () {
    $input = F::deadlines();
    $value = CompletionLimits::deadlines($input, null);
    $origin = CompletionLimits::instant($value->origin_at)->getTimestamp();
    expect(CompletionLimits::instant($value->publication_until)->getTimestamp() - $origin)->toBe(86_400)
        ->and(CompletionLimits::instant($value->payload_until)->getTimestamp() - $origin)->toBe(1_209_600)
        ->and(CompletionLimits::instant($value->tombstone_until)->getTimestamp() - $origin)->toBe(7_776_000)
        ->and($value)->toEqual($input);
    $old = (object) [
        'origin_at' => '2000-01-01T00:00:00.000000Z',
        'original_authority_until' => null, 'original_privacy_until' => null,
        'publication_until' => '2000-01-02T00:00:00.000000Z',
        'payload_until' => '2000-01-15T00:00:00.000000Z',
        'tombstone_until' => '2000-03-31T00:00:00.000000Z',
    ];
    expect(CompletionLimits::deadlines($old, null))->toEqual($old);
});

it('C0-20 rejects deadline renewal widening coercion and invalid chronology', function (Closure $change) {
    $input = F::deadlines();
    $change($input);
    expect(fn () => CompletionLimits::deadlines($input, '2026-09-25T01:02:03.000004Z'))
        ->toThrow(CompletionException::class, CompletionFailure::InvalidDeadline->value);
})->with([
    '24 hours plus microsecond' => [fn ($v) => $v->publication_until = '2026-09-23T08:00:00.000001Z'],
    '14 days plus microsecond' => [fn ($v) => $v->payload_until = '2026-10-06T08:00:00.000001Z'],
    '90 days plus microsecond' => [fn ($v) => $v->tombstone_until = '2026-12-21T08:00:00.000001Z'],
    'shorter authority' => [fn ($v) => $v->original_authority_until = '2026-09-22T20:00:00.000000Z'],
    'shorter privacy' => [fn ($v) => $v->original_privacy_until = '2026-09-24T08:00:00.000000Z'],
    'payload before publication' => [fn ($v) => $v->payload_until = '2026-09-22T20:00:00.000000Z'],
    'no future publication' => [fn ($v) => $v->publication_until = $v->origin_at],
    'invalid date' => [fn ($v) => $v->origin_at = '2026-02-31T08:00:00.000000Z'],
    'alternate zone representation' => [fn ($v) => $v->origin_at = '2026-09-22T08:00:00.000000+00:00'],
    'coerced deadline' => [fn ($v) => $v->publication_until = 86_400],
]);

it('C0-21 keeps prospective input samples and unresolved dependencies separate from authoritative saved data', function () {
    $input = F::potential();
    $input->projection->validated_input_json = '{"computed":99,"answer":"original"}';
    $input->projection->stored_candidate_json = '{"computed":null,"auto_id":null,"answer":"original"}';
    $input->projection->samples = [
        (object) ['field_id' => 'uuid_field', 'kind' => 'uuid', 'value' => F::uuid(1500)],
        (object) ['field_id' => 'time_field', 'kind' => 'time', 'value' => '2026-09-22T08:00:00.000000Z'],
    ];
    $input->projection->unresolved = ['auto_id', 'authoritative_computed'];
    $input->selections[0]->depends_on = ['auto_id'];
    $potential = PotentialCompletionAdmission::fromValue($input, F::limits());
    $snapshot = F::envelope($potential);
    $snapshot->answers_json = '{"computed":102,"auto_id":12,"answer":"original"}';
    $snapshot->accepted->answers_sha256 = hash('sha256', $snapshot->answers_json);
    $envelope = CompletionEnvelope::fromValue($snapshot, $potential, F::limits());
    expect($potential->value()->projection)->toEqual($input->projection)
        ->and($envelope->value()->answers_json)->toBe($snapshot->answers_json)
        ->and($envelope->value())->not->toHaveProperty('allocated')
        ->and($envelope->value())->not->toHaveProperty('authorized');
});

it('C0-22 represents bounded computed recipient potential without pretending a null first pass excluded it', function () {
    [$potential, $snapshot] = F::notificationPair(1, true);
    expect($potential->value()->selections[0]->recipient_bindings)->toBe([])
        ->and($potential->value()->selections[0]->maximum_effects)->toBe(1)
        ->and($potential->value()->selections[0]->depends_on)->toBe(['auto_id'])
        ->and(CompletionEnvelope::fromValue($snapshot, $potential, F::limits())->value()->effects)->toHaveCount(1);
    $bad = $potential->value();
    $bad->selections[0]->depends_on = [];
    expect(fn () => PotentialCompletionAdmission::fromValue($bad, F::limits()))->toThrow(CompletionException::class);
});

it('C0-23 refuses actual identity recipient selection or capacity outside the potential envelope', function (Closure $change) {
    [$potential, $snapshot] = F::notificationPair();
    $change($snapshot);
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))->toThrow(CompletionException::class);
})->with([
    'different actor' => [fn ($v) => $v->identity->actor_id = 19],
    'changed original CAS' => [fn ($v) => $v->identity->original_submission_revision = 6],
    'changed target binding' => [fn ($v) => $v->identity->target_binding = str_repeat('f', 64)],
    'different potential' => [fn ($v) => $v->potential_digest = str_repeat('f', 64)],
    'unselected recipient' => [fn ($v) => $v->effects[0]->destination = F::destination('email', 9)],
    'new selection' => [fn ($v) => $v->effects[0]->selection_key = hash('sha256', 'another')],
    'second effect' => [function ($v) {
        $other = clone $v->effects[0];
        $other->item_id = F::uuid(201);
        $other->position = 1;
        $other->destination = F::destination('email', 2);
        $v->effects[] = $other;
    }],
    'deadline reset' => [function ($v) {
        $v->deadlines->origin_at = '2026-09-22T08:00:00.000001Z';
    }],
    'no-op is not a new completion' => [fn ($v) => $v->accepted->submission_revision = 7],
]);

it('C0-24 preserves ordered Drive and first-completion Sheets identity and version one delivery context', function () {
    $input = F::potential();
    $input->bounds = F::bounds(['integrations' => 2, 'destinations' => 2, 'effects' => 2]);
    $input->integration_ids = [31, 32];
    $input->selections = [
        F::selection('drive_delivery', 'source_snapshot_v1', 0),
        F::selection('sheets_delivery', 'first_completion_v1', 1),
    ];
    foreach ($input->selections as $i => $selection) {
        $selection->integration_id = 31 + $i;
        $selection->maximum_destinations = 1;
        $selection->recipient_mode = 'exact';
        $selection->recipient_bindings = [hash('sha256', CompletionLimits::encode(F::destination('provider', $i + 1)))];
    }
    $potential = PotentialCompletionAdmission::fromValue($input, F::limits());
    $snapshot = F::envelope($potential);
    $snapshot->accepted->was_completed = false;
    $snapshot->integrations = [F::integration(31, 'google_drive'), F::integration(32, 'google_sheets')];
    $snapshot->effects = [
        F::effect(0, 'drive_delivery', 'source_snapshot_v1'),
        F::effect(1, 'sheets_delivery', 'first_completion_v1'),
    ];
    foreach ($snapshot->effects as $i => $effect) {
        $effect->integration_id = 31 + $i;
        $effect->destination = F::destination('provider', $i + 1);
        $effect->native_record_id = 901 + $i;
        $effect->native_record_ownership = $i === 0 ? 'reference_only' : 'new';
    }
    $snapshot->delivery_context->drive_delivery_ids = (object) ['31' => 901];
    $snapshot->sheets_delivery_ids = [902];
    $value = CompletionEnvelope::fromValue($snapshot, $potential, F::limits())->value();
    expect($value->effects[0]->native_record_ownership)->toBe('reference_only')
        ->and($value->delivery_context->version)->toBe(1)
        ->and($value->delivery_context->drive_delivery_ids)->toEqual((object) ['31' => 901])
        ->and($value->sheets_delivery_ids)->toBe([902]);
    $snapshot->accepted->was_completed = true;
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))->toThrow(CompletionException::class);
    $snapshot->accepted->was_completed = false;
    $snapshot->delivery_context->version = 2;
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))->toThrow(CompletionException::class);
    $snapshot->delivery_context->version = 1;
    $snapshot->effects = array_reverse($snapshot->effects);
    $snapshot->effects[0]->position = 0;
    $snapshot->effects[1]->position = 1;
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))->toThrow(CompletionException::class);
});

it('C0-25 excludes persistent PDF signature invitation and download obligations from both stages', function (string $family, string $variant) {
    $input = F::potential();
    $input->selections[0]->family = $family;
    $input->selections[0]->variant = $variant;
    expect(fn () => PotentialCompletionAdmission::fromValue($input, F::limits()))
        ->toThrow(CompletionException::class, CompletionFailure::UnsupportedObligation->value);
    $potential = PotentialCompletionAdmission::fromValue(F::potential(), F::limits());
    $snapshot = F::envelope($potential);
    $snapshot->effects[0]->family = $family;
    $snapshot->effects[0]->variant = $variant;
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))
        ->toThrow(CompletionException::class, CompletionFailure::UnsupportedObligation->value);
})->with([
    ['submission_pdf', 'native_v1'], ['signature_seal', 'native_v1'], ['signing_invitation', 'native_v1'],
    ['notification', 'cached_pdf'], ['notification', 'native_download'], ['notification', 'public_file_link'],
]);

it('C0-26 refuses cached PDF settings due participants and partial event publication instead of dropping them', function () {
    [$potential, $snapshot] = F::notificationPair();
    $snapshot->integrations[0]->settings->attachment_representation = 'cached_pdf';
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))
        ->toThrow(CompletionException::class, CompletionFailure::UnsupportedObligation->value);
    $snapshot->integrations[0]->settings->attachment_representation = 'none';
    $snapshot->due_participant_ids = [19];
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))
        ->toThrow(CompletionException::class, CompletionFailure::UnsupportedObligation->value);
    $snapshot->due_participant_ids = [];
    $snapshot->accepted->status = 'partial';
    $snapshot->accepted->was_completed = false;
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))->toThrow(CompletionException::class);
});

it('C0-27 admits at most sixty four linked redacted diagnostics with no answer or Throwable payload', function () {
    $input = F::potential();
    $input->bounds = F::bounds(['effects' => 64, 'diagnostics' => 64]);
    $input->selections = [F::selection('diagnostic', 'computed_tamper_overwritten')];
    $input->selections[0]->maximum_effects = 64;
    $potential = PotentialCompletionAdmission::fromValue($input, F::limits());
    $snapshot = F::envelope($potential);
    $snapshot->effects = [];
    for ($i = 0; $i < 64; $i++) {
        $diagnostic = F::diagnostic($i);
        $snapshot->diagnostics[] = $diagnostic;
        $effect = F::effect($i, 'diagnostic', 'computed_tamper_overwritten');
        $effect->selection_key = $input->selections[0]->key;
        $effect->observation_id = $diagnostic->id;
        $snapshot->effects[] = $effect;
    }
    expect(CompletionEnvelope::fromValue($snapshot, $potential, F::limits())->value()->diagnostics)->toHaveCount(64);
    $snapshot->diagnostics[0]->context->answers = '{"answer":"must not be copied"}';
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))->toThrow(CompletionException::class);
    unset($snapshot->diagnostics[0]->context->answers);
    $snapshot->diagnostics[0]->context->exception = new RuntimeException('private');
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))->toThrow(CompletionException::class);
    unset($snapshot->diagnostics[0]->context->exception);
    $snapshot->diagnostics[] = F::diagnostic(64);
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))
        ->toThrow(CompletionException::class, CompletionFailure::LimitExceeded->value);
});

it('C0-28 counts the exact two KiB encoded diagnostic context without truncation', function () {
    $input = F::potential();
    $input->bounds->diagnostics = 1;
    $input->selections = [F::selection('diagnostic', 'computed_tamper_overwritten')];
    $potential = PotentialCompletionAdmission::fromValue($input, F::limits());
    $snapshot = F::envelope($potential);
    $diagnostic = F::diagnostic();
    $context = $diagnostic->context;
    $context->fields = array_map(static fn (int $i): string => 'field_'.$i, range(0, 7));
    $context->count = 8;
    $remaining = CompletionLimits::DIAGNOSTIC_BYTES - strlen(CompletionLimits::encode($context));
    foreach ($context->fields as $i => $field) {
        $extra = min($remaining, 255 - strlen($field));
        $context->fields[$i] .= str_repeat('x', $extra);
        $remaining -= $extra;
    }
    expect($remaining)->toBe(0)->and(strlen(CompletionLimits::encode($context)))->toBe(2048);
    $snapshot->diagnostics = [$diagnostic];
    $snapshot->effects = [F::effect(0, 'diagnostic', 'computed_tamper_overwritten')];
    $snapshot->effects[0]->observation_id = $diagnostic->id;
    expect(CompletionEnvelope::fromValue($snapshot, $potential, F::limits())->value()->diagnostics[0]->context)->toEqual($context);
    $context->fields[7] .= 'x';
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))
        ->toThrow(CompletionException::class, CompletionFailure::LimitExceeded->value);
});

it('C0-29 retains the real completion audit shape and privacy suppression without accepting answer metadata', function () {
    $input = F::potential();
    $input->bounds->audits = 1;
    $input->selections = [F::selection('model_audit', 'submission_completed_v1')];
    $potential = PotentialCompletionAdmission::fromValue($input, F::limits());
    $snapshot = F::envelope($potential);
    $snapshot->accepted->was_completed = false;
    $snapshot->audits = [F::audit()];
    $snapshot->effects = [F::effect(0, 'model_audit', 'submission_completed_v1')];
    $snapshot->effects[0]->observation_id = $snapshot->audits[0]->id;
    $value = CompletionEnvelope::fromValue($snapshot, $potential, F::limits())->value();
    expect($value->audits[0]->snapshot->target_id)->toBe('99')
        ->and($value->audits[0]->snapshot->actor_email)->toBe('owner@example.test')
        ->and($value->audits[0]->snapshot->meta)->toEqual((object) ['form_id' => 23, 'status' => 'completed']);
    $snapshot->audits[0]->snapshot->ip = '192.0.2.1';
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))->toThrow(CompletionException::class);
    $snapshot->audits[0]->snapshot->ip = null;
    $snapshot->audits[0]->snapshot->meta->answers = (object) ['anything' => true];
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))->toThrow(CompletionException::class);
});

it('C0-30 represents committed pending partial uncertain and accepted outcomes without promoting them to delivered', function (string $publication, array $states) {
    $input = F::receipt();
    $input->release = 'released';
    $input->publication = $publication;
    $input->items = array_map(static fn (string $state, int $position): stdClass => F::receiptItem($state, $position), $states, array_keys($states));
    $receipt = CompletionReceipt::fromObservation($input);
    expect($receipt->value())->toEqual($input)
        ->and($receipt->counts()['total'])->toBe(count($states))
        ->and($receipt->counts()['delivered'])->toBe(count(array_filter($states, static fn (string $state): bool => $state === 'delivered')))
        ->and(method_exists($receipt, 'authorize'))->toBeFalse()
        ->and(method_exists($receipt, 'releasePermit'))->toBeFalse();
    $copy = $receipt->value();
    $copy->write->state = 'rolled_back';
    expect($receipt->value()->write->state)->toBe('committed');
})->with([
    'queued is not accepted' => ['pending', ['queued']],
    'claimed is not sent' => ['in_progress', ['claimed']],
    'started is not accepted' => ['in_progress', ['attempt_started']],
    'handoff is not delivered' => ['in_progress', ['handed_off']],
    'partial' => ['partial', ['accepted', 'refused']],
    'uncertain with prior acceptance' => ['uncertain', ['accepted', 'uncertain']],
    'accepted is not delivered' => ['settled', ['accepted']],
    'explicit delivery observation' => ['settled', ['delivered']],
    'local callback' => ['settled', ['succeeded']],
    'safe failure' => ['blocked', ['failed_safe']],
    'cancelled before start' => ['cancelled', ['cancelled']],
    'expired before start' => ['expired', ['expired']],
]);

it('C0-31 keeps unknown release committed and ambiguous commit unconfirmed rather than replayable', function () {
    $input = F::receipt();
    expect(CompletionReceipt::fromObservation($input)->value()->publication)->toBe('awaiting_release');
    $input->release = 'unknown';
    $input->publication = 'blocked';
    $input->items = [F::receiptItem('held')];
    expect(CompletionReceipt::fromObservation($input)->value()->write->state)->toBe('committed');
    $input->write = (object) [
        'state' => 'outcome_unconfirmed', 'changed' => null, 'form_revision' => null,
        'submission_revision' => null, 'status' => null,
    ];
    $input->publication = 'outcome_unconfirmed';
    $input->items = [];
    expect(CompletionReceipt::fromObservation($input)->value()->completion_id)->toBe(F::uuid(100))
        ->and(CompletionReceipt::fromObservation($input)->value()->write->state)->toBe('outcome_unconfirmed');
});

it('C0-32 requires an observed no-op to have no completion locator or effect set', function () {
    $input = F::receipt();
    $input->write->changed = false;
    $input->write->submission_revision = 7;
    $input->completion_id = null;
    $input->release = $input->publication = 'not_applicable';
    $input->items = [];
    expect(CompletionReceipt::fromObservation($input)->counts()['total'])->toBe(0);
    $input->completion_id = F::uuid(100);
    expect(fn () => CompletionReceipt::fromObservation($input))->toThrow(CompletionException::class);
});

it('C0-33 rejects receipt success upgrades malformed evidence and raw provider material', function (Closure $change) {
    $input = F::receipt();
    $input->release = 'released';
    $input->publication = 'settled';
    $input->items = [F::receiptItem('accepted')];
    $change($input);
    expect(fn () => CompletionReceipt::fromObservation($input))->toThrow(CompletionException::class);
})->with([
    'accepted receipt is not delivery' => [fn ($v) => $v->items[0]->state = 'delivered'],
    'no evidence' => [fn ($v) => $v->items[0]->evidence = null],
    'no started attempt' => [fn ($v) => $v->items[0]->attempt_started_at = null],
    'unreleased accepted effect' => [fn ($v) => $v->release = 'unknown'],
    'provider payload' => [fn ($v) => $v->items[0]->provider_response = (object) ['secret' => 'no']],
    'token in evidence' => [fn ($v) => $v->items[0]->evidence->access_token = 'no'],
    'raw Throwable' => [fn ($v) => $v->items[0]->evidence = new RuntimeException('no')],
    'clock reset' => [fn ($v) => $v->items[0]->attempt_started_at = '2026-09-23T08:00:00.000000Z'],
    'succeeded is not write rollback' => [fn ($v) => $v->write->state = 'rolled_back'],
    'no material revision' => [fn ($v) => $v->write->submission_revision = 7],
    'caller total' => [fn ($v) => $v->total = 1],
    'authority flag' => [fn ($v) => $v->authorized = true],
]);

it('C0-34 rejects a claimed safe failure after the irreversible-attempt marker', function () {
    $input = F::receipt();
    $input->release = 'released';
    $input->publication = 'blocked';
    $input->items = [F::receiptItem('failed_safe')];
    $input->items[0]->attempt_started_at = '2026-09-22T08:00:02.000000Z';
    expect(fn () => CompletionReceipt::fromObservation($input))->toThrow(CompletionException::class);
    $input->publication = 'uncertain';
    $input->items = [F::receiptItem('uncertain')];
    expect(CompletionReceipt::fromObservation($input)->counts()['uncertain'])->toBe(1)
        ->and(CompletionReceipt::fromObservation($input)->counts()['delivered'])->toBe(0);
});

it('C0-35 bounds complete receipt membership and returns value-free errors', function () {
    $input = F::receipt();
    $input->items = [];
    for ($i = 0; $i < 256; $i++) {
        $input->items[] = F::receiptItem('pending', $i);
    }
    expect(CompletionReceipt::fromObservation($input)->counts()['total'])->toBe(256);
    $input->items[] = F::receiptItem('pending', 256);
    expect(fn () => CompletionReceipt::fromObservation($input))
        ->toThrow(CompletionException::class, CompletionFailure::LimitExceeded->value);
    $invalid = F::potential();
    $invalid->secret = 'must not appear in error';
    try {
        PotentialCompletionAdmission::fromValue($invalid, F::limits());
        $this->fail('An undeclared control field was accepted.');
    } catch (CompletionException $exception) {
        expect($exception->getMessage())->toBe(CompletionFailure::InvalidEnvelope->value)
            ->and($exception->getPrevious())->toBeNull();
    }
});

it('C0-36 freezes the complete family inventory without declaring any executor available', function () {
    expect(array_column(CompletionFamily::cases(), 'value'))->toBe([
        'lifecycle_first_submission', 'notification', 'morning_issuance', 'cache_invalidation',
        'signature_seal', 'submission_pdf', 'telemetry', 'drive_delivery', 'sheets_delivery',
        'signing_invitation', 'model_audit', 'diagnostic',
    ]);
    foreach (['execute', 'publish', 'issue', 'available', 'handler', 'register'] as $method) {
        expect(method_exists(CompletionFamily::Notification, $method))->toBeFalse();
    }
    expect(fn () => CompletionFamily::parse('arbitrary_action'))->toThrow(CompletionException::class);
});

it('C0-37 counts potential accepted and receipt plaintext together without deduplication or default unlimited space', function () {
    $input = F::potential();
    $raw = '["'.str_repeat('x', 750_000).'"]';
    $input->projection->validated_input_json = $raw;
    $input->projection->stored_candidate_json = $raw;
    $potential = PotentialCompletionAdmission::fromValue($input, F::limits());
    $snapshot = F::envelope($potential);
    $snapshot->answers_json = $raw;
    $snapshot->accepted->answers_sha256 = hash('sha256', $raw);
    expect(strlen($potential->encoded()))->toBeLessThan(CompletionLimits::AGGREGATE_BYTES)
        ->and(strlen(CompletionLimits::encode($snapshot)))->toBeLessThan(CompletionLimits::AGGREGATE_BYTES);
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))
        ->toThrow(CompletionException::class, CompletionFailure::LimitExceeded->value);
    $parts = [str_repeat('x', 1_048_576), str_repeat('x', 1_048_576)];
    expect(CompletionLimits::aggregateBytes($parts))->toBe(2_097_152);
    $parts[] = CompletionReceipt::fromObservation(F::receipt())->encoded();
    expect(fn () => CompletionLimits::aggregateBytes($parts))
        ->toThrow(CompletionException::class, CompletionFailure::LimitExceeded->value);
    expect(fn () => CompletionLimits::encode((object) [], CompletionLimits::AGGREGATE_BYTES + 1))
        ->toThrow(CompletionException::class)
        ->and(fn () => CompletionLimits::rawJson('{}', CompletionLimits::ANSWER_BYTES + 1))
        ->toThrow(CompletionException::class);
});

it('C0-38 enforces the one hundred exact external destination boundary in a real envelope value', function () {
    [$prototype, $sample] = F::notificationPair();
    $input = $prototype->value();
    $input->bounds->destinations = 100;
    $input->bounds->effects = 101;
    $selection = $input->selections[0];
    $selection->maximum_effects = 100;
    $selection->maximum_destinations = 100;
    $selection->recipient_bindings = [];
    $effects = [];
    for ($i = 0; $i < 100; $i++) {
        $destination = F::destination('email', $i + 1);
        $selection->recipient_bindings[] = hash('sha256', CompletionLimits::encode($destination));
        $effect = clone $sample->effects[0];
        $effect->item_id = F::uuid(200 + $i);
        $effect->position = $i;
        $effect->destination = $destination;
        $effects[] = $effect;
    }
    $potential = PotentialCompletionAdmission::fromValue($input, F::limits());
    $snapshot = F::envelope($potential);
    $snapshot->integrations = $sample->integrations;
    $snapshot->effects = $effects;
    expect(CompletionEnvelope::fromValue($snapshot, $potential, F::limits())->value()->effects)->toHaveCount(100);
    $extra = clone $effects[0];
    $extra->item_id = F::uuid(300);
    $extra->position = 100;
    $extra->destination = F::destination('email', 101);
    $snapshot->effects[] = $extra;
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))
        ->toThrow(CompletionException::class, CompletionFailure::LimitExceeded->value);
});

it('C0-39 freezes bounded lifecycle definition and affected-run selections without live expansion', function () {
    $input = F::potential();
    $input->bounds->lifecycle_definitions = 32;
    $input->bounds->lifecycle_runs = 128;
    $input->lifecycle_definition_ids = range(500, 531);
    $input->lifecycle_run_ids = range(800, 927);
    $input->selections = [F::selection('lifecycle_first_submission', 'first_submission_fact_v1')];
    $potential = PotentialCompletionAdmission::fromValue($input, F::limits());
    $snapshot = F::envelope($potential);
    $snapshot->accepted->was_completed = false;
    $snapshot->lifecycle = (object) ['definition_ids' => range(500, 531), 'run_ids' => range(800, 927)];
    $snapshot->effects = [F::effect(0, 'lifecycle_first_submission', 'first_submission_fact_v1')];
    expect(CompletionEnvelope::fromValue($snapshot, $potential, F::limits())->value()->lifecycle)->toEqual($snapshot->lifecycle);
    $snapshot->lifecycle->run_ids[] = 928;
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))
        ->toThrow(CompletionException::class, CompletionFailure::LimitExceeded->value);
    array_pop($snapshot->lifecycle->run_ids);
    $snapshot->lifecycle->definition_ids[0] = 499;
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))
        ->toThrow(CompletionException::class, CompletionFailure::PotentialExceeded->value);
});

it('C0-40 refuses a terminal notification success based only on a local callback or local row', function (string $kind, bool $started) {
    $input = F::receipt();
    $input->release = 'released';
    $input->publication = 'settled';
    $item = F::receiptItem('succeeded');
    $item->family = 'notification';
    $item->variant = 'email';
    $item->evidence->kind = $kind;
    $item->native_record_id = 70;
    $item->attempt_started_at = $started ? '2026-09-22T08:00:02.000000Z' : null;
    $input->items = [$item];
    expect(fn () => CompletionReceipt::fromObservation($input))
        ->toThrow(CompletionException::class, CompletionFailure::InvalidReceipt->value);
})->with([
    'callback without attempt' => ['local_callback', false],
    'callback after attempt' => ['local_callback', true],
    'native row without attempt' => ['native_record', false],
    'native row after attempt' => ['native_record', true],
]);

it('C0-41 requires correctly named external outcomes instead of generic succeeded for every external family', function (string $family, string $variant) {
    $input = F::receipt();
    $input->release = 'released';
    $input->publication = 'settled';
    foreach (['local_callback', 'native_record', 'provider_acceptance', 'provider_delivery', 'reconciliation'] as $kind) {
        $item = F::receiptItem('succeeded');
        $item->family = $family;
        $item->variant = $variant;
        $item->evidence->kind = $kind;
        $item->native_record_id = 70;
        $input->items = [$item];
        expect(fn () => CompletionReceipt::fromObservation($input))
            ->toThrow(CompletionException::class, CompletionFailure::InvalidReceipt->value);
    }
})->with([
    ['notification', 'email'],
    ['morning_issuance', 'native_issuance_v1'],
    ['drive_delivery', 'source_snapshot_v1'],
    ['sheets_delivery', 'first_completion_v1'],
    ['telemetry', 'form_submission_v1'],
]);

it('C0-42 preserves separately described reconciled acceptance and delivery without issuing a send permission', function (string $state) {
    $input = F::receipt();
    $input->release = 'released';
    $input->publication = 'settled';
    $item = F::receiptItem($state);
    $item->evidence->kind = 'reconciliation';
    $item->native_record_id = 70;
    $input->items = [$item];
    $receipt = CompletionReceipt::fromObservation($input);
    expect($receipt->counts()[$state])->toBe(1)
        ->and($receipt->counts()['succeeded'])->toBe(0)
        ->and($receipt->value()->items[0]->attempt_started_at)->toBe('2026-09-22T08:00:02.000000Z')
        ->and(method_exists($receipt, 'admitClaim'))->toBeFalse();
    $input->items[0]->attempt_started_at = null;
    expect(fn () => CompletionReceipt::fromObservation($input))->toThrow(CompletionException::class);
})->with([['accepted'], ['delivered']]);

it('C0-43 limits local terminal success to the exact cache or native audit and lifecycle fact', function (string $family, string $variant, string $kind) {
    $input = F::receipt();
    $input->release = 'released';
    $input->publication = 'settled';
    $item = F::receiptItem('succeeded');
    $item->family = $family;
    $item->variant = $variant;
    $item->evidence->kind = $kind;
    $item->native_record_id = $family === 'cache_invalidation' ? null : 70;
    $input->items = [$item];
    expect(CompletionReceipt::fromObservation($input)->counts()['succeeded'])->toBe(1)
        ->and(CompletionReceipt::fromObservation($input)->counts()['accepted'])->toBe(0)
        ->and(CompletionReceipt::fromObservation($input)->counts()['delivered'])->toBe(0);
    if ($family !== 'cache_invalidation') {
        $input->items[0]->native_record_id = null;
        expect(fn () => CompletionReceipt::fromObservation($input))->toThrow(CompletionException::class);
    }
})->with([
    ['cache_invalidation', 'native_counters_v1', 'local_callback'],
    ['cache_invalidation', 'native_counters_v1', 'reconciliation'],
    ['model_audit', 'submission_completed_v1', 'native_record'],
    ['model_audit', 'submission_completed_v1', 'reconciliation'],
    ['lifecycle_first_submission', 'first_submission_fact_v1', 'native_record'],
    ['lifecycle_first_submission', 'first_submission_fact_v1', 'reconciliation'],
]);

it('C0-44 keeps a bridge row nonterminal and cannot use a diagnostic callback as a provider receipt', function () {
    $input = F::receipt();
    $input->release = 'released';
    $input->publication = 'in_progress';
    $item = F::receiptItem('handed_off');
    $item->native_record_id = 70;
    $item->evidence = (object) [
        'kind' => 'native_record', 'identity_sha256' => hash('sha256', 'bridge-row'),
        'observed_at' => '2026-09-22T08:00:03.000000Z',
    ];
    $input->items = [$item];
    expect(CompletionReceipt::fromObservation($input)->counts()['handed_off'])->toBe(1)
        ->and(CompletionReceipt::fromObservation($input)->counts()['accepted'])->toBe(0)
        ->and(CompletionReceipt::fromObservation($input)->counts()['delivered'])->toBe(0);
    $input->publication = 'settled';
    $item->family = 'diagnostic';
    $item->variant = 'computed_warning';
    $item->state = 'succeeded';
    $item->evidence->kind = 'local_callback';
    expect(fn () => CompletionReceipt::fromObservation($input))->toThrow(CompletionException::class);
});

it('C0-45 can settle a specifically described local diagnostic obligation without claiming an external send', function (string $kind) {
    $input = F::receipt();
    $input->release = 'released';
    $input->publication = 'settled';
    $item = F::receiptItem('succeeded');
    $item->family = 'diagnostic';
    $item->variant = 'computed_warning';
    $item->native_record_id = 70;
    $item->attempt_started_at = null;
    $item->evidence->kind = $kind;
    $input->items = [$item];
    $receipt = CompletionReceipt::fromObservation($input);
    expect($receipt->counts()['succeeded'])->toBe(1)
        ->and($receipt->counts()['accepted'])->toBe(0)
        ->and($receipt->counts()['delivered'])->toBe(0)
        ->and($receipt->value()->items[0]->evidence->kind)->toBe($kind);
    $item->native_record_id = null;
    expect(fn () => CompletionReceipt::fromObservation($input))->toThrow(CompletionException::class);
})->with([['bounded_diagnostic_capture'], ['local_diagnostic_publication']]);

it('C0-46 cannot promote bounded diagnostic capture or local publication to an external receipt', function (string $family, string $variant, string $kind) {
    $input = F::receipt();
    $input->release = 'released';
    $input->publication = 'settled';
    foreach (['succeeded', 'accepted', 'delivered'] as $state) {
        $item = F::receiptItem($state);
        $item->family = $family;
        $item->variant = $variant;
        $item->native_record_id = 70;
        $item->evidence->kind = $kind;
        $input->items = [$item];
        expect(fn () => CompletionReceipt::fromObservation($input))->toThrow(CompletionException::class);
    }
})->with([
    ['notification', 'email', 'bounded_diagnostic_capture'],
    ['notification', 'email', 'local_diagnostic_publication'],
    ['telemetry', 'form_submission_v1', 'bounded_diagnostic_capture'],
    ['telemetry', 'form_submission_v1', 'local_diagnostic_publication'],
]);

it('C0-47 retains the full closed managed identity content and native registration as immutable data only', function () {
    [$potential, $snapshot] = F::filePair([F::file()]);
    $envelope = CompletionEnvelope::fromValue($snapshot, $potential, F::limits());
    $value = $envelope->value();
    $source = $value->files[0]->source;
    expect(array_keys(get_object_vars($source->object)))->toBe(SubmissionFileObject::IDENTITY)
        ->and(array_keys(get_object_vars($source->registration)))->toBe([
            'id', 'form_submission_id', 'path', 'path_hash', 'disk', 'workspace_id',
        ])
        ->and(array_keys(get_object_vars($source->content)))->toBe(['bytes', 'digest', 'mime_type', 'name'])
        ->and($source->object->submission_revision)->toBe(3)
        ->and($value->identity->original_submission_revision)->toBe(7)
        ->and($value->accepted->submission_revision)->toBe(8)
        ->and($source->object->expires_at)->toBe('2026-09-01T08:00:00.000000Z')
        ->and($value->file_evidence->original_answers_json)->toBe($snapshot->file_evidence->original_answers_json)
        ->and(CompletionEnvelope::fromValue($value, $potential, F::limits())->encoded())->toBe($envelope->encoded());
    $source->object->actor_id = 500;
    $source->registration->path = 'changed';
    expect($envelope->value()->files[0]->source->object->actor_id)->toBe(19)
        ->and($envelope->value()->files[0]->source->registration->path)->not->toBe('changed');
    foreach (['persist', 'readOwner', 'admitClaim', 'assertCurrentInScope', 'issue', 'release', 'publish'] as $method) {
        expect(method_exists(CompletionFileEvidence::class, $method))->toBeFalse();
    }
    expect($source)->not->toHaveProperty('charge')
        ->and($source)->not->toHaveProperty('state')
        ->and($source)->not->toHaveProperty('permission');
});

it('C0-48 requires every exact canonical immutable object identity field', function (string $field) {
    [$potential, $snapshot] = F::filePair([F::file()]);
    unset($snapshot->files[0]->source->object->{$field});
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))
        ->toThrow(CompletionException::class, CompletionFailure::InvalidEnvelope->value);
})->with([
    ['id'], ['generation'], ['backend_binding'], ['workspace_id'], ['form_id'], ['field_id'],
    ['principal_kind'], ['actor_id'], ['form_revision'], ['submission_id'], ['submission_revision'],
    ['intent_binding'], ['source_kind'], ['disk'], ['path'], ['reference'], ['reserved_bytes'],
    ['expires_at'], ['cleanup_seconds'], ['created_at'],
]);

it('C0-49 requires every registration and immutable content field rather than just a UUID or descriptor', function (string $part, string $field) {
    [$potential, $snapshot] = F::filePair([F::file()]);
    unset($snapshot->files[0]->source->{$part}->{$field});
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))
        ->toThrow(CompletionException::class, CompletionFailure::InvalidEnvelope->value);
})->with([
    ['registration', 'id'], ['registration', 'form_submission_id'], ['registration', 'path'],
    ['registration', 'path_hash'], ['registration', 'disk'], ['registration', 'workspace_id'],
    ['content', 'bytes'], ['content', 'digest'], ['content', 'mime_type'], ['content', 'name'],
]);

it('C0-50 rejects inconsistent managed backend registration and immutable facts without consulting a store', function (Closure $change) {
    [$potential, $snapshot] = F::filePair([F::file()]);
    $change($snapshot->files[0]->source);
    F::refreshFileBindings($snapshot);
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))->toThrow(CompletionException::class);
})->with([
    'backend differs from key' => [fn ($s) => $s->object->backend_binding = hash('sha256', 'another backend')],
    'wrong source key' => [fn ($s) => $s->key = hash('sha256', 'another object')],
    'non-native disk' => [fn ($s) => $s->object->disk = 'local'],
    'noncanonical path' => [fn ($s) => $s->object->path = 'objects/../another.bin'],
    'registration workspace' => [fn ($s) => $s->registration->workspace_id = 12],
    'registration response' => [fn ($s) => $s->registration->form_submission_id = 100],
    'registration disk' => [fn ($s) => $s->registration->disk = 'local'],
    'registration path' => [fn ($s) => $s->registration->path = 'another'],
    'registration path hash' => [fn ($s) => $s->registration->path_hash = hash('sha256', 'another')],
    'path-bearing name' => [fn ($s) => $s->content->name = '../document.txt'],
    'invalid MIME' => [fn ($s) => $s->content->mime_type = 'not a MIME'],
    'oversized bytes' => [fn ($s) => $s->content->bytes = 67_108_865],
    'coerced bytes' => [fn ($s) => $s->content->bytes = '10'],
    'reservation below content' => [fn ($s) => $s->object->reserved_bytes = 9],
    'reservation above canonical cap' => [fn ($s) => $s->object->reserved_bytes = 67_108_865],
    'unknown collector source' => [fn ($s) => $s->object->source_kind = 'arbitrary_action'],
    'created in the future' => [static function ($s) {
        $s->object->created_at = '2026-09-23T08:00:00.000000Z';
        $s->object->expires_at = '2026-09-24T08:00:00.000000Z';
    }],
    'expiry before creation' => [fn ($s) => $s->object->expires_at = '2026-08-30T08:00:00.000000Z'],
    'unbounded cleanup' => [fn ($s) => $s->object->cleanup_seconds = 604_801],
    'owner create cannot invent prior row' => [fn ($s) => $s->object->principal_kind = 'owner_create'],
]);

it('C0-51 binds original and accepted source bytes context and full occurrence evidence independently', function (Closure $change) {
    [$potential, $snapshot] = F::filePair([F::file()]);
    $change($snapshot);
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))->toThrow(CompletionException::class);
})->with([
    'original answer whitespace' => [fn ($s) => $s->file_evidence->original_answers_json .= ' '],
    'original schema whitespace' => [fn ($s) => $s->file_evidence->original_schema_json .= ' '],
    'accepted schema whitespace' => [fn ($s) => $s->schema_json .= ' '],
    'original answer digest' => [fn ($s) => $s->file_evidence->original_answers_sha256 = hash('sha256', 'different')],
    'original schema digest' => [fn ($s) => $s->file_evidence->original_schema_sha256 = hash('sha256', 'different')],
    'accepted schema digest' => [fn ($s) => $s->file_evidence->accepted_schema_sha256 = hash('sha256', 'different')],
    'source binding' => [fn ($s) => $s->file_evidence->source_binding = hash('sha256', 'different')],
    'completion locator' => [fn ($s) => $s->completion_id = F::uuid(999)],
    'accepted document hash' => [fn ($s) => $s->accepted->document_sha256 = hash('sha256', 'different document')],
    'accepted postwrite revision' => [fn ($s) => $s->accepted->submission_revision = 9],
    'immutable content digest' => [fn ($s) => $s->files[0]->source->content->digest = hash('sha256', 'different content')],
    'immutable registration identity' => [fn ($s) => $s->files[0]->source->registration->id = 9000],
]);

it('C0-52 preserves scalar list and object field containers and their typed exact slots', function (string $shape, mixed $entryKey) {
    [$potential, $snapshot] = F::filePair([F::file()]);
    $file = $snapshot->files[0];
    $rawReference = json_encode($file->reference, CompletionLimits::JSON_FLAGS);
    $container = match ($shape) {
        'scalar' => $rawReference,
        'list' => '['.$rawReference.']',
        'object' => '{"00":'.$rawReference.'}',
    };
    $raw = '{"file":'.$container.'}';
    $snapshot->answers_json = $raw;
    $snapshot->file_evidence->original_answers_json = $raw;
    $file->accepted_slot->container_shape = $shape;
    $file->accepted_slot->entry_key = $entryKey;
    $file->retained_from = clone $file->accepted_slot;
    F::refreshFileBindings($snapshot);
    $value = CompletionEnvelope::fromValue($snapshot, $potential, F::limits())->value();
    expect($value->answers_json)->toBe($raw)
        ->and($value->file_evidence->original_answers_json)->toBe($raw)
        ->and($value->files[0]->accepted_slot->entry_key)->toBe($entryKey)
        ->and($value->files[0]->accepted_slot->container_shape)->toBe($shape);
    $file->accepted_slot->container_shape = $shape === 'list' ? 'object' : 'list';
    F::refreshFileBindings($snapshot);
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))->toThrow(CompletionException::class);
})->with([['scalar', null], ['list', 0], ['object', '00']]);

it('C0-53 preserves duplicate retained occurrences and an explicit original-to-accepted reorder', function () {
    $a = F::file(0);
    $aSecond = F::file(0);
    $b = F::file(1);
    $b->accepted_slot->attachment_index = $b->accepted_slot->entry_key = 0;
    $b->retained_from->attachment_index = $b->retained_from->entry_key = 2;
    $a->accepted_slot->attachment_index = $a->accepted_slot->entry_key = 1;
    $aSecond->accepted_slot->attachment_index = $aSecond->accepted_slot->entry_key = 2;
    $aSecond->retained_from->attachment_index = $aSecond->retained_from->entry_key = 1;
    [$potential, $snapshot] = F::filePair([$b, $a, $aSecond]);
    $snapshot->file_evidence->original_answers_json = CompletionLimits::encode((object) ['file' => [$a->reference, $a->reference, $b->reference]]);
    F::refreshFileBindings($snapshot);
    $value = CompletionEnvelope::fromValue($snapshot, $potential, F::limits())->value();
    expect($value->files)->toHaveCount(3)
        ->and(array_column($value->files, 'reference'))->toBe([$b->reference, $a->reference, $a->reference])
        ->and(count(array_unique(array_column($value->files, 'occurrence_key'))))->toBe(3)
        ->and($value->files[0]->retained_from->attachment_index)->toBe(2)
        ->and($value->files[0]->accepted_slot->attachment_index)->toBe(0)
        ->and($value->files[1]->source)->toEqual($value->files[2]->source);
    $b->retained_from->attachment_index = $b->retained_from->entry_key = 0;
    F::refreshFileBindings($snapshot);
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))->toThrow(CompletionException::class);
});

it('C0-54 retains repeated new-file occurrences while counting the physical preparation only once', function () {
    $first = F::file(0, 'new_preparation');
    $second = F::file(0, 'new_preparation');
    $second->accepted_slot->attachment_index = $second->accepted_slot->entry_key = 1;
    [$potential, $snapshot] = F::filePair([$first, $second], 1);
    $value = CompletionEnvelope::fromValue($snapshot, $potential, F::limits(1))->value();
    expect($value->files)->toHaveCount(2)
        ->and($value->files[0]->source)->toEqual($value->files[1]->source)
        ->and($value->files[0]->occurrence_key)->not->toBe($value->files[1]->occurrence_key)
        ->and($potential->value()->bounds->managed_occurrences)->toBe(2)
        ->and($potential->value()->bounds->new_preparations)->toBe(1);
    $third = F::file(1, 'new_preparation');
    $third->accepted_slot->attachment_index = $third->accepted_slot->entry_key = 2;
    $snapshot->files[] = $third;
    F::bindFiles($snapshot);
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits(1)))
        ->toThrow(CompletionException::class, CompletionFailure::LimitExceeded->value);
});

it('C0-55 binds the actual live or archived schema collection and order separately from original membership', function (string $collection) {
    [$potential, $snapshot] = F::filePair([F::file()]);
    $schema = (object) ['properties' => [], 'removed_properties' => []];
    $schema->{$collection} = [(object) ['id' => 'text', 'type' => 'text'], (object) ['id' => 'file', 'type' => 'files', 'name' => 'password token']];
    $snapshot->schema_json = CompletionLimits::encode($schema);
    $snapshot->accepted->form_revision = 5;
    $snapshot->files[0]->accepted_slot->schema_collection = $collection;
    $snapshot->files[0]->accepted_slot->field_order = 1;
    F::refreshFileBindings($snapshot);
    $value = CompletionEnvelope::fromValue($snapshot, $potential, F::limits())->value();
    expect($value->files[0]->accepted_slot->schema_collection)->toBe($collection)
        ->and($value->files[0]->accepted_slot->field_order)->toBe(1)
        ->and($value->files[0]->retained_from->schema_collection)->toBe('properties')
        ->and($value->files[0]->retained_from->field_order)->toBe(0)
        ->and($value->schema_json)->toBe($snapshot->schema_json);
    $snapshot->files[0]->accepted_slot->field_order = 0;
    F::refreshFileBindings($snapshot);
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))->toThrow(CompletionException::class);
})->with([['properties'], ['removed_properties']]);

it('C0-56 preserves a lawful legacy stored spelling while retaining the existing decoded disk path name and key', function (string $reference) {
    [$potential, $snapshot] = F::filePair([F::legacyFile(0, $reference)]);
    $value = CompletionEnvelope::fromValue($snapshot, $potential, F::limits())->value();
    $source = $value->files[0]->source;
    expect($value->files[0]->reference)->toBe($reference)
        ->and($source->kind)->toBe('legacy')
        ->and($source->name)->toBe(urldecode($reference))
        ->and($source->path)->toBe('forms/23/submissions/'.urldecode($reference))
        ->and($source->key)->toBe(hash('sha256', $source->disk."\0".$source->path))
        ->and($potential->value()->bounds->managed_occurrences)->toBe(0)
        ->and($potential->value()->bounds->file_occurrences)->toBe(1);
})->with([
    ['password%20token.txt'], ['native-file:not-a-uuid'], ['native-file%3Anot-a-uuid'],
    ['document+name.txt'], ['plain.txt'], ['line%0Abreak.txt'],
]);

it('C0-57 refuses a valid native reference as legacy and rejects unsupported non-file representations', function (string $reference) {
    [$potential, $snapshot] = F::filePair([F::legacyFile(0, $reference)]);
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))->toThrow(CompletionException::class);
})->with([
    ['native-file:10000000-0000-4000-8000-000000000400:10000000-0000-4000-8000-000000000800'],
    ['native-file:AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA:BBBBBBBB-BBBB-4BBB-8BBB-BBBBBBBBBBBB'],
    ['remote/file.txt'], ['remote%2Ffile.txt'], ['remote\\file.txt'], ['remote%5Cfile.txt'],
    ['data:image/png;base64,AAAA'], [''], ['0'], ['https://example.test/file.txt'],
]);

it('C0-58 rejects unknown executable credential and live-authority control fields in the new file codec', function (Closure $change) {
    [$potential, $snapshot] = F::filePair([F::file()]);
    $change($snapshot);
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))->toThrow(CompletionException::class);
})->with([
    'credential in source evidence' => [fn ($s) => $s->file_evidence->access_token = 'private-control-value'],
    'live lease' => [fn ($s) => $s->files[0]->source->lease = (object) ['authorized' => true]],
    'D release proof is not occurrence authority' => [fn ($s) => $s->files[0]->source->release_proof = (object) ['released' => true]],
    'backend configuration' => [fn ($s) => $s->files[0]->source->backend_configuration = (object) ['root' => '/private/unused']],
    'renamed registration field' => [fn ($s) => $s->files[0]->source->registration->row_id = 99],
    'collector User' => [fn ($s) => $s->files[0]->source->object = (new ReflectionClass(User::class))->newInstanceWithoutConstructor()],
    'Request slot' => [fn ($s) => $s->files[0]->accepted_slot = (new ReflectionClass(Request::class))->newInstanceWithoutConstructor()],
    'Throwable registration' => [fn ($s) => $s->files[0]->source->registration = new RuntimeException('private-control-value')],
    'executable name' => [fn ($s) => $s->files[0]->source->content->name = static fn () => throw new RuntimeException('must not execute')],
    'future occurrence version' => [fn ($s) => $s->files[0]->format_version = 2],
    'future evidence version' => [fn ($s) => $s->file_evidence->format_version = 2],
    'unknown source discriminator' => [fn ($s) => $s->files[0]->source->kind = 'persistent_pdf'],
    'boolean origin claim' => [fn ($s) => $s->files[0]->origin = true],
]);

it('C0-59 keeps legal earlier collector source CAS and expired staging history distinct from the current native actor', function (string $principal, string $sourceKind) {
    $file = F::file();
    $object = $file->source->object;
    $object->principal_kind = $principal;
    $object->source_kind = $sourceKind;
    if ($principal !== 'owner_update') {
        $object->submission_id = $object->submission_revision = null;
    }
    if ($principal === 'public_answer') {
        $object->actor_id = null;
    }
    [$potential, $snapshot] = F::filePair([$file]);
    $value = CompletionEnvelope::fromValue($snapshot, $potential, F::limits())->value();
    expect($value->files[0]->source->object)->toEqual($object)
        ->and($value->files[0]->source->object->form_revision)->toBe(2)
        ->and($value->files[0]->source->object->expires_at)->toBe('2026-09-01T08:00:00.000000Z')
        ->and($value->identity->actor_id)->toBe(7)
        ->and($value->identity->original_form_revision)->toBe(4)
        ->and($value->accepted->submission_revision)->toBe(8)
        ->and($value->files[0]->source->adopted_submission_id)->toBe(99)
        ->and($value->files[0]->source)->not->toHaveProperty('public_permission');
})->with([
    ['owner_update', 'upload'], ['owner_create', 'temporary'], ['public_answer', 'upload'],
    ['owner_update', 'signature'], ['owner_create', 'form_asset'],
]);

it('C0-60 refuses new signature adoption without erasing genuine retained signature history', function () {
    $file = F::file(0, 'new_preparation');
    $file->source->object->source_kind = 'signature';
    [$potential, $snapshot] = F::filePair([$file]);
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))
        ->toThrow(CompletionException::class, CompletionFailure::UnsupportedObligation->value);
});

it('C0-61 bounds all selected legacy plus managed occurrences at one hundred and within potential admission', function () {
    $files = [];
    for ($i = 0; $i < 100; $i++) {
        $files[] = $i < 50 ? F::legacyFile($i) : F::file($i);
    }
    [$potential, $snapshot] = F::filePair($files);
    $value = CompletionEnvelope::fromValue($snapshot, $potential, F::limits())->value();
    expect($value->files)->toHaveCount(100)
        ->and($potential->value()->bounds->managed_occurrences)->toBe(50)
        ->and($potential->value()->bounds->file_occurrences)->toBe(100);
    $snapshot->files[] = F::legacyFile(100);
    F::bindFiles($snapshot);
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))
        ->toThrow(CompletionException::class, CompletionFailure::LimitExceeded->value);
    $bounded = $potential->value();
    $bounded->bounds->file_occurrences = 99;
    $smaller = PotentialCompletionAdmission::fromValue($bounded, F::limits());
    $snapshot->files = $files;
    $snapshot->potential_digest = $smaller->digest();
    F::bindFiles($snapshot);
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $smaller, F::limits()))
        ->toThrow(CompletionException::class, CompletionFailure::PotentialExceeded->value);
});

it('C0-62 retains exact original and accepted raw bytes including lawful password token names large numbers and empty shapes', function () {
    [$potential, $snapshot] = F::filePair([F::file()]);
    $reference = $snapshot->files[0]->reference;
    $original = ' { "file":["'.$reference.'"],"password":"token","n":9007199254740993123456789,"empty":{},"list":[] } ';
    $accepted = '{"file":["'.$reference.'"], "password":"new token", "n":9007199254740993123456790,"decimal":1.0,"empty":[],"list":{} }';
    $schema = '{"properties":[{"id":"file","type":"files","name":"password token","saved":{"api_key":"lawful schema data","n":123456789012345678901234567890}}],"removed_properties":[]} ';
    $snapshot->answers_json = $accepted;
    $snapshot->schema_json = $schema;
    $snapshot->file_evidence->original_answers_json = $original;
    $snapshot->file_evidence->original_schema_json = ' '.$schema;
    $snapshot->accepted->document_sha256 = hash('sha256', 'separate native document data');
    F::refreshFileBindings($snapshot);
    $envelope = CompletionEnvelope::fromValue($snapshot, $potential, F::limits());
    $value = $envelope->value();
    expect($value->answers_json)->toBe($accepted)
        ->and($value->file_evidence->original_answers_json)->toBe($original)
        ->and($value->schema_json)->toBe($schema)
        ->and($value->file_evidence->original_schema_json)->toBe(' '.$schema)
        ->and($value->file_evidence->original_answers_sha256)->toBe(hash('sha256', $original))
        ->and($value->accepted->answers_sha256)->toBe(hash('sha256', $accepted))
        ->and($value->accepted->document_sha256)->toBe(hash('sha256', 'separate native document data'))
        ->and(CompletionEnvelope::fromValue($value, $potential, F::limits())->encoded())->toBe($envelope->encoded());
});

it('C0-63 counts exact original raw answer and schema component bytes without truncation', function (string $field, int $maximum) {
    [$potential, $snapshot] = F::filePair([F::file()]);
    $prefix = $field === 'original_answers_json'
        ? '{"file":["'.$snapshot->files[0]->reference.'"],"padding":"'
        : '{"properties":[{"id":"file","type":"files","name":"';
    $suffix = $field === 'original_answers_json' ? '"}' : '"}],"removed_properties":[]}';
    $raw = $prefix.str_repeat('x', $maximum - strlen($prefix) - strlen($suffix)).$suffix;
    $snapshot->file_evidence->{$field} = $raw;
    F::refreshFileBindings($snapshot);
    expect(strlen($raw))->toBe($maximum)
        ->and(CompletionEnvelope::fromValue($snapshot, $potential, F::limits())->value()->file_evidence->{$field})->toBe($raw);
    $snapshot->file_evidence->{$field} = $raw.' ';
    F::refreshFileBindings($snapshot);
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))
        ->toThrow(CompletionException::class, CompletionFailure::LimitExceeded->value);
})->with([['original_answers_json', 1_048_576], ['original_schema_json', 524_288]]);

it('C0-64 includes all additional source snapshots and evidence in the same two MiB aggregate', function () {
    [$potential, $snapshot] = F::filePair([F::file()]);
    $answers = '{"file":["'.$snapshot->files[0]->reference.'"],"padding":"'.str_repeat('x', 700_000).'"}';
    $schema = '{"properties":[{"id":"file","type":"files","name":"'.str_repeat('x', 400_000).'"}],"removed_properties":[]}';
    $snapshot->answers_json = $answers;
    $snapshot->schema_json = $schema;
    $snapshot->file_evidence->original_answers_json = $answers;
    $snapshot->file_evidence->original_schema_json = $schema;
    F::refreshFileBindings($snapshot);
    expect(strlen($answers))->toBeLessThan(CompletionLimits::ANSWER_BYTES)
        ->and(strlen($schema))->toBeLessThan(CompletionLimits::SCHEMA_BYTES)
        ->and(2 * (strlen($answers) + strlen($schema)))->toBeGreaterThan(CompletionLimits::AGGREGATE_BYTES);
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))
        ->toThrow(CompletionException::class, CompletionFailure::LimitExceeded->value);
});

it('C0-65 constrains consumer occurrence selectors to the frozen ordered legacy and managed manifest', function () {
    [$prototype, $snapshot] = F::notificationPair();
    $input = $prototype->value();
    $input->bounds->file_occurrences = 2;
    $input->bounds->managed_occurrences = 1;
    $potential = PotentialCompletionAdmission::fromValue($input, F::limits());
    $snapshot->potential_digest = $potential->digest();
    $snapshot->files = [F::legacyFile(0), F::file(1)];
    $snapshot->effects[0]->file_occurrences = [0, 1];
    F::bindFiles($snapshot);
    expect(CompletionEnvelope::fromValue($snapshot, $potential, F::limits())->value()->effects[0]->file_occurrences)->toBe([0, 1]);
    foreach ([[0, 2], [0, 0], [1, 0]] as $indexes) {
        $snapshot->effects[0]->file_occurrences = $indexes;
        expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))->toThrow(CompletionException::class);
    }
});

it('C0-66 does not turn a large numeric JSON value into a stored filename during slot comparison', function (string $shape) {
    [$potential, $snapshot] = F::filePair([F::legacyFile(0, '900719925474099312345678901234567890')]);
    $file = $snapshot->files[0];
    $file->accepted_slot->container_shape = $shape;
    $file->accepted_slot->entry_key = $shape === 'scalar' ? null : '0';
    $snapshot->answers_json = $shape === 'scalar'
        ? '{"file":900719925474099312345678901234567890}'
        : '{"file":{"0":900719925474099312345678901234567890}}';
    F::refreshFileBindings($snapshot);
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))->toThrow(CompletionException::class);
})->with([['scalar'], ['object']]);

it('C0-67 requires a counted versioned evidence header exactly when selected occurrences exist', function () {
    [$potential, $snapshot] = F::filePair([F::file()]);
    $header = $snapshot->file_evidence;
    $snapshot->file_evidence = null;
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))->toThrow(CompletionException::class);
    $snapshot->file_evidence = $header;
    $snapshot->files = [];
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))->toThrow(CompletionException::class);
    $snapshot->file_evidence = null;
    expect(CompletionEnvelope::fromValue($snapshot, $potential, F::limits())->value()->files)->toBe([]);
});

it('C0-68 keeps the standalone file value closed nonserializable and incapable of issuing authority', function () {
    [, $snapshot] = F::filePair([F::file()]);
    $input = (object) [
        'completion_id' => $snapshot->completion_id, 'identity' => $snapshot->identity,
        'accepted' => $snapshot->accepted, 'deadlines' => $snapshot->deadlines,
        'answers_json' => $snapshot->answers_json, 'schema_json' => $snapshot->schema_json,
        'files' => $snapshot->files, 'file_evidence' => $snapshot->file_evidence,
    ];
    $data = CompletionFileEvidence::fromSnapshot($input);
    expect($data->managedOccurrences)->toBe(1)
        ->and($data->newPreparations)->toBe(0)
        ->and(fn () => json_encode($data, JSON_THROW_ON_ERROR))->toThrow(LogicException::class)
        ->and(fn () => serialize($data))->toThrow(LogicException::class)
        ->and(array_keys($data->__debugInfo()))->toBe(['format_version', 'encoded_bytes']);
    $copy = $data->value();
    $copy->files[0]->source->object->backend_binding = hash('sha256', 'substitute');
    expect($data->value()->files[0]->source->object->backend_binding)->not->toBe($copy->files[0]->source->object->backend_binding);
    $input->authorized = true;
    expect(fn () => CompletionFileEvidence::fromSnapshot($input))->toThrow(CompletionException::class);
});

it('C0-69 reuses the canonical zero-through-sixty-four-MiB object bound without reserving storage', function (int $bytes) {
    $file = F::file();
    $file->source->content->bytes = $bytes;
    $file->source->object->reserved_bytes = max(1, $bytes);
    [$potential, $snapshot] = F::filePair([$file]);
    $value = CompletionEnvelope::fromValue($snapshot, $potential, F::limits())->value();
    expect($value->files[0]->source->content->bytes)->toBe($bytes)
        ->and($value->files[0]->source->object->reserved_bytes)->toBe(max(1, $bytes));
})->with([[0], [67_108_864]]);

it('C0-70 rejects conflicting immutable facts or origin for a reused object or registration identity', function (string $conflict) {
    $first = F::file(0);
    $second = F::file($conflict === 'registration' ? 1 : 0);
    $second->accepted_slot->attachment_index = $second->accepted_slot->entry_key = 1;
    $second->retained_from->attachment_index = $second->retained_from->entry_key = 1;
    if ($conflict === 'content') {
        $second->source->content->digest = hash('sha256', 'conflicting metadata');
    } elseif ($conflict === 'registration') {
        $second->source->registration->id = $first->source->registration->id;
    } elseif ($conflict === 'generation') {
        $object = $second->source->object;
        $object->generation = F::uuid(999);
        $object->path = 'objects/'.$object->id.'/'.$object->generation.'.bin';
        $second->reference = $object->reference = 'native-file:'.$object->id.':'.$object->generation;
        $second->source->registration->path = $object->path;
        $second->source->registration->path_hash = hash('sha256', $object->path);
        $second->source->registration->id = 5999;
        $second->source->key = hash('sha256', "native-file-v1\0".$object->backend_binding."\0".$object->id."\0".$object->generation);
    } else {
        $first = F::file(0, 'new_preparation');
        $second = F::file(0, 'new_preparation');
        $second->origin = 'retained_same_response';
        $second->accepted_slot->attachment_index = $second->accepted_slot->entry_key = 1;
        $second->retained_from = clone $second->accepted_slot;
    }
    [$potential, $snapshot] = F::filePair([$first, $second]);
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))->toThrow(CompletionException::class);
})->with([['content'], ['registration'], ['generation'], ['origin']]);

it('C0-71 enforces exact finite reference disk and object-entry-key byte ceilings', function (string $field, int $maximum) {
    $make = static function (int $length) use ($field): array {
        $text = str_repeat('x', $length);
        $file = F::legacyFile(0, $field === 'reference' ? $text : 'ordinary.txt');
        if ($field === 'disk') {
            $file->source->disk = $text;
            $file->source->key = hash('sha256', $text."\0".$file->source->path);
        }
        [$potential, $snapshot] = F::filePair([$file]);
        if ($field === 'entry_key') {
            $snapshot->answers_json = CompletionLimits::encode((object) ['file' => (object) [$text => $file->reference]]);
            $snapshot->file_evidence->original_answers_json = $snapshot->answers_json;
            $file->accepted_slot->container_shape = 'object';
            $file->accepted_slot->entry_key = $text;
            $file->retained_from = clone $file->accepted_slot;
            F::refreshFileBindings($snapshot);
        }

        return [$potential, $snapshot];
    };
    [$potential, $snapshot] = $make($maximum);
    $value = CompletionEnvelope::fromValue($snapshot, $potential, F::limits())->value()->files[0];
    $actual = match ($field) {
        'reference' => $value->reference,
        'disk' => $value->source->disk,
        'entry_key' => $value->accepted_slot->entry_key,
    };
    expect(strlen($actual))->toBe($maximum);
    [$potential, $snapshot] = $make($maximum + 1);
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))
        ->toThrow(CompletionException::class, CompletionFailure::LimitExceeded->value);
})->with([['reference', 4_096], ['disk', 255], ['entry_key', 1_024]]);

it('C0-72 rejects decoded non-file names with the actual canonical path key and fresh occurrence bindings', function (string $reference, string $name, string $path) {
    $file = F::legacyFile(0, $reference);
    $canonicalPath = FileUploadPathService::getFileUploadPath(23, $file->source->name);
    expect($file->source->name)->toBe($name)
        ->and($canonicalPath)->toBe($path);
    $file->source->path = $canonicalPath;
    $file->source->key = hash('sha256', $file->source->disk."\0".$canonicalPath);
    [$potential, $snapshot] = F::filePair([$file]);
    expect($snapshot->files[0]->reference)->toBe($reference)
        ->and($snapshot->files[0]->source->path)->toBe($path)
        ->and($snapshot->files[0]->source->key)->toBe(hash('sha256', "local\0".$path));
    expect(fn () => CompletionEnvelope::fromValue($snapshot, $potential, F::limits()))
        ->toThrow(CompletionException::class, CompletionFailure::InvalidEnvelope->value);
})->with([
    'raw zero directory' => ['0', '0', 'forms/23/submissions'],
    'encoded zero directory' => ['%30', '0', 'forms/23/submissions'],
    'raw dot' => ['.', '.', 'forms/23/submissions/.'],
    'encoded lower-case dot' => ['%2e', '.', 'forms/23/submissions/.'],
    'encoded upper-case dot' => ['%2E', '.', 'forms/23/submissions/.'],
    'raw dot dot' => ['..', '..', 'forms/23/submissions/..'],
    'encoded dot dot' => ['%2e%2e', '..', 'forms/23/submissions/..'],
    'raw then encoded dot' => ['.%2e', '..', 'forms/23/submissions/..'],
    'encoded then raw dot' => ['%2E.', '..', 'forms/23/submissions/..'],
]);

it('C0-73 preserves ordinary zero-containing and dot-containing names without trimming or repeated decoding', function (string $reference, string $name) {
    [$potential, $snapshot] = F::filePair([F::legacyFile(0, $reference)]);
    $value = CompletionEnvelope::fromValue($snapshot, $potential, F::limits())->value();
    $source = $value->files[0]->source;
    $path = FileUploadPathService::getFileUploadPath(23, $name);
    expect($value->files[0]->reference)->toBe($reference)
        ->and($source->name)->toBe($name)
        ->and($source->path)->toBe($path)
        ->and($source->path)->toBe('forms/23/submissions/'.$name)
        ->and($source->key)->toBe(hash('sha256', "local\0".$path))
        ->and($value->answers_json)->toBe($snapshot->answers_json)
        ->and($value->file_evidence->original_answers_json)->toBe($snapshot->file_evidence->original_answers_json);
})->with([
    ['0.txt', '0.txt'],
    ['%30.txt', '0.txt'],
    ['10.txt', '10.txt'],
    ['%30%30', '00'],
    ['a%30b.txt', 'a0b.txt'],
    ['%200%20', ' 0 '],
    ['+0+', ' 0 '],
    ['%20.%20', ' . '],
    ['..log', '..log'],
    ['%252e', '%2e'],
    ['%2530', '%30'],
    ['...', '...'],
]);
