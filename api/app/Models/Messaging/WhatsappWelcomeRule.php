<?php

namespace App\Models\Messaging;

use App\Models\User;
use App\Service\Auth\SignupIntentResolver;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use LogicException;

/**
 * One tutorial the WhatsApp welcome can send: the video, the sentence that
 * describes it, and where the "continue" button lands.
 */
class WhatsappWelcomeRule extends Model
{
    /** The rule every account falls back to. Not a signup intent of its own. */
    public const DEFAULT_INTENT = 'default';

    public const INTENTS = [
        self::DEFAULT_INTENT,
        ...SignupIntentResolver::INTENTS,
    ];

    protected $fillable = [
        'intent', 'template_slug', 'topic', 'video_url', 'poster_url',
        'continue_path', 'enabled', 'is_default', 'updated_by',
    ];

    protected $attributes = [
        'enabled' => true,
        'is_default' => false,
    ];

    protected function casts(): array
    {
        return ['enabled' => 'boolean', 'is_default' => 'boolean'];
    }

    protected static function booted(): void
    {
        static::saving(function (WhatsappWelcomeRule $rule): void {
            $rule->match_key = self::matchKey($rule->intent, $rule->template_slug);

            // The floor every account lands on. Switching it off would leave
            // accounts with no tutorial at all, so the model refuses rather
            // than trusting each caller to check.
            if ($rule->is_default && ! $rule->enabled) {
                throw new LogicException('The default welcome rule cannot be switched off.');
            }

            // The partial unique index says this on PostgreSQL and SQLite;
            // MySQL has no partial indexes, so the model says it everywhere.
            if ($rule->is_default && static::query()->where('is_default', true)->whereKeyNot($rule->getKey())->exists()) {
                throw new LogicException('There is already a default welcome rule.');
            }
        });

        static::deleting(function (WhatsappWelcomeRule $rule): void {
            if ($rule->is_default) {
                throw new LogicException('The default welcome rule cannot be deleted.');
            }
        });
    }

    public static function matchKey(string $intent, ?string $templateSlug): string
    {
        return $intent.':'.($templateSlug ?? '*');
    }

    public function editor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'updated_by');
    }
}
