<?php

namespace App\Models\Fireberry;

use App\Models\Forms\Form;
use App\Models\Partners\PartnerConnection;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A Formy form offered on one Fireberry object, with its field mapping.
 *
 * @property int $id
 * @property int $partner_connection_id
 * @property int $form_id
 * @property int $object_type
 * @property string $starter_key
 * @property bool $enabled
 * @property array $mapping
 * @property ?array $recommend
 * @property string $mapping_health
 */
class FireberryTemplate extends Model
{
    public const STARTER_DETAILS_CONSENT = 'details_consent';
    public const STARTER_ONBOARDING = 'onboarding';
    public const STARTER_AGREEMENT = 'agreement';
    public const CUSTOM = 'custom';

    public const HEALTH_UNKNOWN = 'unknown';
    public const HEALTH_OK = 'ok';
    public const HEALTH_WARNING = 'warning';
    public const HEALTH_BROKEN = 'broken';

    protected $fillable = [
        'partner_connection_id',
        'form_id',
        'object_type',
        'starter_key',
        'enabled',
        'position',
        'mapping',
        'recommend',
        'mapping_health',
        'mapping_issues',
        'metadata_fingerprint',
        'checked_at',
        'last_used_at',
    ];

    protected $casts = [
        'object_type' => 'integer',
        'enabled' => 'boolean',
        'position' => 'integer',
        'mapping' => 'array',
        'recommend' => 'array',
        'mapping_issues' => 'array',
        'checked_at' => 'datetime',
        'last_used_at' => 'datetime',
    ];

    public function connection(): BelongsTo
    {
        return $this->belongsTo(PartnerConnection::class, 'partner_connection_id');
    }

    public function form(): BelongsTo
    {
        return $this->belongsTo(Form::class);
    }

    /**
     * The connection's templates whose form still lives in the workspace it
     * is connected to. A form moved to another workspace is not sent from
     * here: its answers would land in that other workspace.
     */
    public function scopeUsableBy(Builder $query, PartnerConnection $connection): Builder
    {
        return $query->where('partner_connection_id', $connection->id)
            ->whereHas('form', fn (Builder $form) => $form->where('workspace_id', $connection->workspace_id ?? 0));
    }
}
