<?php

declare(strict_types=1);

namespace App\Services\Signature;

use App\Mail\Forms\SignerIdentityCodeMail;
use App\Models\Forms\Form;
use App\Services\Messaging\MessageDispatcher;
use App\Services\Messaging\MetaTemplateFactory;
use App\Services\Messaging\OutboundMessage;
use App\Services\Messaging\PhoneNumber;
use Carbon\Carbon;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;

/**
 * Drives the signer identity-verification one-time-code flow: issue a code to
 * the signer, then confirm it and mint a short-lived identity token.
 *
 * The code is addressed by email in every case — that is the identity being
 * proven, and {@see confirmCode()} keys on it — but it may be *delivered* over
 * SMS or WhatsApp when the caller knows a phone number for the same person.
 * Israeli recipients answer a phone and ignore mail, and a code that arrives
 * where the signer is already looking is the difference between a chain that
 * completes and one that stalls.
 *
 * Security properties:
 *  - The code is never stored in clear: only an HMAC digest is cached, compared
 *    in constant time ({@see hash_equals}).
 *  - A per-form+email attempt counter invalidates the code after
 *    `max_attempts` tries (defends brute force on a short numeric code). It is
 *    counted with an atomic increment *before* the comparison, so a burst of
 *    parallel guesses cannot all read the same count and slip past it.
 *  - A cumulative failure counter per form+email survives re-issue: after
 *    {@see self::MAX_FAILURES} wrong codes in {@see self::FAILURE_WINDOW_SECONDS}
 *    no code is issued or accepted until the window passes, so asking for a
 *    fresh code does not buy another round of guesses.
 *  - A resend cooldown rate-limits code issuance per form+email (defends email
 *    bombing), on top of the per-IP route throttle.
 *  - Cache keys hash the email so the cache never holds the raw address.
 *  - On success the code is forgotten immediately (single use).
 *  - The phone number is never taken from the request. Callers pass one they
 *    already hold for this participant, so a caller cannot redirect somebody
 *    else's code to a handset they control.
 */
class SignerIdentityVerifier
{
    public const DELIVERY_EMAIL = 'email';

    /** Wrong codes one holder may enter, across codes, before verification locks. */
    public const MAX_FAILURES = 10;

    public const FAILURE_WINDOW_SECONDS = 3600;

    public function __construct(
        private readonly SignerIdentityTokenSigner $tokenSigner,
    ) {
    }

    /**
     * Issue a fresh one-time code to $email for $form and deliver it.
     * Enforces the resend cooldown.
     *
     * @param  string|null  $channel  Preferred delivery channel (`sms`,
     *                                `whatsapp`); anything else means email.
     * @param  string|null  $phone  Number already held for this signer. Never
     *                              read from request input.
     * @param  string|null  $subject  Who, behind this address, the code is for.
     *                                Several signers can share one mailbox, and
     *                                each must hold a code — and a cooldown and
     *                                an attempt budget — of their own, or one of
     *                                them could verify as another. Null keeps the
     *                                address alone as the key (public forms).
     * @return array{expires_in:int, channel:string}
     *
     * @throws SignerVerificationException When a code was requested too recently.
     */
    public function requestCode(
        Form $form,
        string $email,
        ?string $channel = null,
        ?string $phone = null,
        ?string $subject = null,
    ): array {
        $email = SignerIdentityTokenSigner::normalizeEmail($email);
        $cooldownKey = $this->cooldownKey($form->id, $email, $subject);

        if ($this->lockedOut($form->id, $email, $subject)) {
            throw new SignerVerificationException(
                SignerVerificationException::REASON_TOO_MANY_ATTEMPTS,
                retryAfter: self::FAILURE_WINDOW_SECONDS,
            );
        }

        $cooldownSeconds = (int) config('signature.otp.resend_cooldown_seconds', 30);
        if ($cooldownSeconds > 0 && Cache::get($cooldownKey) !== null) {
            throw new SignerVerificationException(
                SignerVerificationException::REASON_COOLDOWN,
                retryAfter: $cooldownSeconds,
            );
        }

        $code = $this->generateCode();
        $ttlSeconds = (int) config('signature.otp.ttl_seconds', 600);
        $expiresAt = CarbonImmutable::now()->addSeconds($ttlSeconds);

        Cache::put($this->codeKey($form->id, $email, $subject), [
            'code_hash' => $this->hashCode($code),
            'attempts' => 0,
            'created_at' => now()->toIso8601String(),
            // The moment this code stops being valid, fixed at issue.
            //
            // Every later write to the entry — an attempt counter, the
            // delivered channel — has to re-`put` it, and a cache `put` takes a
            // fresh lifetime rather than the remaining one. Carrying the
            // deadline inside the value is what stops those writes handing the
            // code a brand-new window each time.
            'expires_at' => $expiresAt->toIso8601String(),
        ], $expiresAt);
        // A fresh code starts its own attempt budget; the cumulative failure
        // counter is what stops re-issue from becoming a reset.
        Cache::forget($this->attemptsKey($form->id, $email, $subject));

        if ($cooldownSeconds > 0) {
            Cache::put($cooldownKey, 1, now()->addSeconds($cooldownSeconds));
        }

        $deliveredVia = $this->deliver($form, $email, $code, $ttlSeconds, $channel, $phone, $expiresAt);

        // Recorded against the code so the evidence can name the channel the
        // signer actually proved themselves over. Written after delivery
        // because that is the first moment it is known, and merged rather than
        // replaced so the digest and attempt counter survive.
        $this->rememberDeliveryChannel($form->id, $email, $deliveredVia, $ttlSeconds, $subject);

        return [
            'expires_in' => $ttlSeconds,
            'channel' => $deliveredVia,
        ];
    }

