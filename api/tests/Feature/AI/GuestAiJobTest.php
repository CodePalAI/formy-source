<?php

use App\Jobs\Form\GenerateGuestAiForm;
use App\Jobs\Middleware\AttributesAiUsage;
use App\Jobs\Middleware\GuestAiConcurrency;
use App\Models\AI\AiUsageEvent;
use App\Models\Forms\AI\AiFormCompletion;
use App\Models\Forms\AI\AiGuestSession;
use App\Models\User;
use App\Service\AI\Guest\GuestAiBudget;
use App\Service\AI\Guest\GuestAiConversions;
use App\Service\AI\Guest\GuestAiIdentity;
use App\Service\AI\Guest\GuestAiLimits;
use App\Service\AI\Prompts\Form\GenerateFormLogicPrompt;
use App\Service\AI\Prompts\Form\GenerateFormPrompt;
use App\Service\AI\Usage\AiUsageAttribution;
use App\Service\AI\Usage\AiUsageMeter;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Log\Events\MessageLogged;
use Illuminate\Pipeline\Pipeline;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\ScriptedCompleter;

/*
 * What happens to a guest conversion after it is accepted: the job that reads
 * it - behind everyone else, a few at a time, keeping nothing - and the
 * maintenance that clears whatever it leaves behind.
 */

beforeEach(function () {
    Storage::fake();
    Cache::flush();
    config(['formy.guest_ai.enabled' => true, 'services.openai.api_key' => 'test-key']);
});

/**
 * A guest conversion as GuestAiConversions leaves it: a staged upload, a
 * pending completion, a session, and the day's limits charged.
 *
 * @return array{AiFormCompletion, AiGuestSession, string}
 */
function stagedGuestConversion(int $pages = 2): array
{
    $path = 'tmp/ai-guest/' . \Illuminate\Support\Str::uuid() . '/טופס של ישראל ישראלי.pdf';
    Storage::put($path, DocumentFixtures::pdf($pages));
    $ipKey = GuestAiIdentity::ipKey('203.0.113.7');
    $deviceKey = GuestAiIdentity::deviceKey('device-aaaaaaaaaaaaaaaa');
    $day = now('Asia/Jerusalem')->toDateString();
    app(GuestAiLimits::class)->claim($deviceKey, $ipKey, $day);

    $completion = AiFormCompletion::create([
        'type' => AiFormCompletion::TYPE_FORM,
        'guest' => true,
        'form_prompt' => '',
        'ip' => $ipKey,
        'generation_params' => GuestAiConversions::generationParams(),
        'context' => [
            'attachments' => [['id' => 'a', 'name' => 'טופס של ישראל ישראלי.pdf', 'mime_type' => 'application/pdf', 'size' => 1234, 'path' => $path]],
            'document_units' => $pages,
        ],
    ]);
    $session = AiGuestSession::create([
        'ai_form_completion_id' => $completion->id,
        'token_hash' => hash('sha256', 'token-' . $completion->id),
        'device_hash' => $deviceKey,
        'ip_hash' => $ipKey,
        'consent_version' => '2026-10-17',
        'charged_on' => $day,
        'expires_at' => now()->addMinutes(30),
        'claimable_until' => now()->addMinutes(60),
    ]);

    return [$completion, $session, $path];
}

function guestDeviceCount(): int
{
    return (int) Cache::get('guest-ai:daily:' . now('Asia/Jerusalem')->toDateString() . ':device:' . GuestAiIdentity::deviceKey('device-aaaaaaaaaaaaaaaa'), 0);
}

/**
 * The job, with the model replaced: `$outcome` is the form it returns or the
 * exception it throws.
 */
function scriptedGuestJob(AiFormCompletion $completion, array|\Throwable $outcome): GenerateGuestAiForm
{
    return new class ($completion, $outcome) extends GenerateGuestAiForm {
        public int $prompted = 0;

        public function __construct(AiFormCompletion $completion, private array|\Throwable $outcome)
        {
            parent::__construct($completion);
        }

        protected function generationPrompt(array $params, array $attachments): GenerateFormPrompt
        {
            $this->prompted++;
            $prompt = Mockery::mock(GenerateFormPrompt::class);
            $outcome = $this->outcome;
            $execute = $prompt->shouldReceive('execute');
            $outcome instanceof \Throwable ? $execute->andThrow($outcome) : $execute->andReturn($outcome);
            $prompt->shouldReceive('droppedCopy')->andReturn([]);
            $prompt->shouldReceive('untranslatedCopy')->andReturn([]);
            $prompt->shouldReceive('sanitizer')->andReturn(null);
            $prompt->shouldReceive('importReport')->andReturn(null);

            return $prompt;
        }
    };
}

