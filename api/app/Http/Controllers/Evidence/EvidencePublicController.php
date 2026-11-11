<?php

namespace App\Http\Controllers\Evidence;

use App\Http\Controllers\Controller;
use App\Models\Evidence\EvidenceStatusNotice;
use App\Services\Evidence\Admission\PlaneReadiness;
use App\Services\Evidence\Plane\EvidencePlane;
use App\Services\Evidence\Plane\PlaneException;
use App\Services\Evidence\Roots\RootMirror;
use App\Services\Evidence\Trust\PinnedTrust;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Carbon;

class EvidencePublicController extends Controller
{
    public function trustBundle(PinnedTrust $trust): JsonResponse
    {
        try {
            $bundle = $trust->bundleArray();
        } catch (\Throwable) {
            return response()->json(['message' => trans('evidence_copy.errors.trust_not_pinned'), 'code' => 'trust_not_pinned'], 503);
        }

        return response()->json($bundle)->header('Cache-Control', 'public, max-age=300');
    }

    public function root(string $date, RootMirror $roots, EvidencePlane $plane): JsonResponse
    {
        if (! preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) {
            abort(404);
        }
        $day = Carbon::createFromFormat('Y-m-d', $date, 'UTC')->startOfDay();
        if ($day->format('Y-m-d') !== $date || ! $day->lt(now('UTC')->startOfDay())) {
            abort(404);
        }

        $root = $roots->get($date);
        if ($root === null) {
            try {
                $response = $plane->root($date);
                $root = $roots->store($date, (string) ($response['root'] ?? ''));
            } catch (PlaneException $exception) {
                abort($exception->errorCode === PlaneException::ERROR_NOT_READY ? 404 : 503);
            } catch (\Throwable) {
                abort(503);
            }
        }

        return response()->json($root)->header('Cache-Control', 'public, max-age=86400, immutable');
    }

    public function serviceStatus(PlaneReadiness $readiness): JsonResponse
    {
        try {
            $current = $readiness->current();
            $state = ($current['state'] ?? 'unavailable') === 'running' ? 'running' : 'paused';
        } catch (\Throwable) {
            $state = 'paused';
        }

        $locale = request()->getPreferredLanguage(['he', 'en']) ?: 'he';
        $notice = EvidenceStatusNotice::query()
            ->whereNull('cleared_at')
            ->orderByDesc('posted_at')
            ->first();

        return response()->json([
            'state' => $state,
            'notice' => $notice ? [
                'level' => $notice->level,
                'message' => $locale === 'en' ? $notice->message_en : $notice->message_he,
                'posted_at' => $notice->posted_at?->toISOString(),
            ] : null,
        ])->header('Cache-Control', 'public, max-age=30');
    }
}
