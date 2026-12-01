<?php

namespace App\Notifications;

use App\Mail\OpenFormMailMessage;
use App\Models\EmailVerificationEvent;
use App\Models\User;
use App\Service\Auth\EmailVerificationCodeService;
use App\Service\Auth\EmailVerificationTelemetry;
use Carbon\Carbon;
use Illuminate\Auth\Notifications\VerifyEmail as Notification;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\Str;
use Throwable;

/**
 * Queued so the SES round trip never runs inside the registration request.
 * A transient transport error is retried by the worker instead of surfacing
 * as a failed sign-up, and registration latency no longer tracks SES.
 *
 * No SerializesModels: every property here is a scalar, and the notifiable is
 * already serialized by SendQueuedNotifications. Adding the trait would push
 * these readonly properties through ReflectionProperty::setValue on restore
 * for no benefit.
 */
class VerifyEmail extends Notification implements ShouldQueue
{
    use Queueable;

    public $locale = 'he';

    /**
     * How long the signed verification URL stays valid. Surfaced in the email
     * body so a user who opens it late knows why the link failed instead of
     * assuming the product is broken.
     */
    private const LINK_TTL_HOURS = 24;

    public readonly string $attemptId;

    public readonly string $source;

    public readonly int $sendCount;

    /**
     * Who this is being sent to.
     *
     * Carried explicitly because Laravel hands `failed()` only the exception —
     * the notifiable is held by SendQueuedNotifications and never passed on —
     * and without it a delivery failure cannot be attributed to an account.
     */
    public readonly ?string $userId;

    public function __construct(
        ?string $attemptId = null,
        string $source = 'unknown',
        int $sendCount = 0,
        ?string $userId = null,
    ) {
        $this->attemptId = $attemptId ?: (string) Str::uuid();
        $this->source = $source;
        $this->sendCount = $sendCount;
        $this->userId = $userId;
    }

    /**
     * Record the failure that the dispatching request can no longer see.
     *
     * `EmailVerificationSender` wraps `notify()` in a try/catch to record
     * SEND_FAILED, but once this notification is queued that call returns as
     * soon as the job is enqueued — every real transport failure (SES
     * credentials, throttling, a rejected recipient) then happens inside the
     * worker, after the final retry, where nothing was catching it. Those
     * attempts used to end as a `requested` event with no terminal event at
     * all: invisible in the funnel and indistinguishable from a user who
     * simply never clicked.
     *
     * Laravel calls this via SendQueuedNotifications::failed() after the last
     * attempt, so it fires once per attempt id, not once per retry.
     */
    public function failed(Throwable $exception): void
    {
        if ($this->userId === null) {
            return;
        }

        $user = User::query()->find($this->userId);

        if (! $user instanceof User) {
            return;
        }

        app(EmailVerificationTelemetry::class)->record(
            $user,
            $this->attemptId,
            EmailVerificationEvent::SEND_FAILED,
            $this->source,
            $this->sendCount,
            metadata: ['exception' => $exception::class, 'queued' => true],
        );
    }

    /**
     * Get the verification URL for the given notifiable.
     *
     * @param  mixed  $notifiable
     * @return string
     */
    protected function verificationUrl($notifiable)
    {
        $url = URL::temporarySignedRoute(
            'verification.verify',
            Carbon::now()->addHours(self::LINK_TTL_HOURS),
            [
                'user' => $notifiable->id,
                'attempt' => $this->attemptId,
                // Binds the link to the address it was mailed to (this is what
                // Laravel's stock VerifyEmail does). Without it the signature
                // only covers the user id, so a link mailed to an address the
                // user really owns stays valid after they switch their account
                // to an address they do not -- letting them verify the second
                // address by clicking a link that was proof of the first.
                'hash' => sha1($notifiable->getEmailForVerification()),
            ],
            false,
        );

        return front_url($url);
    }

    public function toMail($notifiable)
    {
        if ($this->isWelcome()) {
            return $this->welcomeMail($notifiable);
        }

        $code = $this->issueCode($notifiable);
        $message = (new OpenFormMailMessage())
            ->subject(trans('verification.email_subject', ['app' => config('app.name')]))
            // The greeting slot renders as the message's h1. A re-send reaches
            // someone who just asked for this mail, so naming the task beats
            // spending the one large line in the message on "Hello!".
            ->greeting(trans('verification.email_headline'))
            ->preheader(trans('verification.email_preheader', ['hours' => self::LINK_TTL_HOURS]));

        if ($code !== null) {
            $message->line(trans('verification.email_code', ['code' => $code, 'app' => config('app.name'), 'hours' => self::codeTtlHours()]));
        }

        return $message
            ->line(trans('verification.email_intro'))
            ->action(trans('verification.email_action'), $this->verificationUrl($notifiable))
            ->line(trans('verification.email_expires', ['hours' => self::LINK_TTL_HOURS]))
            ->line(trans('verification.email_outro'));
    }

    /**
     * The six-digit code the app asks for, mailed beside the link so every
     * verification email and the publish gate speak of one thing. Issued when
     * the mail is built, in the worker, so a retried send carries a fresh code.
     */
    private function issueCode($notifiable): ?string
    {
        if (! $notifiable instanceof User) {
            return null;
        }

        return app(EmailVerificationCodeService::class)->issueMailCode($notifiable);
    }

    private static function codeTtlHours(): int
    {
        return max(1, (int) round(EmailVerificationCodeService::mailTtlSeconds() / 3600));
    }

    /**
     * The very first email a Formy user ever receives. Its one job is to earn
     * the verification click.
     *
     * It used to also orient the user, with a "what to do next" heading and
     * links to the builder, the template gallery and the dashboard. That was a
     * mistake on both counts. A heading plus a bulleted link list is the shape
     * of a marketing email, and Gmail classifies on shape at least as much as
     * on content — on a young, low-volume sending domain that is enough to put
     * the one email that must be read into the Promotions tab. And it split the
     * reader across four CTAs when exactly one of them unblocks the account: a
     * user who clicked "build your first form" landed in the product and never
     * came back to verify.
     *
     * Orientation now happens on /welcome, which the user is already looking at
     * when this email arrives, so nothing was lost by removing it from here.
     */
    private function welcomeMail($notifiable): MailMessage
    {
        $appName = config('app.name');
        $verificationUrl = $this->verificationUrl($notifiable);
        // The same six-digit code the publish gate asks for, so the first email
        // and the app speak about one thing. The link stays as a second way.
        $code = $this->issueCode($notifiable);

        return (new OpenFormMailMessage())
            ->subject(trans('verification.welcome_subject', ['app' => $appName]))
            // Set before ->markdown() so MailMessage::$actionUrl stays populated.
            // The custom view renders the button itself, but callers and tests
            // read $actionUrl to recover the link without parsing HTML.
            ->action(trans('verification.welcome_action'), $verificationUrl)
            ->markdown('mail.user.welcome_verify', [
                'appName' => $appName,
                'firstName' => $this->firstName($notifiable),
                'verificationUrl' => $verificationUrl,
                'linkTtlHours' => self::LINK_TTL_HOURS,
                'code' => $code,
                'codeTtlHours' => self::codeTtlHours(),
            ]);
    }

    private function isWelcome(): bool
    {
        return $this->source === 'registration';
    }

    private function firstName($notifiable): string
    {
        $name = trim((string) ($notifiable->name ?? ''));

        if ($name === '') {
            return '';
        }

        return preg_split('/\s+/u', $name, 2)[0];
    }
}
