<?php

namespace App\Service\AI\Documents;

use App\Service\OpenAi\ConcurrentRequests;
use App\Service\OpenAi\InvalidStructuredResponseException;
use Illuminate\Support\Facades\Log;

/**
 * Reads the parts of a plan side by side, carries on from where a part's
 * answer was cut off, gives a part that failed outright a second, smaller try,
 * and hands back what came back in document order.
 *
 * Shared by the two prompts that read documents - the form generator and the
 * archive importer's reader - so a long document is read, resumed, retried and
 * reported the same way whichever door it came in by.
 *
 * Reading goes in rounds, all within the budget. The first reads every part.
 * Each one after it takes up what the round before left: a part whose answer
 * ran out of tokens is read on from its last finished item, as often as it
 * keeps making progress (B-H12: a dense page of a health declaration needs more
 * than one answer can hold, and asked again from the top it ran out at the
 * same place); a part that failed with nothing to keep is read again in two
 * halves, or - a single page, or a document read in one part - with more room
 * to answer; and a part whose whole ceiling went on reasoning, with nothing
 * written, is read again whole, afresh, with more room (FORMY-PHP-2X).
 *
 * A part's failure is the reading's to report, once, when it is known how the
 * reading ended - not each attempt's: the prompts leave a part's answer that
 * ran out of tokens unreported, and say what the reading lost at the end.
 */
final class DocumentPartsReader
{
    /**
     * The most calls one reading has in flight at once, unless configured
     * (`services.openai.document_reading.max_concurrent`).
     *
     * Not the number of parts: a long document is still read a page a call,
     * and its later pages start as earlier ones finish. Every AI feature in
     * Formy shares one provider account, and twenty large calls landing at
     * once from one import is the kind of burst that stalls the others.
     */
    public const DEFAULT_CONCURRENCY = 10;

    /** With less time than this left, another round would not finish before the job is killed. */
    public const MIN_RETRY_SECONDS = 120;

    /**
     * A call with less time than this cannot write a page's answer, so a part
     * that would start with less is not started.
     */
    private const MIN_CALL_SECONDS = 90;

    /** Kept back from a later round's socket for the work that follows the reading. */
    private const RETRY_MARGIN_SECONDS = 30;

    /** The first round and the ones that take up what it left. */
    private const MAX_ROUNDS = 5;

