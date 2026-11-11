<?php

namespace App\Jobs\Studio;

use App\Jobs\Concerns\WaitsForStudioEngine;
use App\Jobs\Middleware\StudioEngineGate;
use App\Models\Studio\StudioChatMessage;
use App\Service\Studio\StudioAiUsage;
use App\Service\Studio\StudioChat;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Throwable;

/**
 * Work one chat turn: understand, search, answer or plan. Someone is
 * watching its steps, so it runs on the priority queue.
 */
class RunStudioChatTurn implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;
    use WaitsForStudioEngine;

    /** Its model calls fit `studio.chat.budget_seconds`; the rest is room to save the answer. */
    public $timeout = 290;

    public $tries = 1;

    public function __construct(public string $turnId)
    {
        $this->onQueue(config('studio.priority_queue') ?: config('studio.queue', 'documents'));
    }

    /**
     * @return list<object>
     */
    public function middleware(): array
    {
        return [new StudioEngineGate()];
    }

    public function handle(StudioChat $chat): void
    {
        $chat->process($this->turnId);
    }

    public function failed(Throwable $exception): void
    {
        $closed = StudioChatMessage::query()->whereKey($this->turnId)->whereIn('status', ['queued', 'running'])->update([
            'status' => 'failed',
            'error_he' => trans('studio.chat.failed'),
        ]);

        // The worker died under it: our failure, so the question is given back.
        if ($closed > 0) {
            app(StudioAiUsage::class)->refund(StudioAiUsage::chatKey($this->turnId), 'failed');
        }
    }
}
