<?php

namespace App\Models\Email;

use App\Models\User;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One account's choice about one kind of mail.
 *
 * A row only exists once somebody has expressed a preference: absence means
 * "subscribed". Seeding a row per user per topic on registration would make the
 * table grow with the product's topic list rather than with actual decisions,
 * and would make "did they ever choose this" unanswerable.
 */
class EmailPreference extends Model
{
    use HasFactory;

    protected $fillable = [
        'user_id',
        'topic',
        'subscribed',
        'source',
    ];

    protected $casts = [
        'subscribed' => 'boolean',
    ];

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
