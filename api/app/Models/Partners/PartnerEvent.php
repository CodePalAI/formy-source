<?php

namespace App\Models\Partners;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A measurement that needs a distribution rather than a first-time stamp,
 * such as how long the side panel took to show its first preview.
 */
class PartnerEvent extends Model
{
    public const UPDATED_AT = null;

    public const EVENT_FIRST_OPEN = 'first_open';
    public const EVENT_PANEL_OPEN = 'panel_open';
    public const EVENT_FIRST_PREVIEW = 'time_to_first_preview';
    public const EVENT_ACCOUNT = 'time_to_account';
    public const EVENT_VALUE_CREATED = 'value_created';

    public const EVENTS = [
        self::EVENT_FIRST_OPEN,
        self::EVENT_PANEL_OPEN,
        self::EVENT_FIRST_PREVIEW,
        self::EVENT_ACCOUNT,
        self::EVENT_VALUE_CREATED,
    ];

    protected $fillable = [
        'partner_connection_id',
        'partner',
        'external_org_id',
        'event',
        'component',
        'value_ms',
        'created_at',
    ];

    protected $casts = [
        'value_ms' => 'integer',
        'created_at' => 'datetime',
    ];

    public function connection(): BelongsTo
    {
        return $this->belongsTo(PartnerConnection::class, 'partner_connection_id');
    }
}
