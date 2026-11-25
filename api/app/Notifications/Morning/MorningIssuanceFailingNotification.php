<?php

namespace App\Notifications\Morning;

use App\Mail\OpenFormMailMessage;
use App\Models\Morning\MorningDocumentIssuance;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldBeEncrypted;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * Tells workspace admins that a form has stopped producing documents.
 *
 * This is the opposite of the uncertain case and the wording says so: nothing
 * was created, so the safe action is to fix the setup and re-issue, not to
 * check first. It exists because a `failed_safe` is invisible by design — the
 * submission still succeeds, the respondent sees nothing wrong, and the only
 * trace is a row in a history table nobody opens. Deleting one mapped form
 * field can silently stop every invoice from that form indefinitely.
 *
 * Queued, unlike its uncertain sibling, because it is sent from inside the
 * issuance job *after* the row has been settled. Sending inline would put
 * fallible SMTP I/O in the fiscal write's call stack, where a mail timeout is
 * caught by the job's own handler and reinterpreted as "we do not know whether
 * a document was created".
 */
class MorningIssuanceFailingNotification extends Notification implements ShouldBeEncrypted, ShouldQueue
{
    use Queueable;

    public function __construct(
        public readonly MorningDocumentIssuance $issuance,
        public readonly ?string $formName = null,
        public readonly ?string $reason = null,
    ) {
    }

    /**
     * @return list<string>
     */
    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): MailMessage
    {
        $message = (new OpenFormMailMessage())
            ->subject(trans('messages.morning.failing.subject'))
            ->line(trans('messages.morning.failing.intro', [
                'form' => $this->formName ?? trans('messages.morning.uncertain.unknown_form'),
            ]));

        if ($this->reason) {
            $message->line(trans('messages.morning.failing.reason', ['reason' => $this->reason]));
        }

        return $message
            ->line(trans('messages.morning.failing.no_document'))
            ->line(trans('messages.morning.failing.action'));
    }

    /**
     * @return array<string, mixed>
     */
    public function toArray(object $notifiable): array
    {
        return [
            'issuance_id' => $this->issuance->id,
            'form_integration_id' => $this->issuance->form_integration_id,
            'error_code' => $this->issuance->error_code,
        ];
    }
}
