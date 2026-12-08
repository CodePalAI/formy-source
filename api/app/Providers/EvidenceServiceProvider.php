<?php

namespace App\Providers;

use App\Services\Evidence\EvidenceConfigValidator;
use App\Services\Evidence\Plane\EvidencePlane;
use App\Services\Evidence\Plane\FakeEvidencePlane;
use App\Services\Evidence\Plane\PlaneObjectReader;
use App\Services\Evidence\Plane\UnavailableEvidencePlane;
use App\Services\Evidence\Trust\PinnedTrust;
use Illuminate\Support\ServiceProvider;
use LogicException;

class EvidenceServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        $this->app->singleton(EvidenceConfigValidator::class);
        $this->app->singleton(FakeEvidencePlane::class);
        $this->app->singleton(PinnedTrust::class);
        $this->app->singleton(PlaneObjectReader::class);

        $this->app->singleton(EvidencePlane::class, function ($app): EvidencePlane {
            $driver = config('evidence.plane_driver', 'fake');

            // Production before the plane is connected: every call fails as an
            // unavailable plane, so nothing is captured. A production app with
            // evidence enabled already refuses this configuration in boot().
            if ($driver === 'fake' && FakeEvidencePlane::isRefused()) {
                return new UnavailableEvidencePlane();
            }

            $class = match ($driver) {
                'fake' => 'App\Services\Evidence\Plane\FakeEvidencePlane',
                'http' => 'App\Services\Evidence\Plane\HttpEvidencePlane',
                default => throw new LogicException('Unsupported evidence.plane_driver value.'),
            };

            if (! class_exists($class)) {
                throw new LogicException("Evidence plane implementation [$class] is not available yet.");
            }

            return $app->make($class);
        });
    }

    public function boot(EvidenceConfigValidator $validator): void
    {
        if ((bool) config('evidence.enabled', false) && $this->app->environment('production') && ! $this->app->runningUnitTests()) {
            $validator->assertValid();
        }
    }
}
