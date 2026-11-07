<?php

declare(strict_types=1);

namespace App\Http\Controllers\Admin\SigningService;

use App\Models\AdminAuditLog;
use App\Models\Evidence\EvidenceControlChange;
use App\Models\Evidence\EvidenceStepUp;
use App\Services\Evidence\Admission\PlaneReadiness;
use App\Services\Evidence\Core\Digest;
use App\Services\Evidence\Plane\EvidencePlane;
use App\Services\Evidence\StepUp\StepUpService;
use App\Services\Evidence\Support\EvidenceActor;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Throwable;

final class ControlController extends SigningServiceController
{
    public function pause(Request $request, StepUpService $stepUp, EvidencePlane $plane, PlaneReadiness $planeReadiness): JsonResponse
    {
        $this->authorizeEvidence($request, 'pause');
        $data = $request->validate(['reason_code' => ['required', Rule::in(EvidenceControlChange::PAUSE_REASON_CODES)], 'note' => ['nullable', 'string', 'max:2000'], 'step_up_id' => ['nullable', 'string']]);
        $stepUp->consume($request, EvidenceStepUp::PURPOSE_PAUSE, $stepUp->bodyPayload($request));
        $change = $this->controlChange($request, EvidenceControlChange::ACTION_PAUSE, 'increasing', ['reason_code' => $data['reason_code'], 'note_digest' => isset($data['note']) ? Digest::of($data['note']) : null]);

        try {
            $result = $plane->pause($this->actor($request), $data['reason_code'], $data['note'] ?? null);
            $change->forceFill(['status' => EvidenceControlChange::STATUS_EXECUTED, 'executed_by' => $request->user()->id, 'executed_at' => now(), 'result' => ['epoch' => $result['epoch'] ?? null, 'state' => $result['state'] ?? 'paused']])->save();
        } catch (Throwable) {
            $change->forceFill(['status' => EvidenceControlChange::STATUS_FAILED, 'executed_by' => $request->user()->id, 'executed_at' => now(), 'result' => ['error' => 'plane_unreachable']])->save();
            $this->audit->record($request, 'pause', $data, AdminAuditLog::STATUS_FAILURE, $change->id);
            $this->alerts->send('plane_control_failed', ['action' => 'pause', 'change_id' => $change->id, 'scope_key' => 'plane:pause']);

            return response()->json(['code' => 'plane_unreachable', 'message' => __('evidence_admin.errors.plane_unreachable_pause')], 503);
        }

        $planeReadiness->forget();
        $this->audit->record($request, 'pause', $data, targetId: $change->id);
        $this->alerts->send('plane_paused', ['reason_code' => $data['reason_code'], 'epoch' => $result['epoch'] ?? null, 'change_id' => $change->id, 'scope_key' => 'plane']);

        return response()->json(['state' => $result['state'] ?? 'paused', 'epoch' => $result['epoch'] ?? null]);
    }

    /**
     * Resuming reduces protection, so since the G09 review (F1) the plane accepts it only
     * from the owner's operator session (scripts/evidence-operator.sh, Touch ID). The
     * console records the attempt and says where to go.
     */
    public function resume(Request $request): JsonResponse
    {
        $this->authorizeEvidence($request, 'resume');
        $this->audit->record($request, 'resume', ['code' => 'operator_required'], AdminAuditLog::STATUS_FAILURE);

        return response()->json(['code' => 'operator_required', 'message' => __('evidence_admin.errors.operator_required')], 409);
    }

    private function controlChange(Request $request, string $action, string $direction, array $parameters): EvidenceControlChange
    {
        return EvidenceControlChange::query()->create([
            'action' => $action,
            'scope' => [],
            'parameters' => $parameters,
            'payload_digest' => Digest::ofValue(['action' => $action, 'parameters' => $parameters, 'scope' => []]),
            'safety_direction' => $direction,
            'status' => EvidenceControlChange::STATUS_APPROVED,
            'proposed_by' => $request->user()->id,
            'approvers' => [['user_id' => $request->user()->id, 'at' => now()->toJSON()]],
            'required_approvals' => 1,
            'not_before' => now(),
            'expires_at' => now()->addDays(7),
        ]);
    }

    private function actor(Request $request): array
    {
        return EvidenceActor::fromUser($request->user(), $this->role($request));
    }
}
