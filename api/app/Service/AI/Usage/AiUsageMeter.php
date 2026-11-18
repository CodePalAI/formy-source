<?php

namespace App\Service\AI\Usage;

use App\Models\AI\AiUsageEvent;
use Fiber;
use Illuminate\Container\Container;
use Illuminate\Database\Connection;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Writes one `ai_usage_events` row for every attempt at a provider request.
 *
 * Nothing recorded the tokens an AI request used, so what the AI costs - per
 * form, per page of a scanned document, per plan - could only be estimated.
 * GptCompleter reports each attempt here; the job running it says, through
 * {@see within()}, which completion and account it belongs to.
 *
 * What a row holds is decided by its columns, and none of them can hold a
 * prompt, an answer, a file name or anything read from a file: counts, model
 * and tier names, ids, an outcome and a duration.
 *
 * Bound as a scoped instance, so the attribution of one queued job never
 * reaches the next one the worker runs.
 *
 * Recording must never change what a request returns or throws. A row that
 * cannot be written is dropped, and the first such failure in a process is
 * logged - once, so a missing table does not log on every call. Nor may it
 * change the caller's database transaction: see {@see write()}.
 *
 * Nor may it slow a request that runs alongside others. A call made inside a
 * fiber - a task of ConcurrentRequests: a leg of a hedged Studio call, a part
 * of a document read in parallel - never touches the database there. Its row
 * is built where the call ends, the losing leg of a race included, and kept;
 * the race settles at its first answer, and the kept rows are written once
 * it is over, outside every fiber, with the transaction they were recorded
 * in. See {@see flush()} and {@see transactionEnded()}. A job its timeout
 * stops mid-race writes them as it is stopped: {@see flushBeforeExit()}.
 */
final class AiUsageMeter
{
    private const SAVEPOINT = 'formy_ai_usage';

    /** Rows per INSERT, well inside SQLite's 999 bound parameters. */
    private const ROWS_PER_INSERT = 25;

    /** @var list<AiUsageAttribution> */
    private array $scopes = [];

    /**
     * Rows recorded inside a fiber, waiting to be written outside one, each
     * with the depth of the transaction that was open when it was recorded.
     *
     * @var list<array{row: array<string, mixed>, depth: int}>
     */
    private array $kept = [];

    private static bool $failureLogged = false;

    /**
     * The meter for the running request or job, or null where there is no
     * application to record into - the unit tests that drive a completer bare.
     */
    public static function instance(): ?self
    {
        try {
            $container = Container::getInstance();

            return $container->bound(self::class) ? $container->make(self::class) : null;
        } catch (Throwable) {
            return null;
        }
    }

    /**
     * Run `$callback` with every call it makes attributed to `$attribution`.
     */
    public function within(AiUsageAttribution $attribution, callable $callback): mixed
    {
        $this->scopes[] = $attribution;

        try {
            return $callback();
        } finally {
            array_pop($this->scopes);
            // The job is done: what its concurrent calls left is written now.
            $this->flush();
        }
    }

    public function current(): ?AiUsageAttribution
    {
        return $this->scopes === [] ? null : $this->scopes[array_key_last($this->scopes)];
    }

    /**
     * How many pages, slices or stretches of text the running job is sending,
     * once its reading plan is known.
     */
    public static function noteDocumentUnits(int $units): void
    {
        $scope = self::instance()?->current();

        if ($scope !== null) {
            $scope->documentUnits = max(0, $units);
        }
    }

    /**
     * The running job's reading plan is known: record its size, and when the
     * job rides on an enterprise contract charge, raise that charge to the
     * capped plan's reading weight: PDF pages, approximate text chunks and
     * image tiles, using the contract's configured base and extra-unit weights.
     *
     * @throws \App\Exceptions\PlanLimitException when the extra reading units do not fit the
     *                                            organisation's pool
     */
    public static function documentPlanned(int $units): void
    {
        self::noteDocumentUnits($units);

        $scope = self::instance()?->current();

        if ($scope?->ledgerKey !== null && $scope->enterpriseContractId !== null) {
            app(\App\Service\Enterprise\EnterpriseAiQuota::class)->topUpDocument($scope->ledgerKey, max(0, $units));
        }
    }

