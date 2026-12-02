<?php

namespace App\Models\Forms;

use App\Events\Models\FormCreated;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\FormZapierWebhook;
use App\Models\Traits\CachableAttributes;
use App\Models\Traits\CachesAttributes;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Forms\DeleteFormSubmission;
use App\Service\Forms\FormRevision;
use App\Service\Privacy\FormPrivacyPolicy;
use Database\Factories\FormFactory;
use Illuminate\Database\Eloquent\Casts\Attribute;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Spatie\Sluggable\HasSlug;
use Spatie\Sluggable\SlugOptions;
use Stevebauman\Purify\Facades\Purify;
use Carbon\Carbon;
use App\Events\Forms\FormSaved;

class Form extends Model implements CachableAttributes
{
    use CachesAttributes;

    use HasFactory;
    use HasSlug;
    use SoftDeletes {
        performDeleteOnModel as private performDatabaseDeletion;
        restore as private restoreWithoutRevisionLock;
    }

    public const DARK_MODE_VALUES = ['auto', 'light', 'dark'];

    public const SIZES = ['sm', 'md', 'lg'];

    // The form's text scale; the multipliers live in client/lib/forms/form-typography.js.
    public const TEXT_SIZES = ['sm', 'md', 'lg', 'xl'];

    // The curated Hebrew faces the editor offers (client/lib/forms/form-typography.js).
    // `font_family` stays a free string so legacy values keep working; these are
    // the values the AI may choose. Rubik is the product default.
    public const FONT_FAMILIES = ['Rubik', 'Heebo', 'Assistant', 'Noto Sans Hebrew', 'IBM Plex Sans Hebrew', 'Miriam Libre', 'Fredoka', 'Frank Ruhl Libre', 'David Libre', 'Noto Serif Hebrew'];

    public const BORDER_RADIUS = ['none', 'small', 'full'];

    public const THEMES = ['default', 'simple', 'notion', 'minimal', 'transparent'];

    public const PRESENTATION_STYLES = ['classic', 'focused'];

    public const WIDTHS = ['centered', 'full'];

    // Formy: visual presets for the post-submission "thank you" page.
    // `classic` = text only (no icon), `success` = check-mark, `celebration`
    // = party icon + confetti, `minimal` = subtle check for serious forms.
    public const SUCCESS_TEMPLATES = ['classic', 'success', 'celebration', 'minimal'];

    public const VISIBILITY = ['public', 'draft', 'closed'];

    /**
     * Units an owner may express a submission retention window in.
     *
     * Retention is opt-in: with no value configured, submissions are kept
     * indefinitely, which stays the default for every existing form.
     */
    public const SUBMISSION_RETENTION_UNITS = ['day', 'week', 'month', 'year'];

    // Formy: Hebrew-only product mode. The product currently ships exclusively
    // in Hebrew, so the allowed languages list is collapsed to `he`. New form
    // creation, validation, and per-form locale switching all rely on this
    // single value to enforce the Hebrew-only policy at the model boundary.
    public const LANGUAGES = [
        'he',
    ];

    /** Request-only context for the creation observer; never a form attribute. */
    public ?array $templateSourceContext = null;

    /**
     * Request-only: this create is the editor keeping an opened form as a
     * draft by itself, not a save the author asked for. Such a form carries
     * `auto_kept_at` (unauthored) until its first real edit or publish.
     */
    public bool $autoKeepContext = false;

    /** Request-only: set when this save claimed the user's activation conversion. */
    public ?string $activationEventId = null;

    protected $fillable = [
        'workspace_id',
        'creator_id',
        'properties',
        'removed_properties',

        'title',
        'tags',
        'visibility',
        'published_at',

        // Dashboard organisation
        'pinned_at',
        'folder_id',

        // Customization
        'language',
        'font_family',
        'custom_domain',
        'size',
        'text_size',
        'border_radius',
        'theme',
        'presentation_style',
        'width',
        'layout_rtl',
        'cover_picture',
        'cover_settings',
        'logo_picture',
        'logo_settings',
        'dark_mode',
        'color',
        'uppercase_labels',
        'no_branding',
        'transparent_background',
        'translations',

        // Settings
        'settings',

        // Custom Code
        'custom_code',
        'custom_css',

        // Submission
        'submit_button_text',
        'database_fields_update',
        'clear_empty_fields_on_update',
        're_fillable',
        're_fill_button_text',
        'submitted_text',
        'redirect_url',
        'ending_rules',
        'use_captcha',
        'captcha_provider',
        'closes_at',
        'closed_text',
        'max_submissions_count',
        'max_submissions_reached_text',
        'editable_submissions',
        'editable_submissions_button_text',
        'confetti_on_submission',
        'success_template',
        'success_cta_text',
        'success_cta_url',
        'show_progress_bar',
        'auto_save',
        'auto_focus',
        'enable_partial_submissions',
        'save_for_later',
        'enable_ip_tracking',
        'require_signer_identity_verification',
        'signing_document_type',
        'signing_evidence_profile',
        'signing_signer_capacity',
        'submission_retention_value',
        'submission_retention_unit',

        // Privacy preset. `privacy_activated_at` is deliberately absent from
        // $fillable: it records when the server applied the preset, so a
        // client that could set it could backdate a policy over submissions
        // that were collected before it existed.
        'privacy_preset',
        'privacy_retention_justification',
        'privacy_retention_owner',

        // Security & Privacy
        'can_be_indexed',
        'password',

        // Custom SEO
        'seo_meta',

        // Analytics
        'analytics',

        // Formy PDF feature (Phase 2): per-form delivery toggles persisted as JSON.
        // Keys: attach_to_owner_email, attach_to_respondent_email, show_on_thank_you,
        // include_signature_certificate, include_in_webhooks ('url'|'url+base64'|null).
        // Master gate is config('pdf.enabled').
        'pdf_settings',

        // Multi-signer signing flows. `signing_flow_settings` keys:
        // reminder_after_hours, expires_after_hours, max_revision_cycles,
        // notify_owner_each_step, completion_certificate, notify_respondent,
        // start_conditions, and for the end of a round: send_signed_copy
        // (default true: every party gets the signed PDF),
        // respondent_outcome_email (default true, only while notify_respondent
        // is on) and respondent_email_field_id (null picks the respondent's
        // address automatically). Gated by the `signing_flows` plan
        // feature, which the per-account flag layer can also grant.
        'signing_flow_enabled',
        'signing_flow_settings',
    ];

