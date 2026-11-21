<?php

namespace App\Models\Payments;

use App\Models\User;
use App\Models\Workspace;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Support\Str;

/**
 * A workspace's credentials for one terminal of its own payment provider.
 *
 * The money goes from the payer to the business through the business's own
 * terminal; Formy only asks the provider for a payment page and, afterwards,
 * whether it was paid. So the credentials are the business's keys to its own
 * account: encrypted at rest, in `$hidden`, never written to a log or sent to
 * the browser. PaymentConnectionResource is an explicit allow-list on top.
 *
 * A form's payment block points at one connection by `public_id`.
 */
class PaymentConnection extends Model
{
    use HasFactory;
    use SoftDeletes;

    public const PROVIDER_CARDCOM = 'cardcom';

    public const ENVIRONMENT_LIVE = 'live';
    /** One of the provider's shared public test terminals. */
    public const ENVIRONMENT_TEST = 'test';

    /** Saved, never successfully checked yet. */
    public const STATUS_PENDING = 'pending';
    /** The last check passed. */
    public const STATUS_VERIFIED = 'verified';
    /** The provider rejected the credentials; the owner must fix them. */
    public const STATUS_INVALID = 'invalid';
    /** Disconnected by the owner. Kept for history and in-flight checks. */
    public const STATUS_REVOKED = 'revoked';

    public const SOURCE_MANUAL = 'manual';

    protected $table = 'payment_connections';

    protected $fillable = [
        'workspace_id',
        'provider',
        'label',
        'account_identifier',
        'credentials',
        'environment',
        'status',
        'last_checked_at',
        'last_error_code',
        'invalid_since',
        'onboarding_source',
        'external_account_ref',
        'created_by',
        'updated_by',
        'revoked_at',
        'credentials_purged_at',
    ];

    /**
     * Belt and braces alongside the resource: an accidental `toArray()` in a
     * log line or an exception context cannot emit the credentials.
     */
    protected $hidden = [
        'credentials',
        'credentials_fingerprint',
    ];

    protected $attributes = [
        'environment' => self::ENVIRONMENT_LIVE,
        'status' => self::STATUS_PENDING,
        'credentials_version' => 1,
        'onboarding_source' => self::SOURCE_MANUAL,
    ];

    protected function casts(): array
    {
        return [
            'credentials' => 'encrypted:array',
            'credentials_version' => 'integer',
            'last_checked_at' => 'datetime',
            'invalid_since' => 'datetime',
            'revoked_at' => 'datetime',
            'credentials_purged_at' => 'datetime',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $connection) {
            $connection->public_id ??= (string) Str::uuid();
        });

        // Derived, never supplied, so every write path produces the same
        // value. Purging credentials clears it.
        static::saving(function (self $connection) {
            if ($connection->isDirty('credentials') || $connection->isDirty('account_identifier')) {
                $connection->credentials_fingerprint = self::fingerprintFor(
                    (string) $connection->provider,
                    (string) $connection->account_identifier,
                    $connection->credentials,
                );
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

    public function formPayments(): HasMany
    {
        return $this->hasMany(FormPayment::class);
    }

    public function attempts(): HasMany
    {
        return $this->hasMany(PaymentAttempt::class);
    }

    /**
     * HMAC under the app key, so equal credentials can be recognised without
     * decrypting and a leaked fingerprint reveals nothing.
     */
    public static function fingerprintFor(string $provider, string $accountIdentifier, ?array $credentials): ?string
    {
        if ($credentials === null || $credentials === []) {
            return null;
        }

        ksort($credentials);

        return hash_hmac(
            'sha256',
            $provider."\n".$accountIdentifier."\n".json_encode($credentials),
            (string) config('app.key')
        );
    }

    public function credential(string $key): ?string
    {
        $value = ($this->credentials ?? [])[$key] ?? null;

        return is_string($value) && $value !== '' ? $value : null;
    }

    public function isTestEnvironment(): bool
    {
        return $this->environment === self::ENVIRONMENT_TEST;
    }

    public function isRevoked(): bool
    {
        return $this->status === self::STATUS_REVOKED;
    }

    /** May Formy create new payment pages with this connection? */
    public function acceptsNewPayments(): bool
    {
        return in_array($this->status, [self::STATUS_VERIFIED, self::STATUS_PENDING], true)
            && $this->credential('api_name') !== null;
    }

    /**
     * May Formy still ask the provider about pages it already created? A
     * disconnected terminal keeps its credentials for a grace period so a
     * payer who was mid-payment is still recognised.
     */
    public function canVerifyExistingPayments(): bool
    {
        if ($this->credential('api_name') === null) {
            return false;
        }

        if (!$this->isRevoked()) {
            return true;
        }

        $grace = (int) config('payments.cardcom.revoked_credentials_grace_hours', 48);

        return $this->revoked_at !== null && $this->revoked_at->gt(now()->subHours($grace));
    }
}
