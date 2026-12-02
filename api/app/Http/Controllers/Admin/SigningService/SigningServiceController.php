<?php

declare(strict_types=1);

namespace App\Http\Controllers\Admin\SigningService;

use App\Http\Controllers\Controller;
use App\Services\Evidence\Admin\EvidenceAdminAudit;
use App\Services\Evidence\Admin\OperatorAccess;
use App\Services\Evidence\Alerts\EvidenceAlerts;
use Illuminate\Http\Request;

abstract class SigningServiceController extends Controller
{
    public function __construct(protected OperatorAccess $access, protected EvidenceAdminAudit $audit, protected EvidenceAlerts $alerts)
    {
    }

    protected function role(Request $request): string
    {
        return (string) $request->attributes->get('evidence_role', 'unknown');
    }

    protected function authorizeEvidence(Request $request, string $ability): void
    {
        $role = $this->role($request);
        if (! $this->access->can($role, $ability)) {
            abort(response()->json(['code' => 'operator_forbidden'], 403));
        }
        if ($role === 'emergency') {
            $this->alerts->send('emergency_operator_use', ['user_id' => $request->user()?->id, 'ability' => $ability, 'scope_key' => $request->user()?->id . ':' . $ability]);
        }
    }
}
