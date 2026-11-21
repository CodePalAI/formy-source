<?php

namespace App\Models\Studio;

use App\Models\User;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A message in a studio conversation. An assistant message has a `kind`
 * (question | change | clarify | unsupported), the fields of that kind in
 * `payload`, the run it started, and a `trace` of how it was produced.
 */
class StudioChatMessage extends Model
{
    use HasUuids;

    public const ROLE_USER = 'user';

    public const ROLE_ASSISTANT = 'assistant';

    /** `document`: an answer about what one or two forms say, with the quotes it rests on. */
    public const KINDS = ['question', 'change', 'clarify', 'unsupported', 'document'];

    public const STATUS_THINKING = 'thinking';

    public const STATUS_DONE = 'done';

    public const STATUS_FAILED = 'failed';

    protected $table = 'studio_chat_messages';

    protected $guarded = ['id'];

    protected $casts = [
        'payload' => 'array',
        'trace' => 'array',
        'steps' => 'array',
    ];

    /** The turn's state as the client reads it: thinking, then what it became. */
    public function publicStatus(): string
    {
        return match (true) {
            $this->status === self::STATUS_THINKING => 'thinking',
            $this->status === self::STATUS_FAILED => 'error',
            default => match ($this->kind) {
                'question' => 'answered',
                'change' => 'plan',
                'clarify' => 'clarify',
                'unsupported' => 'unsupported',
                default => 'answered',
            },
        };
    }

    public function conversation(): BelongsTo
    {
        return $this->belongsTo(StudioConversation::class, 'conversation_id');
    }

    public function run(): BelongsTo
    {
        return $this->belongsTo(StudioRun::class, 'run_id');
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
