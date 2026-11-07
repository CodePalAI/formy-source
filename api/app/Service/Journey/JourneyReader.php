<?php

namespace App\Service\Journey;

use App\Models\Journey\JourneyReplaySegment;
use App\Models\Journey\JourneyVisit;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

class JourneyReader
{
    private function visits(User $user, int $days = 90): Builder
    {
        return JourneyVisit::whereHas('context', fn ($q) => $q->where('user_id', $user->id))
            ->where('started_at', '>=', now()->subDays($days))
            ->where(fn ($q) => $q->whereNull('form_id')->orWhereHas('form', fn ($form) => $form
                ->where(fn ($p) => $p->whereNull('privacy_preset')->orWhere('privacy_preset', '!=', 'protected'))
                ->where(fn ($p) => $p->whereNull('password')->orWhereIn('password', ['', '0']))
                ->where(fn ($p) => $p->whereColumn('forms.journey_context_version', 'journey_visits.form_version')
                    ->orWhere(fn ($q) => $q->whereNull('forms.journey_context_version')->whereNull('journey_visits.form_version')))));
    }

    public function read(User $user, int $days, int $page): array
    {
        $base = $this->visits($user, $days);
        $summary = (clone $base)->selectRaw('COUNT(DISTINCT session_id) AS sessions, COUNT(*) AS page_views, COALESCE(SUM(active_ms), 0) AS active_ms')->first();
        $sessions = (clone $base)
            ->selectRaw('session_id, MIN(started_at) AS started_at, MAX(observed_at) AS last_observed_at, SUM(active_ms) AS active_ms, COUNT(*) AS page_count')
            ->groupBy('session_id')->orderByDesc('last_observed_at')->orderBy('session_id')
            ->paginate(20, ['*'], 'page', $page);
        $data = $sessions->getCollection()->map(function ($session) use ($base) {
            $visits = (clone $base)->where('session_id', $session->session_id)
                ->orderBy('started_at')->orderBy('id')->limit(100)
                ->with(['context', 'form', 'clicks' => fn ($q) => $q->orderBy('at')->orderBy('id')->limit(100),
                    'segments' => fn ($q) => $q->orderBy('sequence')->limit(120)])
                ->withCount(['clicks', 'segments'])->get();
            $context = $visits->first()?->context;

            return [
                'id' => $session->session_id,
                'started_at' => Carbon::parse($session->getRawOriginal('started_at'))->toIso8601String(),
                'last_observed_at' => Carbon::parse($session->last_observed_at)->toIso8601String(),
                'active_ms' => (int) $session->active_ms, 'page_count' => (int) $session->page_count,
                'device' => $context?->device, 'browser' => $context?->browser,
                // Context-entry hostname only; never a URL, path, query or account attribution.
                'referrer' => $context?->referrer_host,
                'has_more' => (int) $session->page_count > 100,
                'visits' => $visits->map(fn ($visit) => $this->visit($visit))->all(),
            ];
        });

        return [
            'data' => $data->all(),
            'meta' => [
                'current_page' => $sessions->currentPage(), 'last_page' => $sessions->lastPage(), 'total' => $sessions->total(),
                'generated_at' => now()->toIso8601String(), 'retention_days' => 90,
                'has_more' => $sessions->hasMorePages(),
                'summary' => ['sessions' => (int) $summary->sessions, 'page_views' => (int) $summary->page_views, 'active_ms' => (int) $summary->active_ms],
                'collection_enabled' => (bool) config('journey.enabled'),
                'replay_enabled' => (bool) config('journey.enabled') && (bool) config('journey.replay_enabled'),
                'limits' => ['sessions' => 20, 'visits' => 100, 'clicks' => 100, 'replay_segments' => 120],
                'historical_data_imported' => false,
            ],
        ];
    }

    private function visit(JourneyVisit $visit): array
    {
        $segments = $visit->segments->map(fn ($segment) => ['id' => $segment->id, 'sequence' => (int) $segment->sequence])->all();
        $status = $visit->replay_status;
        if ($status === 'ready' && !$segments) {
            $status = 'incomplete';
        } elseif ($status === 'recording' && $visit->observed_at->lt(now()->subMinutes(2))) {
            $status = 'incomplete';
        }
        if (in_array($status, ['ready', 'recording'], true)) {
            foreach ($segments as $index => $segment) {
                if ($segment['sequence'] !== $index) {
                    $status = 'incomplete';
                    break;
                }
            }
        }

        return [
            'id' => $visit->id, 'path' => $visit->path, 'route' => $visit->route,
            'form_label' => $visit->form ? Str::limit(preg_replace('/[\p{C}]/u', '', strip_tags($visit->form->title)), 160) : null,
            'started_at' => $visit->started_at->toIso8601String(), 'observed_at' => $visit->observed_at->toIso8601String(),
            'active_ms' => $visit->active_ms, 'ended' => $visit->ended,
            'provenance' => $visit->actor_id ? 'authenticated' : 'before_login',
            'click_count' => $visit->clicks_count,
            'clicks' => $visit->clicks->map(fn ($click) => ['id' => $click->id, 'at' => $click->at->toIso8601String(), 'action' => $click->action])->all(),
            'clicks_has_more' => $visit->clicks_count > 100,
            'replay_status' => $status, 'replay_segments' => $segments,
            'replay_segments_has_more' => $visit->segments_count > 120,
        ];
    }

    public function replay(User $user, string $id): array
    {
        $segment = JourneyReplaySegment::where('id', $id)->whereIn('visit_id', $this->visits($user)->select('id'))->firstOrFail();
        $disk = Storage::disk('journey');
        abort_unless($disk->exists($segment->storage_key), 410);
        $contents = $disk->get($segment->storage_key);
        abort_unless(is_string($contents) && strlen($contents) <= 262144 && hash_equals($segment->content_hash, hash('sha256', $contents)), 410);
        $events = json_decode($contents, true, 64, JSON_THROW_ON_ERROR);

        return ['data' => ['events' => app(MaskedReplay::class)->sanitize($events, $segment->visit->path)]];
    }
}
