<?php

namespace App\Models\Studio;

use App\Models\User;
use App\Models\Workspace;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * An organisation template for new forms: the fixed header, footer and
 * declaration a generated form is dressed in.
 *
 * Three kinds: a Word file the organisation already prints on (`word`,
 * analysed by the engine into pages and labelled parts, with the region a
 * form's content goes into), a quick template built from a few fields
 * (`quick`), and Formy's neutral one (`formy`). A template made before kinds
 * has none, and reads as a quick one.
 */
class StudioTemplate extends Model
{
    use HasUuids;

    public const KIND_WORD = 'word';
    public const KIND_QUICK = 'quick';
    public const KIND_FORMY = 'formy';

    public const STATUS_ANALYZING = 'analyzing';
    public const STATUS_READY = 'ready';
    public const STATUS_FAILED = 'failed';

    /** Settings keys a template understands; anything else is dropped on save. */
    public const SETTINGS_KEYS = [
        'org_name',
        'administration_lines',
        'footer_note',
        'gender_note',
        'form_code_prefix',
        'logo_path',
        'declaration',
        'page_size',
        'description',
        'logo_alt_he',
        // The receipt stamp and the internal scanning box in the header; off unless set.
        'scan_box',
        'receipt_stamp',
        // The quick builder's style, sent from the engine version that draws it.
        ...self::STYLE_KEYS,
        // Whether the applicant signs at the end; and the builder's last
        // preset, kept on this side (shown, never drawn).
        'applicant_signature',
        'preset',
        // A header and footer taken from a file, as pictures, and the name of
        // the file each came from.
        'header_image_path',
        'footer_image_path',
        'header_image_name',
        'footer_image_name',
    ];

    /** The quick builder's pictures: the field it sends, and the setting its file is kept in. */
    public const QUICK_IMAGES = [
        'logo_asset_id' => 'logo_path',
        'header_image_asset_id' => 'header_image_path',
        'footer_image_asset_id' => 'footer_image_path',
    ];

    /**
     * The settings that are a quick template's style: sent to the engine only
     * from `studio.templates.style_from`, and only when the template set them.
     */
    public const STYLE_KEYS = ['header_layout', 'logo_size', 'accent', 'font', 'numbering', 'section_boxes', 'page_numbers', 'form_number'];

    /**
     * Every setting sent only from `studio.templates.style_from`: the style,
     * and whether the applicant signs at the end. Without the engine's own
     * `applicant_signature: false`, a form with a declaration still prints
     * an applicant's row, even with no signatures in its spec.
     */
    public const ENGINE_FROM_STYLE_KEYS = [...self::STYLE_KEYS, 'applicant_signature'];

    /** The quick builder's choices from a list, kept under the same name. */
    public const QUICK_CHOICES = ['header_layout', 'logo_size', 'accent', 'font', 'numbering', 'preset'];

    /** The quick builder's on/off fields, kept under the same name (`gender_note` as its text). */
    public const QUICK_SWITCHES = ['receipt_stamp', 'scan_box', 'section_boxes', 'page_numbers', 'form_number', 'applicant_signature', 'gender_note'];

    /**
     * The quick builder's fields, as the API names them, and the setting
     * each one is kept in. `logo_asset_id` is kept as the logo's path.
     */
    public const QUICK_FIELDS = [
        'org_name_he' => 'org_name',
        'lines' => 'administration_lines',
        'footer_he' => 'footer_note',
        'declaration_he' => 'declaration',
        'logo_alt_he' => 'logo_alt_he',
        'page_size' => 'page_size',
        'form_code_prefix' => 'form_code_prefix',
        'header_image_name' => 'header_image_name',
        'footer_image_name' => 'footer_image_name',
    ];

    /**
     * The settings the template API from before kinds takes from a request:
     * every setting but a file's, whose path the server sets itself.
     */
    public static function requestSettingsKeys(): array
    {
        return array_values(array_diff(self::SETTINGS_KEYS, [...array_values(self::QUICK_IMAGES), 'header_image_name', 'footer_image_name']));
    }

    /**
     * A file the settings name (`logo_path`, `header_image_path`,
     * `footer_image_path`), only when it is this workspace's own Studio file:
     * any other path is never read, sent or linked.
     */
    public function ownFile(string $key): ?string
    {
        return self::ownPath(((array) ($this->settings ?? []))[$key] ?? null, $this->workspace_id);
    }

    public static function ownPath(mixed $path, ?int $workspaceId): ?string
    {
        return is_string($path) && $workspaceId !== null && str_starts_with($path, 'studio/' . $workspaceId . '/') && ! str_contains($path, '..')
            ? $path
            : null;
    }

    /** Every field the quick builder sends. */
    public static function quickFieldNames(): array
    {
        return [...array_keys(self::QUICK_FIELDS), ...self::QUICK_CHOICES, ...self::QUICK_SWITCHES, ...array_keys(self::QUICK_IMAGES)];
    }

    protected $table = 'studio_templates';

    protected $guarded = ['id'];

    protected $casts = [
        'settings' => 'array',
        'is_default' => 'boolean',
        'analysis' => 'array',
        'content_region' => 'array',
    ];

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function scopeForWorkspace(Builder $query, Workspace|int $workspace): Builder
    {
        return $query->where('workspace_id', $workspace instanceof Workspace ? $workspace->id : $workspace);
    }

    /** The kind the API shows: a template from before kinds is a quick one. */
    public function kindName(): string
    {
        return in_array($this->kind, [self::KIND_WORD, self::KIND_QUICK, self::KIND_FORMY], true) ? $this->kind : self::KIND_QUICK;
    }

    public function statusName(): string
    {
        return in_array($this->status, [self::STATUS_ANALYZING, self::STATUS_FAILED], true) ? $this->status : self::STATUS_READY;
    }

    public function isWord(): bool
    {
        return $this->kind === self::KIND_WORD;
    }

    /** Made before kinds: the seeded organisation templates, whose emblem is the workspace profile's. */
    public function isLegacy(): bool
    {
        return $this->kind === null;
    }

    public function isReady(): bool
    {
        return $this->statusName() === self::STATUS_READY;
    }
}
