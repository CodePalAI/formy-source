<?php

namespace App\Models\Integration;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\OAuthProvider;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class DriveSubmissionDelivery extends Model
{
    public const PAYLOAD_VERSION = 1;

    public const STATE_PENDING = 'pending';
    public const STATE_PROCESSING = 'processing';
    public const STATE_SUCCEEDED = 'succeeded';
    public const STATE_NO_FILES = 'no_files';
    public const STATE_SKIPPED = 'skipped';
    public const STATE_BLOCKED = 'blocked';
    public const STATE_MISSING_FILES = 'missing_files';
    public const STATE_PARTIAL = 'partial';
    public const STATE_FAILED = 'failed';
    public const STATE_UNCERTAIN = 'uncertain';
    public const STATE_CANCELLED = 'cancelled';

    protected $guarded = ['id'];

    protected $hidden = ['payload', 'settings', 'manifest', 'account_hash', 'claim_token'];

    protected $attributes = [
        'state' => self::STATE_PENDING,
        'payload_version' => self::PAYLOAD_VERSION,
        'attempts' => 0,
        'retry_count' => 0,
    ];

    protected function casts(): array
    {
        return [
            'payload' => 'array',
            'settings' => 'array',
            'manifest' => 'array',
            'destination' => 'array',
            'payload_version' => 'integer',
            'oauth_id' => 'integer',
            'attempts' => 'integer',
            'retry_count' => 'integer',
            'lease_expires_at' => 'datetime',
            'next_attempt_at' => 'datetime',
            'delivered_at' => 'datetime',
            'payload_cleared_at' => 'datetime',
        ];
    }

    public function form(): BelongsTo
    {
        return $this->belongsTo(Form::class);
    }

    public function submission(): BelongsTo
    {
        return $this->belongsTo(FormSubmission::class, 'form_submission_id');
    }

    public function formIntegration(): BelongsTo
    {
        return $this->belongsTo(FormIntegration::class)->withTrashed();
    }

    public function provider(): BelongsTo
    {
        return $this->belongsTo(OAuthProvider::class, 'oauth_id');
    }

    public function files(): HasMany
    {
        return $this->hasMany(DriveSubmissionFile::class)->orderBy('position');
    }

    public function isWaiting(): bool
    {
        return in_array($this->state, [self::STATE_PENDING, self::STATE_PROCESSING], true)
            || ($this->state === self::STATE_UNCERTAIN && $this->next_attempt_at !== null);
    }

    public function claim(): ?string
    {
        $token = (string) Str::uuid();
        $now = now();

        $claimed = static::query()->whereKey($this->id)
            ->where(function ($query) use ($now) {
                $query->where(function ($query) use ($now) {
                    $query->where('state', self::STATE_PENDING)
                        ->where(fn ($query) => $query->whereNull('next_attempt_at')->orWhere('next_attempt_at', '<=', $now));
                })->orWhere(function ($query) use ($now) {
                    $query->where('state', self::STATE_UNCERTAIN)
                        ->whereNotNull('next_attempt_at')->where('next_attempt_at', '<=', $now);
                });
            })
            ->update([
                'state' => self::STATE_PROCESSING,
                'claim_token' => $token,
                'lease_expires_at' => $now->copy()->addSeconds(max(300, (int) config('google_drive.delivery_lease_seconds', 300))),
                'next_attempt_at' => null,
                'attempts' => DB::raw('attempts + 1'),
                'updated_at' => $now,
            ]);

        if ($claimed !== 1) {
            return null;
        }

        $this->refresh();

        return $token;
    }

    public function ownsClaim(string $token): bool
    {
        return $this->state === self::STATE_PROCESSING
            && $this->claim_token === $token
            && $this->lease_expires_at?->isFuture();
    }

    /** Fence every local receipt write, including writes after a remote success. */
    public function updateOwned(string $token, array $attributes): bool
    {
        $updated = static::query()->whereKey($this->id)
            ->where('state', self::STATE_PROCESSING)
            ->where('claim_token', $token)
            ->where('lease_expires_at', '>', now())
            ->update($this->serializedAttributes($attributes) + ['updated_at' => now()]);

        if ($updated === 1) {
            $this->refresh();
        }

        return $updated === 1;
    }

    public function finish(string $token, string $state, array $attributes = []): bool
    {
        return $this->updateOwned($token, $attributes + [
            'state' => $state,
            'claim_token' => null,
            'lease_expires_at' => null,
        ]);
    }

    private function serializedAttributes(array $attributes): array
    {
        $model = new static();
        $model->forceFill($attributes);

        return array_intersect_key($model->getAttributes(), $attributes);
    }
}
