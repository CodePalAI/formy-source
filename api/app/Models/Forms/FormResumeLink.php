<?php

namespace App\Models\Forms;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Concerns\HasUlids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One emailed "continue where you stopped" link for one saved draft.
 *
 * The link carries only an opaque token; this row keeps its hash, the
 * encrypted address it went to, and where in the form the respondent was.
 * See 2026_11_10_130100_create_form_resume_links_table.
 *
 * @property string $id
 * @property int $form_id
 * @property int $form_submission_id
 * @property string $token_hash
 * @property ?string $email
 * @property ?array $position
 * @property bool $owns_draft
 * @property \Illuminate\Support\Carbon $expires_at
 * @property ?\Illuminate\Support\Carbon $opened_at
 * @property ?\Illuminate\Support\Carbon $revoked_at
 * @property ?string $revoked_reason
 */
class FormResumeLink extends Model
{
    use HasUlids;

    /** A newer save of the same draft sent a newer link. */
    public const REVOKED_REPLACED = 'replaced';

    /** The respondent said the address was not theirs, or asked to forget it. */
    public const REVOKED_RESPONDENT = 'respondent';

    /** The draft was finished: the link has nothing left to reopen. */
    public const REVOKED_COMPLETED = 'completed';

    public const TOKEN_LENGTH = 40;

    protected $fillable = [
        'form_id',
        'form_submission_id',
        'token_hash',
        'email',
        'position',
        'owns_draft',
        'expires_at',
        'opened_at',
        'revoked_at',
        'revoked_reason',
    ];

    protected $hidden = ['token_hash', 'email'];

    protected $casts = [
        'email' => 'encrypted',
        'position' => 'array',
        'owns_draft' => 'boolean',
        'expires_at' => 'datetime',
        'opened_at' => 'datetime',
        'revoked_at' => 'datetime',
    ];

    public static function hashToken(string $token): string
    {
        return hash('sha256', 'resume-link:' . $token);
    }

    public function form(): BelongsTo
    {
        return $this->belongsTo(Form::class);
    }

    public function submission(): BelongsTo
    {
        return $this->belongsTo(FormSubmission::class, 'form_submission_id');
    }

    public function isRevoked(): bool
    {
        return $this->revoked_at !== null;
    }

    public function hasExpired(): bool
    {
        return $this->expires_at->isPast();
    }

    public function isLive(): bool
    {
        return ! $this->isRevoked() && ! $this->hasExpired();
    }

    /** Links that still open their draft. */
    public function scopeLive(Builder $query): Builder
    {
        return $query->whereNull('revoked_at')->where('expires_at', '>', now());
    }
}
