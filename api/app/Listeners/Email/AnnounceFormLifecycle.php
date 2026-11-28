<?php

namespace App\Listeners\Email;

use App\Events\Forms\FormSubmitted;
use App\Events\Models\FormCreated;
use App\Models\Forms\Form;
use App\Service\Email\EmailEventBus;
use Illuminate\Contracts\Queue\ShouldBeEncrypted;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

// Queued with the whole FormSubmitted event, answers and meta included.
class AnnounceFormLifecycle implements ShouldBeEncrypted, ShouldQueue
{
    public $afterCommit = true;

    public function __construct(private readonly EmailEventBus $events)
    {
    }

    public function shouldQueue(FormCreated|FormSubmitted $event): bool
    {
        return ! $event instanceof FormCreated || ! $event->suppressesOptionalCreationEffects();
    }

    public function created(FormCreated $event): void
    {
        if ($event->suppressesOptionalCreationEffects()) {
            return;
        }
        $this->announce('form.created', $event->form->id, $event->form->created_at?->toIso8601String());
    }

    public function submitted(FormSubmitted $event): void
    {
        $this->announce('form.first_submission', $event->form->id);
    }

    private function announce(string $event, int $formId, ?string $occurredAt = null): void
    {
        $form = Form::find($formId);

        if ($form === null) {
            return;
        }

        if ($event === 'form.created') {
            DB::table('form_email_events')->insertOrIgnore([
                'form_id' => $formId,
                'event_key' => $event,
                'created_at' => $occurredAt ? Carbon::parse($occurredAt)->utc() : now(),
                'updated_at' => now(),
            ]);
        }

        // The fact and its runs commit together. Actual delivery is deferred by
        // the event bus, so a failed worker cannot consume an unprocessed fact
        // or hold up new submissions while waiting for an email transport.
        DB::transaction(function () use ($event, $formId, $form) {
            $claimed = DB::table('form_email_events')
                ->where('form_id', $formId)
                ->where('event_key', $event)
                ->whereNull('processed_at')
                ->update(['processed_at' => now(), 'updated_at' => now()]);

            if ($claimed) {
                $this->events->dispatch($event, $form);
            }
        });
    }
}
