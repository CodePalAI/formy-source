<?php

namespace App\Service\Studio;

use App\Models\Studio\StudioCheck;
use App\Models\Studio\StudioDocument;
use App\Models\User;
use Illuminate\Support\Facades\Cache;
use InvalidArgumentException;

/**
 * Library checks: saved questions, each with a count and the documents it
 * counts. A check is a kind and params the client shows, stored with the
 * query ({@see StudioQuery}) it runs; counts are worked out over the stored
 * text and fields and kept until the library or its checks change.
 */
class StudioChecks
{
    public function __construct(private StudioQuery $query)
    {
    }

    /**
     * The query a kind and its params stand for.
     *
     * @return array{all: list<array<string, mixed>>, any: list<array<string, mixed>>, none: list<array<string, mixed>>}
     *
     * @throws InvalidArgumentException
     */
    public static function queryFor(string $kind, array $params): array
    {
        $phrase = static fn (string $phraseKey, string $morphologyKey) => [
            'type' => 'phrase',
            'phrase' => (string) ($params[$phraseKey] ?? ''),
            'morphology' => $params[$morphologyKey] ?? 'he_prefixes',
            'whole_word' => ($params['whole_word'] ?? true) !== false,
        ];

        return StudioQuery::normalize(match ($kind) {
            'phrase_present' => ['all' => [$phrase('phrase', 'morphology')]],
            'phrase_absent' => ['none' => [$phrase('phrase', 'morphology')]],
            'contains_but_not' => ['all' => [$phrase('phrase', 'morphology')], 'none' => [$phrase('without', 'without_morphology')]],
            'old_logo' => ['all' => [['type' => 'old_logo', 'value' => true]]],
            'untagged_pdf' => ['all' => [['type' => 'tagged', 'value' => false]]],
            'version_before' => ['all' => [['type' => 'version_year_before', 'year' => $params['year'] ?? null]]],
            'query' => (array) ($params['query'] ?? []),
            default => throw new InvalidArgumentException('unknown check kind ' . $kind),
        });
    }

    /**
     * The friendliest kind for a query a question produced: one of the named
     * kinds when it is one of their shapes, else `query`.
     *
     * @return array{kind: string, params: array<string, mixed>}
     */
    public static function describe(array $query): array
    {
        $query = StudioQuery::normalize($query);
        [$all, $any, $none] = [$query['all'], $query['any'], $query['none']];
        $only = static fn (array $conditions, string $type) => count($conditions) === 1 && $conditions[0]['type'] === $type;

        // A named kind counts the whole library, in the one phrase it names;
        // one limited to folders, formats, forms or a language, or one that
        // also counts a phrase's equivalent in the other language, is kept as
        // the query it is, so it counts what the answer counted.
        $bilingual = collect([...$all, ...$any, ...$none])->contains(static fn (array $condition) => ($condition['alternatives'] ?? []) !== []);
        if ($query['folders'] !== [] || $query['formats'] !== [] || ($query['form_codes'] ?? []) !== [] || ($query['languages'] ?? []) !== [] || $bilingual) {
            return ['kind' => 'query', 'params' => ['query' => $query]];
        }

        if ($any === [] && $none === [] && $only($all, 'phrase')) {
            return ['kind' => 'phrase_present', 'params' => self::phraseParams($all[0])];
        }
        if ($any === [] && $all === [] && $only($none, 'phrase')) {
            return ['kind' => 'phrase_absent', 'params' => self::phraseParams($none[0])];
        }
        if ($any === [] && $only($all, 'phrase') && $only($none, 'phrase')) {
            return ['kind' => 'contains_but_not', 'params' => [
                'phrase' => $all[0]['phrase'], 'morphology' => $all[0]['morphology'],
                'without' => $none[0]['phrase'], 'without_morphology' => $none[0]['morphology'],
            ]];
        }
        if ($any === [] && $none === [] && $only($all, 'old_logo') && $all[0]['value'] === true) {
            return ['kind' => 'old_logo', 'params' => []];
        }
        if ($any === [] && $none === [] && $only($all, 'tagged') && $all[0]['value'] === false) {
            return ['kind' => 'untagged_pdf', 'params' => []];
        }
        if ($any === [] && $none === [] && $only($all, 'version_year_before')) {
            return ['kind' => 'version_before', 'params' => ['year' => $all[0]['year']]];
        }

        return ['kind' => 'query', 'params' => ['query' => $query]];
    }

    /** What a check counts, in Hebrew: the reading the person saw, else its query's. */
    public static function description(StudioCheck $check): ?string
    {
        if (is_string($check->description_he) && trim($check->description_he) !== '') {
            return $check->description_he;
        }

        try {
            return StudioQuerySentence::interpretation(StudioDsl::fromQuery((array) $check->query));
        } catch (\InvalidArgumentException) {
            return null;
        }
    }


    /**
     * Every check a person saved in a library, with its count. The studio
     * adds none of its own: the checks it used to put in every library
     * (`is_default`) are not shown, nor counted.
     *
     * @return array{status: string, total: int, checks: list<array{check: StudioCheck, count: int, ids: list<string>}>}
     */
    public function list(int $workspaceId): array
    {
        $checks = StudioCheck::forWorkspace($workspaceId)->saved()->orderBy('position')->orderBy('created_at')->get();
        $results = $this->results($workspaceId, $checks->all());
        $pending = StudioDocument::forWorkspace($workspaceId)->where('inspection_status', 'pending')->exists();

        return [
            'status' => $pending ? 'computing' : 'ready',
            'total' => $results['total'],
            'checks' => $checks->map(fn (StudioCheck $check) => [
                'check' => $check,
                'count' => count($results['ids'][$check->id] ?? []),
                'ids' => $results['ids'][$check->id] ?? [],
            ])->all(),
        ];
    }

