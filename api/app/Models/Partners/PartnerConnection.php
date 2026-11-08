<?php

namespace App\Models\Partners;

use App\Models\User;
use App\Models\Workspace;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * An account that arrived from inside another product, and how far it got.
 *
 * Separate from first-touch acquisition on purpose; see
 * 2026_10_24_200000_create_partner_connections_table.
 *
 * @property int $id
 * @property string $partner
 * @property string $external_org_id
 * @property ?int $workspace_id
 * @property ?int $owner_user_id
 * @property string $status
 * @property int $session_version
 */
class PartnerConnection extends Model
{
    public const PARTNER_FIREBERRY = 'fireberry';
    public const PARTNER_CASHCOW = 'cashcow';
    public const PARTNER_MORNING = 'morning';

    public const PARTNERS = [self::PARTNER_FIREBERRY, self::PARTNER_CASHCOW, self::PARTNER_MORNING];

    public const STATUS_PROVISIONAL = 'provisional';
    public const STATUS_VERIFIED = 'verified';
    public const STATUS_TOKEN_CONNECTED = 'token_connected';
    public const STATUS_DISCONNECTED = 'disconnected';

    /** Funnel steps, in order, with the column that stamps each. */
    public const FUNNEL = [
        'first_open' => 'first_seen_at',
        'account' => 'verified_at',
        'first_send' => 'first_send_at',
        'first_completion' => 'first_completion_at',
        'first_write_back' => 'first_write_back_at',
        'token_connected' => 'token_connected_at',
        'paid' => 'paid_at',
    ];

    protected $fillable = [
        'partner',
        'external_org_id',
        'external_org_name',
        'workspace_id',
        'owner_user_id',
        'installed_by_external_user_id',
        'installed_by_name',
        'status',
        'first_seen_at',
        'verified_at',
        'token_connected_at',
        'disconnected_at',
        'last_seen_at',
        'last_sync_at',
        'last_error_at',
        'last_error_code',
        'first_send_at',
        'first_real_send_at',
        'first_completion_at',
        'first_write_back_at',
        'paid_at',
        'test_completions',
        'session_version',
        'meta',
    ];

    protected $casts = [
        'first_seen_at' => 'datetime',
        'verified_at' => 'datetime',
        'token_connected_at' => 'datetime',
        'disconnected_at' => 'datetime',
        'last_seen_at' => 'datetime',
        'last_sync_at' => 'datetime',
        'last_error_at' => 'datetime',
        'first_send_at' => 'datetime',
        'first_real_send_at' => 'datetime',
        'first_completion_at' => 'datetime',
        'first_write_back_at' => 'datetime',
        'paid_at' => 'datetime',
        'test_completions' => 'integer',
        'session_version' => 'integer',
        'meta' => 'array',
    ];

    public static function normalizeOrgId(string $id): string
    {
        return strtolower(trim($id));
    }

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }

    public function owner(): BelongsTo
    {
        return $this->belongsTo(User::class, 'owner_user_id');
    }

    public function events(): HasMany
    {
        return $this->hasMany(PartnerEvent::class);
    }

    public function isConnected(): bool
    {
        return $this->workspace_id !== null
            && in_array($this->status, [self::STATUS_VERIFIED, self::STATUS_TOKEN_CONNECTED], true);
    }

    public function isFireberry(): bool
    {
        return $this->partner === self::PARTNER_FIREBERRY;
    }
}
