<?php

namespace App\Service\Admin;

use Illuminate\Contracts\Foundation\Application;
use Illuminate\Mail\MailManager;
use InvalidArgumentException;

final class AdminAlertMailManager extends MailManager
{
    public function __construct(Application $app)
    {
        parent::__construct($app);
    }

    public function assertConfigured(): void
    {
        $name = config('mail.default');
        if (! is_string($name) || $name === '') {
            throw new NativeAlertConfigurationException();
        }
        $this->getConfig($name);
    }

    protected function getConfig(string $name): array
    {
        try {
            $config = parent::getConfig($name);
        } catch (InvalidArgumentException) {
            throw new NativeAlertConfigurationException();
        }
        if (! is_array($config) || ! is_string($config['transport'] ?? null)) {
            throw new NativeAlertConfigurationException();
        }
        foreach (match ($config['transport']) {
            'ses', 'ses-v2' => ['http'],
            'mailgun', 'postmark' => ['client'],
            default => [],
        } as $key) {
            if (isset($config[$key]) && (! is_array($config[$key]) || ($config[$key] !== [] && array_is_list($config[$key])))) {
                throw new NativeAlertConfigurationException();
            }
        }

        return match ($config['transport']) {
            'smtp' => [...$config, 'timeout' => 30],
            'ses', 'ses-v2' => [
                ...$config, 'retries' => 0,
                'http' => [...($config['http'] ?? []), 'timeout' => 30, 'connect_timeout' => 5],
            ],
            'mailgun', 'postmark' => [
                ...$config, 'client' => [...($config['client'] ?? []), 'timeout' => 30, 'max_duration' => 30],
            ],
            'array', 'log' => $config,
            default => throw new NativeAlertConfigurationException(),
        };
    }
}
