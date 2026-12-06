<?php

namespace App\Http\Controllers\Admin\Backoffice;

use App\Http\Controllers\Controller;
use App\Service\Admin\AdminAuditLogger;
use App\Service\Studio\Power\StudioPower;
use App\Service\Studio\Power\StudioPowerMode;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\Rule;
use RuntimeException;
use Throwable;

/**
 * Document Studio's power switch, operated: where it stands, what runs and
 * why, and the switch itself. A change is audited with the acting admin and
 * acted on at once rather than at the next minute's tick.
 */
class StudioPowerController extends Controller
{
    public function __construct()
    {
        $this->middleware(['auth:api', 'admin']);
    }

    public function show(StudioPower $power): JsonResponse
    {
        return response()->json(['data' => $power->status()]);
    }

    public function update(Request $request, StudioPower $power): JsonResponse
    {
        $data = $request->validate([
            'mode' => ['required', 'string', Rule::in(StudioPowerMode::values())],
            'note' => ['nullable', 'string', 'max:500'],
        ]);

        $before = $power->settings()->record();
        try {
            $after = $power->settings()->update(StudioPowerMode::from($data['mode']), $request->user(), $data['note'] ?? null);
        } catch (RuntimeException) {
            return response()->json(['message' => trans('studio.power.settings_unreadable'), 'code' => 'settings_unreadable'], 503);
        }

        AdminAuditLogger::log(
            'studio_power.update',
            summary: $before['mode'] !== $after['mode']
                ? "Document Studio power switched from {$before['mode']} to {$after['mode']}"
                : "Document Studio power note changed ({$after['mode']})",
            meta: ['before' => $before, 'after' => $after],
        );

        $applied = null;
        $error = null;
        try {
            $applied = $power->reconcile(source: 'admin', profile: 'wake');
        } catch (Throwable $exception) {
            // Saved all the same: the controller acts on it within a minute.
            Log::warning('studio.power.apply_failed', ['exception' => $exception::class, 'error' => mb_substr($exception->getMessage(), 0, 300)]);
            $error = 'apply_failed';
        }

        return response()->json(['data' => $power->status() + [
            'applied' => $applied['change'] ?? null,
            'apply_error' => $error,
        ]]);
    }
}
