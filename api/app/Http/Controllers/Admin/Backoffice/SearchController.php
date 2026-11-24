<?php

namespace App\Http\Controllers\Admin\Backoffice;

use App\Http\Controllers\Controller;
use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Auth\AccountPhone;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Cross-entity lookup powering the backoffice command palette.
 *
 * The list endpoints already search their own entity, but the palette needs
 * users, forms and workspaces for a single term in one round trip — issuing
 * three parallel list calls per keystroke would triple the query load and
 * return far more payload than a palette row needs. Each section is capped
 * hard and returns only the fields the palette renders.
 */
class SearchController extends Controller
{
    /**
     * Rows returned per section. Deliberately small: the palette is a
     * navigation aid, not a list view. Operators who need more are one
     * Enter away from the corresponding tab with the term pre-applied.
     */
    public const SECTION_LIMIT = 5;

    /**
     * Below this length a `LIKE %q%` degenerates into a near-full scan while
     * returning results too broad to be useful.
     */
    public const MIN_TERM_LENGTH = 2;

    public function __construct()
    {
        $this->middleware(['auth:api', 'admin']);
    }

    public function index(Request $request): JsonResponse
    {
        $request->validate([
            'q' => 'nullable|string|max:255',
        ]);

        $term = trim((string) $request->input('q', ''));

        if (mb_strlen($term) < self::MIN_TERM_LENGTH) {
            return response()->json([
                'query' => $term,
                'users' => [],
                'forms' => [],
                'workspaces' => [],
            ]);
        }

        $like = $this->likePattern($term);

        return response()->json([
            'query' => $term,
            'users' => $this->users($like, $term),
            'forms' => $this->forms($like),
            'workspaces' => $this->workspaces($like),
        ]);
    }

    /**
     * Build the LIKE pattern, escaping the wildcards with `!`.
     *
     * Not the conventional backslash: PDO scans the statement for `?`
     * placeholders and reads `\'` as an escaped quote, so a literal
     * `ESCAPE '\'` swallows the rest of the statement. The clause is always
     * spelled out because PostgreSQL and MySQL assume a backslash while SQLite
     * assumes no escape character at all, so leaving it to the driver makes the
     * same search behave differently in tests than in production.
     */
    private function likePattern(string $term): string
    {
        return '%' . str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $term) . '%';
    }

    /**
     * PostgreSQL's `like` is case-sensitive, so an operator pasting `Sharon`
     * from a support ticket found nothing while the same search worked in the
     * SQLite-backed tests. Returns one of two literals, never user input.
     */
    private function likeOperator(Builder $query): string
    {
        return $query->getConnection()->getDriverName() === 'pgsql' ? 'ilike' : 'like';
    }

    private function users(string $like, string $term): array
    {
        $query = User::query();
        $op = $this->likeOperator($query);

        return $query
            ->where(function ($inner) use ($op, $like, $term) {
                $inner->whereRaw("email {$op} ? escape '!'", [$like])
                    ->orWhereRaw("name {$op} ? escape '!'", [$like]);
                AccountPhone::orWhereMatches($inner, $term);
            })
            // Exact-prefix matches first: typing "dan" should surface
            // dan@… before someone@dan-corp.com.
            ->orderByRaw("CASE WHEN email {$op} ? escape '!' THEN 0 ELSE 1 END", [ltrim($like, '%')])
            ->orderByDesc('id')
            ->limit(self::SECTION_LIMIT)
            ->get(['id', 'name', 'email', 'phone', 'blocked_at', 'email_verified_at'])
            ->map(fn (User $user) => [
                'id' => $user->id,
                'name' => $user->name,
                'email' => $user->email,
                ...AccountPhone::fields($user->phone),
                'is_blocked' => $user->blocked_at !== null,
                'is_verified' => $user->email_verified_at !== null,
            ])
            ->all();
    }

    private function forms(string $like): array
    {
        $query = Form::query();
        $op = $this->likeOperator($query);

        return $query
            ->with('workspace:id,name')
            ->where(fn ($inner) => $inner
                ->whereRaw("title {$op} ? escape '!'", [$like])
                ->orWhereRaw("slug {$op} ? escape '!'", [$like]))
            ->orderByDesc('id')
            ->limit(self::SECTION_LIMIT)
            ->get(['id', 'title', 'slug', 'visibility', 'workspace_id'])
            ->map(fn (Form $form) => [
                'id' => $form->id,
                'title' => $form->title,
                'slug' => $form->slug,
                'visibility' => $form->visibility,
                'workspace' => $form->workspace?->name,
            ])
            ->all();
    }

    private function workspaces(string $like): array
    {
        $query = Workspace::query();
        $op = $this->likeOperator($query);

        return $query
            ->withCount('forms')
            ->whereRaw("name {$op} ? escape '!'", [$like])
            ->orderByDesc('id')
            ->limit(self::SECTION_LIMIT)
            ->get(['id', 'name'])
            ->map(fn (Workspace $workspace) => [
                'id' => $workspace->id,
                'name' => $workspace->name,
                'forms_count' => $workspace->forms_count,
            ])
            ->all();
    }
}
