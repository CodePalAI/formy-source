<?php

use App\Events\Forms\FormSubmitted;
use App\Jobs\Form\StoreFormSubmissionJob;
use App\Listeners\Signature\ApplySignatureSealListener;
use App\Models\Forms\FormSubmission;
use App\Exceptions\SubmissionRevisionException;
use App\Services\Signature\Seal\SealProvider;
use App\Services\Signature\Seal\SealResult;
use App\Services\Signature\Seal\SignatureSealService;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Str;

/**
 * Seal-provider metadata only. Synthetic results do not represent a
 * cryptographically validated artifact or a certified human signature.
 */

beforeEach(function () {
    config(['signature.seal.enabled' => false, 'signature.seal.driver' => 'null']);
});

$signedSubmission = function ($test) {
    Event::fake([FormSubmitted::class]);
    $user = $test->actingAsUser();
    $workspace = $test->createUserWorkspace($user);
    $sigId = 'sig_' . Str::uuid()->toString();
    $form = $test->createForm($user, $workspace, [
        'properties' => [['id' => $sigId, 'type' => 'signature', 'name' => 'Signature']],
    ]);
    $job = new StoreFormSubmissionJob($form, [$sigId => \Tests\Helpers\SignatureFixtures::png()]);
    $job->handle();

    return FormSubmission::findOrFail($job->getSubmissionId());
};

function fakeSealProvider(string $name = 'test-seal'): SealProvider
{
    return new class ($name) implements SealProvider {
        public function __construct(private string $name)
        {
        }

        public function name(): string
        {
            return $this->name;
        }

        public function seal(FormSubmission $submission): SealResult
        {
            return SealResult::sealed($this->name, 'test-receipt-' . $submission->id, '2026-09-01T12:00:00Z');
        }
    };
}

it('appends only provider-reported metadata and preserves the original evidence', function () use ($signedSubmission) {
    $submission = $signedSubmission($this);
    $original = $submission->meta;

    $seal = (new SignatureSealService(fakeSealProvider()))->apply($submission);

    expect($seal)->toBe([
        'status' => 'sealed',
        'provider' => 'test-seal',
        'sealed_at' => '2026-09-01T12:00:00Z',
        'reference' => 'test-receipt-' . $submission->id,
    ]);
    $stored = $submission->fresh()->meta;
    expect($stored['signature_evidence']['seal'])->toBe($seal);
    unset($stored['signature_evidence']['seal']);
    expect($stored)->toBe($original);
});

it('does not call a provider again after completion even with a stale model', function (bool $stale) use ($signedSubmission) {
    $submission = $signedSubmission($this);
    $previouslyLoaded = $submission->fresh();
    $first = (new SignatureSealService(fakeSealProvider('first')))->apply($submission);
    $original = $submission->fresh()->meta;

    $provider = Mockery::mock(SealProvider::class);
    $provider->shouldNotReceive('name');
    $provider->shouldNotReceive('seal');
    $candidate = $stale ? $previouslyLoaded : $submission->fresh();

    expect((new SignatureSealService($provider))->apply($candidate))->toBe($first);
    expect($candidate->meta)->toBe($original);
    expect($submission->fresh()->meta)->toBe($original);
})->with(['fresh model' => [false], 'stale model' => [true]]);

it('does not seal an unsigned submission', function () {
    Event::fake([FormSubmitted::class]);
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $nameId = 'name_' . Str::uuid()->toString();
    $form = $this->createForm($user, $workspace, [
        'properties' => [['id' => $nameId, 'type' => 'text', 'name' => 'Name']],
    ]);
    $job = new StoreFormSubmissionJob($form, [$nameId => 'Jane']);
    $job->handle();
    $submission = FormSubmission::findOrFail($job->getSubmissionId());

    $provider = Mockery::mock(SealProvider::class);
    $provider->shouldNotReceive('name');
    $provider->shouldNotReceive('seal');

    expect((new SignatureSealService($provider))->apply($submission))->toBeNull();
});

it('does not call a provider when the original evidence is missing', function () use ($signedSubmission) {
    $submission = $signedSubmission($this);
    $meta = $submission->meta;
    unset($meta['signature_evidence']);
    $submission->update(['meta' => $meta]);
    $provider = Mockery::mock(SealProvider::class);
    $provider->shouldNotReceive('name');
    $provider->shouldNotReceive('seal');

    expect((new SignatureSealService($provider))->apply($submission))->toBeNull();
    expect($submission->fresh()->meta)->toBe($meta);
});

it('listener stays inert when sealing is disabled even with an unsupported driver', function () use ($signedSubmission) {
    config(['signature.seal.enabled' => false, 'signature.seal.driver' => 'unimplemented-provider']);
    $submission = $signedSubmission($this);
    $original = $submission->meta;

    app(ApplySignatureSealListener::class)
        ->handle(new FormSubmitted($submission->form, ['submission_id' => $submission->id]));

    expect(app(SealProvider::class)->name())->toBe('null');
    expect($submission->fresh()->is_signed)->toBeTrue();
    expect($submission->fresh()->meta)->toBe($original);
    expect($original['signature_evidence'])->not->toHaveKey('seal');
});

