<?php

namespace App\Listeners\Email;

use App\Events\Forms\FormSaved;
use App\Models\Forms\Form;
use App\Service\Email\EmailEventBus;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * Announces `form.published` the first time a form goes public.
 *
 * Deliberately separate from `form.created`. The editor autosaves, so a form
 * row appears the moment somebody types a title and abandons the tab — dozens
 * of drafts that were never meant to exist. Treating those as "created a form"
 * is why a nudge about missing responses can arrive for a form nobody has ever
 * seen. Publication is the first moment there is something real to talk about.
 *
 * Not queued, unlike its neighbours, and for a specific reason: the transition
 * is visible only through `wasChanged()`, which lives on the in-memory model
 * and does not survive the re-fetch a queued listener performs. The work here
 * is a marker insert and opening a run; the bus defers everything that could
 * actually be slow, and swallows its own failures so a form save can never
 * break because of an email.
 */
class AnnounceFormPublished
{
    public function __construct(private readonly EmailEventBus $events)
    {
    }

    public function handle(FormSaved $event): void
    {
        $form = $event->form;

        if (! $this->justPublished($form)) {
            return;
        }

        try {
            self::announce($form);
        } catch (\Throwable $e) {
            Log::error('Could not announce form publication', [
                'form_id' => $form->id,
                'message' => $e->getMessage(),
            ]);
        }
    }

    /**
     * Did this save turn a draft into a public form?
     *
     * Three conditions, all needed. `published_at` moving off null is the
     * milestone itself. Requiring it to have been null keeps a republished form
     * from announcing twice. And the visibility check catches the case where a
     * form is stamped published and closed in the same save, which would
     * otherwise start a journey about sharing a link that does not work.
     */
    private function justPublished(Form $form): bool
    {
        return $form->wasChanged('published_at')
            && $form->published_at !== null
            && $form->getOriginal('published_at') === null
            && $form->visibility === 'public';
    }

    /**
     * @return bool Whether this call was the one that announced it.
     */
    public static function announce(Form $form): bool
    {
        $bus = app(EmailEventBus::class);

        DB::table('form_email_events')->insertOrIgnore([
            'form_id' => $form->id,
            'event_key' => 'form.published',
            'created_at' => $form->published_at ?? now(),
            'updated_at' => now(),
        ]);

        return (bool) DB::transaction(function () use ($form, $bus) {
            $claimed = DB::table('form_email_events')
                ->where('form_id', $form->id)
                ->where('event_key', 'form.published')
                ->whereNull('processed_at')
                ->update(['processed_at' => now(), 'updated_at' => now()]);

            if ($claimed) {
                $bus->dispatch('form.published', $form);
            }

            return $claimed;
        });
    }
}
