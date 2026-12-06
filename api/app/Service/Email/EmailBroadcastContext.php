<?php

namespace App\Service\Email;

use App\Models\Email\EmailBroadcast;
use App\Models\Email\EmailSuppression;
use App\Models\Email\EmailTemplate;
use App\Models\User;
use Illuminate\Support\Arr;

class EmailBroadcastContext
{
    public function configuration(EmailTemplate $template): array
    {
        $mailer = app(EmailTemplateTransport::class)->mailerName($template->category);
        $keys = [
            'app.name', 'app.url', 'app.front_url', 'formy.support_email',
            'email.sender_identity', 'email.advertising_label', 'mail.from', 'mail.reply_to',
        ];
        $configuration = ['mail.default' => $mailer];
        foreach ($keys as $key) {
            $configuration[$key] = config($key);
        }
        $configuration['app.front_url'] = config('app.front_url', config('app.url'));
        $configuration['mail.mailers.'.$mailer.'.from'] = config('mail.mailers.'.$mailer.'.from', config('mail.from'));
        $configuration['mail.mailers.'.$mailer.'.reply_to'] = config('mail.mailers.'.$mailer.'.reply_to', config('mail.reply_to'));

        return $configuration;
    }

    public function sender(EmailTemplate $template): array
    {
        $mailer = app(EmailTemplateTransport::class)->mailerName($template->category);
        $from = $template->from_email
            ? ['address' => $template->from_email, 'name' => $template->from_name ?: config('mail.from.name')]
            : config('mail.mailers.'.$mailer.'.from', config('mail.from'));
        $replyTo = config('mail.mailers.'.$mailer.'.reply_to', config('mail.reply_to'));
        $replyTo = is_array($replyTo) && ! empty($replyTo['address']) ? [$replyTo] : [];
        if ($address = app(EmailSupport::class)->templateReplyTo($template->reply_to)) {
            $replyTo[] = ['address' => $address];
        }

        return ['from' => $from, 'reply_to' => array_values($replyTo)];
    }

    /**
     * Freeze presentation and sender defaults, never consent, breaker state,
     * transport credentials, or other live delivery policy.
     */
    public function configured(EmailBroadcast $broadcast, callable $callback): mixed
    {
        $configuration = $broadcast->dispatch_snapshot['configuration'] ?? [];
        $before = [];
        foreach ($configuration as $key => $value) {
            $before[$key] = ['exists' => config()->has($key), 'value' => config($key)];
            config()->set($key, $value);
        }
        try {
            return $callback();
        } finally {
            foreach ($before as $key => $previous) {
                if ($previous['exists']) {
                    config()->set($key, $previous['value']);
                } else {
                    [$root, $path] = explode('.', $key, 2);
                    $values = config($root, []);
                    Arr::forget($values, $path);
                    config()->set($root, $values);
                }
            }
        }
    }

    public function build(EmailBroadcast $broadcast, ?User $user, string $email): array
    {
        $context = (array) ($broadcast->context ?? []);
        unset($context['unsubscribe_url'], $context['preferences_url']);
        $identity = [
            'id' => $user?->id,
            'name' => $user?->name ?? '',
            'first_name' => explode(' ', trim((string) $user?->name))[0] ?? '',
            'email' => EmailSuppression::normalize($email),
            'created_at' => $user?->created_at?->toDateString() ?? '',
        ];

        $context['user'] = array_replace((array) ($context['user'] ?? []), $identity);
        $context['recipient'] = array_replace((array) ($context['recipient'] ?? []), $identity);
        $context['broadcast'] = ['name' => $broadcast->name, 'uuid' => $broadcast->uuid];

        return $context;
    }
}
