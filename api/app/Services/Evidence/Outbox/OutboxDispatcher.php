<?php

namespace App\Services\Evidence\Outbox;

use App\Events\Evidence\EvidenceOperationalAlert;
use App\Models\Evidence\EvidenceOutboxMessage;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Log;

final class OutboxDispatcher
{
    public function dispatchDue(int $limit = 100): int
    {
        $messages = DB::transaction(function () use ($limit) {
            $rows = EvidenceOutboxMessage::query()
                ->whereNull('processed_at')
                ->where(fn ($query) => $query->whereNull('available_at')->orWhere('available_at', '<=', now()))
                ->where(fn ($query) => $query->whereNull('locked_until')->orWhere('locked_until', '<=', now()))
                ->orderBy('id')
                ->limit($limit)
                ->lockForUpdate()
                ->get();

            foreach ($rows as $row) {
                $row->forceFill([
                    'locked_until' => now()->addMinutes(10),
                    'attempts' => ((int) $row->attempts) + 1,
                ])->save();
            }

            return $rows;
        });

        $count = 0;
        foreach ($messages as $message) {
            $job = OutboxTopics::JOBS[$message->topic] ?? null;
            if ($job === null) {
                $this->markError($message, 'unknown_topic');
                continue;
            }
            if ((int) $message->attempts > 12) {
                if ($message->last_error !== 'outbox_stuck_alerted') {
                    Event::dispatch(new EvidenceOperationalAlert('outbox_stuck', ['outbox_id' => $message->id, 'topic' => $message->topic]));
                }
                $this->markError($message, 'outbox_stuck_alerted', now()->addHour());
                continue;
            }

            dispatch($job::fromOutbox($message));
            $count++;
        }

        return $count;
    }

    private function markError(EvidenceOutboxMessage $message, string $error, $availableAt = null): void
    {
        Log::warning('Evidence outbox dispatch skipped.', ['outbox_id' => $message->id, 'topic' => $message->topic, 'error' => $error]);
        $message->forceFill([
            'last_error' => $error,
            'locked_until' => null,
            'available_at' => $availableAt,
        ])->save();
    }
}
