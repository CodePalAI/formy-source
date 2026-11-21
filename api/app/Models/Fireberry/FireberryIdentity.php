<?php

namespace App\Models\Fireberry;

use App\Models\Partners\PartnerConnection;
use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A person who uses Formy from inside a Fireberry organization, after
 * proving their email. Senders are identities only — they hold no Formy
 * workspace membership, so they take no seat.
 *
 * @property int $id
 * @property int $partner_connection_id
 * @property string $fireberry_user_id
 * @property string $email
 * @property ?string $full_name
 * @property string $role
 * @property string $status
 * @property ?int $user_id
 * @property int $session_version
 */
class FireberryIdentity extends Model
{
    public const ROLE_OWNER = 'owner';
    public const ROLE_EDITOR = 'editor';
    public const ROLE_SENDER = 'sender';

    public const STATUS_PENDING = 'pending_approval';
    public const STATUS_ACTIVE = 'active';
    public const STATUS_REVOKED = 'revoked';

    protected $fillable = [
        'partner_connection_id',
        'fireberry_user_id',
        'email',
        'full_name',
        'role',
        'status',
        'user_id',
        'approved_by_identity_id',
        'verified_at',
        'approved_at',
        'revoked_at',
        'last_seen_at',
        'session_version',
    ];

    protected $casts = [
        'verified_at' => 'datetime',
        'approved_at' => 'datetime',
        'revoked_at' => 'datetime',
        'last_seen_at' => 'datetime',
        'session_version' => 'integer',
    ];

    public static function normalizeUserId(string $id): string
    {
        return strtolower(trim($id));
    }

    public function connection(): BelongsTo
    {
        return $this->belongsTo(PartnerConnection::class, 'partner_connection_id');
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function isActive(): bool
    {
        return $this->status === self::STATUS_ACTIVE;
    }

    /** Owners and editors may change templates, mapping and the connection. */
    public function canManage(): bool
    {
        return $this->isActive() && in_array($this->role, [self::ROLE_OWNER, self::ROLE_EDITOR], true);
    }

    public function isOwner(): bool
    {
        return $this->isActive() && $this->role === self::ROLE_OWNER;
    }

    /** "תומר גל" for attribution lines; the email when no name is known. */
    public function displayName(): string
    {
        $name = trim((string) $this->full_name);

        return $name !== '' ? $name : (string) $this->email;
    }
}
