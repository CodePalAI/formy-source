<?php

namespace App\Models\Email;

use App\Models\User;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Str;

/**
 * A saved audience.
 *
 * Exists so that "everyone on a paid plan who has not published a form" is
 * written down once and reviewed once, instead of being retyped — slightly
 * differently, and slightly wrong — into each campaign that needs it.
 */
class EmailSegment extends Model
{
    use HasFactory;

    protected $fillable = [
        'uuid',
        'key',
        'name',
        'description',
        'entity',
        'filter',
        'is_system',
        'created_by',
        'cached_size',
        'cached_size_at',
    ];

    protected $casts = [
        'filter' => 'array',
        'is_system' => 'boolean',
        'cached_size' => 'integer',
        'cached_size_at' => 'datetime',
    ];

    protected static function booted(): void
    {
        static::creating(function (self $segment) {
            $segment->uuid ??= (string) Str::uuid();
        });
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function broadcasts(): HasMany
    {
        return $this->hasMany(EmailBroadcast::class);
    }

    public function getRouteKeyName(): string
    {
        return 'uuid';
    }
}
