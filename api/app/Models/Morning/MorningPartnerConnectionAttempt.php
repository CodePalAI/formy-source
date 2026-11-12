<?php

namespace App\Models\Morning;

use App\Models\User;
use App\Models\Workspace;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;

/**
 * One request asking a Morning user to approve connecting their business to
 * Formy (Morning Partners API, `POST /partners/users/connection`).
 *
 * The request carries a callback URL whose last path segment is a random,
 * single-use token. Only the token's hash is stored, so reading this table
 * does not let anyone forge a callback — and forging one also needs Formy's
 * partner code, because Morning signs every callback body with it. The key
 * Morning returns is encrypted straight into a MorningConnection and never
 * lands on this row.
 *
 * Lifecycle: `pending` until Morning calls back (`consumed`), the owner
 * cancels (`cancelled`), another request for the same email completes first
 * (`superseded`), Morning refuses the request (`failed`), or the approval
 * window closes (`expired`, derived from `expires_at` rather than written).
 */
class MorningPartnerConnectionAttempt extends Model
{
    use HasFactory;

    public const STATUS_PENDING = 'pending';
    public const STATUS_CONSUMED = 'consumed';
    public const STATUS_EXPIRED = 'expired';
    public const STATUS_FAILED = 'failed';
    public const STATUS_CANCELLED = 'cancelled';
    public const STATUS_SUPERSEDED = 'superseded';

    /** Length of the random callback token in the URL path. */
    public const TOKEN_LENGTH = 48;

    protected $table = 'morning_partner_connection_attempts';

    protected $fillable = [
        'workspace_id',
        'user_id',
        'email',
        'state_hash',
        'environment',
        'status',
        'failure_reason',
        'last_error_code',
        'last_error_at',
        'morning_connection_id',
        'reconnect_connection_id',
        'expires_at',
        'request_sent_at',
        'consumed_at',
        'cancelled_at',
        'cancelled_by',
        'callback_count',
        'last_callback_at',
        'callback_overdue_at',
    ];

    protected $attributes = [
        'status' => self::STATUS_PENDING,
        'callback_count' => 0,
    ];

    protected function casts(): array
    {
        return [
            'expires_at' => 'datetime',
            'consumed_at' => 'datetime',
            'request_sent_at' => 'datetime',
            'last_error_at' => 'datetime',
            'cancelled_at' => 'datetime',
            'last_callback_at' => 'datetime',
            'callback_overdue_at' => 'datetime',
            'callback_count' => 'integer',
        ];
    }

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function connection(): BelongsTo
    {
        return $this->belongsTo(MorningConnection::class, 'morning_connection_id')->withTrashed();
    }

    public function reconnectConnection(): BelongsTo
    {
        return $this->belongsTo(MorningConnection::class, 'reconnect_connection_id')->withTrashed();
    }

    /**
     * Hash a callback token for storage/lookup.
     *
     * SHA-256 without a salt is correct here precisely because the input is a
     * long random string: there is nothing to brute-force, and an unsalted
     * digest is what makes lookup by hash possible.
     */
    public static function hashState(string $state): string
    {
        return hash('sha256', $state);
    }

    /**
     * Normalize a Morning login email the same way on both sides of the
     * handshake: what we asked Morning to email, and what Morning says
     * approved.
     */
    public static function normalizeEmail(string $email): string
    {
        return mb_strtolower(trim($email));
    }

    /**
     * Create a request and return the raw callback token exactly once. The
     * caller puts it in the callback URL; the database only ever sees the hash.
     *
     * @return array{0: self, 1: string}
     */
    public static function start(
        Workspace $workspace,
        ?User $user,
        string $environment,
        string $email,
        ?MorningConnection $reconnect = null,
        ?int $ttlSeconds = null,
    ): array {
        $token = Str::random(self::TOKEN_LENGTH);
        $ttlSeconds ??= (int) config('morning.partner.approval_ttl_hours', 72) * 3600;

        $attempt = self::create([
            'workspace_id' => $workspace->id,
            'user_id' => $user?->id,
            'email' => self::normalizeEmail($email),
            'state_hash' => self::hashState($token),
            'environment' => $environment,
            'status' => self::STATUS_PENDING,
            'reconnect_connection_id' => $reconnect?->id,
            'expires_at' => now()->addSeconds($ttlSeconds),
        ]);

        return [$attempt, $token];
    }

