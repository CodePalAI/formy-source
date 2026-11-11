<?php

namespace App\Notifications\Integrations;

use App\Mail\OpenFormMailMessage;
use App\Models\Integration\SheetsSubmissionDelivery;
use App\Service\Integrations\Sheets\SheetsProtocol;
use Illuminate\Bus\Queueable;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * Tells workspace admins that a spreadsheet connection is refusing writes.
 *
 * Unlike the uncertain case this one is unambiguous: nothing was written, and
 * nothing will be until the cause is cleared. That makes it safe to say so
 * plainly and to promise that the responses are still kept in Formy — an owner
 * whose sheet stopped filling assumes the responses are gone, and the fear is
 * what makes them stop using the connection rather than fix it.
 */
class SheetsDeliveryFailingNotification extends Notification
{
    use Queueable;

    public function __construct(
        public readonly SheetsSubmissionDelivery $delivery,
        public readonly ?string $formName = null,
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
        return (new OpenFormMailMessage())
            ->subject(trans('messages.sheets_delivery.failing.subject'))
            ->line(trans('messages.sheets_delivery.failing.intro', [
                'form' => $this->formName ?? trans('messages.sheets_delivery.unknown_form'),
            ]))
            ->line(trans('messages.sheets_delivery.failing.reason.' . $this->reasonKey()))
            ->line(trans('messages.sheets_delivery.failing.retained'))
            ->line(trans(($this->delivery->protocol_version === SheetsProtocol::VERSION ? 'integrations' : 'messages')
                . '.sheets_delivery.failing.action'));
    }

    /**
     * Map the recorded cause onto the one action that actually fixes it.
     *
     * The codes are the ones the writer really records, not a guess at
     * Google's vocabulary: a mapping that drifts from the source sends owners
     * to reconnect an account that was never disconnected, which wastes the
     * single action they were willing to take and makes the next email easier
     * to ignore. Anything unrecognised falls back to generic wording rather
     * than inventing an instruction.
     */
    private function reasonKey(): string
    {
        return match ($this->delivery->error_code) {
            // The account itself is no longer usable: reconnect it.
            'google_disconnected' => 'authorization',

            // The account works; this file does not. Someone removed edit
            // access, which reconnecting will not restore.
            'google_permission_denied' => 'permission',

            // The spreadsheet or its tab is gone.
            'destination_missing' => 'destination',

            // Google is throttling; it clears on its own.
            'google_rate_limited' => 'quota',

            // Google refused the request outright, most often because the
            // spreadsheet has hit a hard limit of its own.
            'rejected_by_google' => 'rejected',

            // The owner switched the connection off themselves.
            'connection_paused' => 'paused',

            default => 'generic',
        };
    }

    /**
     * @return array<string, mixed>
     */
    public function toArray(object $notifiable): array
    {
        return [
            'delivery_id' => $this->delivery->getKey(),
            'form_integration_id' => $this->delivery->form_integration_id,
            'error_code' => $this->delivery->error_code,
        ];
    }
}
