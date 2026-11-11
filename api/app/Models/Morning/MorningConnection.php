<?php

namespace App\Models\Morning;

use App\Models\User;
use App\Models\Workspace;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * A workspace's credentials for one Morning (חשבונית ירוקה) business.
 *
 * Credentials arrive one way only: the business owner approves a connection
 * request in an email from Morning, and Morning posts a key it created for
 * their business to Formy's callback (see MorningPartnerCallbackHandler).
 * `morning_user_id` and `morning_email` are the non-secret identity Morning
 * reports for the approving user.
 *
 * Secrets use Eloquent `encrypted` casts and are listed in `$hidden`, so a
 * connection can be serialized without leaking the key. Nothing here is ever
 * written into `form_integrations.data`, which the frontend receives verbatim.
 */
class MorningConnection extends Model
{
    use HasFactory;
    use SoftDeletes;

    public const ENVIRONMENT_SANDBOX = 'sandbox';
    public const ENVIRONMENT_PRODUCTION = 'production';

    /**
     * Pre-partner connections created from a pasted key. None were ever
     * stored in production and nothing creates them any more; the constant
     * stays only so an old row reads as what it is.
     */
    public const AUTH_MODE_API_KEY = 'api_key';
    public const AUTH_MODE_PARTNER = 'partner';

    /** Formy asked Morning to remove the connection; the job has not run yet. */
    public const PROVIDER_DISCONNECT_PENDING = 'pending';
    /** Morning confirmed the removal. */
    public const PROVIDER_DISCONNECT_DONE = 'disconnected';
    /** Morning said the user was not connected any more. */
    public const PROVIDER_DISCONNECT_ALREADY = 'already_disconnected';
    /** Another live connection uses the same Morning user, so Morning was not asked. */
    public const PROVIDER_DISCONNECT_KEPT_SHARED = 'kept_shared';
    /** Every attempt to ask Morning failed; see the runbook. */
    public const PROVIDER_DISCONNECT_FAILED = 'failed';
    /** Not a partner connection: there is nothing to remove at Morning. */
    public const PROVIDER_DISCONNECT_NOT_APPLICABLE = 'not_applicable';

    /** Credentials saved, never successfully exchanged for a token yet. */
    public const STATUS_PENDING = 'pending';
    /** Last verification succeeded; safe to issue with. */
    public const STATUS_VERIFIED = 'verified';
    /** Provider rejected the credentials; the customer must fix them. */
    public const STATUS_INVALID = 'invalid';
    /** Explicitly disconnected or revoked; history is retained. */
    public const STATUS_REVOKED = 'revoked';
    /** Workspace lost the plan feature; retained, but writes are blocked. */
    public const STATUS_PLAN_PAUSED = 'plan_paused';

    protected $table = 'morning_connections';

    protected $fillable = [
        'workspace_id',
        'name',
        'environment',
        'auth_mode',
        'morning_user_id',
        'morning_business_id',
        'morning_email',
        'partner_attempt_id',
        'api_key_id',
        'api_key_secret',
        'status',
        'business',
        'provider_disconnect',
        'provider_disconnected_at',
        'created_by',
        'updated_by',
    ];

    /**
     * Belt and braces alongside the API resource: even an accidental
     * `->toArray()` in a log line or an exception context cannot emit the
     * credentials.
     */
    protected $hidden = [
        'api_key_id',
        'api_key_secret',
    ];

    /**
     * Mirror the database defaults on the model.
     *
     * Without this, a freshly `create()`d instance carries a null
     * `credential_version` until it is refreshed, and the bearer-token cache
     * key (which includes the version) would differ between the instance
     * that created the row and every later read of it.
     */
    protected $attributes = [
        'auth_mode' => self::AUTH_MODE_PARTNER,
        'status' => self::STATUS_PENDING,
        'credential_version' => 1,
    ];