it('surfaces unsupported enabled drivers without recording a skipped or completed result', function (mixed $driver) use ($signedSubmission) {
    $submission = $signedSubmission($this);
    $original = $submission->meta;
    config(['signature.seal.enabled' => true, 'signature.seal.driver' => $driver]);

    expect(fn () => app(ApplySignatureSealListener::class)
        ->handle(new FormSubmitted($submission->form, ['submission_id' => $submission->id])))
        ->toThrow(InvalidArgumentException::class, 'Unsupported FORMY_SIGNATURE_SEAL_DRIVER value.');

    expect($submission->fresh()->meta)->toBe($original);
})->with([
    'unimplemented provider' => ['unimplemented-provider'],
    'empty driver' => [''],
    'invalid driver type' => [false],
]);

it('listener records only skipped when enabled with the explicit null driver', function (?string $driver) use ($signedSubmission) {
    config(['signature.seal.enabled' => true, 'signature.seal.driver' => $driver]);
    $submission = $signedSubmission($this);
    $original = $submission->meta;

    app(ApplySignatureSealListener::class)
        ->handle(new FormSubmitted($submission->form, ['submission_id' => $submission->id]));

    $expected = $original;
    $expected['signature_evidence']['seal'] = ['status' => 'skipped', 'provider' => 'null'];
    expect($submission->fresh()->meta)->toBe($expected);
})->with(['string null' => ['null'], 'dotenv null' => [null]]);

it('rejects malformed reports before changing any evidence', function (array $overrides) use ($signedSubmission) {
    $submission = $signedSubmission($this);
    $original = $submission->meta;
    $values = array_replace([
        'status' => 'sealed',
        'provider' => 'test-seal',
        'sealedAt' => '2026-09-01T12:00:00Z',
        'reference' => 'test-receipt',
    ], $overrides);
    $provider = Mockery::mock(SealProvider::class);
    $provider->shouldReceive('name')->once()->andReturn('test-seal');
    $provider->shouldReceive('seal')->once()->andReturnUsing(fn () => new SealResult(...$values));

    expect(fn () => (new SignatureSealService($provider))->apply($submission))
        ->toThrow(InvalidArgumentException::class);
    expect($submission->fresh()->meta)->toBe($original);
})->with([
    'unknown status' => [['status' => 'success']],
    'missing reference' => [['reference' => null]],
    'missing timestamp' => [['sealedAt' => null]],
    'unparseable timestamp' => [['sealedAt' => 'not-a-provider-timestamp']],
]);

it('rejects reports attributed to a different provider without replacing earlier evidence', function () use ($signedSubmission) {
    $submission = $signedSubmission($this);
    $meta = $submission->meta;
    $meta['signature_evidence']['seal'] = SealResult::pending('test-seal', 'test-request')->toArray();
    $submission->meta = $meta;
    $submission->save();
    $original = $submission->fresh()->meta;
    $provider = Mockery::mock(SealProvider::class);
    $provider->shouldReceive('name')->once()->andReturn('test-seal');
    $provider->shouldReceive('seal')->once()
        ->andReturn(SealResult::sealed('different-provider', 'test-receipt', '2026-09-01T12:00:00Z'));

    expect(fn () => (new SignatureSealService($provider))->apply($submission))
        ->toThrow(UnexpectedValueException::class, 'Seal result provider does not match the configured provider.');
    expect($submission->fresh()->meta)->toBe($original);
});

it('propagates provider failures without fabricating fallback metadata', function () use ($signedSubmission) {
    $submission = $signedSubmission($this);
    $original = $submission->meta;
    $provider = Mockery::mock(SealProvider::class);
    $provider->shouldReceive('name')->once()->andReturn('test-seal');
    $provider->shouldReceive('seal')->once()->andThrow(new RuntimeException('Synthetic provider unavailable.'));

    expect(fn () => (new SignatureSealService($provider))->apply($submission))
        ->toThrow(RuntimeException::class, 'Synthetic provider unavailable.');
    expect($submission->fresh()->meta)->toBe($original);
});

it('allows retrying pending and failed reports without altering the original evidence', function (string $status) use ($signedSubmission) {
    $submission = $signedSubmission($this);
    $original = $submission->meta;
    $outcome = $status === 'pending'
        ? SealResult::pending('test-seal', 'test-request')
        : SealResult::failed('test-seal', 'test-error');
    $provider = Mockery::mock(SealProvider::class);
    $provider->shouldReceive('name')->once()->andReturn('test-seal');
    $provider->shouldReceive('seal')->once()->andReturn($outcome);

    expect((new SignatureSealService($provider))->apply($submission))->toBe($outcome->toArray());
    expect($submission->fresh()->meta['signature_evidence']['seal'])->not->toHaveKey('sealed_at');
    $completed = (new SignatureSealService(fakeSealProvider()))->apply($submission);

    $expected = $original;
    $expected['signature_evidence']['seal'] = $completed;
    expect($completed['status'])->toBe('sealed');
    expect($submission->fresh()->meta)->toEqual($expected);
})->with(['pending', 'failed']);