    public static function findByToken(string $token): ?self
    {
        return self::query()->where('state_hash', self::hashState($token))->first();
    }

    /**
     * Until when a callback for this request is still honoured. The approval
     * window Morning advertises, plus a short grace for callback latency.
     */
    public function callbackDeadline(): ?Carbon
    {
        return $this->expires_at?->copy()->addMinutes((int) config('morning.partner.callback_grace_minutes', 60));
    }

    public function isPending(): bool
    {
        return $this->status === self::STATUS_PENDING
            && $this->consumed_at === null
            && $this->expires_at !== null
            && $this->expires_at->isFuture();
    }

    /**
     * Whether a callback may still complete this request. Wider than
     * isPending() by the grace period only.
     */
    public function isRedeemable(): bool
    {
        return $this->status === self::STATUS_PENDING
            && $this->consumed_at === null
            && $this->callbackDeadline() !== null
            && $this->callbackDeadline()->isFuture();
    }

    /**
     * The status shown to the owner: an expired request is never written as
     * such, it simply stops being pending.
     */
    public function displayStatus(): string
    {
        if ($this->status === self::STATUS_PENDING && !$this->isPending()) {
            return self::STATUS_EXPIRED;
        }

        return $this->status;
    }

    /**
     * Pending requests for the same Morning email, in the same workspace and
     * environment. Any of them may be completed by any of their approvals.
     */
    public function scopeSiblingsOf(Builder $query, self $attempt): Builder
    {
        return $query->where('workspace_id', $attempt->workspace_id)
            ->where('environment', $attempt->environment)
            ->where('email', $attempt->email)
            ->whereKeyNot($attempt->getKey());
    }

    /**
     * Atomically claim this request.
     *
     * The conditional UPDATE is the whole point: two concurrent callbacks
     * carrying the same token race here, and exactly one sees a non-zero
     * affected-row count. Checking isRedeemable() and then saving would let
     * both through.
     */
    public function claim(): bool
    {
        $graceMinutes = (int) config('morning.partner.callback_grace_minutes', 60);

        $claimed = static::query()
            ->whereKey($this->getKey())
            ->where('status', self::STATUS_PENDING)
            ->whereNull('consumed_at')
            ->where('expires_at', '>', now()->subMinutes($graceMinutes))
            ->update([
                'status' => self::STATUS_CONSUMED,
                'consumed_at' => now(),
                'updated_at' => now(),
            ]);

        if ($claimed === 0) {
            return false;
        }

        $this->refresh();

        return true;
    }

    public function recordCallback(): void
    {
        static::query()->whereKey($this->getKey())->increment('callback_count', 1, [
            'last_callback_at' => now(),
            'updated_at' => now(),
        ]);

        $this->refresh();
    }

    /**
     * Only a request still waiting can fail. Conditional, like claim(): an
     * approval that landed while Morning's answer to the request itself was
     * still on its way must not be turned back into a failure.
     */
    public function markFailed(string $reason, ?string $errorCode = null): bool
    {
        $failed = static::query()
            ->whereKey($this->getKey())
            ->where('status', self::STATUS_PENDING)
            ->whereNull('consumed_at')
            ->update([
                'status' => self::STATUS_FAILED,
                'failure_reason' => $reason,
                'last_error_code' => $errorCode ?? $reason,
                'last_error_at' => now(),
                'updated_at' => now(),
            ]) > 0;

        $this->refresh();

        return $failed;
    }

    public function markCancelled(?User $actor = null): bool
    {
        return static::query()
            ->whereKey($this->getKey())
            ->where('status', self::STATUS_PENDING)
            ->update([
                'status' => self::STATUS_CANCELLED,
                'cancelled_at' => now(),
                'cancelled_by' => $actor?->id,
                'updated_at' => now(),
            ]) > 0;
    }
}