    /**
     * Confirm a code and, on success, mint the identity token bound to
     * $form + $email.
     *
     * @param  string|null  $subject  The same subject the code was requested
     *                                for; a code issued to somebody else who
     *                                shares the address never matches.
     * @return array{token:string, email:string, channel:string}
     *
     * @throws SignerVerificationException On expired, exhausted, or wrong code.
     */
    public function confirmCode(Form $form, string $email, string $code, ?string $subject = null): array
    {
        $email = SignerIdentityTokenSigner::normalizeEmail($email);
        $codeKey = $this->codeKey($form->id, $email, $subject);

        $entry = Cache::get($codeKey);
        if (! is_array($entry) || ! isset($entry['code_hash'])) {
            throw new SignerVerificationException(SignerVerificationException::REASON_EXPIRED);
        }

        // The deadline set when the code was issued, honoured here rather than
        // left to the cache: a wrong guess has to re-`put` the entry to record
        // the attempt, and that renews the cache lifetime. Read off the value,
        // the window a code was granted is the window it gets, however many
        // times the row is rewritten inside it.
        $remaining = $this->secondsRemaining($entry);
        if ($remaining !== null && $remaining <= 0) {
            Cache::forget($codeKey);
            throw new SignerVerificationException(SignerVerificationException::REASON_EXPIRED);
        }

        $maxAttempts = (int) config('signature.otp.max_attempts', 5);
        $attemptsKey = $this->attemptsKey($form->id, $email, $subject);

        if ((int) ($entry['attempts'] ?? 0) >= $maxAttempts || $this->lockedOut($form->id, $email, $subject)) {
            Cache::forget($codeKey);
            Cache::forget($attemptsKey);
            throw new SignerVerificationException(SignerVerificationException::REASON_TOO_MANY_ATTEMPTS);
        }

        // Claimed before the comparison and atomically (Redis INCR in
        // production), so N parallel guesses take N attempts, not one.
        $windowSeconds = max(1, $remaining ?? (int) config('signature.otp.ttl_seconds', 600));
        if ($this->bump($attemptsKey, $windowSeconds) > $maxAttempts) {
            Cache::forget($codeKey);
            Cache::forget($attemptsKey);
            throw new SignerVerificationException(SignerVerificationException::REASON_TOO_MANY_ATTEMPTS);
        }

        if (! hash_equals((string) $entry['code_hash'], $this->hashCode($code))) {
            $this->bump($this->failuresKey($form->id, $email, $subject), self::FAILURE_WINDOW_SECONDS);
            $entry['attempts'] = (int) ($entry['attempts'] ?? 0) + 1;
            // Only what is left of the original window, so a wrong guess costs
            // an attempt without buying more time.
            Cache::put($codeKey, $entry, now()->addSeconds($windowSeconds));
            throw new SignerVerificationException(SignerVerificationException::REASON_INVALID_CODE);
        }

        // Single use: drop the code (and any cooldown) the instant it succeeds.
        Cache::forget($codeKey);
        Cache::forget($attemptsKey);
        Cache::forget($this->cooldownKey($form->id, $email, $subject));

        return [
            'token' => $this->tokenSigner->sign($form->id, $email),
            'email' => $email,
            // Defaulted rather than required: a code issued by an older release
            // has no channel recorded, and email is what those all were.
            'channel' => (string) ($entry['channel'] ?? self::DELIVERY_EMAIL),
        ];
    }

