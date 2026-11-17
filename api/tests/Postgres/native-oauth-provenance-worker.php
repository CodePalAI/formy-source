<?php

use App\Integrations\OAuth\OAuthProviderService as Method;
use App\Models\OAuthProvider;
use App\Models\User;
use App\Service\Auth\NativeOAuthLoginAttempt;
use App\Service\Auth\NativeOAuthNamespace;
use App\Service\OAuth\OAuthProviderService;
use Illuminate\Auth\Events\Login;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Tests\Helpers\McpPostgresHarness;
use Tests\Helpers\NativeOAuthProvenance as Native;

require __DIR__.'/../../vendor/autoload.php';

try {
    McpPostgresHarness::boot(false);
    $message = json_decode(fgets(STDIN), true, 64, JSON_THROW_ON_ERROR);
    config($message['config']);
    $payload = $message['payload'];
    $action = $message['action'];
    $eventLevels = [];
    Event::listen(Login::class, function () use (&$eventLevels): void {
        $eventLevels[] = DB::transactionLevel();
    });
    if (in_array($action, ['complete_hold', 'namespace_hold'], true)) {
        $held = false;
        DB::listen(function (QueryExecuted $query) use (&$held, $action): void {
            $target = $action === 'namespace_hold'
                ? str_starts_with($query->sql, 'update "oauth_authentication_namespaces"')
                : str_starts_with($query->sql, 'update "oauth_login_provenance_attempts"') && str_contains($query->sql, '"consumed_at"');
            if (! $held && $target) {
                $held = true;
                fwrite(STDOUT, "HELD\n");
                fflush(STDOUT);
                if (trim((string) fgets(STDIN)) !== 'CONTINUE') {
                    throw new RuntimeException('Native login completion barrier was not released.');
                }
            }
        });
    }
    fwrite(STDOUT, 'READY:'.DB::selectOne('SELECT pg_backend_pid() AS pid')->pid."\n");
    fflush(STDOUT);
    if (trim((string) fgets(STDIN)) !== 'GO') {
        throw new RuntimeException('Native OAuth worker was not released.');
    }

    try {
        if ($action === 'mfa') {
            $response = Native::verifyMfa($payload['pending'], $payload['token'], $payload['code']);
        } elseif (in_array($action, ['namespace', 'namespace_hold'], true)) {
            app(NativeOAuthNamespace::class)->change('google', $payload['revision'], true);
            $response = ['status' => 200, 'body' => []];
        } elseif (in_array($action, ['begin', 'integration', 'complete', 'complete_hold', 'unlink'], true)) {
            $user = User::query()->findOrFail($payload['user_id']);
            if ($action === 'begin') {
                Native::begin($user, $payload['subject'] ?? null);
                $response = ['status' => 200, 'body' => []];
            } elseif ($action === 'integration') {
                app(OAuthProviderService::class)->createOrUpdateProvider($user, Method::Google, Native::data($user));
                $response = ['status' => 200, 'body' => []];
            } elseif ($action === 'unlink') {
                OAuthProvider::findOrFail($payload['provider_id'])->deleteAuthorized($user);
                $response = ['status' => 200, 'body' => []];
            } else {
                $reference = new NativeOAuthLoginAttempt($payload['id'], $payload['user_id'], Method::from($payload['method']));
                $completed = Native::complete($user, $reference);
                $response = ['status' => $completed->getStatusCode(), 'body' => $completed->getData(true)];
            }
        } else {
            throw new RuntimeException('Unknown native OAuth worker action.');
        }
    } catch (HttpResponseException $exception) {
        $response = [
            'status' => $exception->getResponse()->getStatusCode(),
            'body' => json_decode($exception->getResponse()->getContent(), true, 32, JSON_THROW_ON_ERROR),
        ];
    }
    fwrite(STDOUT, json_encode([
        'status' => $response['status'],
        'error' => $response['body']['error'] ?? null,
        'token_exposed' => isset($response['body']['token']),
        'login_event_levels' => $eventLevels,
        'db_level' => DB::transactionLevel(),
    ], JSON_THROW_ON_ERROR)."\n");
} catch (Throwable $exception) {
    fwrite(STDERR, 'Native OAuth worker failed: '.$exception::class."\n");
    exit(1);
}
