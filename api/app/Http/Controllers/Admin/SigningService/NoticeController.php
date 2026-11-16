<?php

declare(strict_types=1);

namespace App\Http\Controllers\Admin\SigningService;

use App\Models\Evidence\EvidenceStatusNotice;
use App\Models\Evidence\EvidenceStepUp;
use App\Services\Evidence\StepUp\StepUpService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

final class NoticeController extends SigningServiceController
{
    public function index(Request $request): JsonResponse
    {
        $this->authorizeEvidence($request, 'notices');

        return response()->json(EvidenceStatusNotice::query()->latest('posted_at')->get()->map(fn (EvidenceStatusNotice $notice): array => $this->resource($notice))->values());
    }

    public function store(Request $request, StepUpService $stepUp): JsonResponse
    {
        $this->authorizeEvidence($request, 'notices.post');
        $data = $request->validate(['level' => ['required', Rule::in(EvidenceStatusNotice::LEVELS)], 'message_he' => ['required', 'string', 'max:500'], 'message_en' => ['required', 'string', 'max:500'], 'step_up_id' => ['nullable', 'string']]);
        $stepUp->consume($request, EvidenceStepUp::PURPOSE_NOTICE_POST, $stepUp->bodyPayload($request));
        EvidenceStatusNotice::query()->whereNull('cleared_at')->update(['cleared_at' => now()]);
        $notice = EvidenceStatusNotice::query()->create(['level' => $data['level'], 'message_he' => $data['message_he'], 'message_en' => $data['message_en'], 'posted_by' => $request->user()->id, 'posted_at' => now()]);
        $this->audit->record($request, 'notice.post', $data, targetId: $notice->id);
        $this->alerts->send('notice_posted', ['notice_id' => $notice->id, 'level' => $notice->level, 'scope_key' => $notice->id]);

        return response()->json($this->resource($notice), 201);
    }

    public function clear(Request $request, string $id, StepUpService $stepUp): JsonResponse
    {
        $this->authorizeEvidence($request, 'notices.clear');
        $notice = EvidenceStatusNotice::query()->findOrFail($id);
        $stepUp->consume($request, EvidenceStepUp::PURPOSE_NOTICE_CLEAR, ['id' => $id, 'step_up_id' => $request->input('step_up_id')]);
        $notice->forceFill(['cleared_at' => now()])->save();
        $this->audit->record($request, 'notice.clear', ['id' => $id], targetId: $id);

        return response()->json($this->resource($notice->refresh()));
    }

    private function resource(EvidenceStatusNotice $notice): array
    {
        return ['id' => $notice->id, 'level' => $notice->level, 'message_he' => $notice->message_he, 'message_en' => $notice->message_en, 'posted_by' => $notice->posted_by, 'posted_at' => optional($notice->posted_at)->toJSON(), 'cleared_at' => optional($notice->cleared_at)->toJSON()];
    }
}
