<?php

namespace App\Http\Controllers\Admin\Backoffice\Concerns;

use Closure;
use Illuminate\Database\Eloquent\Builder;

/**
 * Whitelisted ordering for the backoffice list endpoints.
 *
 * Sorting is expressed as a map of operator-facing keys to a
 * `[column|Closure, direction]` pair — the Closure form covers orderings that
 * need raw SQL (NULLS-LAST, aggregate columns). Callers never pass a column
 * name through from the request, so there is no ordering-injection surface.
 *
 * Every sort also gets a deterministic tie-breaker. Ordering by a non-unique
 * column (`name`, `status`, a timestamp truncated to the second) leaves the row
 * order *within* a tied group undefined, and Postgres is free to return it
 * differently per query — which makes paging drop or duplicate rows between
 * page 1 and page 2. Appending the primary key makes the ordering total.
 *
 * The tie-breaker follows the primary direction rather than being fixed: under
 * `oldest`, two rows written in the same second must still come back
 * oldest-first, and a hard-coded `DESC` tie-break would invert exactly those
 * pairs.
 */
trait SortsBackofficeLists
{
    /**
     * @param  Builder  $query
     * @param  array<string, array{0: string|Closure, 1: string}>  $map
     */
    protected function applyBackofficeSort(
        $query,
        ?string $sort,
        array $map,
        string $default,
        string $tieBreaker = 'id',
    ): void {
        $key = $sort !== null && isset($map[$sort]) ? $sort : $default;
        [$target, $direction] = $map[$key];

        if ($target instanceof Closure) {
            $target($query);
        } else {
            $query->orderBy($target, $direction);
        }

        $query->orderBy($tieBreaker, $direction);
    }

    /**
     * Validation rule constraining `sort` to the keys this endpoint supports.
     *
     * @param  array<string, mixed>  $map
     */
    protected function backofficeSortRule(array $map): string
    {
        return 'nullable|in:' . implode(',', array_keys($map));
    }
}