    /**
     * Seconds left of the window this code was granted at issue.
     *
     * `null` when the entry carries no deadline — a code issued by a release
     * before this was recorded — in which case the caller keeps the old
     * behaviour rather than expiring a code somebody is mid-way through using.
     */
    private function secondsRemaining(array $entry): ?int
    {
        $expiresAt = $entry['expires_at'] ?? null;

        if (! is_string($expiresAt) || $expiresAt === '') {
            return null;
        }

        try {
            return (int) ceil(now()->floatDiffInSeconds(Carbon::parse($expiresAt), false));
        } catch (\Throwable) {
            return null;
        }
    }

    /**
     * Merge the delivery channel into the cached code entry, preserving its
     * remaining lifetime as closely as the cache contract allows.
     */
    private function rememberDeliveryChannel(
        int $formId,
        string $email,
        string $channel,
        int $ttlSeconds,
        ?string $subject = null,
    ): void {
        $key = $this->codeKey($formId, $email, $subject);
        $entry = Cache::get($key);

        if (! is_array($entry) || ! isset($entry['code_hash'])) {
            return;
        }

        $entry['channel'] = $channel;

        // What is left of the issued window, not a fresh one: delivery can take
        // a provider round-trip, and renewing here would push every code's real
        // expiry out by however long the send took.
        $remaining = $this->secondsRemaining($entry);

        if ($remaining !== null && $remaining <= 0) {
            return;
        }

        Cache::put($key, $entry, now()->addSeconds($remaining ?? $ttlSeconds));
    }

    /**
     * Deliver the code, and report which channel actually carried it.
     *
     * Email is the floor, not a last resort: it is unmetered, always
     * configured, and the address is the identity being proven. A phone
     * channel is attempted first only when the caller supplied a number, and
     * *any* failure along the way — unparseable number, provider not
     * configured, plan allowance spent, driver throwing — falls through to
     * mail rather than leaving the signer with no code at all.
     *
     * The plan gate lives in {@see MessageDispatcher::send()}, which reserves a
     * messaging credit and refuses workspaces without `phone_delivery`. Adding
     * a second check here would let the two disagree.
     */
    private function deliver(
        Form $form,
        string $email,
        string $code,
        int $ttlSeconds,
        ?string $channel,
        ?string $phone,
        CarbonImmutable $expiresAt,
    ): string {
        $minutes = max(1, (int) ceil($ttlSeconds / 60));

        if ($this->phoneChannelUsable($channel) && filled($phone)) {
            $parsed = PhoneNumber::parse((string) $phone);

            // An identity code sent to a landline over SMS is never read, and
            // the signer is left waiting for a code that was reported sent.
            if ($parsed instanceof PhoneNumber && $parsed->supportsChannel($channel)) {
                try {
                    $result = MessageDispatcher::make()->send(
                        new OutboundMessage(
                            to: $parsed,
                            channel: (string) $channel,
                            body: trans('messages.signing.message.identity_code', [
                                'code' => $code,
                                'minutes' => $minutes,
                            ]),
                            templateSid: $this->otpTemplateSid(),
                            templateVariables: ['1' => $code],
                            metaTemplate: $channel === OutboundMessage::CHANNEL_WHATSAPP
                                ? MetaTemplateFactory::authentication($code, app()->getLocale())
                                : null,
                            purpose: OutboundMessage::PURPOSE_AUTHENTICATION,
                            expiresAt: $expiresAt,
                            // Never the code, and never the number: this is
                            // written to logs.
                            context: [
                                'form_id' => $form->id,
                                'purpose' => 'signer_identity',
                            ],
                        ),
                        $form->workspace_id,
                    );

                    if ($result->accepted) {
                        return (string) $channel;
                    }

                    Log::info('signer_identity.code.phone_fallback', [
                        'form_id' => $form->id,
                        'channel' => $channel,
                        'error_code' => $result->errorCode,
                    ]);
                } catch (\Throwable $e) {
                    // A provider is contracted to report failure rather than
                    // throw, but a signer waiting on a code must not see a 500
                    // because a driver broke that contract.
                    Log::error('signer_identity.code.phone_threw', [
                        'form_id' => $form->id,
                        'channel' => $channel,
                        'exception' => $e::class,
                    ]);
                }
            } else {
                Log::info('signer_identity.code.phone_unparseable', [
                    'form_id' => $form->id,
                    'channel' => $channel,
                ]);
            }
        }

        Mail::to($email)->send(new SignerIdentityCodeMail($form, $code, $ttlSeconds));

        return self::DELIVERY_EMAIL;
    }

