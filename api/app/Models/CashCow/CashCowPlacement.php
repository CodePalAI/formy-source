<?php

namespace App\Models\CashCow;

use App\Models\Forms\Form;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A Formy form shown on a CashCow storefront: a floating button, a popup, or a
 * form inside a page.
 *
 * @property int $id
 * @property int $cashcow_store_id
 * @property int $form_id
 * @property string $mode
 * @property string $status
 * @property int $position
 * @property array $pages
 * @property array|null $appearance
 * @property array|null $trigger
 * @property array|null $frequency
 * @property array|null $prefill
 */
class CashCowPlacement extends Model
{
    public const MODE_BUTTON = 'button';

    public const MODE_POPUP = 'popup';

    public const MODE_INLINE = 'inline';

    public const MODES = [self::MODE_BUTTON, self::MODE_POPUP, self::MODE_INLINE];

    public const STATUS_ACTIVE = 'active';

    public const STATUS_PAUSED = 'paused';

    protected $table = 'cashcow_placements';

    protected $fillable = [
        'cashcow_store_id',
        'form_id',
        'mode',
        'status',
        'position',
        'pages',
        'appearance',
        'trigger',
        'frequency',
        'prefill',
        'created_by',
    ];

    protected $attributes = [
        'status' => self::STATUS_ACTIVE,
        'position' => 0,
    ];

    protected function casts(): array
    {
        return [
            'pages' => 'array',
            'appearance' => 'array',
            'trigger' => 'array',
            'frequency' => 'array',
            'prefill' => 'array',
            'position' => 'integer',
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
}
