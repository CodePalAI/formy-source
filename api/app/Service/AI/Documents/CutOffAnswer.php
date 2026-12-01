<?php

namespace App\Service\AI\Documents;

/**
 * What a structured answer cut off by its token ceiling still holds.
 *
 * A JSON answer that runs out of tokens stops mid-value. Thrown away, a dense
 * page's fourteen thousand tokens of transcribed questions were paid for and
 * lost, and the page was asked for again from the top with no more room than
 * before (B-H12). But every item of the answer's list that closed before the
 * cut is complete, and as good as any other; so are the top-level values that
 * closed before the list. This keeps them, so that the next call can start
 * where the cut one stopped.
 */
final class CutOffAnswer
{
    private int $at = 0;

    private readonly int $length;

    private function __construct(private readonly string $json)
    {
        $this->length = strlen($json);
    }

    /**
     * The values of a cut-off JSON object that closed before the cut, with
     * `$listKey` holding the list's finished items.
     *
     * @return array{answer: array<string, mixed>, list_closed: bool}|null null when the text does not open an object
     */
    public static function salvage(string $json, string $listKey): ?array
    {
        return (new self($json))->object($listKey);
    }

    /**
     * A resumed answer's items, without a run it repeated from what was kept.
     *
     * Told where the cut answer stopped, a model still sometimes starts a step
     * back, or over from the top. Dropped: a run that picks up the end of what
     * was kept, or that begins the list again - two items or more, so that a
     * single "details" field, legitimately asked again, is not mistaken for one.
     *
     * @param  list<array<string, mixed>>  $items  the resumed answer's items
     * @param  list<array<string, mixed>>  $kept  what the part's earlier answers already hold
     * @param  callable(array<string, mixed>): mixed  $identity  what makes two items the same one
     * @return list<array<string, mixed>>
     */
    public static function withoutRepeats(array $items, array $kept, callable $identity): array
    {
        if ($items === [] || $kept === []) {
            return $items;
        }

        $ids = array_map(static fn (array $item) => json_encode($identity($item)), $items);
        $keptIds = array_map(static fn (array $item) => json_encode($identity($item)), $kept);
        $count = count($keptIds);
        $repeated = 0;

        for ($run = min(count($ids), $count); $run >= 1; $run--) {
            if (array_slice($ids, 0, $run) === array_slice($keptIds, $count - $run)) {
                $repeated = $run;

                break;
            }
        }

        $restarted = 0;
        while ($restarted < count($ids) && $restarted < $count && $ids[$restarted] === $keptIds[$restarted]) {
            $restarted++;
        }

        if ($restarted >= 2 || $restarted === $count) {
            $repeated = max($repeated, $restarted);
        }

        return array_values(array_slice($items, $repeated));
    }

    /**
     * @return array{answer: array<string, mixed>, list_closed: bool}|null
     */
    private function object(string $listKey): ?array
    {
        $this->skipSpace();

        if (! $this->is('{')) {
            return null;
        }

        $this->at++;
        $answer = [];
        $listClosed = false;

        while (true) {
            $this->skipSpace();

            if (! $this->is('"')) {
                break;
            }

            $keyEnd = $this->stringEnd($this->at);
            $key = $keyEnd === null ? null : json_decode(substr($this->json, $this->at, $keyEnd - $this->at));

            if (! is_string($key)) {
                break;
            }

            $this->at = $keyEnd;
            $this->skipSpace();

            if (! $this->is(':')) {
                break;
            }

            $this->at++;
            $this->skipSpace();

            if ($key === $listKey && $this->is('[')) {
                [$answer[$key], $listClosed] = $this->items();

                if (! $listClosed) {
                    break;
                }
            } else {
                $end = $this->valueEnd($this->at);

                if ($end === null) {
                    break;
                }

                $value = json_decode(substr($this->json, $this->at, $end - $this->at), true);

                if (json_last_error() !== JSON_ERROR_NONE) {
                    break;
                }

                $answer[$key] = $value;
                $this->at = $end;
            }

            $this->skipSpace();

            if (! $this->is(',')) {
                break;
            }

            $this->at++;
        }

        return ['answer' => $answer, 'list_closed' => $listClosed];
    }

    /**
     * The finished items of the list that starts here, and whether it closed.
     *
     * @return array{0: list<array<string, mixed>>, 1: bool}
     */
    private function items(): array
    {
        $this->at++;
        $items = [];

        while (true) {
            $this->skipSpace();

            if ($this->is(']')) {
                $this->at++;

                return [$items, true];
            }

            $end = $this->valueEnd($this->at);
            $item = $end === null ? null : json_decode(substr($this->json, $this->at, $end - $this->at), true);

            if (! is_array($item)) {
                return [$items, false];
            }

            $items[] = $item;
            $this->at = $end;
            $this->skipSpace();

            if ($this->is(',')) {
                $this->at++;

                continue;
            }

            if ($this->is(']')) {
                $this->at++;

                return [$items, true];
            }

            return [$items, false];
        }
    }

    /**
     * Just past the complete JSON value that starts at `$from`, or null when
     * the text ends inside it - or before it begins.
     */
    private function valueEnd(int $from): ?int
    {
        if ($from >= $this->length) {
            return null;
        }

        $first = $this->json[$from];

        if ($first === '"') {
            return $this->stringEnd($from);
        }

        if ($first === '{' || $first === '[') {
            $depth = 0;

            for ($at = $from; $at < $this->length; $at++) {
                $character = $this->json[$at];

                if ($character === '"') {
                    $end = $this->stringEnd($at);

                    if ($end === null) {
                        return null;
                    }

                    $at = $end - 1;
                } elseif ($character === '{' || $character === '[') {
                    $depth++;
                } elseif (($character === '}' || $character === ']') && --$depth === 0) {
                    return $at + 1;
                }
            }

            return null;
        }

        // A number or a literal is whole only once something follows it.
        $at = $from;
        while ($at < $this->length && strpbrk($this->json[$at], ",}] \t\r\n") === false) {
            $at++;
        }

        return $at < $this->length ? $at : null;
    }

    /** Just past the string whose opening quote is at `$from`, or null when it does not close. */
    private function stringEnd(int $from): ?int
    {
        for ($at = $from + 1; $at < $this->length; $at++) {
            $character = $this->json[$at];

            if ($character === '\\') {
                $at++;
            } elseif ($character === '"') {
                return $at + 1;
            }
        }

        return null;
    }

    private function skipSpace(): void
    {
        while ($this->at < $this->length && str_contains(" \t\r\n", $this->json[$this->at])) {
            $this->at++;
        }
    }

    private function is(string $character): bool
    {
        return $this->at < $this->length && $this->json[$this->at] === $character;
    }
}
