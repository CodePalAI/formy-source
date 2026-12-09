<?php

declare(strict_types=1);

namespace App\Http\Controllers\Admin\SigningService;

use App\Models\Evidence\EvidenceIncidentNotice;
use App\Models\Evidence\EvidenceStepUp;
use App\Services\Evidence\Admin\IncidentNoticeBuilder;
use App\Services\Evidence\StepUp\StepUpService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class IncidentNoticeController extends SigningServiceController
{
    public function show(Request $request, IncidentNoticeBuilder $builder): JsonResponse
    {
        $this->authorizeEvidence($request, 'incident.view');
        $notice = $builder->prepare($request);
        $this->audit->record($request, 'incident.prepare', ['kind' => $notice->kind], targetId: $notice->id);

        return response()->json($this->resource($notice));
    }

    public function markSent(Request $request, StepUpService $stepUp): JsonResponse
    {
        $this->authorizeEvidence($request, 'incident.mark_sent');
        $data = $request->validate(['sent_via' => ['required', 'string', 'max:120'], 'reference' => ['nullable', 'string', 'max:120'], 'step_up_id' => ['nullable', 'string']]);
        $stepUp->consume($request, EvidenceStepUp::PURPOSE_INCIDENT_MARK_SENT, $stepUp->bodyPayload($request));
        $notice = EvidenceIncidentNotice::query()->latest('prepared_at')->firstOrFail();
        $notice->forceFill(['sent_at' => now(), 'sent_by' => $request->user()->id, 'sent_via' => $data['sent_via'], 'reference' => $data['reference'] ?? null])->save();
        $this->audit->record($request, 'incident.mark_sent', $data, targetId: $notice->id);
        $this->alerts->send('incident_notice_sent', ['notice_id' => $notice->id, 'sent_via' => $data['sent_via'], 'scope_key' => $notice->id]);

        return response()->json($this->resource($notice->refresh()));
    }

    private function resource(EvidenceIncidentNotice $notice): array
    {
        return ['kind' => $notice->kind, 'body' => $notice->body, 'prepared_at' => optional($notice->prepared_at)->toJSON(), 'sent_at' => optional($notice->sent_at)->toJSON(), 'sent_via' => $notice->sent_via, 'reference' => $notice->reference];
    }
}
