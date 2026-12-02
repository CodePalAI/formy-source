<?php

declare(strict_types=1);

namespace App\Http\Controllers\Admin\SigningService;

use App\Models\AdminAuditLog;
use App\Services\Evidence\Plane\EvidencePlane;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Throwable;

final class AuditController extends SigningServiceController
{
    public function __invoke(Request $request, EvidencePlane $plane): JsonResponse
    {
        $this->authorizeEvidence($request, 'audit');
        $app = AdminAuditLog::query()->where('action', 'like', 'evidence.%')->latest()->latest('id')->paginate(20);
        $planeLog = [];
        $planeError = null;
        try {
            $planeLog = $plane->controlLog(now()->subDays(90)->toJSON());
        } catch (Throwable $exception) {
            $planeError = 'plane_unreachable';
        }

        return response()->json(array_filter(['app' => $app, 'plane' => $planeLog, 'plane_error' => $planeError], fn ($value) => $value !== null));
    }
}