    /** New-model defaults mirror the database without changing hydrated legacy rows. */
    protected $attributes = [
        'text_size' => 'md',
        'signing_flow_enabled' => false,
        'require_signer_identity_verification' => false,
        'signing_document_type' => 'general',
        'signing_evidence_profile' => 'standard',
        'signing_signer_capacity' => 'self',
        'pdf_settings' => '{"include_signature_certificate":true}',
        'save_for_later' => true,
    ];

    protected function casts(): array
    {
        return [
            'definition_revision' => 'integer',
            're_fillable' => 'boolean',
            'uppercase_labels' => 'boolean',
            'no_branding' => 'boolean',
            'transparent_background' => 'boolean',
            'use_captcha' => 'boolean',
            'can_be_indexed' => 'boolean',
            'editable_submissions' => 'boolean',
            'confetti_on_submission' => 'boolean',
            'layout_rtl' => 'boolean',
            'properties' => 'array',
            'removed_properties' => 'array',
            // Deliberately absent from `$fillable`: this records what the
            // server took away, so a client that could set it could also
            // clear it.
            'plan_stripped_features' => 'array',
            // Operational, like the counter beside it: which running-number
            // formats were last checked against stored responses, and from
            // which number on every number is free (AutoNumberSeries).
            'auto_increment_sequence' => 'integer',
            'auto_increment_state' => 'array',
            'database_fields_update' => 'array',
            'closes_at' => 'datetime',
            'published_at' => 'datetime',
            'publication_observed_at' => 'datetime',
            'authored_at' => 'datetime',
            'auto_kept_at' => 'datetime',
            'pinned_at' => 'datetime',
            'tags' => 'array',
            'seo_meta' => 'object',
            'cover_settings' => 'array',
            'logo_settings' => 'array',
            'ending_rules' => 'array',
            'translations' => 'array',
            'enable_partial_submissions' => 'boolean',
            'save_for_later' => 'boolean',
            'enable_ip_tracking' => 'boolean',
            'require_signer_identity_verification' => 'boolean',
            'signing_evidence_profile' => 'string',
            'signing_signer_capacity' => 'string',
            'submission_retention_value' => 'integer',
            'auto_save' => 'boolean',
            'clear_empty_fields_on_update' => 'boolean',
            'presentation_style' => 'string',
            'settings' => 'array',
            'analytics' => 'array',
            // Formy PDF feature (Phase 2) — see $fillable note above.
            'pdf_settings' => 'array',
            'document_template' => 'array',
            'signing_flow_enabled' => 'boolean',
            'signing_flow_settings' => 'array',
            'privacy_activated_at' => 'datetime',
        ];
    }

    protected $appends = [
        'share_url',
    ];

    protected $hidden = [
        'definition_revision',
        'document_template',
        'journey_context_version',
        'workspace_id',
        'redirect_url',
        // Conditional endings name the answers that separate one outcome from
        // another — which lead counts as qualified, which applicant is turned
        // away — alongside the URLs those outcomes lead to. That is the
        // owner's business rule, not something to hand to every respondent who
        // loads the public form. `FormResource` re-exposes it to the owner.
        'ending_rules',
        'database_fields_update',
        'password',
        'tags',
        'removed_properties',
        // Names the paid capabilities this workspace could not carry, which is
        // the owner's business alone. `FormResource` re-exposes it to them,
        // filtered against the plan they hold now; the raw column would reach
        // anyone who opened the public form, and would still be naming
        // capabilities they had since bought back.
        'plan_stripped_features',
        // Bookkeeping for the editor's own drafts (which template or starter
        // one was kept from); no client reads it.
        'auto_keep_key',
        'auto_kept_at',
        // Retention is an owner-facing setting; it is re-exposed by
        // FormResource for editors only, never on the public form payload.
        'submission_retention_value',
        'submission_retention_unit',
        'publication_observed_at',
        // How many numbered responses a form has issued is the owner's
        // business; the editor reads it from its own endpoint.
        'auto_increment_sequence',
        'auto_increment_state',
    ];

    protected $cachableAttributes = [
        'is_pro',
        'views_count',
        'max_file_size',
        'submissions_count',
    ];

    /**
     * The event map for the model.
     *
     * @var array
     */
    protected $dispatchesEvents = [
        'created' => FormCreated::class,
        'saved' => FormSaved::class,
    ];

    public function getIsProAttribute()
    {
        return $this->remember('is_pro', 15 * 60, function (): ?bool {
            return $this->workspace?->is_pro === true;
        });
    }

