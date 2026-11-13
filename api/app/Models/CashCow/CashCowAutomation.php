<?php

namespace App\Models\CashCow;

use App\Models\Forms\Form;
use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * An after-purchase rule: "when an order reaches these statuses, send the
 * customer this form".
 *
 * @property int $id
 * @property int $cashcow_store_id
 * @property int $form_id
 * @property string $mode
 * @property string $status
 * @property string|null $pause_reason
 * @property array $statuses
 * @property array|null $product_filter
 * @property array|null $field_map
 * @property bool $send_sms
 * @property int $delay_minutes
 * @property int $form_revision
 * @property \Illuminate\Support\Carbon $enabled_at
 */
class CashCowAutomation extends Model
{
    public const MODE_FILL = 'fill';

    public const MODE_SIGN = 'sign';

    public const STATUS_ACTIVE = 'active';

    public const STATUS_PAUSED = 'paused';

    /** Removed by the merchant; kept so its sends stay in the activity. */
    public const STATUS_ARCHIVED = 'archived';

    /** Pause reasons the screen explains, each with its own Hebrew line. */
    public const PAUSE_BY_MERCHANT = 'merchant';

    public const PAUSE_FORM_UNAVAILABLE = 'form_unavailable';

    public const PAUSE_FORM_CHANGED = 'form_changed';

    public const PAUSE_MAPPING_BROKEN = 'mapping_broken';

    public const PAUSE_PLAN = 'plan';

    public const PAUSE_DISCONNECTED = 'disconnected';

    protected $table = 'cashcow_automations';

    protected $fillable = [
        'cashcow_store_id',
        'form_id',
        'mode',
        'status',
        'pause_reason',
        'paused_at',
        'statuses',
        'product_filter',
        'field_map',
        'send_sms',
        'delay_minutes',
        'form_revision',
        'enabled_at',
        'created_by',
    ];

    protected $attributes = [
        'mode' => self::MODE_FILL,
        'status' => self::STATUS_ACTIVE,
        'send_sms' => false,
        'delay_minutes' => 0,
        'form_revision' => 0,
    ];

    protected function casts(): array
    {
        return [
            'statuses' => 'array',
            'product_filter' => 'array',
            'field_map' => 'array',
            'send_sms' => 'boolean',
            'delay_minutes' => 'integer',
            'form_revision' => 'integer',
            'enabled_at' => 'datetime',
            'paused_at' => 'datetime',
        ];
    }

    public function store(): BelongsTo
    {
        return $this->belongsTo(CashCowStore::class, 'cashcow_store_id');
    }

    public function form(): BelongsTo
    {
        return $this->belongsTo(Form::class);
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function dispatches(): HasMany
    {
        return $this->hasMany(CashCowOrderDispatch::class, 'cashcow_automation_id');
    }

    public function isActive(): bool
    {
        return $this->status === self::STATUS_ACTIVE;
    }

    /** @return list<int> */
    public function statusCodes(): array
    {
        return array_values(array_map('intval', (array) $this->statuses));
    }
}