it('refuses stale seal writes when unrelated metadata was written while the provider is responding', function () use ($signedSubmission) {
    $submission = $signedSubmission($this);
    $concurrentMeta = null;
    $provider = Mockery::mock(SealProvider::class);
    $provider->shouldReceive('name')->once()->andReturn('test-seal');
    $provider->shouldReceive('seal')->once()->andReturnUsing(function () use ($submission, &$concurrentMeta) {
        $concurrent = $submission->fresh();
        $concurrentMeta = $concurrent->meta;
        $concurrentMeta['another_worker'] = ['test-reference' => 'preserved'];
        $concurrent->meta = $concurrentMeta;
        $concurrent->save();

        return SealResult::sealed('test-seal', 'test-receipt', '2026-09-01T12:00:00Z');
    });

    expect(fn () => (new SignatureSealService($provider))->apply($submission))
        ->toThrow(SubmissionRevisionException::class, 'This response changed elsewhere.');
    expect($submission->fresh()->meta)->toBe($concurrentMeta);
    expect($concurrentMeta['signature_evidence'])->not->toHaveKey('seal');
});

it('refuses to attach a report if the signed evidence changed during the provider request', function () use ($signedSubmission) {
    $submission = $signedSubmission($this);
    $concurrentMeta = null;
    $provider = Mockery::mock(SealProvider::class);
    $provider->shouldReceive('name')->once()->andReturn('test-seal');
    $provider->shouldReceive('seal')->once()->andReturnUsing(function () use ($submission, &$concurrentMeta) {
        $concurrent = $submission->fresh();
        $concurrentMeta = $concurrent->meta;
        $concurrentMeta['signature_evidence']['signed_at'] = '2026-09-02T12:00:00Z';
        $concurrent->meta = $concurrentMeta;
        $concurrent->save();

        return SealResult::sealed('test-seal', 'test-receipt', '2026-09-01T12:00:00Z');
    });

    expect(fn () => (new SignatureSealService($provider))->apply($submission))
        ->toThrow(SubmissionRevisionException::class, 'This response changed elsewhere.');
    expect($submission->fresh()->meta)->toBe($concurrentMeta);
    expect($concurrentMeta['signature_evidence'])->not->toHaveKey('seal');
});

it('refuses to recreate evidence removed during the provider request', function () use ($signedSubmission) {
    $submission = $signedSubmission($this);
    $concurrentMeta = null;
    $provider = Mockery::mock(SealProvider::class);
    $provider->shouldReceive('name')->once()->andReturn('test-seal');
    $provider->shouldReceive('seal')->once()->andReturnUsing(function () use ($submission, &$concurrentMeta) {
        $concurrent = $submission->fresh();
        $concurrentMeta = $concurrent->meta;
        unset($concurrentMeta['signature_evidence']);
        $concurrent->meta = $concurrentMeta;
        $concurrent->save();

        return SealResult::sealed('test-seal', 'test-receipt', '2026-09-01T12:00:00Z');
    });

    expect(fn () => (new SignatureSealService($provider))->apply($submission))
        ->toThrow(SubmissionRevisionException::class, 'This response changed elsewhere.');
    expect($submission->fresh()->meta)->toBe($concurrentMeta);
});

it('refuses to attach a report if the submission is no longer signed', function () use ($signedSubmission) {
    $submission = $signedSubmission($this);
    $original = $submission->meta;
    $provider = Mockery::mock(SealProvider::class);
    $provider->shouldReceive('name')->once()->andReturn('test-seal');
    $provider->shouldReceive('seal')->once()->andReturnUsing(function () use ($submission) {
        $submission->fresh()->update(['is_signed' => false]);

        return SealResult::sealed('test-seal', 'test-receipt', '2026-09-01T12:00:00Z');
    });

    expect(fn () => (new SignatureSealService($provider))->apply($submission))
        ->toThrow(SubmissionRevisionException::class, 'This response changed elsewhere.');
    expect($submission->fresh()->meta)->toBe($original);
    expect($submission->fresh()->is_signed)->toBeFalse();
});

it('keeps a completed report recorded by a competing worker instead of overwriting it', function () use ($signedSubmission) {
    $submission = $signedSubmission($this);
    $winner = null;
    $provider = Mockery::mock(SealProvider::class);
    $provider->shouldReceive('name')->once()->andReturn('test-seal');
    $provider->shouldReceive('seal')->once()->andReturnUsing(function () use ($submission, &$winner) {
        $winner = (new SignatureSealService(fakeSealProvider('winning-provider')))->apply($submission->fresh());

        return SealResult::sealed('test-seal', 'late-test-receipt', '2026-09-01T12:00:00Z');
    });

    $result = (new SignatureSealService($provider))->apply($submission);
    expect($result)->toBe($winner);
    expect($submission->meta['signature_evidence']['seal'])->toBe($winner);
    expect($submission->fresh()->meta['signature_evidence']['seal'])->toBe($winner);
});