    /**
     * Tier-aware feature gate for the form, delegating to the owning
     * workspace's plan. Replaces raw `is_pro` feature checks so a paid tier
     * only unlocks the features its plan actually includes.
     */
    public function hasFeature(string $feature): bool
    {
        return $this->workspace?->hasFeature($feature) === true;
    }

    /**
     * In-progress responses are captured on the server in the background, as
     * the respondent moves through the form.
     */
    public function collectsPartialResponses(): bool
    {
        return $this->enable_partial_submissions === true && $this->hasFeature('partial_submissions');
    }

    /**
     * "שמירה והמשך אחר כך" is offered right now: the owner left it on (a
     * privacy preset masks it off) and the owner's plan includes partial
     * responses. Read live on every request, so a downgrade switches it off
     * without anybody re-saving the form, and links already sent fail kindly.
     */
    public function offersSaveForLater(): bool
    {
        // Never on a form that updates a stored response by a matching
        // answer: typing somebody's key must not mail a link to their answers.
        // Nor beside protected signing evidence, which admits no form whose
        // later request rewrites a stored response (ProfileAdmission).
        return $this->save_for_later === true && empty($this->database_fields_update)
            && (string) $this->signing_evidence_profile !== 'protected'
            && $this->hasFeature('partial_submissions');
    }

    /**
     * The form keeps some in-progress responses on the server: captured in
     * the background, or saved by a respondent to continue later. The rule
     * for whether a partial row may be written or resumed at all; whether a
     * particular request may write one is the request's own question
     * ({@see \App\Http\Requests\AnswerFormRequest::isLegitimatePartialSubmission()}).
     */
    public function acceptsPartialDrafts(): bool
    {
        return $this->collectsPartialResponses() || $this->offersSaveForLater();
    }

    private ?bool $savedDraftsMemo = null;

    /** Respondents saved drafts of this form to continue later. Read once per instance. */
    public function hasSavedDrafts(): bool
    {
        return $this->savedDraftsMemo ??= $this->exists
            && FormResumeLink::query()->where('form_id', $this->id)->exists();
    }

    /**
     * The responses table and its exports show in-progress rows, with their
     * status: the form collects them, or respondents saved drafts here.
     */
    public function showsDraftResponses(): bool
    {
        return (bool) $this->enable_partial_submissions || $this->hasSavedDrafts();
    }

    public function getShareUrlAttribute()
    {
        if ($this->custom_domain) {
            return 'https://' . $this->custom_domain . '/forms/' . $this->slug;
        }

        return front_url('/forms/' . $this->slug);
    }

    /**
     * Formy MVP dashboard: derive single-step vs multi-step from `properties`.
     * Multi-step forms contain at least one `nf-page-break` block. We avoid a
     * dedicated column to keep the schema delta minimal — the value is cheap
     * to compute and only attached on the lightweight list resource.
     */
    public function getIsSingleStepAttribute(): bool
    {
        $properties = $this->properties;
        if (! is_array($properties) || empty($properties)) {
            return true;
        }

        foreach ($properties as $block) {
            $type = is_array($block) ? ($block['type'] ?? null) : null;
            if ($type === 'nf-page-break') {
                return false;
            }
        }

        return true;
    }

    public function getSubmissionsUrlAttribute()
    {
        if ($this->custom_domain) {
            return 'https://' . $this->custom_domain . '/forms/' . $this->slug . '/show/submissions';
        }

        return front_url('/forms/' . $this->slug . '/show/submissions');
    }

    public function getEditUrlAttribute()
    {
        return front_url('/forms/' . $this->slug . '/show');
    }

    public function getSubmissionsCountAttribute()
    {
        // If hydrated from withCount, use it directly (no cache needed).
        // Cast because drivers disagree on whether an aggregate alias comes
        // back as int or numeric string — the lazy branch below always
        // returns int, and the JSON payload must not change shape based on
        // which branch answered.
        if (isset($this->attributes['submissions_count'])) {
            return (int) $this->attributes['submissions_count'];
        }

        // Fallback to cached query for individual form access
        return $this->remember('submissions_count', 15 * 60, function (): int {
            return $this->submissions()->where('status', FormSubmission::STATUS_COMPLETED)->count();
        });
    }

    public function getViewsCountAttribute()
    {
        // If preloaded via scope, use the combined count
        if (isset($this->attributes['total_views_count'])) {
            return (int) $this->attributes['total_views_count'];
        }

        // Fallback to cached calculation for individual access
        return $this->remember('views_count', 15 * 60, fn () => $this->calculateTotalViews());
    }

    /**
     * Calculate total views from both views table and statistics table
     */
    private function calculateTotalViews(): int
    {
        $directViews = $this->views()->count();
        $statisticsViews = $this->getStatisticsViewsSum();
        return $directViews + $statisticsViews;
    }

    /**
     * SQL expression yielding the per-row `views` value out of the
     * `form_statistics.data` JSON column, in the current driver's dialect.
     * Single source of truth for the three places that need it.
     */
    public static function statisticsViewsExpression(?string $driver = null): string
    {
        // The JSON path is single-quoted so it stays a string literal even
        // under MySQL's ANSI_QUOTES mode, where double quotes denote an
        // identifier. (`$.` is not interpolated by PHP.)
        return ($driver ?? config('database.default')) === 'mysql'
            ? "CAST(JSON_EXTRACT(data, '$.views') AS SIGNED)"
            : "CAST(data->>'views' AS INTEGER)";
    }