it('converts the upload and keeps neither the file nor its name', function () {
    [$completion, , $path] = stagedGuestConversion();

    $job = scriptedGuestJob($completion, ['title' => 'טופס הרשמה', 'properties' => [['type' => 'text', 'name' => 'שם מלא']]]);
    $job->handle();
    $completion->refresh();

    expect($completion->status)->toBe(AiFormCompletion::STATUS_COMPLETED)
        ->and(json_decode($completion->result, true)['title'])->toBe('טופס הרשמה')
        ->and(Storage::exists($path))->toBeFalse()
        ->and(Storage::allFiles('tmp/ai-guest'))->toBe([])
        ->and($completion->context['attachments'])->toBe([['mime_type' => 'application/pdf', 'size' => 1234]])
        ->and(json_encode($completion->context, JSON_UNESCAPED_UNICODE))->not->toContain('ישראלי')
        ->and($completion->context['attachments_deleted_at'])->not->toBeNull()
        ->and(Storage::allFiles('ai-attachments'))->toBe([])
        ->and(guestDeviceCount())->toBe(1);
});

it('deletes the upload and gives the guest their conversion back when the read fails', function () {
    [$completion, , $path] = stagedGuestConversion();

    scriptedGuestJob($completion, new RuntimeException('provider exploded'))->handle();
    $completion->refresh();

    expect($completion->status)->toBe(AiFormCompletion::STATUS_FAILED)
        ->and(Storage::exists($path))->toBeFalse()
        ->and(Storage::allFiles())->toBe([])
        ->and($completion->refunded_at)->toBeNull()
        ->and(guestDeviceCount())->toBe(0);

    // The worker reporting the same failure again refunds nothing twice.
    scriptedGuestJob($completion, [])->failed(new RuntimeException('again'));
    expect(guestDeviceCount())->toBe(0);
});

it('does not pay for a result nobody can read any more', function () {
    [$completion, , $path] = stagedGuestConversion();
    $this->travel(31)->minutes();

    $job = scriptedGuestJob($completion, ['title' => 'x', 'properties' => []]);
    $job->handle();

    expect($job->prompted)->toBe(0)
        ->and($completion->fresh()->status)->toBe(AiFormCompletion::STATUS_FAILED)
        ->and($completion->fresh()->error_code)->toBe('guest_expired')
        ->and(Storage::exists($path))->toBeFalse()
        ->and(guestDeviceCount())->toBe(0);
});

it('cleans up after a job the worker gave up on', function () {
    [$completion, , $path] = stagedGuestConversion();

    scriptedGuestJob($completion, [])->failed(new \Illuminate\Queue\MaxAttemptsExceededException('retry window closed'));

    expect($completion->fresh()->status)->toBe(AiFormCompletion::STATUS_FAILED)
        ->and(Storage::exists($path))->toBeFalse()
        ->and(guestDeviceCount())->toBe(0);
});

it('queues a guest conversion behind every author, for no longer than its preview lasts', function () {
    [$completion, $session] = stagedGuestConversion();
    $job = $completion->generationJob();

    expect($job)->toBeInstanceOf(GenerateGuestAiForm::class)
        ->and($job->queue)->toBe('ai-guest')
        ->and($job->timeout)->toBe(300)
        ->and($job->maxExceptions)->toBe(1)
        ->and($job->retryUntil()->getTimestamp())->toBe($session->expires_at->getTimestamp())
        ->and(array_map(fn ($middleware) => $middleware::class, $job->middleware()))->toBe([GuestAiConcurrency::class, AttributesAiUsage::class]);

    $completion->forceFill(['type' => AiFormCompletion::TYPE_FIELDS])->save();
    expect(fn () => $completion->generationJob())->toThrow(LogicException::class);
});

it('records a guest’s calls against the guest budget, not a plan', function () {
    [$completion] = stagedGuestConversion();
    $attribution = AiUsageAttribution::forCompletion($completion);

    expect([$attribution->operation, $attribution->isGuest, $attribution->planTier, $attribution->userId, $attribution->workspaceId])
        ->toBe(['form', true, 'guest', null, null]);
});