    /**
     * `$task` builds the call that reads one part. It is told the part's
     * number as the model should see it; a ceiling on the call's socket time,
     * taken from what is left of the budget; whether
     * the part is being tried again after failing with nothing to keep, and
     * cannot be made smaller or spent its ceiling reasoning - so should be
     * given more room to answer instead, as far as that ceiling allows;
     * and the items already transcribed from the part when an earlier answer
     * was cut off, for the call to carry on after (empty otherwise).
     *
     * The call returns the part's answer, or throws {@see CutOffPartException}
     * with what it finished when it ran out of tokens first.
     *
     * A part's answers come back in order, each on its own: one answer when
     * it was read in one go, one per call when it was read on after a cut.
     * `partial` holds the parts read only up to a point, with what of them was
     * read; `failed` the parts of which nothing was.
     *
     * At most `$concurrency` calls are in flight at once (null: as
     * configured); a part waiting for a free slot is built when it starts, so
     * its wait is taken from what is left of the budget then.
     *
     * @param  callable(DocumentPart, int, int, bool, list<array<string, mixed>>): (callable(): array)  $task
     * @return array{
     *     read: list<array{0: DocumentPart, 1: array<string, mixed>}>,
     *     failed: list<array{0: DocumentPart, 1: \Throwable}>,
     *     partial: list<array{0: DocumentPart, 1: \Throwable, 2: list<array<string, mixed>>}>,
     * }
     */
    public static function read(DocumentReadingPlan $plan, callable $task, int $budgetSeconds, ?int $concurrency = null): array
    {
        $started = microtime(true);
        $concurrency = max(1, $concurrency ?? (int) config('services.openai.document_reading.max_concurrent', self::DEFAULT_CONCURRENCY));
        $parts = $plan->parts();
        $read = [];
        $failed = [];
        $partial = [];

        $pending = [];
        foreach ($parts as $index => $part) {
            $pending[] = ['part' => $part, 'number' => $index + 1, 'enlarge' => false, 'retried' => false, 'done' => [], 'error' => null];
        }

        for ($round = 1; $pending !== []; $round++) {
            $remaining = $budgetSeconds - (int) (microtime(true) - $started);

            if ($round > 1 && ($round > self::MAX_ROUNDS || $remaining < self::MIN_RETRY_SECONDS)) {
                foreach ($pending as $entry) {
                    self::giveUp($entry, $failed, $partial);
                }

                break;
            }

            $results = ConcurrentRequests::run(array_map(
                static fn (array $entry) => static function () use ($entry, $task, $started, $budgetSeconds, $round): array {
                    // No call may outlast the reading. Measured when the call
                    // starts, which for a part that waited for a free slot is
                    // later than its round did; after the first round, some of
                    // what is left is kept back for the work that follows it.
                    $cap = $budgetSeconds - (int) (microtime(true) - $started) - ($round === 1 ? 0 : self::RETRY_MARGIN_SECONDS);

                    if ($cap < self::MIN_CALL_SECONDS) {
                        throw new \RuntimeException('The reading ran out of time before this part could be read.');
                    }

                    return $task($entry['part'], $entry['number'], $cap, $entry['enlarge'], $entry['done'])();
                },
                $pending,
            ), concurrency: $concurrency);

            $next = [];
            foreach ($results as $index => $result) {
                $entry = $pending[$index];
                $error = $result['error'];

                if ($error === null) {
                    $read[] = [$entry['part'], $result['value']];

                    continue;
                }

                // What the cut answer finished is kept, and the part is read
                // on from there: progress earns it a fresh try.
                if ($error instanceof CutOffPartException && $error->items !== []) {
                    $read[] = [$entry['part'], $error->answer];
                    $next[] = ['enlarge' => false, 'retried' => false, 'done' => [...$entry['done'], ...$error->items], 'error' => $error] + $entry;

                    continue;
                }

                $entry['error'] = $error;

                if ($entry['retried']) {
                    self::giveUp($entry, $failed, $partial);

                    continue;
                }

                // The whole ceiling went on reasoning and nothing was written.
                // That is the model's turn, not the part's size: on 07.11 a
                // one-part document did so in 101 seconds and was answered
                // in 22 when asked again (FORMY-PHP-2X), as a form described
                // in words had been on 26.10 (FORMY-PHP-51). So the part is
                // asked again whole, afresh, with the room its last try may
                // have, rather than as two smaller calls.
                $reasoned = self::thoughtWithoutAnswering($error);

                if ($reasoned) {
                    Log::info('AI document part spent its token ceiling reasoning, asking once more', [
                        'part' => "{$entry['number']}/" . count($parts),
                        'resumed' => $entry['done'] !== [],
                        'remaining_seconds' => $budgetSeconds - (int) (microtime(true) - $started),
                    ] + $error->context());
                }

                // Halving a part that is partly read would read its start
                // twice. A document read in one part is tried again in one,
                // as it always was: its halves would each be read as the whole
                // document, without the rules that keep a part to its own
                // pages, and the page before the second would come back twice.
                $halves = ! $reasoned && $entry['done'] === [] && count($parts) > 1 ? $entry['part']->halves() : [];

                foreach ($halves as $piece) {
                    $next[] = ['part' => $piece, 'number' => self::numberOf($parts, $piece), 'enlarge' => false, 'retried' => true, 'done' => [], 'error' => $error];
                }

                if ($halves === []) {
                    $next[] = ['enlarge' => true, 'retried' => true] + $entry;
                }
            }

            $pending = $next;
        }

        // Stable: a part's answers keep the order they were read in.
        $byPosition = static fn (array $a, array $b) => $a[0]->position <=> $b[0]->position;
        usort($read, $byPosition);
        usort($failed, $byPosition);
        usort($partial, $byPosition);

        return ['read' => $read, 'failed' => $failed, 'partial' => $partial];
    }

    /** An answer that reached its token ceiling with nothing written: all of it went on reasoning. */
    public static function thoughtWithoutAnswering(\Throwable $error): bool
    {
        return $error instanceof InvalidStructuredResponseException
            && $error->finishReason === 'length'
            && $error->partialContent === null;
    }

    /**
     * @param  array{part: DocumentPart, done: list<array<string, mixed>>, error: ?\Throwable}  $entry
     * @param  list<array{0: DocumentPart, 1: \Throwable}>  $failed
     * @param  list<array{0: DocumentPart, 1: \Throwable, 2: list<array<string, mixed>>}>  $partial
     */
    private static function giveUp(array $entry, array &$failed, array &$partial): void
    {
        $error = $entry['error'] ?? new \RuntimeException('The reading ran out of time before this part was read.');

        if ($entry['done'] !== []) {
            $partial[] = [$entry['part'], $error, $entry['done']];
        } else {
            $failed[] = [$entry['part'], $error];
        }
    }

    /**
     * The number the part a retry piece came from was shown as.
     *
     * @param  list<DocumentPart>  $parts
     */
    private static function numberOf(array $parts, DocumentPart $piece): int
    {
        $number = 1;

        foreach ($parts as $index => $part) {
            if ($part->position <= $piece->position) {
                $number = $index + 1;
            }
        }

        return $number;
    }
}