    /**
     * The documents a check counts, as ids.
     *
     * @return list<string>
     */
    public function ids(StudioCheck $check): array
    {
        return $this->results($check->workspace_id, [$check])['ids'][$check->id] ?? [];
    }

    /** A saved check by the id the client uses: its uuid. */
    public function find(int $workspaceId, string $id): ?StudioCheck
    {
        return preg_match('/^[0-9a-f-]{36}$/i', $id) === 1
            ? StudioCheck::forWorkspace($workspaceId)->saved()->whereKey($id)->first()
            : null;
    }

    /**
     * Save a check. The same query again returns the one already there (and
     * brings back a removed one).
     *
     * @return array{check: StudioCheck, created: bool}
     *
     * @throws InvalidArgumentException  a check that cannot be saved
     * @throws \Symfony\Component\HttpKernel\Exception\HttpException  422 once the workspace keeps the most it may
     */
    public function pin(int $workspaceId, ?User $user, string $kind, array $params, string $label, ?string $messageId = null, ?string $description = null): array
    {
        $query = self::queryFor($kind, $params);
        $signature = StudioQuery::signature($query);

        $existing = StudioCheck::withTrashed()->forWorkspace($workspaceId)->where('signature', $signature)->first();
        if ($existing !== null && ! $existing->trashed() && ! $existing->is_default) {
            return ['check' => $existing, 'created' => false];
        }

        if (StudioCheck::forWorkspace($workspaceId)->saved()->count() >= (int) config('studio.checks.max_per_workspace', 30)) {
            // Said as it is (a 422 of its own), not as a check that cannot be saved.
            throw new \Symfony\Component\HttpKernel\Exception\HttpException(422, trans('studio.checks.too_many', ['count' => (int) config('studio.checks.max_per_workspace', 30)]));
        }

        // A removed check, or one the studio used to add by itself: now this person's.
        if ($existing !== null) {
            $wasDefault = (bool) $existing->is_default;
            if ($existing->trashed()) {
                $existing->restore();
            }
            $existing->forceFill([
                'is_default' => false,
                'slug' => null,
                'label_he' => mb_substr(trim($label), 0, 200),
                'description_he' => $description !== null ? mb_substr(trim($description), 0, 500) : ($wasDefault ? null : $existing->description_he),
                'position' => $this->nextPosition($workspaceId),
                'created_by' => $user?->id ?? $existing->created_by,
                'source_message_id' => $messageId ?? ($wasDefault ? null : $existing->source_message_id),
            ])->save();

            return ['check' => $existing, 'created' => true];
        }

        $check = StudioCheck::query()->create([
            'workspace_id' => $workspaceId,
            'kind' => $kind,
            'params' => $kind === 'query' ? ['query' => $query] : $params,
            'query' => $query,
            'signature' => $signature,
            'label_he' => mb_substr(trim($label), 0, 200),
            'description_he' => $description === null ? null : mb_substr(trim($description), 0, 500),
            'is_default' => false,
            'position' => $this->nextPosition($workspaceId),
            'created_by' => $user?->id,
            'source_message_id' => $messageId,
        ]);

        return ['check' => $check, 'created' => true];
    }

    public function remove(StudioCheck $check): void
    {
        $check->delete();
    }

    /**
     * Matching ids per check, worked out once per state of the library: kept
     * under the library as the counts read it (each document's fields, the
     * version it reads and whether that is read yet), never under the time
     * it last changed, which is kept to the second: a count worked out in
     * the same second as an approval would otherwise outlive it. Worked out
     * over that same read, so what is kept is what the key names.
     *
     * @param  list<StudioCheck>  $checks
     * @return array{total: int, ids: array<string, list<string>>}
     */
    private function results(int $workspaceId, array $checks): array
    {
        if ($checks === []) {
            return ['total' => StudioDocument::forWorkspace($workspaceId)->whereNotNull('current_version_id')->count(), 'ids' => []];
        }

        $documents = $this->query->documents($workspaceId);
        $key = sprintf(
            'studio:checks:%d:%s',
            $workspaceId,
            hash('xxh128', serialize([
                $documents,
                array_map(static fn (StudioCheck $check) => [$check->id, $check->signature], $checks),
            ])),
        );

        return Cache::remember($key, now()->addMinutes((int) config('studio.checks.cache_minutes', 60)), function () use ($workspaceId, $checks, $documents) {
            $queries = [];
            foreach ($checks as $check) {
                $queries[$check->id] = (array) $check->query;
            }

            $results = $this->query->runMany($workspaceId, $queries, null, 0, $documents);
            $first = reset($results);

            return [
                'total' => $first === false ? 0 : $first['total'],
                'ids' => array_map(static fn (array $result) => $result['ids'], $results),
            ];
        });
    }

    private function nextPosition(int $workspaceId): int
    {
        return (int) StudioCheck::forWorkspace($workspaceId)->max('position') + 1;
    }

    /**
     * @param  array<string, mixed>  $condition
     * @return array<string, mixed>
     */
    private static function phraseParams(array $condition): array
    {
        return ['phrase' => $condition['phrase'], 'morphology' => $condition['morphology']]
            + ($condition['whole_word'] ? [] : ['whole_word' => false]);
    }
}
