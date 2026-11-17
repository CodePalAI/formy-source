<?php

namespace App\Models\Studio;

use App\Models\User;
use App\Models\Workspace;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * One printable form in a workspace's Document Studio library.
 *
 * The file itself lives in {@see StudioDocumentVersion}; this row is the
 * identity, the inspection results and the pointer to the version that is
 * current. Rolling back moves that pointer and nothing else.
 */
class StudioDocument extends Model
{
    /** The health flags any library has, shown to people. */
    public const PUBLIC_HEALTH = ['untagged', 'outdated_year'];

    /** Health keys one organisation's library is checked for: kept inside (studio:stats, the inspector). */
    public const INTERNAL_HEALTH = ['old_name', 'old_name_variants', 'short_refs', 'cross_line_hits', 'fax', 'whatsapp', 'fax_without_whatsapp', 'old_logo', 'new_logo'];

    use HasUuids;
    use SoftDeletes;

    public const FORMAT_PDF = 'pdf';
    public const FORMAT_DOCX = 'docx';
    public const FORMAT_DOC = 'doc';

    public const FORMATS = [self::FORMAT_PDF, self::FORMAT_DOCX, self::FORMAT_DOC];

    public const LANGUAGES = ['he', 'ar', 'mixed', 'other'];

    /**
     * The stored languages a filter means. "Forms in Arabic" are the ones with
     * Arabic in them, which in a Hebrew library are nearly all bilingual
     * (`mixed`); "Hebrew" is Hebrew only, so "without the Arabic forms" leaves
     * the bilingual ones out.
     *
     * @return list<string>
     */
    public static function languagesFor(string $language): array
    {
        return $language === 'ar' ? ['ar', 'mixed'] : [$language];
    }

    /** Shown to the client as `inspecting`. */
    public const INSPECTION_PENDING = 'pending';
    public const INSPECTION_READY = 'ready';
    public const INSPECTION_FAILED = 'failed';

    /** Health filters the library offers, and the KPI strip counts. */
    public const HEALTH_FILTERS = ['old_name', 'old_logo', 'fax_no_whatsapp', 'untagged', 'outdated_year', 'failed', 'pending'];

    protected $table = 'studio_documents';

    protected $guarded = ['id'];

    protected $casts = [
        'health' => 'array',
        'tagged' => 'boolean',
        'has_old_logo' => 'boolean',
        'has_fax' => 'boolean',
        'has_whatsapp' => 'boolean',
        'outdated_year' => 'boolean',
        'old_name_count' => 'integer',
        'page_count' => 'integer',
    ];

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }

    public function versions(): HasMany
    {
        return $this->hasMany(StudioDocumentVersion::class, 'document_id');
    }

    public function currentVersion(): BelongsTo
    {
        return $this->belongsTo(StudioDocumentVersion::class, 'current_version_id');
    }

    public function pairedDocument(): BelongsTo
    {
        return $this->belongsTo(self::class, 'paired_document_id');
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function runItems(): HasMany
    {
        return $this->hasMany(StudioRunItem::class, 'document_id');
    }

    public function scopeForWorkspace(Builder $query, Workspace|int $workspace): Builder
    {
        return $query->where('workspace_id', $workspace instanceof Workspace ? $workspace->id : $workspace);
    }

    /**
     * Narrow to one health condition. Built on the denormalised flags so the
     * same predicate serves the filter and the KPI count.
     */
    public function scopeWithHealth(Builder $query, string $health): Builder
    {
        return match ($health) {
            'old_name' => $query->where('old_name_count', '>', 0),
            'old_logo' => $query->where('has_old_logo', true),
            'fax_no_whatsapp' => $query->where('has_fax', true)->where('has_whatsapp', false),
            'untagged' => $query->where('format', self::FORMAT_PDF)->where('tagged', false),
            'outdated_year' => $query->where('outdated_year', true),
            'failed' => $query->where('inspection_status', self::INSPECTION_FAILED),
            'pending' => $query->where('inspection_status', self::INSPECTION_PENDING),
            default => $query,
        };
    }

    /**
     * The health conditions this document currently has, in filter vocabulary.
     *
     * @return list<string>
     */
    /**
     * Health a person sees: any library's signals (an untagged PDF, an old
     * version date), never what one organisation's library is checked for.
     *
     * @return list<string>
     */
    public function publicHealthFlags(): array
    {
        return array_values(array_intersect($this->healthFlags(), self::PUBLIC_HEALTH));
    }

    /**
     * The inspection's health, without the keys one organisation's library
     * is checked for.
     *
     * @return array<string, mixed>
     */
    public function publicHealth(): array
    {
        return array_diff_key((array) ($this->health ?? []), array_flip(self::INTERNAL_HEALTH));
    }

    public function healthFlags(): array
    {
        $flags = [];

        if ($this->old_name_count > 0) {
            $flags[] = 'old_name';
        }
        if ($this->has_old_logo) {
            $flags[] = 'old_logo';
        }
        if ($this->has_fax && ! $this->has_whatsapp) {
            $flags[] = 'fax_no_whatsapp';
        }
        if ($this->format === self::FORMAT_PDF && $this->tagged === false) {
            $flags[] = 'untagged';
        }
        if ($this->outdated_year) {
            $flags[] = 'outdated_year';
        }

        return $flags;
    }

    public function nextVersionNumber(): int
    {
        return ((int) $this->versions()->max('number')) + 1;
    }
}
