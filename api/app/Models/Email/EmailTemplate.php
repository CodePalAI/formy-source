<?php

namespace App\Models\Email;

use App\Models\User;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Support\Str;

/**
 * An admin-editable email.
 *
 * Content is per locale in one JSON column rather than one row per language,
 * so a template cannot half-exist: the subject, preheader and blocks for every
 * language it supports move together, and a template that is valid in Hebrew
 * cannot be silently broken in English by a partial edit.
 */
class EmailTemplate extends Model
{
    use HasFactory;
    use SoftDeletes;

    public const STATUS_DRAFT = 'draft';

    public const STATUS_ACTIVE = 'active';

    public const STATUS_ARCHIVED = 'archived';

    public const STATUSES = [self::STATUS_DRAFT, self::STATUS_ACTIVE, self::STATUS_ARCHIVED];

    public const FORMAT_BLOCKS = 'blocks';

    public const FORMAT_HTML = 'html';

    public const FORMATS = [self::FORMAT_BLOCKS, self::FORMAT_HTML];

    protected $fillable = [
        'key',
        'name',
        'description',
        'category',
        'advertising_label_enabled',
        'trigger_key',
        'body_format',
        'content',
        'default_locale',
        'from_name',
        'from_email',
        'reply_to',
        'status',
        'created_by',
        'updated_by',
    ];

    protected $attributes = [
        'advertising_label_enabled' => true,
    ];

    protected $casts = [
        'content' => 'array',
        'advertising_label_enabled' => 'boolean',
        'validation_errors' => 'array',
        'last_validated_at' => 'datetime',
        'version' => 'integer',
        'is_system' => 'boolean',
    ];

    protected static function booted(): void
    {
        static::creating(function (self $template) {
            $template->uuid ??= (string) Str::uuid();
        });
    }

    public function versions()
    {
        return $this->hasMany(EmailTemplateVersion::class)->orderByDesc('version');
    }

    public function creator()
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function editor()
    {
        return $this->belongsTo(User::class, 'updated_by');
    }

    public function isActive(): bool
    {
        return $this->status === self::STATUS_ACTIVE;
    }

    /**
     * The locales this template actually has content for.
     */
    public function locales(): array
    {
        return array_keys($this->content ?? []);
    }

    /**
     * Content for a locale, falling back to the template's default.
     *
     * Falling back rather than returning null is deliberate: a recipient whose
     * locale we never translated should get the Hebrew email, not no email.
     * Silence is the worse failure, and the caller cannot do anything useful
     * with a null it did not expect.
     */
    public function contentFor(?string $locale = null): array
    {
        $content = $this->content ?? [];
        $locale = $locale ?: $this->default_locale;

        return $content[$locale]
            ?? $content[$this->default_locale]
            ?? (is_array(reset($content)) ? reset($content) : []);
    }

    public function subjectFor(?string $locale = null): string
    {
        return (string) ($this->contentFor($locale)['subject'] ?? '');
    }

    public function blocksFor(?string $locale = null): array
    {
        $blocks = $this->contentFor($locale)['blocks'] ?? [];

        return is_array($blocks) ? $blocks : [];
    }

    /**
     * Snapshot the current state before it is overwritten.
     *
     * Called before an update rather than after, so the stored version is the
     * content as it was when it last worked — which is what a rollback needs.
     */
    public function snapshot(?int $changedBy = null, ?string $note = null): EmailTemplateVersion
    {
        // Creation may already have recorded this version. firstOrCreate keeps
        // that snapshot immutable and uses a savepoint if an insert races.
        return $this->versions()->firstOrCreate(['version' => $this->version], [
            'content' => $this->content,
            'body_format' => $this->body_format,
            'category' => $this->category,
            'advertising_label_enabled' => $this->advertising_label_enabled,
            'trigger_key' => $this->trigger_key,
            'status' => $this->status,
            'note' => $note,
            'changed_by' => $changedBy,
        ]);
    }

    public function scopeActive($query)
    {
        return $query->where('status', self::STATUS_ACTIVE);
    }
}
