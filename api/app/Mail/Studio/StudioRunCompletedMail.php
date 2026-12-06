<?php

namespace App\Mail\Studio;

use App\Mail\OpenFormMail;
use App\Mail\SalesDigestMail;
use App\Models\Studio\StudioRun;
use App\Models\User;
use Illuminate\Bus\Queueable;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Str;

/**
 * "Your Document Studio request is complete" — sent only when the person who
 * started the run asked for it. Counts per grade and a link to the review.
 */
class StudioRunCompletedMail extends OpenFormMail
{
    use Queueable;
    use SerializesModels;

    public function __construct(public StudioRun $run, public User $user)
    {
    }

    public function build()
    {
        $counts = (array) ($this->run->counts ?? []);
        $count = static fn (string $key) => (int) ($counts[$key] ?? 0);
        // How many forms, then only the grades that have any: never «אומתו: 0».
        $preheader = implode(' · ', [
            trans_choice('studio.mail.preheader', $count('done'), ['done' => $count('done')]),
            ...array_map(static fn (string $grade) => trans('studio.mail.preheader_' . $grade, ['count' => $count($grade)]), array_values(array_filter(['green', 'yellow', 'red'], static fn (string $grade) => $count($grade) > 0))),
        ]);

        return $this
            ->markdown('mail.studio.run-completed', [
                'preheader' => $preheader,
                'name' => $this->user->name,
                // Typed by a person: escaped so it cannot put a link in the email.
                'instruction' => SalesDigestMail::md(Str::limit((string) $this->run->instruction, 300)),
                'cancelled' => $this->run->status === StudioRun::STATUS_CANCELLED,
                'green' => $count('green'),
                'yellow' => $count('yellow'),
                'red' => $count('red'),
                'unchanged' => $count('unchanged'),
                'done' => $count('done'),
                // In the run's own workspace, whichever one the person has open.
                'url' => front_url('/studio/runs/' . $this->run->id . '?workspace_id=' . $this->run->workspace_id),
            ])
            ->subject(trans('studio.mail.subject'));
    }
}
