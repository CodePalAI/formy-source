<?php

declare(strict_types=1);

namespace App\Http\Controllers\Admin\SigningService;

use App\Services\Evidence\StepUp\StepUpService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class StepUpController extends SigningServiceController
{
    public function options(Request $request, StepUpService $stepUp): JsonResponse
    {
        $this->authorizeEvidence($request, 'step-up');
        $data = $request->validate(['purpose' => ['required', 'string'], 'payload' => ['present', 'array']]);

        return response()->json($stepUp->options($request, $data['purpose'], $data['payload']));
    }

    public function verify(Request $request, StepUpService $stepUp): JsonResponse
    {
        $this->authorizeEvidence($request, 'step-up');
        $data = $request->validate(['challenge_id' => ['required', 'string'], 'credential' => ['required', 'array']]);
        $verified = $stepUp->verify($request, $data['challenge_id'], $data['credential']);

        return response()->json(['step_up_id' => $verified->id, 'expires_at' => $verified->expires_at->toJSON()]);
    }
}
