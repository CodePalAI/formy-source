<?php

use App\Service\Mcp\Auth\McpOAuthConfig;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpOAuthPolicyLifecycle;
use App\Service\Mcp\Clients\McpClientFetchBudget;
use App\Service\Mcp\Clients\McpClientMetadata;
use App\Service\Mcp\Clients\McpClientMetadataLimits;
use App\Service\Mcp\Clients\McpClientMetadataUrl;
use App\Service\Mcp\Clients\McpClientProfile;
use App\Service\Mcp\Clients\McpClientProfiles;
use App\Service\Mcp\Clients\McpClientVersionStore;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Tests\Helpers\McpPostgresHarness;

require dirname(__DIR__, 2).'/vendor/autoload.php';

try {
    McpPostgresHarness::boot();
    $input = json_decode(trim(fgets(STDIN)), true, 16, JSON_THROW_ON_ERROR);
    $profile = new McpClientProfile(
        $input['profile'],
        'web',
        ['https://client.example.com/callback'],
        cimdIdentifiers: $input['urls'],
        maxClients: $input['max_clients']
    );
    app()->instance(McpClientProfiles::class, new McpClientProfiles([$profile]));
    echo 'READY:'.DB::selectOne('SELECT pg_backend_pid() AS pid')->pid."\n";
    flush();
    if (trim(fgets(STDIN)) !== 'GO') {
        throw new RuntimeException('Missing client qualification barrier.');
    }
    try {
        if ($input['action'] === 'hold-budget') {
            $budget = new McpClientFetchBudget(
                Cache::store('database'),
                new McpClientMetadataLimits(maxConcurrent: 1),
                app(McpOAuthConfig::class)
            );
            $result = $budget->run($input['key'], function ($deadline, $assertLease): string {
                echo "HELD\n";
                flush();
                if (trim(fgets(STDIN)) !== 'RELEASE') {
                    throw new RuntimeException('Missing client lease release.');
                }
                $assertLease();

                return 'released';
            });
        } elseif ($input['action'] === 'publish-profiles') {
            app(McpOAuthPolicyLifecycle::class)->publishProfiles();
            $result = 'published';
        } elseif ($input['action'] === 'activate') {
            $metadata = McpClientMetadata::cimd(McpClientMetadataUrl::from($input['url']), json_encode([
                'client_id' => $input['url'], 'client_name' => $input['name'],
                'redirect_uris' => ['https://client.example.com/callback'],
                'token_endpoint_auth_method' => 'none',
                'grant_types' => ['authorization_code', 'refresh_token'], 'response_types' => ['code'],
            ], JSON_THROW_ON_ERROR), $profile);
            $result = app(McpClientVersionStore::class)->activate($metadata, 300, static fn () => null)->id;
        } else {
            throw new RuntimeException('Unknown client qualification action.');
        }
        echo json_encode(['result' => $result], JSON_THROW_ON_ERROR)."\n";
    } catch (McpOAuthException $exception) {
        echo json_encode(['error' => $exception->error, 'status' => $exception->status], JSON_THROW_ON_ERROR)."\n";
    }
    DB::disconnect();
} catch (Throwable $exception) {
    fwrite(STDERR, 'MCP client worker failed: '.$exception::class.' '.basename($exception->getFile()).':'.$exception->getLine()."\n");
    exit(1);
}