    /**
     * SQL expression rendering the `tags` column as text, in the current
     * driver's dialect, so it can be matched with `LIKE`.
     *
     * `tags` is `jsonb` on PostgreSQL, and PostgreSQL has no `jsonb ~~ text`
     * operator: `tags LIKE '%"x"%'` is not a slow query there, it is a hard
     * `SQLSTATE[42883]` that 500s the whole request. The test suite runs on
     * SQLite, which stores the column as plain TEXT and matches happily, so
     * the difference is invisible to an ordinary feature test. The guards in
     * tests/Feature/Forms/DashboardListFilterTest.php compile the query
     * through each driver's grammar and assert the cast instead.
     *
     * The cast keyword is not portable either: TEXT is the spelling
     * PostgreSQL and SQLite accept, while MySQL only allows CHAR in a CAST.
     *
     * The fallback resolves the *driver* off the model's own connection.
     * `config('database.default')` is a connection name, not a driver, and the
     * two are only interchangeable while they happen to share a spelling.
     */
    public static function tagsTextExpression(?string $driver = null): string
    {
        $driver ??= static::query()->getConnection()->getDriverName();

        return $driver === 'mysql'
            ? 'CAST(tags AS CHAR)'
            : 'CAST(tags AS TEXT)';
    }

    /**
     * The `LIKE` operator spelling that folds case on the given driver.
     *
     * PostgreSQL's `LIKE` is case-sensitive, so a user searching "contact" for
     * a form titled "Contact Form" gets an empty dashboard and concludes the
     * form is gone. `ILIKE` is PostgreSQL's case-insensitive spelling; SQLite's
     * `LIKE` already folds ASCII case (and MySQL's collation is insensitive by
     * default), so those keep the standard operator.
     *
     * Hebrew is caseless, which is why this survived so long: the product is
     * Hebrew-first and the existing coverage searched Hebrew titles, where the
     * two operators are indistinguishable. English titles are common enough --
     * "Contact Form", "NPS", "Beta Signup" -- for the gap to be felt.
     *
     * As with the text cast above, the suite runs on SQLite, where `LIKE` is
     * already insensitive, so no ordinary feature test can catch the
     * difference. The guards in tests/Feature/Forms/DashboardListFilterTest.php
     * assert the compiled SQL per driver instead.
     *
     * Mirrors the inline `$driver === 'pgsql' ? 'ILIKE' : 'LIKE'` used across
     * the backoffice controllers.
     */
    public static function caseInsensitiveLikeOperator(?string $driver = null): string
    {
        $driver ??= static::query()->getConnection()->getDriverName();

        return $driver === 'pgsql' ? 'ILIKE' : 'LIKE';
    }

    /**
     * SQL condition that holds when a form collects signatures: a signing
     * flow, or a `signature` field in `properties`. The same test as
     * {@see \App\Service\Plans\SignedAllowance::collectsSignatures()}, answered
     * by the database so a form list never loads every definition to ask it.
     *
     * `properties` is `json` on PostgreSQL; a value that is not an array is read
     * as empty rather than handed to `json_array_elements`, which would raise.
     */
    public static function collectsSignaturesSql(?string $driver = null): string
    {
        $driver ??= static::query()->getConnection()->getDriverName();

        return match ($driver) {
            'pgsql' => '(forms.signing_flow_enabled IS TRUE OR EXISTS (SELECT 1 FROM json_array_elements('
                ."CASE WHEN json_typeof(forms.properties::json) = 'array' THEN forms.properties::json ELSE '[]'::json END"
                .") AS signature_property WHERE signature_property->>'type' = 'signature'))",
            'mysql', 'mariadb' => "(forms.signing_flow_enabled = 1 OR JSON_CONTAINS(forms.properties, JSON_OBJECT('type', 'signature')))",
            default => '(forms.signing_flow_enabled = 1 OR EXISTS (SELECT 1 FROM json_each('
                ."CASE WHEN json_valid(forms.properties) AND json_type(forms.properties) = 'array' THEN forms.properties ELSE '[]' END"
                .") WHERE json_extract(json_each.value, '$.type') = 'signature'))",
        };
    }

    /** Forms that are the author's own work: saved on purpose, edited or published. */
    public function scopeAuthored($query)
    {
        return $query->whereNull($query->getModel()->qualifyColumn('auto_kept_at'));
    }

    /**
     * When the form became the author's own: its first real edit or publish
     * for a draft the editor kept by itself, its creation for anything else.
     */
    public function authoredTime(): ?\Illuminate\Support\Carbon
    {
        if ($this->auto_kept_at !== null) {
            return null;
        }

        return $this->authored_at ?? $this->created_at;
    }

    /** SQL for {@see authoredTime()}, for queries over authored forms. */
    public static function authoredTimeSql(string $table = 'forms'): string
    {
        return "COALESCE({$table}.authored_at, {$table}.created_at)";
    }

    /** Drafts the editor kept by itself that nobody has edited or published since. */
    public function scopeUntouchedAutoKept($query)
    {
        return $query->whereNotNull($query->getModel()->qualifyColumn('auto_kept_at'));
    }

    public function scopeCollectingSignatures($query)
    {
        return $query->whereRaw(self::collectsSignaturesSql($query->getConnection()->getDriverName()));
    }

    /**
     * Select whether each form collects signatures as a `collects_signatures`
     * alias (1 or 0), for lists that do not load `properties`.
     */
    public function scopeWithCollectsSignatures($query)
    {
        if (is_null($query->getQuery()->columns)) {
            $query->select($query->getQuery()->from . '.*');
        }

        return $query->selectRaw(
            'CASE WHEN ' . self::collectsSignaturesSql($query->getConnection()->getDriverName())
            . ' THEN 1 ELSE 0 END AS collects_signatures'
        );
    }

