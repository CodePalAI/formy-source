<?php

use App\Models\User;
use App\Models\Mcp\Clients\McpClientIdentity;
use App\Models\Mcp\McpConnection;
use App\Models\Mcp\McpOAuthClient;
use App\Service\Auth\UserAuthorizationLock;
use App\Service\Mcp\Auth\McpAuthorizationService;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpOAuthPolicyLifecycle;
use App\Service\Mcp\Auth\McpRevocationService;
use App\Service\Mcp\Auth\McpTokenService;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use League\OAuth2\Server\Exception\OAuthServerException;
use Nyholm\Psr7\ServerRequest;
use Tests\Helpers\McpOAuth;
use Tests\Helpers\McpPostgresHarness;

require dirname(__DIR__, 2).'/vendor/autoload.php';

try {
    McpPostgresHarness::boot();
    if (($argv[1] ?? '') === 'migrate') {
        if (Artisan::call('migrate', ['--force' => true]) !== 0) {
            throw new RuntimeException('Isolated migration failed.');
        }
        echo "PostgreSQL migrations completed on verified disposable database.\n";
        exit(0);
    }
    $input = json_decode(trim(fgets(STDIN)), true, 32, JSON_THROW_ON_ERROR);
    config($input['config']);
    echo 'READY:'.DB::selectOne('SELECT pg_backend_pid() AS pid')->pid."\n";
    flush();
    if (trim(fgets(STDIN)) !== 'GO') {
        throw new RuntimeException('Missing race barrier.');
    }
    try {
        $result = match ($input['action']) {
            'policy_quiesce' => (function (): bool {
                app(McpOAuthPolicyLifecycle::class)->quiesce();

                return true;
            })(),
            'exchange' => json_decode((string) app(McpTokenService::class)->exchange(
                (new ServerRequest('POST', config('mcp.authorization_server').'/mcp/oauth/token'))
                    ->withParsedBody($input['payload'])
            )->getBody(), true, 32, JSON_THROW_ON_ERROR),
            'decide' => app(McpAuthorizationService::class)->decide(
                User::query()->findOrFail($input['payload']['user_id']),
                $input['payload']['request_id'],
                $input['payload']['browser_hash'],
                $input['payload']['decision']
            ),
            'register' => McpOAuth::client(),
            'revoke' => app(McpRevocationService::class)->connection($input['payload']['connection_id']),
            'reference_user' => McpConnection::query()->create([
                'user_id' => $input['payload']['user_id'], 'client_id' => $input['payload']['client_id'],
                'consent_version' => 0,
            ])->id,
            'deactivate_client' => McpOAuthClient::query()->whereKey($input['payload']['client_id'])->update(['revoked' => true]),
            'rotate_identity' => McpClientIdentity::query()->where('current_client_id', $input['payload']['client_id'])->increment('version'),
            'block_user' => User::query()->whereKey($input['payload']['user_id'])->update(['blocked_at' => now()]),
            'lock_user' => DB::transaction(fn () => app(UserAuthorizationLock::class)->acquire($input['payload']['user_id'])->id),
            default => throw new RuntimeException('Unknown qualification action.'),
        };
        echo json_encode(['result' => $result], JSON_THROW_ON_ERROR)."\n";
    } catch (McpOAuthException|OAuthServerException $exception) {
        echo json_encode(['error' => $exception instanceof McpOAuthException ? $exception->error : $exception->getErrorType()], JSON_THROW_ON_ERROR)."\n";
    }
    DB::disconnect();
} catch (Throwable $exception) {
    fwrite(STDERR, 'MCP PostgreSQL worker failed: '.$exception::class.' '.basename($exception->getFile()).':'.$exception->getLine()."\n");
    exit(1);
}
