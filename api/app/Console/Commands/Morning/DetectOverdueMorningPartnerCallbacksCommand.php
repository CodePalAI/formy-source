<?php

namespace App\Console\Commands\Morning;

use App\Models\Morning\MorningConnection;
use App\Models\Morning\MorningPartnerConnectionAttempt;
use App\Service\Morning\MorningApiException;
use App\Service\Morning\MorningTelemetry;
use App\Service\Morning\Partner\MorningPartnerClient;
use Illuminate\Console\Command;

/**
 * Detects approvals that Morning lists but Formy never received as callbacks.
 */
class DetectOverdueMorningPartnerCallbacksCommand extends Command
{
    protected $signature = 'morning:partner-overdue';

    protected $description = 'Flag Morning partner approval requests whose callback appears overdue';

    public function handle(MorningPartnerClient $client): int
    {
        foreach ([MorningConnection::ENVIRONMENT_SANDBOX, MorningConnection::ENVIRONMENT_PRODUCTION] as $environment) {
            if (!$client->isConfigured($environment)) {
                continue;
            }

            $this->detect($environment, $client);
        }

        return self::SUCCESS;
    }

    private function detect(string $environment, MorningPartnerClient $client): void
    {
        $attempts = MorningPartnerConnectionAttempt::query()
            ->where('environment', $environment)
            ->where('status', MorningPartnerConnectionAttempt::STATUS_PENDING)
            ->whereNotNull('request_sent_at')
            ->where('request_sent_at', '<=', now()->subMinutes(40))
            ->where('expires_at', '>', now())
            ->whereNull('callback_overdue_at')
            ->orderBy('id')
            ->get();

        if ($attempts->isEmpty()) {
            return;
        }

        try {
            $listed = $client->connectedUsers($environment);
        } catch (MorningApiException $e) {
            app(MorningTelemetry::class)->record(MorningTelemetry::PARTNER_RECONCILE_SUMMARY, [
                'environment' => $environment,
                'status' => 'overdue_list_unavailable',
                'code' => $e->errorCode,
            ]);

            return;
        }

        $listedEmails = array_flip(array_map(
            static fn (array $user): string => MorningPartnerConnectionAttempt::normalizeEmail((string) $user['email']),
            $listed,
        ));

        foreach ($attempts as $attempt) {
            $email = MorningPartnerConnectionAttempt::normalizeEmail((string) $attempt->email);
            if (!isset($listedEmails[$email]) || $this->hasLiveConnection($environment, $email)) {
                continue;
            }

            $updated = MorningPartnerConnectionAttempt::query()
                ->whereKey($attempt->id)
                ->whereNull('callback_overdue_at')
                ->update(['callback_overdue_at' => now(), 'updated_at' => now()]);

            if ($updated === 0) {
                continue;
            }

            app(MorningTelemetry::class)->record(MorningTelemetry::PARTNER_CALLBACK_OVERDUE, [
                'workspace_id' => $attempt->workspace_id,
                'attempt_id' => $attempt->id,
                'environment' => $environment,
            ]);
        }
    }

    private function hasLiveConnection(string $environment, string $email): bool
    {
        return MorningConnection::query()
            ->where('environment', $environment)
            ->where('auth_mode', MorningConnection::AUTH_MODE_PARTNER)
            ->where('status', '!=', MorningConnection::STATUS_REVOKED)
            ->where('morning_email', $email)
            ->exists();
    }
}
