<?php

declare(strict_types=1);

namespace App\Http\Controllers\Admin\SigningService;

use App\Models\AdminAuditLog;
use App\Models\Evidence\EvidenceRequest;
use App\Models\Evidence\EvidenceStepUp;
use App\Services\Evidence\Processing\EvidenceProcessor;
use App\Services\Evidence\StepUp\StepUpService;
use App\Services\Evidence\Support\EvidenceActor;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class RequestController extends SigningServiceController
{
    public function index(Request $request): JsonResponse
    {
        $this->authorizeEvidence($request, 'requests');
        $query = EvidenceRequest::query()->latest()->latest('id');
        if ($request->filled('status')) {
            $query->where('status', $request->string('status')->toString());
        }
        if ($request->filled('workspace_id')) {
            $query->where('workspace_id', $request->input('workspace_id'));
        }

        return response()->json($query->paginate(20)->through(fn (EvidenceRequest $evidenceRequest): array => $this->summary($evidenceRequest)));
    }

    public function show(Request $request, string $id): JsonResponse
    {
        $this->authorizeEvidence($request, 'requests');
        $evidenceRequest = EvidenceRequest::query()->withCount('deliveries')->findOrFail($id);

        return response()->json(array_merge($this->summary($evidenceRequest), [
            'purpose_code' => $evidenceRequest->purpose_code,
            'signer_capacity' => $evidenceRequest->signer_capacity,
            'epoch' => $evidenceRequest->epoch,
            'decided_epoch' => $evidenceRequest->decided_epoch,
            'inventory_date' => optional($evidenceRequest->inventory_date)->toDateString(),
            'attention_detail' => $evidenceRequest->attention_detail,
            'next_attempt_at' => optional($evidenceRequest->next_attempt_at)->toJSON(),
            'timeline' => $this->timeline($evidenceRequest),
        ]));
    }

    public function retry(Request $request, string $id, StepUpService $stepUp, EvidenceProcessor $processor): JsonResponse
    {
        $this->authorizeEvidence($request, 'retry');
        $evidenceRequest = EvidenceRequest::query()->findOrFail($id);
        $stepUp->consume($request, EvidenceStepUp::PURPOSE_RETRY, ['id' => $id, 'step_up_id' => $request->input('step_up_id')]);
        if ($evidenceRequest->status !== EvidenceRequest::STATUS_ATTENTION_REQUIRED) {
            return response()->json(['code' => 'not_attention'], 409);
        }
        $evidenceRequest = $processor->retryAttention($evidenceRequest, $this->actor($request));
        $this->audit->record($request, 'request.retry', ['request_id' => $id], targetId: $id);
        $this->alerts->send('request_retry', ['request_id' => $id, 'scope_key' => $id]);

        return response()->json($this->summary($evidenceRequest->refresh()));
    }

    private function summary(EvidenceRequest $request): array
    {
        return ['id' => $request->id, 'workspace_id' => $request->workspace_id, 'form_id' => $request->form_id, 'status' => $request->status, 'attempts' => $request->attempts, 'attention_reason' => $request->attention_reason, 'created_at' => optional($request->created_at)->toJSON(), 'updated_at' => optional($request->updated_at)->toJSON(), 'completed_at' => optional($request->completed_at)->toJSON()];
    }

    private function timeline(EvidenceRequest $request): array
    {
        $events = [];
        foreach ([['created_at', 'recorded'], ['completed_at', 'completed'], ['cancelled_at', 'cancelled'], ['access_revoked_at', 'revoked']] as [$field, $event]) {
            if ($request->{$field}) {
                $events[] = ['at' => $request->{$field}->toJSON(), 'event' => $event, 'detail' => null];
            }
        }
        if ($request->attention_reason) {
            $events[] = ['at' => optional($request->updated_at)->toJSON(), 'event' => 'attention_required', 'detail' => ['reason' => $request->attention_reason]];
        }
        AdminAuditLog::query()->where('target_id', $request->id)->where('action', 'like', 'evidence.%')->oldest()->limit(50)->get()->each(function (AdminAuditLog $log) use (&$events): void {
            $events[] = ['at' => optional($log->created_at)->toJSON(), 'event' => $log->action, 'detail' => $log->meta];
        });

        usort($events, fn (array $a, array $b): int => strcmp((string) $a['at'], (string) $b['at']));

        return $events;
    }

    private function actor(Request $request): array
    {
        return EvidenceActor::fromUser($request->user(), $this->role($request));
    }
}
