<?php

namespace App\Service\Journey;

use App\Models\Journey\JourneyContext;
use App\Models\Journey\JourneyReplaySegment;
use App\Models\Journey\JourneyVisit;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

class JourneyReplayStore
{
    public function store(array $data, ?User $user): void
    {
        abort_unless(config('journey.replay_enabled'), 403);
        $id = (string) Str::uuid();
        $key = $id . '.json';
        // Keep a durable receipt even on success: database cascades must not orphan blobs.
        DB::table('journey_blob_deletions')->insert(['storage_key' => $key, 'created_at' => now()]);
        app(JourneyCollector::class)->withContext($data['context_token'], $user, function (JourneyContext $context, ?User $user) use ($data, $id, $key) {
            $visit = $context->visits()->find($data['visit_id']);
            abort_unless($visit && ($user || !$visit->actor_id), 409);
            abort_unless(app(JourneyRoutePolicy::class)->replayAllowed($visit->path, $visit->surface), 422);
            $events = app(MaskedReplay::class)->sanitize($data['events'], $visit->path);
            foreach ($events as $event) {
                abort_if(!$user && $context->associated_at && $event['timestamp'] > $context->associated_at->getTimestampMs(), 409);
                abort_unless($event['timestamp'] >= $visit->started_at->getTimestampMs()
                    && $event['timestamp'] <= min(now()->addMinute()->getTimestampMs(), $visit->observed_at->copy()->addMinute()->getTimestampMs()), 422);
            }
            $json = json_encode($events, JSON_THROW_ON_ERROR);
            abort_if(strlen($json) > 262144, 413);
            $hash = hash('sha256', $json);
            $existing = $visit->segments()->where('sequence', $data['sequence'])->first();
            if ($existing) {
                abort_unless(hash_equals($existing->content_hash, $hash), 409);
                $this->confirmReady($visit);

                return;
            }
            abort_if($visit->segments()->count() >= 120 || $visit->segments()->sum('bytes') + strlen($json) > 5242880, 429);
            abort_if(JourneyReplaySegment::whereIn('visit_id', $context->visits()->select('id'))->sum('bytes') + strlen($json) > 20971520, 429);
            JourneyReplaySegment::create([
                'id' => $id, 'visit_id' => $visit->id, 'sequence' => $data['sequence'],
                'storage_key' => $key, 'content_hash' => $hash, 'bytes' => strlen($json), 'created_at' => now(),
            ]);
            abort_unless(Storage::disk('journey')->put($key, $json, ['visibility' => 'private']), 503);
            $this->confirmReady($visit);
        }, visitIds: [$data['visit_id']]);
    }

    private function confirmReady(JourneyVisit $visit): void
    {
        if (!in_array($visit->replay_status, JourneyVisit::REPLAY_GAPS, true)) {
            $visit->update(['replay_status' => 'ready']);
        }
    }
}
