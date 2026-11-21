<?php

declare(strict_types=1);

namespace App\Http\Controllers\Admin\SigningService;

use App\Models\Evidence\EvidenceControlChange;
use App\Models\Evidence\EvidenceStepUp;
use App\Services\Evidence\Admin\ControlChangeService;
use App\Services\Evidence\StepUp\StepUpService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class ChangeController extends SigningServiceController
{
    public function index(Request $request, ControlChangeService $changes): JsonResponse
    {
        $this->authorizeEvidence($request, 'changes');
        $items = EvidenceControlChange::query()->latest()->get()->map(function (EvidenceControlChange $change) use ($changes): array {
            $changes->expire($change);
            return $this->resource($change->refresh());
        });

        return response()->json($items);
    }

    public function store(Request $request, ControlChangeService $changes): JsonResponse
    {
        $this->authorizeEvidence($request, 'changes.store');
        $data = $request->validate(['action' => ['required', 'string'], 'scope' => ['nullable', 'array'], 'parameters' => ['nullable', 'array'], 'emergency_reason' => ['nullable', 'string', 'min:20', 'max:2000']]);
        $change = $changes->propose($request, $data);
        $this->audit->record($request, 'change.propose', $data + ['payload_digest' => $change->payload_digest], targetId: $change->id);

        return response()->json($this->resource($change), 201);
    }

    public function approve(Request $request, string $id, ControlChangeService $changes, StepUpService $stepUp): JsonResponse
    {
        $this->authorizeEvidence($request, 'changes.approve');
        $change = EvidenceControlChange::query()->findOrFail($id);
        $stepUp->consume($request, EvidenceStepUp::PURPOSE_CHANGE_APPROVE, ['id' => $id, 'payload_digest' => $change->payload_digest, 'step_up_id' => $request->input('step_up_id')]);
        $change = $changes->approve($request, $change);
        $this->audit->record($request, 'change.approve', ['id' => $id, 'payload_digest' => $change->payload_digest], targetId: $id);

        return response()->json($this->resource($change));
    }

    public function execute(Request $request, string $id, ControlChangeService $changes, StepUpService $stepUp): JsonResponse
    {
        $this->authorizeEvidence($request, 'changes.execute');
        $change = EvidenceControlChange::query()->findOrFail($id);
        $stepUp->consume($request, EvidenceStepUp::PURPOSE_CHANGE_EXECUTE, ['id' => $id, 'payload_digest' => $change->payload_digest, 'step_up_id' => $request->input('step_up_id')]);
        $result = $changes->execute($request, $change);
        if (is_array($result) && ($result['error'] ?? null) === 'change_delayed') {
            return response()->json(['code' => 'change_delayed', 'not_before' => $result['not_before']], 409);
        }
        $this->audit->record($request, 'change.execute', ['id' => $id, 'payload_digest' => $change->payload_digest], targetId: $id);

        return response()->json($this->resource($result));
    }

    public function cancel(Request $request, string $id, ControlChangeService $changes): JsonResponse
    {
        $this->authorizeEvidence($request, 'changes.cancel');
        $change = $changes->cancel($request, EvidenceControlChange::query()->findOrFail($id));
        $this->audit->record($request, 'change.cancel', ['id' => $id], targetId: $id);

        return response()->json($this->resource($change));
    }

    private function resource(EvidenceControlChange $change): array
    {
        return ['id' => $change->id, 'action' => $change->action, 'safety_direction' => $change->safety_direction, 'scope' => $change->scope ?? [], 'parameters' => $change->parameters ?? [], 'payload_digest' => $change->payload_digest, 'status' => $change->status, 'proposed_by' => $change->proposed_by, 'approvals' => $change->approvers ?? [], 'required_approvals' => $change->required_approvals, 'not_before' => optional($change->not_before)->toJSON(), 'expires_at' => optional($change->expires_at)->toJSON(), 'emergency_reason' => $change->emergency_reason, 'executed_at' => optional($change->executed_at)->toJSON(), 'result' => $change->result];
    }
}
