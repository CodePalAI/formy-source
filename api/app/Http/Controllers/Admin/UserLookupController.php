<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\AdminAuditLog;
use App\Models\Forms\Form;
use App\Models\User;
use App\Service\Auth\AccountPhone;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

/**
 * Support-desk lookup surface, reachable by moderators as well as admins.
 *
 * `/moderator/fetch-user/{identifier}` only ever resolved an exact numeric id,
 * an exact email or an exact form slug. A support agent with a customer on the
 * line usually has none of those — they have a partial email, a name as it was
 * spelled to them over the phone, or a name in Hebrew. This controller adds the
 * missing half: a candidate search that hands back a disambiguation list, and a
 * per-user activity feed so the agent can see what has already been done to the
 * account without needing the admin-only audit tab.
 *
 * Both endpoints are strictly read-only and scoped to a single user; every
 * privileged mutation stays where it was, in {@see AdminController}.
 */
class UserLookupController extends Controller
{
    /**
     * Candidates returned per search. Deliberately larger than the command
     * palette's five — this list *is* the chooser, so truncating it risks
     * hiding the person the agent is looking for — but still bounded so a
     * two-letter term cannot stream the whole users table.
     */
    public const SEARCH_LIMIT = 25;

    /**
     * Below this length `LIKE %q%` degenerates into a full scan returning
     * results too broad to disambiguate. Numeric terms bypass it: an id is an
     * exact, indexed match, and "7" is a reasonable thing to type.
     */
    public const MIN_TERM_LENGTH = 2;

    /**
     * Audit rows returned by {@see self::activity()}. "Has somebody already
     * handled this?" is a recent-history question, not an archive one.
     */
    public const ACTIVITY_LIMIT = 20;

    public function __construct()
    {
        $this->middleware('moderator');
    }

    /**
     * Find the candidate accounts matching a free-text term.
     *
     * Matching is case-insensitive on both name and email, matches the
     * account mobile however it is written (see AccountPhone::orWhereMatches),
     * is tolerant of the whitespace that comes with a pasted address, and treats `%` and `_` as
     * literal characters — without that escaping, searching for `%` matches
     * every row in the table and a term containing `_` silently matches
     * neighbours as well.
     */
    public function search(Request $request): JsonResponse
    {
        $request->validate([
            'q' => 'nullable|string|max:255',
        ]);

        $term = trim((string) $request->input('q', ''));

        if ($term === '') {
            return response()->json($this->emptyResult($term, 'empty'));
        }

        if (mb_strlen($term) < self::MIN_TERM_LENGTH && !ctype_digit($term)) {
            return response()->json($this->emptyResult($term, 'too_short'));
        }

        $contains = $this->likePattern($term);
        $startsWith = $this->likePattern($term, anchored: true);
        $lowered = mb_strtolower($term);
        $creatorIds = $this->creatorIdsForSlug($term, $contains);

        $query = User::query()->where(function (Builder $outer) use ($term, $contains, $creatorIds) {
            $outer
                ->whereRaw('LOWER(users.email) LIKE ? ESCAPE \'!\'', [$contains])
                ->orWhereRaw('LOWER(users.name) LIKE ? ESCAPE \'!\'', [$contains]);

            if (ctype_digit($term)) {
                $outer->orWhere('users.id', (int) $term);
            }

            if ($creatorIds !== []) {
                $outer->orWhereIn('users.id', $creatorIds);
            }

            // The caller's mobile, read out over the line in whatever shape
            // they write it.
            AccountPhone::orWhereMatches($outer, $term, 'users.phone');
        });

        $total = (clone $query)->count();

        $matches = $query
            // Exact identifier first (an agent who pasted a full address wants
            // that account, not the one whose address merely contains it),
            // then prefix matches, then the rest. Newest id breaks ties so the
            // order is stable rather than storage-engine dependent.
            ->orderByRaw(
                'CASE WHEN LOWER(users.email) = ? THEN 0'
                . ' WHEN LOWER(users.email) LIKE ? ESCAPE \'!\' THEN 1'
                . ' WHEN LOWER(users.name) LIKE ? ESCAPE \'!\' THEN 2'
                . ' ELSE 3 END',
                [$lowered, $startsWith, $startsWith]
            )
            ->orderByDesc('users.id')
            ->limit(self::SEARCH_LIMIT)
            ->select(['users.id', 'users.name', 'users.email', 'users.phone', 'users.blocked_at', 'users.email_verified_at', 'users.created_at'])
            ->withCount('workspaces')
            ->get();

        return response()->json([
            'query' => $term,
            'reason' => null,
            'total' => $total,
            'truncated' => $total > $matches->count(),
            'results' => $matches->map(fn (User $user) => [
                'id' => $user->id,
                'name' => $user->name,
                'email' => $user->email,
                ...AccountPhone::fields($user->phone),
                'is_blocked' => $user->blocked_at !== null,
                'is_verified' => $user->email_verified_at !== null,
                'created_at' => $user->created_at?->toIso8601String(),
                'workspaces_count' => (int) $user->workspaces_count,
                // `fetch-user` refuses to open an admin account. Surfacing the
                // flag here turns an unexplained failure after the click into
                // a disabled row that says why.
                'is_admin' => (bool) $user->admin,
            ])->all(),
        ]);
    }