    /**
     * May this channel carry a one-time code at all?
     *
     * Meta and Twilio need dedicated authentication templates. Neither may
     * fall back to an invitation template. Legacy GREEN-API sends plain text.
     */
    private function phoneChannelUsable(?string $channel): bool
    {
        if (! OutboundMessage::isChannel($channel)) {
            return false;
        }

        try {
            $dispatcher = MessageDispatcher::make();
        } catch (\InvalidArgumentException) {
            Log::error('signer_identity.code.phone_unavailable', [
                'channel' => $channel,
                'reason' => 'invalid_driver_configuration',
            ]);

            return false;
        }
        $provider = $dispatcher->providerName($channel);

        // A simulated send must never leave a signer without their code.
        if (in_array($provider, ['log', 'null'], true)) {
            Log::info('signer_identity.code.phone_unavailable', [
                'channel' => $channel,
                'provider' => $provider,
            ]);

            return false;
        }

        if ($channel === OutboundMessage::CHANNEL_WHATSAPP
            && $provider === 'twilio'
            && blank($this->otpTemplateSid())) {
            Log::info('signer_identity.code.whatsapp_template_missing', [
                'reason' => 'TWILIO_WHATSAPP_OTP_TEMPLATE_SID is not configured',
            ]);

            return false;
        }

        if ($provider === 'meta_cloud'
            && (! config('messaging.meta.authentication_enabled', false)
                || blank(config('messaging.meta.authentication_template')))) {
            Log::info('signer_identity.code.whatsapp_authentication_unavailable', ['provider' => $provider]);

            return false;
        }

        return $dispatcher->supports($channel);
    }

    private function otpTemplateSid(): ?string
    {
        $sid = config('messaging.twilio.whatsapp_otp_template_sid');

        return filled($sid) ? (string) $sid : null;
    }

    private function generateCode(): string
    {
        $length = max(4, (int) config('signature.otp.length', 6));
        $max = (10 ** $length) - 1;

        return str_pad((string) random_int(0, $max), $length, '0', STR_PAD_LEFT);
    }

    private function hashCode(string $code): string
    {
        return hash_hmac('sha256', $code, (string) config('signature.identity_signing_secret'));
    }

    private function codeKey(int $formId, string $normalizedEmail, ?string $subject = null): string
    {
        return 'signer_otp:'.$formId.':'.$this->holderHash($normalizedEmail, $subject);
    }

    private function attemptsKey(int $formId, string $normalizedEmail, ?string $subject = null): string
    {
        return 'signer_otp_attempts:'.$formId.':'.$this->holderHash($normalizedEmail, $subject);
    }

    private function failuresKey(int $formId, string $normalizedEmail, ?string $subject = null): string
    {
        return 'signer_otp_failures:'.$formId.':'.$this->holderHash($normalizedEmail, $subject);
    }

    private function lockedOut(int $formId, string $normalizedEmail, ?string $subject): bool
    {
        return (int) Cache::get($this->failuresKey($formId, $normalizedEmail, $subject), 0) >= self::MAX_FAILURES;
    }

    /**
     * Count one more, returning the new total. `add` first so the key carries
     * a TTL: an `increment` on a missing key would create one that never
     * expires.
     */
    private function bump(string $key, int $ttlSeconds): int
    {
        if (Cache::add($key, 1, $ttlSeconds)) {
            return 1;
        }

        return (int) Cache::increment($key);
    }

    private function cooldownKey(int $formId, string $normalizedEmail, ?string $subject = null): string
    {
        return 'signer_otp_cooldown:'.$formId.':'.$this->holderHash($normalizedEmail, $subject);
    }

    /**
     * The address alone when there is no subject, so codes a public form
     * issued before a deploy still confirm after it.
     */
    private function holderHash(string $normalizedEmail, ?string $subject): string
    {
        if ($subject === null || $subject === '') {
            return hash('sha256', $normalizedEmail);
        }

        return hash('sha256', $normalizedEmail."\0".$subject);
    }
}
