<?php

namespace Tests\Postgres;

use App\Service\AI\Usage\AiUsageAttribution;
use App\Service\AI\Usage\AiUsageMeter;
use App\Service\OpenAi\ConcurrentRequests;
use App\Service\OpenAi\GptCompleter;
use GuzzleHttp\Handler\MockHandler;
use GuzzleHttp\HandlerStack;
use GuzzleHttp\Psr7\Response;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Database\QueryException;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Bootstrap\HandleExceptions;
use Illuminate\Log\Events\MessageLogged;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Schema;
use PHPUnit\Framework\TestCase;
use ReflectionProperty;

/**
 * Postgres aborts a transaction at its first failed statement: every statement
 * after it fails, and COMMIT quietly rolls back, even when PHP caught the
 * error. AI requests run inside transactions - studio:eval runs each case in
 * one - so the usage log's write must never be that statement.
 *
 * Rows a race kept - calls made inside ConcurrentRequests fibers - are written
 * after it, by the same savepoint, and go with the transaction they were
 * recorded in.
 *
 * Run by the migrations job against its freshly migrated database. Each test
 * removes what it wrote.
 */
class AiUsageTransactionIsolationTest extends TestCase
{
    private const PROBE = 'ai_usage_isolation_probe';

    /** No user has this id, so a usage row naming it fails its foreign key. */
    private const MISSING_USER = 2_147_483_000;

    private ?Application $app = null;

    private ?int $lastEventId = null;

    protected function setUp(): void
    {
        parent::setUp();

        $this->app = require __DIR__.'/../../bootstrap/app.php';
        $this->app->make(Kernel::class)->bootstrap();
        $this->assertSame('pgsql', DB::connection()->getDriverName());

        Schema::dropIfExists(self::PROBE);
        Schema::create(self::PROBE, function (Blueprint $table) {
            $table->id();
            $table->string('step');
        });
        $this->lastEventId = (int) DB::table('ai_usage_events')->max('id');
        // The meter logs its first failure in a process only.
        (new ReflectionProperty(AiUsageMeter::class, 'failureLogged'))->setValue(null, false);
    }

    protected function tearDown(): void
    {
        try {
            if ($this->app !== null) {
                while (DB::transactionLevel() > 0) {
                    DB::rollBack();
                }
                if (DB::connection()->getPdo()->inTransaction()) {
                    DB::connection()->getPdo()->exec('ROLLBACK');
                }
                Schema::dropIfExists(self::PROBE);
                if ($this->lastEventId !== null) {
                    DB::table('ai_usage_events')->where('id', '>', $this->lastEventId)->delete();
                }
            }
        } finally {
            $this->app?->flush();
            HandleExceptions::flushState($this);
            parent::tearDown();
        }
    }

    public function test_postgres_refuses_everything_after_a_failed_statement(): void
    {
        DB::beginTransaction();

        try {
            DB::statement('SELECT 1 / 0');
            $this->fail('Dividing by zero should have failed.');
        } catch (QueryException $exception) {
            $this->assertSame('22012', $exception->errorInfo[0] ?? null);
        }

        try {
            DB::table(self::PROBE)->insert(['step' => 'after the failure']);
            $this->fail('Postgres should refuse every statement after a failed one.');
        } catch (QueryException $exception) {
            $this->assertSame('25P02', $exception->errorInfo[0] ?? null);
        }
    }

    public function test_a_usage_write_that_fails_inside_a_transaction_leaves_it_to_commit(): void
    {
        $logged = $this->usageFailuresLogged();

        DB::beginTransaction();
        DB::table(self::PROBE)->insert(['step' => 'before the request']);
        $answer = $this->complete(userId: self::MISSING_USER);
        DB::table(self::PROBE)->insert(['step' => 'after the request']);
        DB::commit();

        $this->assertSame('שלום', $answer);
        $this->assertSame(['before the request', 'after the request'], $this->probeSteps());
        $this->assertSame(0, $this->eventsWritten());
        // The write was attempted, failed its foreign key, and was dropped.
        $this->assertSame([QueryException::class], $logged->getArrayCopy());
    }

    public function test_a_bare_begin_gets_the_same_protection(): void
    {
        $pdo = DB::connection()->getPdo();

        $pdo->exec('BEGIN');
        DB::table(self::PROBE)->insert(['step' => 'before the request']);
        $answer = $this->complete(userId: self::MISSING_USER);
        DB::table(self::PROBE)->insert(['step' => 'after the request']);
        $pdo->exec('COMMIT');

        $this->assertSame('שלום', $answer);
        $this->assertSame(['before the request', 'after the request'], $this->probeSteps());
        $this->assertSame(0, $this->eventsWritten());
    }