    public function record(AiUsageAttempt $attempt): void
    {
        try {
            if (! config('ai_usage.enabled', true)) {
                return;
            }

            $row = $this->row($attempt);

            if (Fiber::getCurrent() !== null) {
                $this->kept[] = ['row' => $row, 'depth' => self::connection()->transactionLevel()];

                return;
            }

            self::write([...$this->takeWritable(), $row]);
        } catch (Throwable $exception) {
            self::failed($exception);
        }
    }

    /**
     * Write the rows kept from inside fibers.
     *
     * Called outside every fiber: as every ConcurrentRequests race ends, once
     * its tasks are over and the losers' rows are kept too; by the next call
     * recorded outside one; when a job's attribution ends; and when a queued
     * job, a request or a command ends. Never from inside a fiber, where one
     * task's database work could interleave with another's: there it does
     * nothing.
     */
    public function flush(): void
    {
        if (Fiber::getCurrent() !== null) {
            return;
        }

        $this->writeKept();
    }

    /**
     * Write the rows kept from inside fibers, wherever this runs.
     *
     * For a job its timeout stops. The queue worker fails it and kills the
     * process from a signal handler, which runs wherever the job was - often
     * inside a fiber, waiting on the provider - so {@see flush()} would wait
     * for a moment outside one that never comes, and the rows of the calls
     * the job had made would die with the process. No task resumes after the
     * handler, so nothing can interleave with this write; and it runs
     * between two statements, never inside one.
     */
    public function flushBeforeExit(): void
    {
        $this->writeKept();
    }

    /** Never throws; at most once per row - a row is taken before it is written. */
    private function writeKept(): void
    {
        if ($this->kept === []) {
            return;
        }

        try {
            $rows = $this->takeWritable();

            if ($rows !== []) {
                self::write($rows);
            }
        } catch (Throwable $exception) {
            self::failed($exception);
        }
    }

    /**
     * A kept row goes with the transaction it was recorded in, as a row
     * written there would have: a rollback discards it, a commit hands it to
     * the transaction around that one, or to none.
     */
    public function transactionEnded(Connection $connection, bool $rolledBack): void
    {
        try {
            if ($this->kept === [] || $connection->getName() !== self::connection()->getName()) {
                return;
            }

            $level = $connection->transactionLevel();
            $kept = [];

            foreach ($this->kept as $entry) {
                if ($entry['depth'] <= $level) {
                    $kept[] = $entry;
                } elseif (! $rolledBack) {
                    $kept[] = ['row' => $entry['row'], 'depth' => $level];
                }
            }

            $this->kept = $kept;
        } catch (Throwable $exception) {
            self::failed($exception);
        }
    }

    /**
     * The kept rows that may be written now: those recorded at the depth of
     * the transaction open now. One kept while fewer transactions were open
     * waits until they have closed, so that it never joins work it was not
     * part of, nor is undone with it.
     *
     * @return list<array<string, mixed>>
     */
    private function takeWritable(): array
    {
        if ($this->kept === []) {
            return [];
        }

        $level = self::connection()->transactionLevel();
        $writable = [];
        $waiting = [];

        foreach ($this->kept as $entry) {
            if ($entry['depth'] >= $level) {
                $writable[] = $entry['row'];
            } else {
                $waiting[] = $entry;
            }
        }

        $this->kept = $waiting;

        return $writable;
    }

