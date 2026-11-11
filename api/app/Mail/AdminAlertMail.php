<?php

namespace App\Mail;

use App\Models\AdminAlert;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Mail\Mailer;
use Illuminate\Queue\SerializesModels;

/**
 * Internal moderation alert: automated abuse detection flagged an account.
 *
 * This mail replaced an automatic account block. Detection no longer suspends
 * anyone on its own, so this message and the `/admin/alerts` queue are the only
 * things standing between a real abuser and an unnoticed one — it is addressed
 * to the deployment's `ADMIN_EMAILS` (or `FORMY_MODERATION_EMAIL`) and states
 * the verdict, the reason, and where to act on it.
 *
 * Written in English on purpose: it is operator mail, not customer mail, and it
 * sits next to the other `ADMIN_EMAILS` alerts in the same inbox.
 */
class AdminAlertMail extends OpenFormMail implements ShouldQueue
{
    use Queueable;
    use SerializesModels;

    public function __construct(public AdminAlert $alert)
    {
    }

    public function renderForNativeDelivery(Mailer $mailer): string
    {
        return $this->withLocale($this->locale, function () use ($mailer): string {
            $this->prepareMailableForDelivery();

            return $mailer->render($this->buildView(), $this->buildViewData());
        });
    }

    public function build(): self
    {
        $appName = config('app.name');
        $isCritical = $this->alert->severity === AdminAlert::SEVERITY_CRITICAL;
        // Only the spam detectors judge abuse; a critical billing or contract
        // alert needs an operator, and says so.
        $isAbuse = $isCritical && str_starts_with((string) $this->alert->type, 'spam.');
        $heading = $isAbuse ? 'Abuse alert' : ($isCritical ? 'Action needed' : 'Review needed');

        return $this
            ->markdown('mail.admin.alert', [
                'alert' => $this->alert,
                'appName' => $appName,
                'isCritical' => $isCritical,
                'isAbuse' => $isAbuse,
                'heading' => $heading,
                'alertsUrl' => front_url('/admin/alerts'),
                'userUrl' => $this->alert->user_id
                    ? front_url('/admin/lookup?user_id='.$this->alert->user_id)
                    : null,
            ])
            ->subject(sprintf(
                '[%s] %s %s',
                $appName,
                $heading,
                '— '.$this->alert->title,
            ));
    }
}