    public function test_a_usage_row_commits_and_rolls_back_with_the_callers_work(): void
    {
        DB::beginTransaction();
        $this->complete();
        DB::rollBack();
        $this->assertSame(0, $this->eventsWritten());

        DB::transaction(fn () => $this->complete());
        $this->assertSame(1, $this->eventsWritten());

        $this->complete();
        $this->assertSame(2, $this->eventsWritten());
    }

    public function test_rows_a_race_kept_are_written_after_it_and_never_abort_the_callers_transaction(): void
    {
        $logged = $this->usageFailuresLogged();
        $race = fn () => array_column(ConcurrentRequests::run(['a' => fn () => $this->answer(), 'b' => fn () => $this->answer()]), 'value');

        // Written when the job's attribution ends, inside the caller's transaction, and refused there.
        DB::beginTransaction();
        DB::table(self::PROBE)->insert(['step' => 'before the race']);
        $answers = app(AiUsageMeter::class)->within(new AiUsageAttribution(AiUsageAttribution::OPERATION_STUDIO, userId: self::MISSING_USER), $race);
        DB::table(self::PROBE)->insert(['step' => 'after the race']);
        DB::commit();

        $this->assertSame(['שלום', 'שלום'], $answers);
        $this->assertSame(['before the race', 'after the race'], $this->probeSteps());
        $this->assertSame(0, $this->eventsWritten());
        $this->assertSame([QueryException::class], $logged->getArrayCopy());

        // Kept rows go with the transaction they were recorded in, written or not yet.
        DB::beginTransaction();
        $race();
        DB::rollBack();
        app(AiUsageMeter::class)->flush();
        $this->assertSame(0, $this->eventsWritten());

        DB::transaction(fn () => app(AiUsageMeter::class)->within(new AiUsageAttribution(AiUsageAttribution::OPERATION_STUDIO), $race));
        $this->assertSame(2, $this->eventsWritten());
    }

    /**
     * One chat completion through the real completer, with the provider
     * scripted, attributed to `$userId`.
     */
    private function complete(?int $userId = null): string
    {
        return app(AiUsageMeter::class)->within(
            new AiUsageAttribution(AiUsageAttribution::OPERATION_STUDIO, userId: $userId),
            fn () => $this->answer(),
        );
    }

    /** One chat completion through the real completer, with the provider scripted. */
    private function answer(): string
    {
        $responses = new MockHandler([new Response(200, ['Content-Type' => 'application/json'], json_encode([
            'id' => 'chatcmpl-isolation',
            'object' => 'chat.completion',
            'created' => 1,
            'model' => 'gpt-6.1-sol-2026-09-15',
            'choices' => [[
                'index' => 0,
                'message' => ['role' => 'assistant', 'content' => 'שלום', 'refusal' => null],
                'finish_reason' => 'stop',
            ]],
            'usage' => ['prompt_tokens' => 10, 'completion_tokens' => 2, 'total_tokens' => 12],
        ], JSON_THROW_ON_ERROR))]);

        $completer = new class ($responses) extends GptCompleter {
            public function __construct(private MockHandler $responses)
            {
                parent::__construct('gpt-6.1-sol', 'test-key');
            }

            protected function createHttpHandler(): HandlerStack
            {
                return HandlerStack::create($this->responses);
            }
        };

        return $completer->doesNotExpectJson()->completeChat([['role' => 'user', 'content' => 'שלום?']])->getString();
    }

    /**
     * @return \ArrayObject<int, string> the exception class of each usage write the meter dropped
     */
    private function usageFailuresLogged(): \ArrayObject
    {
        $logged = new \ArrayObject();
        Event::listen(MessageLogged::class, function (MessageLogged $event) use ($logged): void {
            if ($event->message === 'AI usage could not be recorded') {
                $logged->append($event->context['exception_class'] ?? null);
            }
        });

        return $logged;
    }

    /** @return list<string> */
    private function probeSteps(): array
    {
        return DB::table(self::PROBE)->orderBy('id')->pluck('step')->all();
    }

    private function eventsWritten(): int
    {
        return DB::table('ai_usage_events')->where('id', '>', $this->lastEventId)->count();
    }
}
