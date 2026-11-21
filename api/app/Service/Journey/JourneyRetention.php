<?php

namespace App\Service\Journey;

use App\Models\Journey\JourneyContext;
use App\Models\Journey\JourneyVisit;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Throwable;

class JourneyRetention
{
    public function eraseUser(int $userId): void
    {
        DB::transaction(function () use ($userId) {
            $contexts = JourneyContext::where('user_id', $userId)->lockForUpdate()->pluck('id');
            $this->eraseVisits(JourneyVisit::where(fn ($q) => $q->whereIn('context_id', $contexts)->orWhere('actor_id', $userId)));
            DB::table('journey_sessions')->whereIn('context_id', $contexts)->delete();
            JourneyContext::whereIn('id', $contexts)->delete();
        });
    }

    public function eraseForm(int $formId): void
    {
        $this->eraseVisits(JourneyVisit::where('form_id', $formId));
    }

    public function eraseVisits(Builder $query): void
    {
        $query->select('id')->chunkById(200, function ($visits) {
            DB::transaction(function () use ($visits) {
                $ids = $visits->pluck('id');
                DB::table('journey_replay_segments')->whereIn('visit_id', $ids)->orderBy('id')->chunk(200, function ($segments) {
                    DB::table('journey_blob_deletions')->insertOrIgnore($segments->map(fn ($segment) => [
                        'storage_key' => $segment->storage_key, 'created_at' => now(),
                    ])->all());
                });
                DB::table('journey_replay_segments')->whereIn('visit_id', $ids)->delete();
                DB::table('journey_clicks')->whereIn('visit_id', $ids)->delete();
                JourneyVisit::whereIn('id', $ids)->delete();
            });
        });
    }

    public function prune(): void
    {
        $this->eraseVisits($this->candidates());
        DB::table('journey_sessions')->whereNotIn('id', JourneyVisit::select('session_id'))->delete();
        JourneyContext::where('expires_at', '<', now())->whereDoesntHave('visits')->delete();
        DB::table('journey_blob_deletions')->where('created_at', '<=', now()->subHour())
            ->whereNotIn('storage_key', DB::table('journey_replay_segments')->select('storage_key'))
            ->orderBy('id')->chunkById(200, function ($receipts) {
                foreach ($receipts as $receipt) {
                    try {
                        if (Storage::disk('journey')->delete($receipt->storage_key)) {
                            DB::table('journey_blob_deletions')->where('id', $receipt->id)->delete();
                        }
                    } catch (Throwable) {
                        // Keep the receipt for the next run; never log replay contents.
                    }
                }
            });
    }

    public function preview(): array
    {
        return [
            'visits' => $this->candidates()->count(),
            'replay_segments' => DB::table('journey_replay_segments')->whereIn('visit_id', $this->candidates()->select('id'))->count(),
            'unreferenced_blobs' => DB::table('journey_blob_deletions')->where('created_at', '<=', now()->subHour())
                ->whereNotIn('storage_key', DB::table('journey_replay_segments')->select('storage_key'))->count(),
        ];
    }

    private function candidates(): Builder
    {
        return JourneyVisit::where(fn ($query) => $query
            ->where('started_at', '<', now()->subDays(90))
            ->orWhere(fn ($query) => $query->whereNotNull('form_id')->whereDoesntHave('form', fn ($form) => $form
                ->where(fn ($q) => $q->whereNull('privacy_preset')->orWhere('privacy_preset', '!=', 'protected'))
                ->where(fn ($q) => $q->whereNull('password')->orWhereIn('password', ['', '0']))
                ->where(fn ($q) => $q->whereColumn('forms.journey_context_version', 'journey_visits.form_version')
                    ->orWhere(fn ($q) => $q->whereNull('forms.journey_context_version')->whereNull('journey_visits.form_version'))))));
    }
}
