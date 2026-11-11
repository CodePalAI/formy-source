<?php

namespace App\Console\Commands\Mcp;

use App\Service\Mcp\Auth\McpOAuthPolicyLifecycle;
use App\Service\Mcp\Clients\McpClientBootstrap;
use Illuminate\Console\Command;

final class ManageMcpOAuthPolicy extends Command
{
    protected $signature = 'mcp:oauth-policy
        {action : initialize-empty, quiesce, publish-profiles, retire-authority, or activate}
        {--batch=100 : Maximum connections per retirement discovery batch (1-500)}';

    protected $description = 'Explicitly initialize, quiesce, publish, retire or activate the dedicated MCP issuer policy';

    public function handle(McpOAuthPolicyLifecycle $lifecycle, McpClientBootstrap $bootstrap): int
    {
        $action = $this->argument('action');
        if (! in_array($action, ['initialize-empty', 'quiesce', 'publish-profiles', 'retire-authority', 'activate'], true)) {
            $this->error('Unknown MCP OAuth policy action.');

            return self::FAILURE;
        }
        $batch = $this->option('batch');
        if (! is_string($batch) || ! preg_match('/\A[1-9][0-9]{0,2}\z/', $batch) || (int) $batch > 500) {
            $this->error('The retirement batch must be an integer between 1 and 500.');

            return self::FAILURE;
        }
        if (! $bootstrap->installed()) {
            $this->error('Configure explicit managed client profiles and a shared cache before managing the MCP issuer policy.');

            return self::FAILURE;
        }
        match ($action) {
            'initialize-empty' => $lifecycle->initializeEmpty(),
            'quiesce' => $lifecycle->quiesce(),
            'publish-profiles' => $lifecycle->publishProfiles(),
            'retire-authority' => $lifecycle->retireAuthority((int) $batch),
            'activate' => $lifecycle->activate(),
        };
        $this->info('MCP OAuth policy action completed. Transport and runtime capability settings were not changed.');

        return self::SUCCESS;
    }
}
