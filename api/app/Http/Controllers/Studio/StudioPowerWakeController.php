<?php

namespace App\Http\Controllers\Studio;

use App\Http\Controllers\Controller;
use App\Models\Workspace;
use App\Service\Studio\Power\StudioPower;
use Illuminate\Http\JsonResponse;

/**
 * Studio was opened: wake it if the power switch let it sleep. Asked when the
 * Studio page mounts, and again every few seconds while it says `starting`,
 * so whoever opens Studio finds an engine by the time they need one. The AWS
 * calls happen after the answer is sent.
 *
 * Deliberately not part of `GET /access`, which the menu asks once on every
 * dashboard visit: that would wake Studio for people who never open it.
 */
class StudioPowerWakeController extends Controller
{
    public function __invoke(Workspace $workspace, StudioPower $power): JsonResponse
    {
        if (! $power->managed() && ! $power->settling()) {
            return response()->json(['power' => ['managed' => false, 'state' => StudioPower::READY]]);
        }

        // Also while an engine started from none is settling in `fixed`: the
        // page then says "starting" until it answers, as it would in `auto`.
        $power->wakeSoon('studio:open');

        return response()->json(['power' => ['managed' => true, 'state' => $power->engineState()]]);
    }
}
