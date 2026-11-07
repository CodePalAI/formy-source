<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * Platform-wide event log. Despite the table name — kept because renaming a
 * table with live history buys nothing — this is no longer only the admin
 * trail: it holds authentication, form lifecycle, billing, integration and
 * page-view events alongside it, separated by the `category` column.
 *
 * Written by {@see \App\Service\Audit\AuditLogger} (and, for the admin subset,
 * by {@see \App\Service\Admin\AdminAuditLogger}, which delegates to it). Slack
 * alerting on the `slack_admin` channel is preserved separately as the realtime
 * notification surface; this model is the queryable history.
 */
class AdminAuditLog extends Model
{
    use HasFactory;

    public const STATUS_SUCCESS = 'success';
    public const STATUS_FAILURE = 'failure';

    public const ROLE_ADMIN = 'admin';
    public const ROLE_MODERATOR = 'moderator';

    /**
     * What kind of principal acted. Distinct from `actor_role`, which is the
     * privilege snapshot: a guest has no role at all, and "an anonymous
     * visitor did this" is a different claim from "a signed-in user with no
     * admin rights did this".
     */
    public const ACTOR_ADMIN = 'admin';
    public const ACTOR_MODERATOR = 'moderator';
    public const ACTOR_USER = 'user';
    public const ACTOR_GUEST = 'guest';
    public const ACTOR_SYSTEM = 'system';

    /**
     * Coarse buckets. Their job is to keep categories that differ by orders of
     * magnitude in volume from burying each other on one screen — a day of
     * page views must not push a single `user.block` off the first page.
     */
    public const CATEGORY_ADMIN = 'admin';
    public const CATEGORY_AUTH = 'auth';
    public const CATEGORY_FORM = 'form';
    public const CATEGORY_SUBMISSION = 'submission';
    public const CATEGORY_INTEGRATION = 'integration';
    public const CATEGORY_BILLING = 'billing';
    public const CATEGORY_WORKSPACE = 'workspace';
    public const CATEGORY_NAVIGATION = 'navigation';
    public const CATEGORY_SECURITY = 'security';
    public const CATEGORY_SYSTEM = 'system';

    /**
     * Action-key prefix → category, consulted in order so the more specific
     * prefixes match first. A key that matches nothing is an admin action,
     * which is what every writer predating categories was.
     *
     * @var array<string, string>
     */
    private const CATEGORY_PREFIXES = [
        'navigation.' => self::CATEGORY_NAVIGATION,
        'page.' => self::CATEGORY_NAVIGATION,
        'checkout.' => self::CATEGORY_BILLING,
        'billing.' => self::CATEGORY_BILLING,
        'subscription.' => self::CATEGORY_BILLING,
        'transaction.' => self::CATEGORY_BILLING,
        'plan.' => self::CATEGORY_BILLING,
        'auth.' => self::CATEGORY_AUTH,
        'login.' => self::CATEGORY_AUTH,
        'logout.' => self::CATEGORY_AUTH,
        'password.' => self::CATEGORY_AUTH,
        'registration.' => self::CATEGORY_AUTH,
        'email.' => self::CATEGORY_AUTH,
        'two_factor.' => self::CATEGORY_SECURITY,
        'security.' => self::CATEGORY_SECURITY,
        'impersonation.' => self::CATEGORY_SECURITY,
        'token.' => self::CATEGORY_SECURITY,
        'submission.' => self::CATEGORY_SUBMISSION,
        'integration.' => self::CATEGORY_INTEGRATION,
        'workspace.' => self::CATEGORY_WORKSPACE,
        'form.' => self::CATEGORY_FORM,
        'template.' => self::CATEGORY_FORM,
        'folder.' => self::CATEGORY_FORM,
        'system.' => self::CATEGORY_SYSTEM,
        // `user.` is the one ambiguous prefix. The established `user.*` actions
        // (`user.block`, `user.offer_plan`) are staff acting on somebody else's
        // account, so admin is the right default — but account-lifecycle events
        // share the same prefix and mean the opposite. Anything a user does to
        // their own account must pass an explicit category rather than rely on
        // this line; see App\Observers\Audit\UserAuditObserver.
        'user.' => self::CATEGORY_ADMIN,
        'admin.' => self::CATEGORY_ADMIN,
    ];

    protected $fillable = [
        'category',
        'actor_id',
        'actor_role',
        'actor_type',
        'actor_name',
        'actor_email',
        'impersonator_id',
        'action',
        'target_type',
        'target_id',
        'workspace_id',
        'status',
        'summary',
        'url',
        'route',
        'method',
        'referrer',
        'search_query',
        'session_id',
        'meta',
        'ip',
        'country',
        'device',
        'browser',
        'platform',
        'duration_ms',
        'user_agent',
    ];

    protected function casts(): array
    {
        return [
            'meta' => 'array',
            'duration_ms' => 'integer',
        ];
    }

    public function actor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'actor_id');
    }

    public function impersonator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'impersonator_id');
    }

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }

    public function scopeForActor(Builder $query, int $actorId): Builder
    {
        return $query->where('actor_id', $actorId);
    }

    public function scopeForTarget(Builder $query, string $type, string|int $id): Builder
    {
        return $query->where('target_type', $type)->where('target_id', (string) $id);
    }

    public function scopeForAction(Builder $query, string $action): Builder
    {
        return $query->where('action', $action);
    }

    public function scopeForCategory(Builder $query, string $category): Builder
    {
        return $query->where('category', $category);
    }

    /** Every step one browser took — the visitor-journey view. */
    public function scopeForSession(Builder $query, string $sessionId): Builder
    {
        return $query->where('session_id', $sessionId);
    }

    public function scopeForWorkspace(Builder $query, int $workspaceId): Builder
    {
        return $query->where('workspace_id', $workspaceId);
    }

    /**
     * @return array<int, string>
     */
    public static function categories(): array
    {
        return [
            self::CATEGORY_ADMIN,
            self::CATEGORY_AUTH,
            self::CATEGORY_SECURITY,
            self::CATEGORY_FORM,
            self::CATEGORY_SUBMISSION,
            self::CATEGORY_INTEGRATION,
            self::CATEGORY_BILLING,
            self::CATEGORY_WORKSPACE,
            self::CATEGORY_NAVIGATION,
            self::CATEGORY_SYSTEM,
        ];
    }

    /**
     * @return array<int, string>
     */
    public static function actorTypes(): array
    {
        return [
            self::ACTOR_ADMIN,
            self::ACTOR_MODERATOR,
            self::ACTOR_USER,
            self::ACTOR_GUEST,
            self::ACTOR_SYSTEM,
        ];
    }

    /**
     * Derive the bucket from the action key, so a new caller gets a sensible
     * category without having to remember to pass one. An explicit category
     * always wins; this is the fallback, not the rule.
     */
    public static function categoryFor(?string $action): string
    {
        $key = Str::lower(trim((string) $action));
        if ($key === '') {
            return self::CATEGORY_SYSTEM;
        }

        foreach (self::CATEGORY_PREFIXES as $prefix => $category) {
            if (str_starts_with($key, $prefix)) {
                return $category;
            }
        }

        return self::CATEGORY_ADMIN;
    }
}
