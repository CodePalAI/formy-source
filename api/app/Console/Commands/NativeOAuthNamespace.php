<?php

namespace App\Console\Commands;

use App\Service\Auth\AuthorizationRevision;
use App\Service\Auth\NativeOAuthLoginException;
use App\Service\Auth\NativeOAuthNamespace as NamespaceService;
use Illuminate\Console\Command;

final class NativeOAuthNamespace extends Command
{
    protected $signature = 'native-oauth:namespace {provider : google, facebook or apple}
        {--expect= : Current revision, or 0 to create the namespace}
        {--disable : Advance the revision and disable enrollment}';

    protected $description = 'Explicitly advance the native OAuth authentication namespace deployment fence';

    public function handle(NamespaceService $namespaces): int
    {
        $expected = $this->option('expect');
        $provider = $this->argument('provider');
        if (! is_string($expected) || ! preg_match('/^(0|[1-9][0-9]{0,9})$/D', $expected)
            || (int) $expected >= AuthorizationRevision::MAX || ! in_array($provider, ['google', 'facebook', 'apple'], true)) {
            $this->error('Specify google, facebook or apple and --expect with the current revision (0 for creation).');

            return self::INVALID;
        }
        try {
            $row = $namespaces->change($provider, (int) $expected, ! $this->option('disable'));
        } catch (NativeOAuthLoginException $exception) {
            $this->error($exception->reason);

            return self::FAILURE;
        }
        $this->info("Native OAuth namespace {$row->provider} is at revision {$row->revision} (".($row->enabled ? 'enabled' : 'disabled').').');

        return self::SUCCESS;
    }
}