    protected function casts(): array
    {
        return [
            'api_key_id' => 'encrypted',
            'api_key_secret' => 'encrypted',
            'business' => 'array',
            'credential_version' => 'integer',
            'last_verified_at' => 'datetime',
            'last_error_at' => 'datetime',
            'provider_disconnected_at' => 'datetime',
        ];
    }

    protected static function booted(): void
    {
        // The fingerprint is derived, never supplied. Keeping it in a model
        // hook means every write path — controller, console command, test —
        // produces the same masked value.
        static::saving(function (self $connection) {
            if ($connection->isDirty('api_key_id')) {
                $connection->credential_fingerprint = self::fingerprint($connection->api_key_id);
            }
        });
    }

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function partnerAttempt(): BelongsTo
    {
        return $this->belongsTo(MorningPartnerConnectionAttempt::class, 'partner_attempt_id');
    }

    /**
     * A key that arrived on an approval which had already delivered one.
     * Morning may create one key per business of the approving user; until
     * that is pinned down this is shown as "another key from the same
     * approval", never attached to a form automatically.
     */
    public function isAdditionalKey(): bool
    {
        $attempt = $this->partnerAttempt;

        return $attempt !== null
            && $attempt->morning_connection_id !== null
            && (int) $attempt->morning_connection_id !== (int) $this->id;
    }

    /**
     * Last four characters of the key id, which Morning itself displays. Safe
     * to show an admin so they can tell two connections apart.
     */
    public static function fingerprint(?string $keyId): ?string
    {
        if ($keyId === null || $keyId === '') {
            return null;
        }

        return mb_substr($keyId, -4);
    }

    public function isProduction(): bool
    {
        return $this->environment === self::ENVIRONMENT_PRODUCTION;
    }

    public function isPartner(): bool
    {
        return $this->auth_mode === self::AUTH_MODE_PARTNER;
    }

    /**
     * Live connections, in any workspace, that use the same Morning user in
     * the same environment. "Same user" is the masked id Morning reports or,
     * failing that, the login email — Morning removes a partner connection by
     * email, for every business of that user at once.
     */
    public function scopeSharingMorningUser(
        Builder $query,
        string $environment,
        ?string $morningUserId,
        ?string $morningEmail,
    ): Builder {
        return $query->where('environment', $environment)
            ->where('auth_mode', self::AUTH_MODE_PARTNER)
            ->where('status', '!=', self::STATUS_REVOKED)
            ->where(function (Builder $query) use ($morningUserId, $morningEmail) {
                $matched = false;
                if (is_string($morningUserId) && $morningUserId !== '') {
                    $query->where('morning_user_id', $morningUserId);
                    $matched = true;
                }
                if (is_string($morningEmail) && $morningEmail !== '') {
                    $query->orWhere('morning_email', MorningPartnerConnectionAttempt::normalizeEmail($morningEmail));
                    $matched = true;
                }
                if (!$matched) {
                    $query->whereRaw('1 = 0');
                }
            });
    }

    /**
     * Whether this connection may be used for a provider write right now.
     * Deliberately narrow: only a verified connection qualifies, so a
     * revoked, invalid, pending or plan-paused connection can never issue.
     */
    public function isUsable(): bool
    {
        return $this->status === self::STATUS_VERIFIED && !$this->trashed();
    }

    public function markVerified(array $business = []): self
    {
        $this->forceFill([
            'status' => self::STATUS_VERIFIED,
            'business' => $business ?: $this->business,
            'last_verified_at' => now(),
            'last_error_at' => null,
            'last_error_code' => null,
            'last_error_message' => null,
        ])->save();

        return $this;
    }

    public function markInvalid(?string $code = null, ?string $message = null): self
    {
        $this->forceFill([
            'status' => self::STATUS_INVALID,
            'last_error_at' => now(),
            'last_error_code' => $code,
            'last_error_message' => $message,
        ])->save();

        return $this;
    }
}
