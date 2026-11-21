<?php

namespace App\Service\Activity;

use App\Models\User;
use App\Models\UserPageView;
use Illuminate\Support\Carbon;

/**
 * "Which page is this person on right now, and where were they before?"
 *
 * Fed by the page heartbeat every signed-in tab sends (see
 * `client/plugins/page-activity.client.js`) and read only by the admin users
 * console. It is first-party, server-side operational data, recorded for every
 * signed-in account whatever its cookie choice: no cookie is involved and
 * nothing leaves our own infrastructure. Signed-out visitors and impersonated
 * sessions are never recorded (the controller turns both away).
 *
 * Only the route pattern is kept (`/forms/[slug]/edit`), never the concrete
 * address, so the table cannot leak a form slug, a signing token or a query.
 */
final class PageActivity
{
    /**
     * A gap longer than this between two beats on the same page starts a new
     * row instead of stretching the old one. Three missed one-minute beats:
     * a dropped request does not split a visit, a tab that was hidden for a
     * while and came back does.
     */
    public const MERGE_SECONDS = 180;

    /**
     * How fresh a row must be to be "the page they are on now". Five minutes,
     * the same window `client/lib/backoffice/presence.js` uses for the online
     * dot, so a green dot and a current page always agree.
     */
    public const CURRENT_WINDOW_SECONDS = 300;

    public const RETENTION_DAYS = 30;

    public const HISTORY_LIMIT = 50;

    public function record(User $user, string $path, ?string $route, ?string $tab, ?Carbon $now = null): void
    {
        $now ??= now();

        $latest = UserPageView::query()
            ->where('user_id', $user->getKey())
            ->when(
                $tab === null,
                fn ($query) => $query->whereNull('tab_id'),
                fn ($query) => $query->where('tab_id', $tab),
            )
            ->orderByDesc('last_seen_at')
            ->orderByDesc('id')
            ->first(['id', 'path', 'last_seen_at']);

        if ($latest !== null
            && $latest->path === $path
            && $latest->last_seen_at->gte($now->copy()->subSeconds(self::MERGE_SECONDS))) {
            UserPageView::query()->whereKey($latest->getKey())->update([
                'last_seen_at' => $now,
                'route' => $route,
            ]);

            return;
        }

        UserPageView::query()->create([
            'user_id' => $user->getKey(),
            'tab_id' => $tab,
            'path' => $path,
            'route' => $route,
            'started_at' => $now,
            'last_seen_at' => $now,
        ]);
    }

    /**
     * The page each of these accounts has open now, keyed by user id. Accounts
     * with no fresh beat are absent rather than null.
     *
     * One query for a whole page of the directory, never one per row.
     *
     * @param  array<int, int|string>  $userIds
     * @return array<int, array<string, string|null>>
     */
    public function currentPages(array $userIds, ?Carbon $now = null): array
    {
        if ($userIds === []) {
            return [];
        }

        $now ??= now();

        $current = [];
        UserPageView::query()
            ->whereIn('user_id', $userIds)
            ->where('last_seen_at', '>=', $now->copy()->subSeconds(self::CURRENT_WINDOW_SECONDS))
            ->orderByDesc('last_seen_at')
            ->orderByDesc('id')
            ->get(['id', 'user_id', 'path', 'route', 'started_at', 'last_seen_at'])
            ->each(function (UserPageView $view) use (&$current): void {
                $current[(int) $view->user_id] ??= self::present($view);
            });

        return $current;
    }

    /**
     * @return array<string, string|null>|null
     */
    public function currentPage(User $user, ?Carbon $now = null): ?array
    {
        return $this->currentPages([(int) $user->getKey()], $now)[(int) $user->getKey()] ?? null;
    }

    /**
     * The most recent pages, newest first.
     *
     * @return array<int, array<string, string|null>>
     */
    public function history(User $user, int $limit = self::HISTORY_LIMIT, ?Carbon $now = null): array
    {
        $now ??= now();

        return UserPageView::query()
            ->where('user_id', $user->getKey())
            ->where('last_seen_at', '>=', $now->copy()->subDays(self::RETENTION_DAYS))
            ->orderByDesc('last_seen_at')
            ->orderByDesc('id')
            ->limit($limit)
            ->get(['id', 'path', 'route', 'started_at', 'last_seen_at'])
            ->map(fn (UserPageView $view) => self::present($view))
            ->all();
    }

    /**
     * Delete rows past retention. Returns how many went.
     */
    public function prune(?Carbon $now = null, int $chunk = 5000): int
    {
        $cutoff = ($now ?? now())->copy()->subDays(self::RETENTION_DAYS);
        $deleted = 0;

        do {
            $ids = UserPageView::query()
                ->where('last_seen_at', '<', $cutoff)
                ->orderBy('id')
                ->limit($chunk)
                ->pluck('id');

            if ($ids->isEmpty()) {
                break;
            }

            $deleted += UserPageView::query()->whereKey($ids->all())->delete();
        } while ($ids->count() === $chunk);

        return $deleted;
    }

    /**
     * @return array<string, string|null>
     */
    private static function present(UserPageView $view): array
    {
        return [
            'path' => $view->path,
            'route' => $view->route,
            'started_at' => $view->started_at?->toIso8601String(),
            'last_seen_at' => $view->last_seen_at?->toIso8601String(),
        ];
    }
}