    /**
     * Get views sum from statistics table (database agnostic)
     */
    private function getStatisticsViewsSum(): int
    {
        return (int) $this->statistics()->sum(
            DB::raw(self::statisticsViewsExpression($this->getConnection()->getDriverName()))
        );
    }

    /**
     * Select the form's total view count as a `total_views_count` alias, in the
     * same query as the rows themselves.
     *
     * Applying this is what lets `views_count` be answered straight from the
     * hydrated attribute; without it each row falls back to its own cached
     * lookup across three tables.
     */
    public function scopeWithTotalViews($query)
    {
        // Keyed off the driver rather than `config('database.default')`, which is
        // a *connection name*: a connection named anything other than "mysql"
        // would silently take the Postgres branch and fail at the JSON operator.
        $statisticsExpression = 'SUM(' . self::statisticsViewsExpression(
            $query->getConnection()->getDriverName()
        ) . ')';

        // NOTE: this deliberately uses `selectRaw` with an explicit alias
        // rather than `addSelect(['total_views_count' => DB::raw(...)])`.
        // Eloquent only honours an array key when the value is "queryable"
        // (Closure / Builder / Relation); an Expression is not, so the alias
        // was silently dropped and the column came back keyed by its own SQL
        // text. `total_views_count` was therefore never set, which zeroed the
        // dashboard views stat and made `getViewsCountAttribute()` fall back
        // to two extra queries per row — the exact N+1 this scope exists to
        // prevent. Selecting an expression on an unscoped query would also drop
        // every form column, so preserve the same precaution `withCount()` uses.
        if (is_null($query->getQuery()->columns)) {
            $query->select($query->getQuery()->from . '.*');
        }

        return $query->selectSub(
            'COALESCE((SELECT COUNT(*) FROM form_views WHERE form_views.form_id = forms.id), 0) + ' .
                'COALESCE((SELECT ' . $statisticsExpression . ' FROM form_statistics WHERE form_statistics.form_id = forms.id), 0)',
            'total_views_count'
        );
    }



    public function setSubmittedTextAttribute($value)
    {
        // Strip out unwanted html
        $this->attributes['submitted_text'] = Purify::clean($value);
    }

    public function setTagsAttribute($value)
    {
        if ($value == '') {
            $value = null;
        }
        // Store literal UTF-8 rather than \uXXXX escapes. PostgreSQL `jsonb`
        // normalises escapes away on write, so production renders `["הנהלת"]`
        // while SQLite and MySQL `json` keep `["\u05d4..."]`. Tag search is a
        // LIKE against the serialised column, so without this the same Hebrew
        // tag matches on one driver and silently returns nothing on another.
        $this->attributes['tags'] = json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }

    public function setClosesAtAttribute($value)
    {
        $this->attributes['closes_at'] = ($value) ? Carbon::parse($value)->setTimezone('UTC') : null;
    }

    public function getClosesAtAttribute($value)
    {
        if (!$value) {
            return $value;
        }
        // Retrieve the desired timezone from the request or default to 'UTC'
        $timezone = request()->get('timezone', 'UTC');
        return Carbon::parse($value)->setTimezone($timezone)->toIso8601String();
    }

    public function getIsClosedAttribute()
    {
        return $this->visibility === 'closed' || ($this->closes_at && now()->gt($this->closes_at));
    }

    public function getFormPendingSubmissionKeyAttribute()
    {
        if ($this->updated_at?->timestamp) {
            return 'openform-' . $this->id . '-pending-submission-' . substr($this->updated_at?->timestamp, -6);
        }

        return null;
    }

    public function getMaxNumberOfSubmissionsReachedAttribute()
    {
        // A form that takes payments counts places: a response waiting for
        // its payment holds one, one whose payment lapsed gives it back.
        if ($this->max_submissions_count && \App\Service\Payments\FormCapacity::countsPlaces($this)) {
            return \App\Service\Payments\FormCapacity::limitReached($this);
        }

        return $this->max_submissions_count && $this->max_submissions_count <= $this->submissions_count;
    }

    public function setClosedTextAttribute($value)
    {
        $this->attributes['closed_text'] = Purify::clean($value);
    }

    public function setMaxSubmissionsReachedTextAttribute($value)
    {
        $this->attributes['max_submissions_reached_text'] = Purify::clean($value);
    }

    public function getHasPasswordAttribute()
    {
        return !empty($this->password);
    }

    public function getMaxFileSizeAttribute()
    {
        return $this->remember('max_file_size', 15 * 60, function (): int {
            return $this->workspace->max_file_size;
        });
    }

    protected function removedProperties(): Attribute
    {
        return Attribute::make(
            get: function ($value) {
                return $value ? json_decode($value, true) : [];
            }
        );
    }

    /*
     * Privacy preset masking.
     *
     * A protective preset is a promise to a respondent, so it is enforced here
     * rather than at each of the ~20 places that read these settings. Every
     * existing consumer — the submission job, the public form payload, the
     * client's tracking-script check — observes the protected value without
     * knowing the preset exists, and a consumer added tomorrow cannot forget
     * to ask.
     *
     * These accessors bypass the `casts()` entry for the same attribute:
     * Laravel resolves an attribute mutator *instead of* a cast, never both.
     * Each one therefore casts its own raw value before masking, which is why
     * the boolean casts below are written out rather than inherited.
     *
     * Only reads are masked. The stored column keeps whatever the owner chose,
     * so turning the preset off restores their configuration exactly instead
     * of leaving them to rebuild it from memory.
     */
    protected function enableIpTracking(): Attribute
    {
        return Attribute::make(
            get: fn ($value) => FormPrivacyPolicy::maskAttribute($this, 'enable_ip_tracking', (bool) $value)
        );
    }

