<?php

declare(strict_types=1);

namespace App\Services\Signing;

use App\Models\Forms\Form;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmissionParticipant;
use App\Models\User;
use App\Service\Forms\Submissions\Files\SubmissionFileStripes;
use Carbon\CarbonImmutable;
use InvalidArgumentException;
use LogicException;
use RuntimeException;

final readonly class SigningReminderSnapshot
{
    private const KEYS = [
        'format_version', 'workspace_id', 'form_id', 'submission_id', 'participant_id',
        'signing_revision', 'routing_order', 'action', 'email', 'name', 'phone',
        'delivery_channel', 'stored_locale', 'locale', 'form_title', 'owner_name',
        'owner_email', 'app_name', 'signing_url', 'token_hash', 'expires_at', 'expires_timezone',
    ];

    private function __construct(private array $value)
    {
    }

    public static function capture(
        Form $form,
        FormSubmissionParticipant $participant,
        ?User $owner,
        string $signingUrl,
    ): self {
        return self::fromArray([
            'format_version' => 1,
            'workspace_id' => $form->workspace_id,
            'form_id' => $form->id,
            'submission_id' => $participant->form_submission_id,
            'participant_id' => $participant->id,
            'signing_revision' => $participant->revision,
            'routing_order' => $participant->routing_order,
            'action' => $participant->action,
            'email' => $participant->email,
            'name' => $participant->name,
            'phone' => $participant->phone,
            'delivery_channel' => $participant->delivery_channel,
            'stored_locale' => $participant->locale,
            'locale' => $participant->locale ?: (string) config('app.locale', 'he'),
            'form_title' => $form->title,
            'owner_name' => $owner?->name,
            'owner_email' => $owner?->email,
            'app_name' => (string) config('app.name'),
            'signing_url' => $signingUrl,
            'token_hash' => $participant->access_token_hash,
            'expires_at' => $participant->token_expires_at?->getTimestamp(),
            'expires_timezone' => $participant->token_expires_at?->getTimezone()->getName(),
        ]);
    }

    public static function fromArray(array $value): self
    {
        if (count($value) !== count(self::KEYS) || array_diff(array_keys($value), self::KEYS)
            || $value['format_version'] !== 1) {
            throw new InvalidArgumentException('Invalid reminder snapshot.');
        }
        foreach (['workspace_id', 'form_id', 'submission_id', 'participant_id', 'expires_at'] as $key) {
            if (!is_int($value[$key]) || $value[$key] < 1) {
                throw new InvalidArgumentException('Invalid reminder snapshot identity.');
            }
        }
        foreach (['signing_revision', 'routing_order'] as $key) {
            if (!is_int($value[$key]) || $value[$key] < 0) {
                throw new InvalidArgumentException('Invalid reminder signing position.');
            }
        }
        foreach (['action', 'email', 'delivery_channel', 'locale', 'form_title', 'app_name', 'signing_url', 'token_hash', 'expires_timezone'] as $key) {
            if (!is_string($value[$key])) {
                throw new InvalidArgumentException('Invalid reminder snapshot text.');
            }
        }
        foreach (['name', 'phone', 'stored_locale', 'owner_name', 'owner_email'] as $key) {
            if ($value[$key] !== null && !is_string($value[$key])) {
                throw new InvalidArgumentException('Invalid reminder recipient.');
            }
        }
        if (!in_array($value['action'], FormSigningStep::ACTIONS, true)
            || !in_array($value['delivery_channel'], FormSigningStep::CHANNELS, true)
            || !preg_match('/\A[a-f0-9]{64}\z/', $value['token_hash'])) {
            throw new InvalidArgumentException('Invalid reminder invitation binding.');
        }
        $url = parse_url($value['signing_url']);
        $path = is_array($url) ? ($url['path'] ?? '') : '';
        if (!is_array($url) || !in_array($url['scheme'] ?? null, ['http', 'https'], true)
            || empty($url['host']) || isset($url['user']) || isset($url['pass'])
            || !preg_match('~/signing/([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)\z~', $path, $match)
            || !hash_equals($value['token_hash'], ParticipantTokenSigner::hash($match[1]))) {
            throw new InvalidArgumentException('Invalid reminder signing link.');
        }
        try {
            new \DateTimeZone($value['expires_timezone']);
        } catch (\DateInvalidTimeZoneException) {
            throw new InvalidArgumentException('Invalid reminder expiry timezone.');
        }

        return new self($value);
    }

    public function toArray(): array
    {
        return $this->value;
    }

    public function value(string $key): mixed
    {
        if (!in_array($key, self::KEYS, true)) {
            throw new LogicException('Unknown reminder snapshot field.');
        }

        return $this->value[$key];
    }

    public function expiresAt(): CarbonImmutable
    {
        return CarbonImmutable::createFromTimestampUTC($this->value['expires_at'])
            ->setTimezone($this->value['expires_timezone']);
    }

    public function recipientBinding(): string
    {
        return hash('sha256', json_encode([
            $this->value['participant_id'], $this->value['submission_id'],
            $this->value['signing_revision'], $this->value['routing_order'],
            $this->value['action'], $this->value['email'], $this->value['name'],
            $this->value['phone'], $this->value['delivery_channel'], $this->value['stored_locale'],
            $this->value['token_hash'], $this->value['expires_at'],
        ], JSON_THROW_ON_ERROR));
    }

    public static function participantBinding(FormSubmissionParticipant $participant): string
    {
        return hash('sha256', json_encode([
            $participant->id, $participant->form_submission_id,
            $participant->revision, $participant->routing_order,
            $participant->action, $participant->email, $participant->name,
            $participant->phone, $participant->delivery_channel, $participant->locale,
            $participant->access_token_hash, $participant->token_expires_at?->getTimestamp(),
        ], JSON_THROW_ON_ERROR));
    }

    public function body(): string
    {
        SubmissionFileStripes::assertEntry();

        return SigningInvitationContent::body(
            $this->value['action'],
            $this->value['name'],
            $this->value['form_title'],
            $this->value['owner_name'] ?: $this->value['app_name'],
            $this->value['signing_url'],
            $this->value['locale'],
        );
    }

    public function subject(): string
    {
        SubmissionFileStripes::assertEntry();

        return SigningInvitationContent::subject(
            $this->value['action'],
            $this->value['form_title'],
            $this->value['owner_name'] ?: $this->value['app_name'],
            $this->value['locale'],
        );
    }

    public function templateVariables(): array
    {
        SubmissionFileStripes::assertEntry();

        return SigningInvitationContent::variables(
            $this->value['name'],
            $this->value['form_title'],
            $this->value['owner_name'] ?: $this->value['app_name'],
            $this->value['signing_url'],
            $this->value['locale'],
        );
    }

    public static function rendererFingerprint(): string
    {
        SubmissionFileStripes::assertEntry();
        $files = [
            __FILE__,
            __DIR__.'/SigningInvitationContent.php',
            __DIR__.'/SigningReminderMail.php',
            app_path('Service/Admin/AdminAlertMailManager.php'),
            app_path('Mail/Forms/SigningInvitationMail.php'),
            app_path('Mail/OpenFormMail.php'),
            app_path('Service/Email/EmailSupport.php'),
            app_path('Service/Email/MailMarkdown.php'),
            resource_path('views/mail/signing/invitation.blade.php'),
            base_path('composer.lock'),
            ...glob(resource_path('lang/*/messages.php')),
            ...glob(resource_path('views/vendor/mail/html/*.blade.php')),
            ...glob(resource_path('views/vendor/mail/text/*.blade.php')),
            resource_path('views/vendor/mail/html/themes/default.css'),
        ];
        sort($files, SORT_STRING);
        $digests = [];
        foreach ($files as $path) {
            $digest = hash_file('sha256', $path);
            if ($digest === false) {
                throw new RuntimeException('Reminder renderer is unavailable.');
            }
            $digests[] = $digest;
        }

        return hash_hmac('sha256', json_encode([
            'sources' => $digests,
            'application_name' => config('app.name'),
            'application_url' => config('app.url'),
            'locale' => config('app.locale'),
            'front_url' => front_url('/'),
            'mail' => config('mail'),
            'services' => config('services'),
            'support_identity' => config('email.sender_identity'),
            'support_email' => config('formy.support_email'),
            'messaging' => config('messaging'),
        ], JSON_THROW_ON_ERROR), app('encrypter')->getKey());
    }

    public function __debugInfo(): array
    {
        return ['participant_id' => $this->value['participant_id'], 'expires_at' => $this->value['expires_at']];
    }

    public function __serialize(): array
    {
        throw new LogicException('A reminder snapshot must use its encrypted publication envelope.');
    }
}
