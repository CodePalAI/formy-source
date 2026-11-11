<?php

namespace App\Models\Forms;

use App\Models\User;
use App\Models\Workspace;
use Illuminate\Database\Eloquent\Concerns\HasUlids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One form, sent to one person, already holding what the sender knows.
 *
 * The link carries only an opaque token; the values the form opens with are
 * here, encrypted, and reach the form by POST. See
 * 2026_10_24_200200_create_fill_links_table.
 *
 * @property string $id
 * @property int $form_id
 * @property int $workspace_id
 * @property string $status
 * @property string $channel
 * @property bool $is_test
 * @property ?array $prefill
 * @property ?array $field_modes
 * @property ?array $external_ref
 */
class FillLink extends Model
{
    use HasUlids;

    public const STATUS_CREATED = 'created';
    public const STATUS_SENT = 'sent';
    public const STATUS_OPENED = 'opened';
    public const STATUS_COMPLETED = 'completed';
    public const STATUS_EXPIRED = 'expired';
    public const STATUS_CANCELLED = 'cancelled';

    public const CHANNEL_SMS = 'sms';
    public const CHANNEL_EMAIL = 'email';
    public const CHANNEL_WHATSAPP_ME = 'whatsapp_me';
    public const CHANNEL_COPY = 'copy';
    public const CHANNEL_QR = 'qr';
    public const CHANNEL_SELF = 'self';
    public const CHANNEL_API = 'api';

    public const CHANNELS = [
        self::CHANNEL_SMS, self::CHANNEL_EMAIL, self::CHANNEL_WHATSAPP_ME,
        self::CHANNEL_COPY, self::CHANNEL_QR, self::CHANNEL_SELF, self::CHANNEL_API,
    ];

    /** Field modes for one recipient. */
    public const MODE_ASK = 'ask';
    public const MODE_CONFIRM = 'confirm';
    public const MODE_LOCK = 'lock';
    public const MODE_HIDE = 'hide';

    public const MODES = [self::MODE_ASK, self::MODE_CONFIRM, self::MODE_LOCK, self::MODE_HIDE];

    public const SOURCE_FIREBERRY = 'fireberry';
    public const SOURCE_API = 'api';

    protected $fillable = [
        'form_id',
        'workspace_id',
        'token_hash',
        'status',
        'channel',
        'is_test',
        'recipient_name',
        'recipient_phone',
        'recipient_email',
        'prefill',
        'field_modes',
        'external_ref',
        'external_partner',
        'external_record_id',
        'partner_connection_id',
        'sent_by_user_id',
        'sent_by_fireberry_identity_id',
        'sent_by_name',
        'source',
        'sent_at',
        'first_opened_at',
        'completed_at',
        'cancelled_at',
        'expires_at',
        'reminder_count',
        'last_reminded_at',
        'submission_id',
        'entitled_at_send',
        'prefill_purged_at',
    ];

    protected $hidden = ['token_hash', 'prefill', 'recipient_phone', 'recipient_email'];

    protected $casts = [
        'is_test' => 'boolean',
        'recipient_phone' => 'encrypted',
        'recipient_email' => 'encrypted',
        'prefill' => 'encrypted:array',
        'field_modes' => 'array',
        'external_ref' => 'array',
        'sent_at' => 'datetime',
        'first_opened_at' => 'datetime',
        'completed_at' => 'datetime',
        'cancelled_at' => 'datetime',
        'expires_at' => 'datetime',
        'reminder_count' => 'integer',
        'last_reminded_at' => 'datetime',
        'entitled_at_send' => 'boolean',
        'prefill_purged_at' => 'datetime',
    ];

    public static function hashToken(string $token): string
    {
        return hash('sha256', 'fill-link:' . $token);
    }

    public function form(): BelongsTo
    {
        return $this->belongsTo(Form::class);
    }

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }

    public function sentBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'sent_by_user_id');
    }

    public function submission(): BelongsTo
    {
        return $this->belongsTo(FormSubmission::class, 'submission_id');
    }

    /** The status a reader should see: an unfinished link past its deadline has expired. */
    public function effectiveStatus(): string
    {
        if (in_array($this->status, [self::STATUS_CREATED, self::STATUS_SENT, self::STATUS_OPENED], true)
            && $this->expires_at !== null && $this->expires_at->isPast()) {
            return self::STATUS_EXPIRED;
        }

        return $this->status;
    }

    /** Can still be opened and answered. */
    public function isOpenable(): bool
    {
        return in_array($this->effectiveStatus(), [self::STATUS_CREATED, self::STATUS_SENT, self::STATUS_OPENED], true);
    }

    public function isFinal(): bool
    {
        return in_array($this->effectiveStatus(), [self::STATUS_COMPLETED, self::STATUS_EXPIRED, self::STATUS_CANCELLED], true);
    }

    /** @return array<string,string> field id => mode */
    public function modes(): array
    {
        return is_array($this->field_modes) ? $this->field_modes : [];
    }

    public function modeFor(string $fieldId): string
    {
        $mode = $this->modes()[$fieldId] ?? self::MODE_ASK;

        return in_array($mode, self::MODES, true) ? $mode : self::MODE_ASK;
    }
}