    protected function autoSave(): Attribute
    {
        return Attribute::make(
            get: fn ($value) => FormPrivacyPolicy::maskAttribute($this, 'auto_save', (bool) $value)
        );
    }

    protected function enablePartialSubmissions(): Attribute
    {
        return Attribute::make(
            get: fn ($value) => FormPrivacyPolicy::maskAttribute($this, 'enable_partial_submissions', (bool) $value)
        );
    }

    /**
     * On unless the owner switched it off: a row written before the column
     * existed, or a model built in memory, reads as the database default.
     */
    protected function saveForLater(): Attribute
    {
        return Attribute::make(
            get: fn ($value) => FormPrivacyPolicy::maskAttribute($this, 'save_for_later', $value === null ? true : (bool) $value)
        );
    }

    protected function analytics(): Attribute
    {
        return Attribute::make(
            get: function ($value) {
                // Reached both with the raw JSON string from the database and
                // with an array already set in memory, so normalise before
                // masking rather than assuming either.
                $decoded = is_string($value) ? json_decode($value, true) : $value;

                return FormPrivacyPolicy::maskAttribute($this, 'analytics', $decoded);
            }
        );
    }

    /**
     * The owner's stored settings, ignoring any active preset.
     *
     * The settings UI needs this to tell an owner what will come back if they
     * turn the preset off. Everything else should read the masked accessors.
     *
     * @return array<string, mixed>
     */
    public function privacyMaskedOriginals(): array
    {
        $raw = $this->getAttributes();

        return [
            'enable_ip_tracking' => (bool) ($raw['enable_ip_tracking'] ?? false),
            'auto_save' => (bool) ($raw['auto_save'] ?? false),
            'enable_partial_submissions' => (bool) ($raw['enable_partial_submissions'] ?? false),
            'save_for_later' => (bool) ($raw['save_for_later'] ?? true),
            'analytics' => isset($raw['analytics']) && is_string($raw['analytics'])
                ? json_decode($raw['analytics'], true)
                : ($raw['analytics'] ?? null),
        ];
    }