it('meters every call of a guest conversion as the guest’s, and never touches the database inside its parallel read', function () {
    config([
        // No page tool: each page of a three-page upload (the most a guest may
        // send) is a part of its own, and the three are read at the same
        // time, each in a fiber. Two pages or fewer are one call.
        'services.openai.document_reading.qpdf_binary' => '',
        'services.openai.document_model' => null,
        'formy.guest_ai.model' => null,
        'formy.guest_ai.logic_pass' => true,
    ]);
    [$completion] = stagedGuestConversion(pages: 3);

    $job = new class ($completion) extends GenerateGuestAiForm {
        /** @var list<bool> for each call to the model, in order: whether it ran inside a fiber */
        public array $calls = [];

        protected function generationPrompt(array $params, array $attachments): GenerateFormPrompt
        {
            $answer = function (ScriptedCompleter $call): array {
                $this->calls[] = Fiber::getCurrent() !== null;
                [$from, $to] = array_map('intval', explode('-', $call->attachmentAttribute('transcribe_pages') ?? '1-3'));
                $questions = array_map(static fn (int $page) => [
                    'type' => 'text',
                    'core' => ['ref' => "page_{$page}", 'name' => "שאלה מעמוד {$page}", 'required' => true],
                ], range($from, $to));

                return ($call->isContinuation() ? [] : ['title' => 'טופס בקשה']) + ['properties' => $questions, 'clarifications' => []];
            };

            // Every completer the reading could use is scripted: nothing here
            // may reach the provider.
            return parent::generationPrompt($params, $attachments)
                ->setGptCompleter(new ScriptedCompleter($answer, \App\Service\AI\Prompts\Prompt::AUTHORING_MODEL))
                ->setCompleterFactory(fn (string $model) => new ScriptedCompleter($answer, $model));
        }

        protected function generateLogic(array $blocks): array
        {
            $completer = new ScriptedCompleter(function (): array {
                $this->calls[] = Fiber::getCurrent() !== null;

                return ['rules' => []];
            }, \App\Service\AI\Prompts\Prompt::AUTHORING_MODEL);

            return (new GenerateFormLogicPrompt($this->completion->form_prompt, $blocks))
                ->setGptCompleter($completer)
                ->execute()['rules'] ?? [];
        }
    };

    $queriesInFibers = [];
    DB::listen(function ($query) use (&$queriesInFibers) {
        if (Fiber::getCurrent() !== null) {
            $queriesInFibers[] = $query->sql;
        }
    });

    app(Pipeline::class)->send($job)->through($job->middleware())->then(fn ($job) => $job->handle());

    $rows = AiUsageEvent::query()->orderBy('id')->get();

    expect($completion->fresh()->status)->toBe(AiFormCompletion::STATUS_COMPLETED)
        // The three pages at once, each in a fiber; then the logic pass, outside one.
        ->and($job->calls)->toBe([true, true, true, false])
        ->and($queriesInFibers)->toBe([])
        ->and($rows->pluck('step')->all())->toBe(['GenerateFormPrompt', 'GenerateFormPrompt', 'GenerateFormPrompt', 'GenerateFormLogicPrompt'])
        ->and($rows->map->only(['ai_form_completion_id', 'operation', 'is_guest', 'plan_tier', 'user_id', 'workspace_id', 'document_units'])->unique()->values()->all())
        ->toBe([[
            'ai_form_completion_id' => $completion->id,
            'operation' => AiFormCompletion::TYPE_FORM,
            'is_guest' => true,
            'plan_tier' => AiUsageAttribution::PLAN_TIER_GUEST,
            'user_id' => null,
            'workspace_id' => null,
            'document_units' => 3,
        ]])
        ->and($rows->whereNull('cost_micros'))->toBeEmpty()
        // What the dollar budget reads is what these calls cost.
        ->and(app(GuestAiBudget::class)->spentTodayMicros())->toBe((int) $rows->sum('cost_micros'))
        ->and(app(AiUsageMeter::class)->current())->toBeNull();
});

it('runs guests on the configured model, and can leave out the logic pass', function () {
    [$completion] = stagedGuestConversion();
    config(['formy.guest_ai.model' => 'gpt-6-luna', 'formy.guest_ai.logic_pass' => false]);

    $job = new class ($completion) extends GenerateGuestAiForm {
        public function prompt(): GenerateFormPrompt
        {
            return $this->generationPrompt([], []);
        }

        public function logic(): array
        {
            return $this->generateLogic([['id' => 'a']]);
        }
    };
    $model = new ReflectionProperty(\App\Service\AI\Prompts\Prompt::class, 'model');

    expect($model->getValue($job->prompt()))->toBe('gpt-6-luna')
        ->and($job->logic())->toBe([]);
});

it('runs a few guest jobs at a time and sends the rest back to the queue', function () {
    config(['formy.guest_ai.concurrency' => 1]);
    $job = new class () {
        public int $timeout = 300;

        public ?int $releasedFor = null;

        public function release($delay = 0): void
        {
            $this->releasedFor = $delay;
        }
    };
    $middleware = new GuestAiConcurrency();
    $ran = 0;

    $held = Cache::lock('guest-ai:slot:1', 360);
    $held->get();
    $middleware->handle($job, function () use (&$ran) {
        $ran++;
    });
    expect($ran)->toBe(0)->and($job->releasedFor)->toBe(GuestAiConcurrency::RELEASE_SECONDS);

    $held->release();
    $middleware->handle($job, function () use (&$ran) {
        $ran++;
    });
    expect($ran)->toBe(1)
        ->and(Cache::lock('guest-ai:slot:1', 10)->get())->toBeTrue();
});

