<?php

declare(strict_types=1);

namespace App\Services\Signing;

use App\Service\Admin\AdminAlertMailManager;
use App\Service\Admin\NativeAlertConfigurationException;
use App\Service\Forms\Submissions\Files\SubmissionFileStripes;
use Illuminate\Mail\Mailer;
use Illuminate\Mail\Transport\SesTransport;
use Illuminate\Mail\Transport\SesV2Transport;
use LogicException;
use Symfony\Component\Mailer\Bridge\Mailgun\Transport\MailgunApiTransport;
use Symfony\Component\Mailer\Bridge\Mailgun\Transport\MailgunHttpTransport;
use Symfony\Component\Mailer\Bridge\Postmark\Transport\PostmarkApiTransport;
use Symfony\Component\Mailer\Transport\Smtp\EsmtpTransport;

final class SigningReminderMail
{
    private function __construct(
        public readonly string $name,
        public readonly string $provider,
        public readonly ?string $unavailableReason,
        private readonly string $binding,
        private readonly ?Mailer $mailer,
    ) {
    }

    public static function resolve(): self
    {
        SubmissionFileStripes::assertEntry();
        $name = config('mail.default');
        $name = is_string($name) ? $name : '';
        $provider = config('mail.mailers.'.$name.'.transport');
        $provider = is_string($provider) ? $provider : 'unavailable';
        $binding = self::configurationBinding();
        $manager = new AdminAlertMailManager(app());
        try {
            $manager->assertConfigured();
        } catch (NativeAlertConfigurationException) {
            return new self($name, $provider, 'mail_transport_unqualified', $binding, null);
        }
        $expected = match ($provider) {
            'smtp' => [EsmtpTransport::class],
            'ses' => [SesTransport::class],
            'ses-v2' => [SesV2Transport::class],
            'mailgun' => [MailgunApiTransport::class, MailgunHttpTransport::class],
            'postmark' => [PostmarkApiTransport::class],
            default => [],
        };
        if ($expected === [] || !array_filter($expected, class_exists(...))) {
            return new self($name, $provider, 'mail_transport_unqualified', $binding, null);
        }
        $mailer = $manager->mailer($name);
        if (!in_array($mailer->getSymfonyTransport()::class, $expected, true)) {
            return new self($name, $provider, 'mail_transport_mismatch', $binding, null);
        }

        return new self($name, $provider, null, $binding, $mailer);
    }

    public function isAvailable(): bool
    {
        return $this->mailer !== null && $this->unavailableReason === null;
    }

    public function assertCurrentConfiguration(): void
    {
        if (!hash_equals($this->binding, self::configurationBinding())) {
            throw new SigningReminderRevoked('renderer_changed');
        }
    }

    public function mailer(): Mailer
    {
        SubmissionFileStripes::assertEntry();
        $this->assertCurrentConfiguration();

        return $this->mailer ?? throw new LogicException('The reminder mail transport is unavailable.');
    }

    private static function configurationBinding(): string
    {
        $key = (string) config('app.key');
        if ($key === '') {
            throw new LogicException('A reminder mail binding requires an application key.');
        }

        return hash_hmac('sha256', json_encode([
            'mail' => config('mail'),
            'services' => config('services'),
        ], JSON_THROW_ON_ERROR), $key);
    }
}
