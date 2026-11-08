<?php

namespace App\Models\CashCow;

use App\Models\User;
use App\Models\Workspace;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * A CashCow store, from the first time its owner opens Formy inside CashCow.
 *
 * `account_token` is the store's credential for CashCow's API. It uses an
 * `encrypted` cast, is hidden from serialisation, and is wiped on disconnect.
 *
 * @property int $id
 * @property int $cashcow_store_id
 * @property string|null $name
 * @property string|null $owner_name
 * @property string|null $owner_email
 * @property array|null $store_urls
 * @property string|null $account_token
 * @property int|null $workspace_id
 * @property string $status
 * @property int $session_version
 */
class CashCowStore extends Model
{
    use HasFactory;

    public const STATUS_ACTIVE = 'active';

    /** CashCow refused the account token; the merchant must open the app again. */
    public const STATUS_ACCESS_LOST = 'access_lost';

    public const STATUS_DISCONNECTED = 'disconnected';

    protected $table = 'cashcow_stores';

    protected $fillable = [
        'cashcow_store_id',
        'cashcow_account_id',
        'name',
        'owner_name',
        'owner_email',
        'store_urls',
        'account_token',
        'account_token_fingerprint',
        'permissions',
        'sms_attestation',
        'workspace_id',
        'linked_by',
        'linked_at',
        'status',
        'session_version',
        'last_launch_at',
        'account_refreshed_at',
        'orders_polled_at',
        'access_lost_at',
        'disconnected_at',
        'disconnected_by',
    ];

    protected $hidden = [
        'account_token',
        'account_token_fingerprint',
    ];

    protected $attributes = [
        'status' => self::STATUS_ACTIVE,
        'session_version' => 1,
    ];

    protected function casts(): array
    {
        return [
            'cashcow_store_id' => 'integer',
            'store_urls' => 'array',
            'account_token' => 'encrypted',
            'session_version' => 'integer',
            'linked_at' => 'datetime',
            'last_launch_at' => 'datetime',
            'account_refreshed_at' => 'datetime',
            'orders_polled_at' => 'datetime',
            'access_lost_at' => 'datetime',
            'sms_attestation' => 'array',
            'disconnected_at' => 'datetime',
        ];
    }

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }

    public function linker(): BelongsTo
    {
        return $this->belongsTo(User::class, 'linked_by');
    }

    public function linkRequests(): HasMany
    {
        return $this->hasMany(CashCowLinkRequest::class, 'cashcow_store_id');
    }

    public function placements(): HasMany
    {
        return $this->hasMany(CashCowPlacement::class, 'cashcow_store_id');
    }

    public function automations(): HasMany
    {
        return $this->hasMany(CashCowAutomation::class, 'cashcow_store_id');
    }

    public function orders(): HasMany
    {
        return $this->hasMany(CashCowOrder::class, 'cashcow_store_id');
    }

    /** Whether Formy currently holds a CashCow credential it may use for this store. */
    public function hasApiAccess(): bool
    {
        return $this->account_token !== null && $this->status === self::STATUS_ACTIVE;
    }

    public function isLinked(): bool
    {
        return $this->workspace_id !== null && $this->status !== self::STATUS_DISCONNECTED;
    }

    /** The storefront address to show and link to: the first known URL. */
    public function primaryUrl(): ?string
    {
        $urls = array_values(array_filter((array) $this->store_urls, 'is_string'));

        return $urls[0] ?? null;
    }

    public function scopeLinkedTo(Builder $query, int $workspaceId): Builder
    {
        return $query->where('workspace_id', $workspaceId)
            ->where('status', '!=', self::STATUS_DISCONNECTED);
    }
}
