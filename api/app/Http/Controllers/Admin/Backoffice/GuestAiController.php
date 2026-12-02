<?php

namespace App\Http\Controllers\Admin\Backoffice;

use App\Http\Controllers\Controller;
use App\Service\Admin\AdminAuditLogger;
use App\Service\AI\Guest\GuestAiBudget;
use App\Service\AI\Guest\GuestAiSwitch;
use App\Service\AI\GuestAiAvailability;
use Illuminate\Http\Request;

/**
 * The no-signup converter's state for admins, and its off switch.
 */
class GuestAiController extends Controller
{
    public function __construct()
    {
        $this->middleware(['auth:api', 'admin']);
    }

    public function show(GuestAiSwitch $switch, GuestAiBudget $budget)
    {
        return response()->json($this->state($switch, $budget))->header('Cache-Control', 'private, no-store');
    }

    public function pause(Request $request, GuestAiSwitch $switch, GuestAiBudget $budget)
    {
        $data = $request->validate(['reason' => ['nullable', 'string', 'max:200']]);
        $state = $switch->pause((string) ($data['reason'] ?? 'manual'), $request->user());

        AdminAuditLogger::log(
            'guest_ai.paused',
            targetType: 'guest_ai',
            summary: 'Guest AI converter paused',
            meta: ['reason' => $state['reason']],
        );

        return response()->json($this->state($switch, $budget))->header('Cache-Control', 'private, no-store');
    }

    public function resume(Request $request, GuestAiSwitch $switch, GuestAiBudget $budget)
    {
        $switch->resume($request->user());

        AdminAuditLogger::log(
            'guest_ai.resumed',
            targetType: 'guest_ai',
            summary: 'Guest AI converter resumed',
        );

        return response()->json($this->state($switch, $budget))->header('Cache-Control', 'private, no-store');
    }

    private function state(GuestAiSwitch $switch, GuestAiBudget $budget): array
    {
        return [
            'status' => GuestAiAvailability::status(),
            'pause' => $switch->state(),
            'today' => $budget->snapshot(),
        ];
    }
}
