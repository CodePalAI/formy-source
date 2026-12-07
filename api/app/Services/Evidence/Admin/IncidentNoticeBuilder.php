<?php

declare(strict_types=1);

namespace App\Services\Evidence\Admin;

use App\Models\Evidence\EvidenceIncidentNotice;
use App\Models\Evidence\EvidenceRequest;
use App\Services\Evidence\Plane\EvidencePlane;
use Illuminate\Http\Request;
use Throwable;

final class IncidentNoticeBuilder
{
    public const KIND_PPA_11D = 'ppa_11d';

    public function __construct(private EvidencePlane $plane)
    {
    }

    public function prepare(Request $request): EvidenceIncidentNotice
    {
        $status = [];
        try {
            $status = $this->plane->status();
        } catch (Throwable) {
            $status = ['state' => 'unavailable'];
        }

        $counts = EvidenceRequest::query()->selectRaw('status, count(*) as aggregate')->groupBy('status')->pluck('aggregate', 'status')->all();
        $oldest = EvidenceRequest::query()->oldest('created_at')->value('created_at');
        $newest = EvidenceRequest::query()->latest('created_at')->value('created_at');

        $body = __('evidence_admin.incident_notice.body', [
            'prepared_at' => now()->toJSON(),
            'plane_state' => (string) ($status['state'] ?? 'unknown'),
            'changed_at' => (string) ($status['changed_at'] ?? '[להשלמה: מועד שינוי מצב]'),
            'reason_code' => (string) ($status['reason_code'] ?? '[להשלמה: סיבת עצירה]'),
            'counts' => json_encode($counts, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
            'window' => ($oldest ? (string) $oldest : '[להשלמה: תחילת חלון]') . ' — ' . ($newest ? (string) $newest : '[להשלמה: סוף חלון]'),
        ]);

        return EvidenceIncidentNotice::query()->create([
            'kind' => self::KIND_PPA_11D,
            'body' => $body,
            'prepared_by' => $request->user()?->id,
            'prepared_at' => now(),
        ]);
    }
}