    /**
     * The row for one attempt, priced and attributed as it ends.
     *
     * @return array<string, mixed>
     */
    private function row(AiUsageAttempt $attempt): array
    {
        $scope = $this->current();
        $cost = AiUsagePricing::costMicros($attempt);

        return [
            'ai_form_completion_id' => $scope?->completionId,
            'operation' => mb_substr($scope?->operation ?? AiUsageAttribution::operationForPurpose($attempt->purpose), 0, 48),
            'step' => AiUsageAttribution::stepFor($attempt->purpose),
            'user_id' => $scope?->userId,
            'workspace_id' => $scope?->workspaceId,
            'plan_tier' => self::limit($scope?->planTier, 24),
            'is_guest' => $scope?->isGuest ?? false,
            'document_units' => $scope?->documentUnits === null ? null : min(32_767, $scope->documentUnits),
            'model' => mb_substr($attempt->model, 0, 64),
            'model_version' => self::limit($attempt->modelVersion, 96),
            'service_tier' => self::limit($attempt->serviceTier, 24),
            'reasoning_effort' => self::limit($attempt->reasoningEffort, 16),
            'max_completion_tokens' => self::count($attempt->maxCompletionTokens),
            'attempt' => min(255, max(1, $attempt->attempt)),
            'outcome' => $attempt->outcome,
            'prompt_tokens' => self::count($attempt->promptTokens),
            'cached_tokens' => self::count($attempt->cachedTokens),
            'cache_write_tokens' => self::count($attempt->cacheWriteTokens),
            'completion_tokens' => self::count($attempt->completionTokens),
            'reasoning_tokens' => self::count($attempt->reasoningTokens),
            'cost_micros' => $cost,
            'price_version' => $cost === null ? null : AiUsagePricing::version(),
            'request_bytes' => self::count($attempt->requestBytes),
            'duration_ms' => self::count($attempt->durationMs) ?? 0,
            'provider_request_id' => self::limit($attempt->providerRequestId, 96),
            'created_at' => now(),
        ];
    }

    private static function failed(Throwable $exception): void
    {
        if (! self::$failureLogged) {
            self::$failureLogged = true;

            Log::warning('AI usage could not be recorded', [
                'exception_class' => $exception::class,
            ]);
        }
    }

    /**
     * Insert the row without ever spoiling a transaction the caller has open.
     *
     * Postgres aborts a transaction at its first failed statement: every
     * statement after it fails, and COMMIT quietly rolls back, even when PHP
     * caught the error. AI requests do run inside transactions - studio:eval
     * runs each case in one - so inside a transaction, Laravel's or a bare
     * BEGIN, the row is written under its own savepoint, and a failed write
     * rolls back to it, leaving the caller's transaction as it found it. A
     * row written there commits or rolls back with the caller's work.
     *
     * Not Laravel's nested DB::transaction(): on a deadlock or a serialization
     * failure it rethrows without rolling back to its savepoint.
     *
     * @param  list<array<string, mixed>>  $rows
     */
    private static function write(array $rows): void
    {
        $connection = self::connection();
        $pdo = $connection->getPdo();

        if ($connection->transactionLevel() === 0 && ! $pdo->inTransaction()) {
            self::insert($rows);

            return;
        }

        $grammar = $connection->getQueryGrammar();
        $pdo->exec($grammar->compileSavepoint(self::SAVEPOINT));

        try {
            self::insert($rows);
        } catch (Throwable $exception) {
            $pdo->exec($grammar->compileSavepointRollBack(self::SAVEPOINT));
            $pdo->exec('RELEASE SAVEPOINT ' . self::SAVEPOINT);

            throw $exception;
        }

        $pdo->exec('RELEASE SAVEPOINT ' . self::SAVEPOINT);
    }

    /**
     * @param  list<array<string, mixed>>  $rows
     */
    private static function insert(array $rows): void
    {
        foreach (array_chunk($rows, self::ROWS_PER_INSERT) as $chunk) {
            AiUsageEvent::query()->insert($chunk);
        }
    }

    private static function connection(): Connection
    {
        return (new AiUsageEvent())->getConnection();
    }

    private static function limit(?string $value, int $length): ?string
    {
        return $value === null || $value === '' ? null : mb_substr($value, 0, $length);
    }

    /**
     * A count that fits the column, or null when there is none. Postgres has
     * no unsigned integers, so the ceiling is a signed one.
     */
    private static function count(?int $value): ?int
    {
        return $value === null ? null : min(2_147_483_647, max(0, $value));
    }
}