    /**
     * The recent admin/moderator actions recorded against one account.
     *
     * Scoped to a single target on purpose: the full audit tab stays
     * admin-only and a moderator gets exactly the slice that answers "has
     * somebody already handled this?" for the customer in front of them. The
     * acting operator's email address is admin-only — a moderator sees the
     * name and the role, which is enough to know who to ask.
     */
    public function activity(Request $request, User $user): JsonResponse
    {
        $viewerIsAdmin = (bool) $request->user()?->admin;

        $entries = AdminAuditLog::query()
            ->with('actor:id,name,email')
            // Rows are written with the fully-qualified class, but older and
            // externally-seeded entries store the short name — in either case.
            // Matching only one spelling silently returns an empty history for
            // an account that demonstrably has one.
            ->whereIn('target_type', [
                User::class,
                class_basename(User::class),
                Str::lower(class_basename(User::class)),
            ])
            ->where('target_id', (string) $user->id)
            ->latest('created_at')
            ->latest('id')
            ->limit(self::ACTIVITY_LIMIT)
            ->get();

        return response()->json([
            'user_id' => $user->id,
            'entries' => $entries->map(fn (AdminAuditLog $entry) => [
                'id' => $entry->id,
                'action' => $entry->action,
                'status' => $entry->status,
                'summary' => $entry->summary,
                'created_at' => $entry->created_at?->toIso8601String(),
                'actor' => $entry->actor ? array_filter([
                    'name' => $entry->actor->name,
                    'email' => $viewerIsAdmin ? $entry->actor->email : null,
                ], fn ($value) => $value !== null) : null,
                'actor_role' => $entry->actor_role,
            ])->all(),
        ]);
    }

    /**
     * Form slugs the term could refer to, resolved to their creators.
     *
     * Only attempted for slug-shaped terms: a name search would otherwise pay
     * for a second `LIKE %term%` scan of the forms table on every keystroke
     * and could never match anyway.
     *
     * @return array<int, int>
     */
    private function creatorIdsForSlug(string $term, string $contains): array
    {
        if (mb_strlen($term) < 3 || preg_match('/[\s@]/u', $term) === 1) {
            return [];
        }

        return Form::query()
            ->whereRaw('LOWER(forms.slug) LIKE ? ESCAPE \'!\'', [$contains])
            ->limit(self::SEARCH_LIMIT)
            ->pluck('creator_id')
            ->filter()
            ->map(fn ($id) => (int) $id)
            ->unique()
            ->values()
            ->all();
    }

    /**
     * @return array<string, mixed>
     */
    private function emptyResult(string $term, string $reason): array
    {
        return [
            'query' => $term,
            'reason' => $reason,
            'total' => 0,
            'truncated' => false,
            'results' => [],
        ];
    }

    /**
     * Build a `LIKE` pattern with the SQL wildcards in the operator's own term
     * neutralised, so `%` and `_` match themselves.
     *
     * The escape character is `!`, not SQL's conventional backslash: PDO scans
     * the statement itself to locate `?` placeholders and mis-parses a lone
     * `'\'` literal, after which it rejects the query with "parameter was not
     * defined". `!` sidesteps that and needs no driver-specific quoting.
     */
    private function likePattern(string $term, bool $anchored = false): string
    {
        $escaped = str_replace(['!', '%', '_'], ['!!', '!%', '!_'], mb_strtolower($term));

        return $anchored ? $escaped . '%' : '%' . $escaped . '%';
    }
}
