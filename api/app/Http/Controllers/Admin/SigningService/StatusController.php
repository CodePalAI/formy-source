<?php

declare(strict_types=1);

namespace App\Http\Controllers\Admin\SigningService;

use App\Services\Evidence\Admin\StatusAggregator;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class StatusController extends SigningServiceController
{
    public function __invoke(Request $request, StatusAggregator $status): JsonResponse
    {
        $this->authorizeEvidence($request, 'status');

        return response()->json($status->build($request));
    }
}
