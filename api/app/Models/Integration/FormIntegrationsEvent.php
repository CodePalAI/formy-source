<?php

namespace App\Models\Integration;

use App\Events\Models\FormIntegrationsEventCreated;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

class FormIntegrationsEvent extends Model
{
    use HasFactory;

    public const STATUS_SUCCESS = 'success';
    public const STATUS_ERROR = 'error';
    // The run completed but did nothing — no recipient resolved, conditions not
    // met. Recording those as `success` made "no email arrived" undiagnosable.
    public const STATUS_SKIPPED = 'skipped';
    public const STATUS_ACCEPTED = 'accepted';
    public const STATUS_UNKNOWN = 'unknown';

    protected $fillable = [
        'integration_id',
        'status',
        'data'
    ];

    protected function casts()
    {
        return [
            'data' => 'object'
        ];
    }

    /**
     * The event map for the model.
     *
     * @var array
     */
    protected $dispatchesEvents = [
        'created' => FormIntegrationsEventCreated::class,
    ];

    public function integration()
    {
        return $this->belongsTo(FormIntegration::class, 'integration_id');
    }
}