it('clears stale uploads, stalled conversions and unclaimed results on schedule', function () {
    [$old, , $oldPath] = stagedGuestConversion();
    [$fresh, , $freshPath] = stagedGuestConversion();
    [$claimed, $claimedSession] = stagedGuestConversion();
    $claimed->update(['status' => AiFormCompletion::STATUS_COMPLETED, 'result' => ['title' => 'שלי']]);
    $claimedSession->update(['claimed_at' => now(), 'claimed_by_user_id' => User::factory()->create()->id]);
    touch(Storage::path($oldPath), now()->subMinutes(45)->getTimestamp());
    $old->forceFill(['created_at' => now()->subMinutes(50)])->save();

    $this->artisan('formy:guest-ai-maintain')->assertSuccessful();

    expect(Storage::exists($oldPath))->toBeFalse()
        ->and(Storage::exists($freshPath))->toBeTrue()
        ->and($old->fresh()->status)->toBe(AiFormCompletion::STATUS_FAILED)
        ->and($old->fresh()->error_code)->toBe('guest_expired')
        ->and($fresh->fresh()->status)->toBe(AiFormCompletion::STATUS_PENDING)
        ->and(AiGuestSession::count())->toBe(3);

    // An hour on, every claim window has closed.
    $this->travel(61)->minutes();
    $this->artisan('formy:guest-ai-maintain')->assertSuccessful();

    expect(AiGuestSession::count())->toBe(0)
        ->and($fresh->fresh()->only(['result', 'context', 'generation_params', 'form_prompt', 'ip']))
        ->toBe(['result' => null, 'context' => null, 'generation_params' => null, 'form_prompt' => '', 'ip' => ''])
        ->and(json_decode($claimed->fresh()->result, true))->toBe(['title' => 'שלי']);
});

it('deletes what an unclaimed conversion leaves once its retention ends, and nothing else', function () {
    config(['formy.guest_ai.record_retention_days' => 30]);
    [$unclaimed] = stagedGuestConversion();
    [$claimed, $claimedSession] = stagedGuestConversion();
    $owner = User::factory()->create();
    $claimed->forceFill(['status' => AiFormCompletion::STATUS_COMPLETED, 'user_id' => $owner->id, 'ip' => ''])->save();
    $claimedSession->update(['claimed_at' => now(), 'claimed_by_user_id' => $owner->id]);
    // An author's completion with no owner left is not the guest maintenance's to delete.
    $authored = AiFormCompletion::create(['type' => AiFormCompletion::TYPE_FORM, 'form_prompt' => 'טופס הרשמה', 'ip' => '']);
    AiUsageEvent::query()->insert(['ai_form_completion_id' => $unclaimed->id, 'operation' => 'form', 'is_guest' => true, 'model' => 'gpt-6.1-sol', 'outcome' => AiUsageEvent::OUTCOME_OK, 'duration_ms' => 1, 'cost_micros' => 300_000, 'created_at' => now()]);

    $this->travel(29)->days();
    $this->artisan('formy:guest-ai-maintain')->assertSuccessful();

    expect(AiGuestSession::count())->toBe(0)
        ->and($unclaimed->fresh())->not->toBeNull();

    $this->travel(2)->days();
    $this->artisan('formy:guest-ai-maintain')->assertSuccessful();

    expect($unclaimed->fresh())->toBeNull()
        ->and($claimed->fresh()?->user_id)->toBe($owner->id)
        ->and($authored->fresh())->not->toBeNull()
        ->and(AiUsageEvent::query()->where('ai_form_completion_id', $unclaimed->id)->count())->toBe(1);
});

it('keeps a guest record as long as the usage log by default', function () {
    expect(config('formy.guest_ai.record_retention_days'))->toBe(395)
        ->and(config('ai_usage.retention_days'))->toBe(395);
});

it('raises the budget alert once a day from the schedule', function () {
    config(['formy.guest_ai.daily_conversions' => 0]);
    $lines = new ArrayObject();
    Log::listen(fn (MessageLogged $event) => $lines->append($event));

    $this->artisan('formy:guest-ai-maintain')->assertSuccessful();
    $this->artisan('formy:guest-ai-maintain')->assertSuccessful();

    expect(collect($lines->getArrayCopy())->where('message', 'GuestAiBudgetExhausted'))->toHaveCount(1);
});

it('maintains the converter every five minutes, under the watchdog', function () {
    $events = collect(app(Schedule::class)->events())
        ->filter(fn ($event) => str_contains((string) $event->command, 'formy:guest-ai-maintain'));

    expect($events)->toHaveCount(1)
        ->and($events->first()->expression)->toBe('*/5 * * * *')
        ->and($events->first()->withoutOverlapping)->toBeTrue();
});
