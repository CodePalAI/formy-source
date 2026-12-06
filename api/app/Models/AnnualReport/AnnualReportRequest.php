<?php

namespace App\Models\AnnualReport;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * One annual report a representative sent a client for remote signing.
 *
 * The report itself lives on a dedicated form (`form_id`): its original PDF,
 * one signature field, and the response the client's signature becomes. This
 * row holds what the form cannot: the client's contact details as the
 * representative gave them, the representative's attestation, the link and
 * the pre-agreed code (both as hashes only), the creation and sending context
 * captured on the server, and where the signing stands. Every change to it is
 * also an event in {@see AnnualReportEvent}.
 */
class AnnualReportRequest extends Model
{
    public const STATUS_SENT = 'sent';
    public const STATUS_OPENED = 'opened';
    public const STATUS_VERIFIED = 'verified';
    public const STATUS_SIGNED = 'signed';
    public const STATUS_CANCELLED = 'cancelled';

    /** Computed, never stored: a link past `expires_at` that was not signed. */
    public const STATUS_EXPIRED = 'expired';

    public const METHOD_OTP = 'otp';
    public const METHOD_PASSCODE = 'passcode';
    public const METHOD_BOTH = 'otp_and_passcode';
    public const METHODS = [self::METHOD_OTP, self::METHOD_PASSCODE, self::METHOD_BOTH];

    public const CHANNEL_EMAIL = 'email';
    public const CHANNEL_SMS = 'sms';

    public const IDENTIFICATION_IN_PERSON = 'in_person';
    public const IDENTIFICATION_PRIOR_ACQUAINTANCE = 'prior_acquaintance';
    public const IDENTIFICATIONS = [self::IDENTIFICATION_IN_PERSON, self::IDENTIFICATION_PRIOR_ACQUAINTANCE];

    protected $fillable = [
        'uuid',
        'workspace_id',
        'form_id',
        'created_by',
        'client_name',
        'client_email',
        'client_phone',
        'tax_year',
        'delivery_channel',
        'identity_method',
        'passcode_hash',
        'passcode_hint',
        'passcode_failures',
        'locked_until',
        'token_hash',
        'token_issued_at',
        'expires_at',
        'status',
        'source_sha256',
        'source_byte_length',
        'source_page_count',
        'source_file_name',
        'attestation',
        'created_ip',
        'created_user_agent',
        'sent_at',
        'sent_by',
        'sent_ip',
        'sent_user_agent',
        'first_opened_at',
        'verified_at',
        'identity_verification',
        'read_confirmation',
        'signed_at',
        'form_submission_id',
        'cancelled_at',
        'copies',
        'event_count',
        'chain_tip',
    ];

    protected $hidden = [
        'passcode_hash',
        'token_hash',
    ];

    protected function casts(): array
    {
        return [
            'tax_year' => 'integer',
            'passcode_failures' => 'integer',
            'locked_until' => 'datetime',
            'token_issued_at' => 'datetime',
            'expires_at' => 'datetime',
            'source_byte_length' => 'integer',
            'source_page_count' => 'integer',
            'attestation' => 'array',
            'sent_at' => 'datetime',
            'sent_by' => 'array',
            'first_opened_at' => 'datetime',
            'verified_at' => 'datetime',
            'identity_verification' => 'array',
            'read_confirmation' => 'array',
            'signed_at' => 'datetime',
            'cancelled_at' => 'datetime',
            'copies' => 'array',
            'event_count' => 'integer',
        ];
    }

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }

    public function form(): BelongsTo
    {
        return $this->belongsTo(Form::class);
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    /**
     * Who sent the current link, named as they were when they sent it — the
     * creator, or a colleague who sent it again. The creator when no sender
     * was recorded.
     *
     * @return array{user_id:?int,name:?string,email:?string}
     */
    public function sender(): array
    {
        $sentBy = is_array($this->sent_by) ? $this->sent_by : [];
        if ($sentBy !== []) {
            return [
                'user_id' => isset($sentBy['user_id']) ? (int) $sentBy['user_id'] : null,
                'name' => is_string($sentBy['name'] ?? null) ? $sentBy['name'] : null,
                'email' => is_string($sentBy['email'] ?? null) ? $sentBy['email'] : null,
            ];
        }
        $creator = $this->creator;

        return ['user_id' => $creator?->id, 'name' => $creator?->name, 'email' => $creator?->email];
    }

    public function submission(): BelongsTo
    {
        return $this->belongsTo(FormSubmission::class, 'form_submission_id');
    }

    public function events(): HasMany
    {
        return $this->hasMany(AnnualReportEvent::class)->orderBy('seq');
    }

    public static function hashToken(string $token): string
    {
        return hash('sha256', 'formy-annual-report-link-v1:' . $token);
    }

    public static function findByToken(string $token): ?self
    {
        if (preg_match('/\A[A-Za-z0-9]{48}\z/', $token) !== 1) {
            return null;
        }

        return self::query()->where('token_hash', self::hashToken($token))->first();
    }

    public function usesOtp(): bool
    {
        return in_array($this->identity_method, [self::METHOD_OTP, self::METHOD_BOTH], true);
    }

    public function usesPasscode(): bool
    {
        return in_array($this->identity_method, [self::METHOD_PASSCODE, self::METHOD_BOTH], true);
    }

    public function isSigned(): bool
    {
        return $this->status === self::STATUS_SIGNED;
    }

    public function isCancelled(): bool
    {
        return $this->status === self::STATUS_CANCELLED;
    }

    public function isExpired(): bool
    {
        return ! $this->isSigned() && ! $this->isCancelled()
            && $this->expires_at !== null && $this->expires_at->isPast();
    }

    public function isLocked(): bool
    {
        return $this->locked_until !== null && $this->locked_until->isFuture();
    }

    /** The status a person should see: an unsigned link past its date reads as expired. */
    public function displayStatus(): string
    {
        return $this->isExpired() ? self::STATUS_EXPIRED : (string) $this->status;
    }

    /** Can the client still open and sign this report? */
    public function isSignable(): bool
    {
        return ! $this->isSigned() && ! $this->isCancelled() && ! $this->isExpired();
    }
}
