<?php

namespace App\Service\Payments\Providers;

use InvalidArgumentException;

/**
 * Resolves providers from `config('payments.providers')`. A second provider
 * is a config entry and a folder; nothing else changes.
 */
class PaymentProviderRegistry
{
    /** @var array<string, PaymentProvider> */
    private array $resolved = [];

    public function has(string $key): bool
    {
        return array_key_exists($key, (array) config('payments.providers', []));
    }

    public function get(string $key): PaymentProvider
    {
        if (isset($this->resolved[$key])) {
            return $this->resolved[$key];
        }

        $class = ((array) config('payments.providers', []))[$key] ?? null;
        if (!is_string($class) || !class_exists($class)) {
            throw new InvalidArgumentException("Unknown payment provider [{$key}].");
        }

        $provider = app($class);
        if (!$provider instanceof PaymentProvider) {
            throw new InvalidArgumentException("[{$class}] is not a payment provider.");
        }

        return $this->resolved[$key] = $provider;
    }

    /** @return list<string> */
    public function keys(): array
    {
        return array_keys((array) config('payments.providers', []));
    }
}
