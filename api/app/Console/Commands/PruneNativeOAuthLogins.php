<?php

namespace App\Console\Commands;

use App\Service\Auth\OAuthAuthenticationProvenance;
use Illuminate\Console\Command;

final class PruneNativeOAuthLogins extends Command
{
    protected $signature = 'native-oauth:prune-logins {--limit=1000 : Maximum expired login candidates to remove (1-1000)}';

    protected $description = 'Prune expired native OAuth login candidates after the 24-hour retention window';

    public function handle(OAuthAuthenticationProvenance $provenance): int
    {
        $limit = $this->option('limit');
        if (! is_string($limit) || ! preg_match('/^[1-9][0-9]{0,3}$/D', $limit) || (int) $limit > 1000) {
            $this->error('The pruning limit must be between 1 and 1000.');

            return self::INVALID;
        }
        $removed = $provenance->prune((int) $limit);
        $this->info("Removed {$removed} expired native OAuth login candidate(s).");

        return self::SUCCESS;
    }
}