    /**
     * Relationships
     */
    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'creator_id');
    }

    public function folder()
    {
        return $this->belongsTo(\App\Models\Folder::class);
    }

    public function submissions()
    {
        return $this->hasMany(FormSubmission::class);
    }

    public function aiCompletions(): HasMany
    {
        return $this->hasMany(\App\Models\Forms\AI\AiFormCompletion::class);
    }

    /**
     * The form this one was duplicated from, if it was.
     *
     * Duplication copies columns, so a copy owns its source's blocks and
     * wording but none of its history. This is the thread back to that history;
     * without it a duplicated AI form is indistinguishable from one somebody
     * typed out. `withTrashed` because deleting the original does not make the
     * copy's ancestry untrue.
     */
    public function copiedFrom(): BelongsTo
    {
        return $this->belongsTo(self::class, 'copied_from_form_id')->withTrashed();
    }

    public function copies(): HasMany
    {
        return $this->hasMany(self::class, 'copied_from_form_id');
    }

    /**
     * Configured signing steps, in chain order.
     *
     * Ordered here rather than at every call site because "the chain" is only
     * meaningful in order — an unordered read would silently produce a
     * different routing sequence depending on database row order.
     */
    public function signingSteps()
    {
        return $this->hasMany(FormSigningStep::class)->orderBy('routing_order')->orderBy('id');
    }

    public function views()
    {
        return $this->hasMany(FormView::class);
    }

    public function statistics()
    {
        return $this->hasMany(FormStatistic::class);
    }

    public function versions()
    {
        return $this->hasMany(FormVersion::class)->latest();
    }

    public function pdfTemplates()
    {
        return $this->hasMany(PdfTemplate::class);
    }

    public function zappierHooks()
    {
        return $this->hasMany(FormZapierWebhook::class);
    }

    public function integrations()
    {
        return $this->hasMany(FormIntegration::class);
    }

    /**
     * Morning issuance audit rows for this form, across all of its Morning
     * integrations. Reached through the integration rather than stored on the
     * form so history survives an integration being reconfigured.
     */
    public function morningIssuances()
    {
        return $this->hasManyThrough(
            \App\Models\Morning\MorningDocumentIssuance::class,
            FormIntegration::class,
            'form_id',
            'form_integration_id',
        );
    }

    /**
     * Config/options
     */
    public function getSlugOptions(): SlugOptions
    {
        return SlugOptions::create()
            ->doNotGenerateSlugsOnUpdate()
            // `Str::slug()` defaults to the `en` transliteration map, under which every
            // Hebrew character is dropped. A Hebrew title therefore contributed nothing
            // to the slug and every Hebrew form got a public URL made only of the random
            // suffix. The `he` map is strictly additive here: Latin, Cyrillic and Arabic
            // titles slugify byte-for-byte identically, Hebrew now transliterates.
            ->usingLanguage('he')
            ->generateSlugsFrom(function (Form $form) {
                return $form->title . ' ' . Str::random(6);
            })
            ->saveSlugsTo('slug');
    }

    public static function newFactory()
    {
        return FormFactory::new();
    }

    public function definitionEtag(): string
    {
        return '"form-' . $this->id . '-v' . FormRevision::parse($this->definition_revision) . '"';
    }

    public function definitionKeys(): array
    {
        return array_values(array_unique(array_merge(
            array_diff($this->getFillable(), ['pinned_at', 'folder_id']),
            ['slug', 'privacy_activated_at', 'deleted_at', 'definition_revision'],
        )));
    }

    public function definitionIsDirty(): bool
    {
        return $this->relatedDefinitionDirty || $this->definitionChanges() !== [];
    }

    private bool $relatedDefinitionDirty = false;

    public function markRelatedDefinitionChanged(): void
    {
        if ($this->getConnection()->transactionLevel() === 0) {
            throw new \LogicException('Related definition changes require a locked definition transaction.');
        }
        $this->relatedDefinitionDirty = true;
    }

    private function definitionChanges(): array
    {
        $changed = [];
        foreach (array_intersect(array_keys($this->getDirty()), $this->definitionKeys()) as $key) {
            if ($key === 'definition_revision') {
                continue;
            }
            if ($this->hasCast($key, ['array', 'object', 'json'])
                && self::canonicalDefinitionValue($this->getOriginal($key) ?? [])
                    === self::canonicalDefinitionValue($this->getAttribute($key) ?? [])) {
                continue;
            }
            if (in_array($key, ['closed_text', 'submitted_text', 'max_submissions_reached_text'], true)
                && (string) $this->getOriginal($key) === (string) $this->getAttribute($key)) {
                continue;
            }

            $changed[] = $key;
        }

        return $changed;
    }

    public static function canonicalDefinitionValue(mixed $value): mixed
    {
        if (is_object($value)) {
            $value = (array) $value;
        }
        if (!is_array($value)) {
            return $value;
        }
        if (!array_is_list($value)) {
            ksort($value);
        }

        return array_map(self::canonicalDefinitionValue(...), $value);
    }

    public function newEloquentBuilder($query): FormBuilder
    {
        return new FormBuilder($query);
    }

    protected function setKeysForSaveQuery($query)
    {
        return parent::setKeysForSaveQuery($query)->forDefinitionWrite();
    }

    public function save(array $options = [])
    {
        if (!$this->exists) {
            $this->definition_revision = 1;

            return parent::save($options);
        }
        $changed = $this->definitionChanges();
        foreach (array_diff(array_intersect(array_keys($this->getDirty()), $this->definitionKeys()), $changed) as $key) {
            $this->attributes[$key] = $this->getRawOriginal($key);
        }
        if (!$this->definitionIsDirty()) {
            // Revision is server-owned, including on forceFill/saveQuietly paths.
            $this->definition_revision = $this->getRawOriginal('definition_revision');

            return $this->isDirty() ? parent::save($options) : true;
        }

        return $this->getConnection()->transaction(function () use ($options) {
            $current = $this->assertCurrentDefinition();
            if ($this->isDirty('workspace_id')
                && (int) $current->workspace_id !== (int) $this->workspace_id
                && SubmissionFileObject::on($this->getConnectionName())->where('form_id', $current->id)->exists()) {
                throw ValidationException::withMessages([
                    'workspace_id' => trans('messages.form.workspace_move_managed_files'),
                ]);
            }
            $this->definition_revision = FormRevision::next($this->getRawOriginal('definition_revision'));

            $saved = parent::save($options);
            if ($saved) {
                $this->relatedDefinitionDirty = false;
            }

            return $saved;
        });
    }

    private function assertCurrentDefinition(): self
    {
        $current = $this->newQueryWithoutRelationships()->withTrashed()
            ->whereKey($this->id)->lockForUpdate()->firstOrFail();
        FormRevision::check($current, FormRevision::parse($this->getRawOriginal('definition_revision')));

        return $current;
    }

    public function delete()
    {
        return $this->getConnection()->transaction(function () {
            $this->assertCurrentDefinition();

            return parent::delete();
        });
    }

    public function restore()
    {
        return $this->getConnection()->transaction(function () {
            $this->assertCurrentDefinition();

            return $this->restoreWithoutRevisionLock();
        });
    }

    protected function runSoftDelete()
    {
        $time = $this->freshTimestamp();
        $this->{$this->getDeletedAtColumn()} = $time;
        $this->definition_revision = FormRevision::next($this->getRawOriginal('definition_revision'));
        $columns = [
            $this->getDeletedAtColumn() => $this->fromDateTime($time),
            'definition_revision' => $this->definition_revision,
        ];
        if ($this->usesTimestamps() && $this->getUpdatedAtColumn() !== null) {
            $this->{$this->getUpdatedAtColumn()} = $time;
            $columns[$this->getUpdatedAtColumn()] = $this->fromDateTime($time);
        }
        $this->setKeysForSaveQuery($this->newModelQuery())->update($columns);
        $this->syncOriginalAttributes(array_keys($columns));
        $this->fireModelEvent('trashed', false);
    }

    protected function performDeleteOnModel()
    {
        if (!$this->isForceDeleting()) {
            return $this->performDatabaseDeletion();
        }

        // There is no submission cascade. Use the normal deletion service so
        // responses, registry rows, and file-deletion intents stay atomic.
        return $this->getConnection()->transaction(function () {
            \App\Services\Pdf\FormDocumentTemplate::stageDeletion($this);
            app(DeleteFormSubmission::class)->deleteForFormRemoval($this);

            return $this->performDatabaseDeletion();
        });
    }

    /** The user this request (or MCP call) acts as, if any. */
    public static function actingUserId(): ?int
    {
        $actor = app(\App\Service\Auth\CurrentActor::class)->user() ?? \Illuminate\Support\Facades\Auth::user();

        return $actor instanceof User ? (int) $actor->getKey() : null;
    }

    public static function booted(): void
    {
        static::creating(function (Form $form) {
            $form->pdf_settings = array_replace(
                ['include_signature_certificate' => true],
                $form->pdf_settings ?? [],
            );
            // Every create is the author's own work (a save, an import, a
            // copy) except a draft the editor kept by itself, the only row
            // that is ever marked. Unmarked means authored, so a form an
            // older release creates is counted as authored too.
            $form->authored_at = null;
            if ($form->autoKeepContext) {
                $form->auto_kept_at = $form->freshTimestamp();
            } else {
                $form->auto_kept_at = null;
                $form->auto_keep_key = null;
            }
        });

        static::saving(function (Form $form) {
            \App\Services\Signing\SigningDocumentPolicy::assertSetupAllowed($form);
            \App\Services\Pdf\FormDocumentTemplate::assertConfiguration($form);
        });

        static::updating(function (Form $form) {
            // The first real edit or publish of a draft the editor kept by
            // itself makes it the author's own.
            if ($form->getRawOriginal('auto_kept_at') !== null
                && $form->definitionIsDirty()) {
                $form->auto_kept_at = null;
                $form->authored_at = now();
                $form->auto_keep_key = null;
            }
            // The running-number guard vouches for one set of formats. A save
            // that changes which fields number responses, or how, may have let
            // values in that the guard never saw (a field that typed text while
            // numbering was off), so the next number re-reads the responses.
            if ($form->isDirty('properties')
                && \App\Service\Forms\AutoNumber\AutoNumberSeries::fingerprint(
                    \App\Service\Forms\AutoNumber\AutoNumberSeries::fields($form->getOriginal('properties') ?? [])
                ) !== \App\Service\Forms\AutoNumber\AutoNumberSeries::fingerprint(
                    \App\Service\Forms\AutoNumber\AutoNumberSeries::fields($form->properties ?? [])
                )) {
                $form->auto_increment_state = null;
            }
            if ($form->isDirty(['privacy_preset', 'password'])
                && !\App\Service\Journey\JourneyFormProof::permitted($form)) {
                // The same row write revokes old proofs and history, even across a rapid reversal.
                $form->journey_context_version = (string) Str::uuid();
            }
        });

        static::created(function (Form $form) {
            $form->recordPublicationObservation();
        });

        static::updated(function (Form $form) {
            // An ordinary edit of an already-public legacy form proves nothing.
            if ($form->wasChanged('visibility')) {
                $form->recordPublicationObservation();
            }
            // The first edit or publish of a draft the editor kept by itself:
            // possibly the account's first authored form. Creates are handled
            // by RecordFirstFormConversion.
            // Only when the creator made that edit: a collaborator's save
            // must not report, or be told to report, the creator's activation.
            if ($form->wasChanged('auto_kept_at') && $form->getOriginal('auto_kept_at') !== null
                && $form->auto_kept_at === null
                && self::actingUserId() === (int) $form->creator_id) {
                DB::afterCommit(fn () => app(\App\Service\Marketing\MetaConversions::class)
                    ->recordFirstForm($form, request()));
            }
        });

        static::replicating(function (Form $form) {
            // A copy is made on purpose, so it is authored when it is created.
            $form->authored_at = null;
            $form->auto_kept_at = null;
            $form->auto_keep_key = null;
            $form->publication_observed_at = null;
        });

        static::deleting(function (Form $form) {
            app(\App\Service\Journey\JourneyRetention::class)->eraseForm($form->id);

            // Force delete removes the form row outright, so there is no
            // restore to match later. The integrations are still soft-deleted
            // rather than left behind live: `morning_document_issuances`
            // cascades on a *hard* delete of `form_integrations`, and the
            // issuance ledger has to outlive the form it was issued from.
            if (!$form->isForceDeleting()) {
                return;
            }

            $form->integrations()
                ->lazyById()
                ->each(function (FormIntegration $integration): void {
                    $integration->delete();
                });
        });

        static::deleted(function (Form $form) {
            if ($form->isForceDeleting()) {
                return;
            }

            // Stamped with the form's own deletion timestamp, which is the
            // whole point: `restoring` can then bring back exactly the rows
            // this cascade took, and leave an integration that somebody
            // deliberately deleted last month deleted.
            $form->integrations()->update(['deleted_at' => $form->deleted_at]);
        });

        static::restoring(function (Form $form) {
            // Without this the cascade is one-way. A restored form comes back
            // looking healthy while its integrations stay soft-deleted forever
            // — nothing in the product restores a FormIntegration — so a
            // Morning-enabled form would quietly stop issuing invoices with no
            // row, no telemetry and no alert.
            $form->integrations()
                ->onlyTrashed()
                ->where('deleted_at', $form->deleted_at)
                ->update(['deleted_at' => null]);
        });
    }

    private function recordPublicationObservation(): void
    {
        if ($this->visibility !== 'public' || $this->publication_observed_at !== null) {
            return;
        }

        // Conditional persistence also protects against two stale draft models
        // publishing concurrently. Do not fire another save/email/audit cycle.
        DB::table('forms')->where('id', $this->id)->whereNull('publication_observed_at')
            ->where('visibility', 'public')->update(['publication_observed_at' => now()]);
        $this->publication_observed_at = DB::table('forms')->where('id', $this->id)->value('publication_observed_at');
        $this->syncOriginalAttribute('publication_observed_at');
    }
}
