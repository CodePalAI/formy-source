<?php

namespace App\Console\Commands\Morning;

use App\Jobs\Morning\DisconnectMorningPartnerUserJob;
use App\Models\Morning\MorningConnection;
use App\Service\Morning\MorningApiException;
use App\Service\Morning\MorningConnectionHealth;
use App\Service\Morning\MorningTelemetry;
use App\Service\Morning\MorningTokenProvider;
use App\Service\Morning\Partner\MorningPartnerClient;
use Illuminate\Console\Command;

/**
 * Notices connections the owner removed inside Morning.
 *
 * Removing Formy in Morning revokes the key Formy holds, but nothing tells
 * Formy; the first sign would otherwise be a submission that fails to issue.
 * Once a day this compares Formy's working partner connections with Morning's
 * list of users connected to Formy (`GET /partners/users`), and checks every
 * working connection's key with a fresh token exchange.
 *
 * The list alone never marks anything broken — an empty or partial answer
 * would otherwise take every customer's invoicing down at once — and it is
 * not enough on its own either: the live sandbox test showed that an owner
 * deleting Formy's key in Morning (כלים למפתחים › מפתחות API) leaves the user
 * on the list. So the key itself is what is checked: a refused key is
 * recorded as cancelled in Morning (the token provider does that, and emails
 * the admins); a working key missing from the list is only reported as a
 * disagreement.
 *
 * It also re-queues removals at Morning left pending past their retry window
 * (a disconnect whose job was lost), so a key Formy let go of does not stay
 * live at Morning. The job checks again that nobody still uses that Morning
 * user before it calls.
 */
class ReconcileMorningPartnerConnectionsCommand extends Command
{
    protected $signature = 'morning:partner-reconcile
        {--dry-run : Report what is missing from Morning\'s list without confirming anything}';

    protected $description = 'Compare Morning partner connections with Morning\'s connected-users list and record those cancelled inside Morning';

    /** Upper bound on token exchanges one run may spend on confirmation. */
    private const MAX_CONFIRMATIONS = 200;

    /** A removal still pending this long after the disconnect lost its job. */
    private const STALE_DISCONNECT_MINUTES = 90;

    private const MAX_REQUEUED_DISCONNECTS = 100;

    public function handle(MorningPartnerClient $client, MorningTokenProvider $tokens): int
    {
        foreach ([MorningConnection::ENVIRONMENT_SANDBOX, MorningConnection::ENVIRONMENT_PRODUCTION] as $environment) {
            if (!$client->isConfigured($environment)) {
                continue;
            }

            $this->reconcile($environment, $client, $tokens);
        }

        return self::SUCCESS;
    }

    private function reconcile(string $environment, MorningPartnerClient $client, MorningTokenProvider $tokens): void
    {
        try {
            $users = $client->connectedUsers($environment);
        } catch (MorningApiException $e) {
            app(MorningTelemetry::class)->record(MorningTelemetry::PARTNER_RECONCILE_SUMMARY, [
                'environment' => $environment,
                'status' => 'list_unavailable',
                'code' => $e->errorCode,
            ]);
            $this->warn("{$environment}: Morning did not return its connected-users list.");

            return;
        }

        $requeued = $this->option('dry-run') ? 0 : $this->requeueStaleDisconnects($environment);

        $ids = array_flip(array_column($users, 'id'));
        $emails = array_flip(array_column($users, 'email'));

        $connections = MorningConnection::query()
            ->where('environment', $environment)
            ->where('auth_mode', MorningConnection::AUTH_MODE_PARTNER)
            ->whereIn('status', [MorningConnection::STATUS_VERIFIED, MorningConnection::STATUS_PLAN_PAUSED])
            ->get();

        $listed = fn (MorningConnection $connection) => isset($ids[(string) $connection->morning_user_id])
            || isset($emails[(string) $connection->morning_email]);

        $missing = $connections->reject($listed)->values();
        $missingIds = array_flip($missing->pluck('id')->all());
        $cancelled = 0;
        $stillWorking = 0;
        $checked = 0;

        if (!$this->option('dry-run')) {
            // Missing ones first: they are the likeliest to be gone.
            $toCheck = $missing->concat($connections->filter($listed))->take(self::MAX_CONFIRMATIONS);

            foreach ($toCheck as $connection) {
                $checked++;

                try {
                    $tokens->token($connection, forceRefresh: true);
                } catch (MorningApiException $e) {
                    if (in_array($e->errorCode, MorningConnectionHealth::CREDENTIAL_REJECTIONS, true)) {
                        $cancelled++;
                    }

                    continue;
                }

                if (!isset($missingIds[$connection->id])) {
                    continue;
                }

                $stillWorking++;
                app(MorningTelemetry::class)->record(MorningTelemetry::PARTNER_RECONCILE_LIST_MISMATCH, [
                    'connection_id' => $connection->id,
                    'workspace_id' => $connection->workspace_id,
                    'environment' => $environment,
                ]);
            }
        }

        $known = MorningConnection::query()
            ->where('environment', $environment)
            ->where('auth_mode', MorningConnection::AUTH_MODE_PARTNER)
            ->where('status', '!=', MorningConnection::STATUS_REVOKED)
            ->get(['morning_user_id', 'morning_email']);
        $knownIds = array_flip(array_filter($known->pluck('morning_user_id')->map(fn ($id) => (string) $id)->all()));
        $knownEmails = array_flip(array_filter($known->pluck('morning_email')->map(fn ($email) => (string) $email)->all()));
        $unknownAtFormy = count(array_filter(
            $users,
            fn (array $user) => !isset($knownIds[$user['id']]) && !isset($knownEmails[$user['email']]),
        ));

        app(MorningTelemetry::class)->record(MorningTelemetry::PARTNER_RECONCILE_SUMMARY, [
            'environment' => $environment,
            'status' => 'ok',
            'morning_users' => count($users),
            'working_connections' => $connections->count(),
            'missing_from_list' => $missing->count(),
            'keys_checked' => $checked,
            'cancelled_confirmed' => $cancelled,
            'still_working' => $stillWorking,
            'morning_users_without_connection' => $unknownAtFormy,
            'stale_disconnects_requeued' => $requeued,
            'dry_run' => (bool) $this->option('dry-run'),
        ]);

        $this->info(sprintf(
            '%s: %d connected at Morning, %d working here, %d missing from the list, %d confirmed cancelled, %d still working, %d removals re-queued.',
            $environment,
            count($users),
            $connections->count(),
            $missing->count(),
            $cancelled,
            $stillWorking,
            $requeued,
        ));
    }

    private function requeueStaleDisconnects(string $environment): int
    {
        $stale = MorningConnection::withTrashed()
            ->where('environment', $environment)
            ->where('provider_disconnect', MorningConnection::PROVIDER_DISCONNECT_PENDING)
            ->where('updated_at', '<', now()->subMinutes(self::STALE_DISCONNECT_MINUTES))
            ->orderBy('id')
            ->limit(self::MAX_REQUEUED_DISCONNECTS)
            ->get();

        foreach ($stale as $connection) {
            // Touching it restarts the clock, so the next run does not queue
            // it again while this job is still retrying.
            $connection->touch();

            DisconnectMorningPartnerUserJob::dispatch(
                (string) $connection->environment,
                (string) $connection->morning_email,
                $connection->morning_user_id,
                (int) $connection->id,
            );
        }

        return $stale->count();
    }
}
