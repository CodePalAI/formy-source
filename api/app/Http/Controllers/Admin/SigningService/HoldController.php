<?php

declare(strict_types=1);

namespace App\Http\Controllers\Admin\SigningService;

use App\Models\Evidence\EvidenceHold;
use App\Models\Evidence\EvidenceStepUp;
use App\Services\Evidence\Holds\HoldRegistry;
use App\Services\Evidence\StepUp\StepUpService;
use App\Services\Evidence\Support\EvidenceActor;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

final class HoldController extends SigningServiceController
{
    public function index(Request $request): JsonResponse
    {
        $this->authorizeEvidence($request, 'holds');

        return response()->json(EvidenceHold::query()->latest('placed_at')->get()->map(fn (EvidenceHold $hold): array => $this->resource($hold))->values());
    }

    public function store(Request $request, StepUpService $stepUp, HoldRegistry $holds): JsonResponse
    {
        $this->authorizeEvidence($request, 'holds.place');
        $data = $request->validate(['scope_type' => ['required', Rule::in(['request', 'workspace'])], 'scope_ref' => ['required', 'string'], 'reason_code' => ['required', Rule::in(EvidenceHold::REASON_CODES)], 'note' => ['nullable', 'string', 'max:2000'], 'step_up_id' => ['nullable', 'string']]);
        $stepUp->consume($request, EvidenceStepUp::PURPOSE_HOLD_PLACE, $stepUp->bodyPayload($request));
        $hold = $holds->place(['type' => $data['scope_type'], 'ref' => $data['scope_ref']], $data['reason_code'], $data['note'] ?? null, $this->actor($request));
        $this->audit->record($request, 'hold.place', $data, targetId: $hold->id);
        $this->alerts->send('hold_placed', ['hold_id' => $hold->id, 'scope_type' => $hold->scope_type, 'scope_ref' => $hold->scope_ref, 'scope_key' => $hold->id]);

        return response()->json($this->resource($hold), 201);
    }

    private function resource(EvidenceHold $hold): array
    {
        return ['id' => $hold->id, 'scope_type' => $hold->scope_type, 'scope_ref' => $hold->scope_ref, 'reason_code' => $hold->reason_code, 'note' => $hold->note, 'placed_by' => $hold->placed_by, 'placed_at' => optional($hold->placed_at)->toJSON(), 'released_at' => optional($hold->released_at)->toJSON()];
    }

    private function actor(Request $request): array
    {
        return EvidenceActor::fromUser($request->user(), $this->role($request));
    }
}
