<?php

namespace App\Models\Integration;

use App\Events\Models\FormIntegrationCreated;
use App\Events\Models\FormIntegrationSaved;
use App\Models\Forms\Form;
use App\Models\OAuthProvider;
use App\Models\Traits\LocksFormIntegrationParent;
use App\Service\FeatureFlags\FeatureFlags;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Database\Eloquent\SoftDeletes;

class FormIntegration extends Model
{
    use HasFactory;
    use LocksFormIntegrationParent;
    use SoftDeletes {
        LocksFormIntegrationParent::restore insteadof SoftDeletes;
        SoftDeletes::restore as private restoreWithoutParentLock;
    }

    public const STATUS_ACTIVE = 'active';
    public const STATUS_INACTIVE = 'inactive';

    protected $fillable = [
        'form_id',
        'status',
        'integration_id',
        'logic',
        'data',
        'oauth_id'
    ];

    protected function casts(): array
    {
        return [
            'data' => 'object',
            'logic' => 'object'
        ];
    }

    protected $dispatchesEvents = [
        'created' => FormIntegrationCreated::class,
        'saved' => FormIntegrationSaved::class,
    ];

    /**
     * Old binaries must not recognize a converted connection: their setup job
     * would recreate the tracking columns. The public integration identity is
     * unchanged, but only a compatible reader understands the stored version.
     */
    public function getIntegrationIdAttribute(string $value): string
    {
        return $value === \App\Service\Integrations\Sheets\SheetsProtocol::INTEGRATION_ID
            ? 'google_sheets'
            : $value;
    }

    /**
     * Relationships
     */
    public function form()
    {
        return $this->belongsTo(Form::class);
    }

    public function events()
    {
        return $this->hasMany(FormIntegrationsEvent::class, 'integration_id');
    }

    /**
     * The most recent run. Whether an integration is *working* is a different
     * question from whether it is switched on, and the list has to answer both
     * without opening a modal per row.
     */
    public function latestEvent(): HasOne
    {
        return $this->hasOne(FormIntegrationsEvent::class, 'integration_id')->latestOfMany();
    }

    public function provider(): BelongsTo
    {
        return $this->belongsTo(OAuthProvider::class, 'oauth_id');
    }

    public static function getAllIntegrations()
    {
        $integrations = json_decode(file_get_contents(resource_path('data/forms/integrations.json')), true);

        // Fail-closed deployment gate. An integration may declare a
        // `deployment_flag` config key; when that flag is off the entry is
        // removed from the registry entirely rather than merely hidden.
        //
        // This is the single choke point that keeps Morning off installs it
        // was never sold to. It matters because tier alone cannot gate it:
        // PlanPolicy resolves *every* workspace to `enterprise` when
        // pricing_enabled() is false (self-hosted without Paddle, plus
        // dev/test), so the plan feature would read true there. Dropping the
        // registry entry makes `integration_id` fail validation, makes
        // handler resolution throw, and leaves the submission runner with
        // nothing to execute — all from one place.
        //
        // An account feature flag reopens the gate, because "sold to nobody
        // on this install" stops being true the moment one customer is
        // granted it. This is a *visibility* decision only: the registry has
        // no user context, so it cannot and does not decide who may act. The
        // per-workspace gates it feeds (MorningAvailability::assertAvailable,
        // FormIntegrationGate, PlanPolicy::assertCanUseIntegration) still
        // reject every workspace that was not granted the flag.
        //
        // A `pilot_list` - a config key holding the accounts that test an
        // integration before its switch is on - reopens it the same way and
        // for the same reason, while anyone is listed. Zapier uses one rather
        // than a flag because flags are part of the sealed entitlement
        // fingerprint (see config/services.php). Its per-workspace gate is
        // ZapierAvailability, checked at subscribe, sample, the editor's API
        // and delivery.
        return array_filter(
            $integrations,
            static function (array $integration): bool {
                $deploymentFlag = $integration['deployment_flag'] ?? null;
                if ($deploymentFlag === null) {
                    return true;
                }

                return (bool) config($deploymentFlag, false)
                    || FeatureFlags::deploymentFlagOverridden((string) $deploymentFlag)
                    || self::pilotListed($integration);
            }
        );
    }

    /**
     * @param  array<string, mixed>  $integration
     */
    private static function pilotListed(array $integration): bool
    {
        $pilotList = $integration['pilot_list'] ?? null;

        return is_string($pilotList)
            && $pilotList !== ''
            && array_filter((array) config($pilotList, []), 'filled') !== [];
    }

    public static function getIntegration($key)
    {
        return self::getAllIntegrations()[$key] ?? null;
    }
}
