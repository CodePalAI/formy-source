<?php

namespace App\Services\Messaging;

use App\Models\Messaging\MessagingConsent;
use App\Models\Messaging\MessagingSuppression;
use App\Service\Enterprise\EnterpriseContracts;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use InvalidArgumentException;
use LogicException;

final class RecipientConsent
{
    public static function fingerprint(PhoneNumber $phone): string
    {
        $key = (string) config('app.key');
        if ($key === '') {
            throw new LogicException('APP_KEY is required for messaging recipient fingerprints.');
        }

        return hash_hmac('sha256', 'formy-messaging:'.$phone->e164, $key);
    }

    /**
     * The same keyed hash for a WhatsApp business-scoped user ID (BSUID), in
     * its own namespace so it can never equal a phone's fingerprint.
     */
    public static function userIdFingerprint(string $userId): string
    {
        $key = (string) config('app.key');
        if ($key === '') {
            throw new LogicException('APP_KEY is required for messaging recipient fingerprints.');
        }

        return hash_hmac('sha256', 'formy-messaging-user-id:'.$userId, $key);
    }

    public function blockedReason(OutboundMessage $message, ?int $workspaceId): ?string
    {
        if (app(EnterpriseContracts::class)->excludesChannel($workspaceId, $message->channel)) {
            return 'channel_unavailable';
        }

        $allowed = array_map('intval', (array) config('messaging.pilot_workspace_ids', []));
        if ($workspaceId === null || $workspaceId < 1
            || (! $this->allWorkspacesAllowed($message->channel) && ! in_array($workspaceId, $allowed, true)
                && ! app(EnterpriseContracts::class)->grantsChannel($workspaceId, $message->channel))) {
            return 'workspace_not_in_pilot';
        }

        $hash = self::fingerprint($message->to);
        $suppression = MessagingSuppression::where('channel', $message->channel)
            ->where('recipient_hash', $hash)->first();
        if ($suppression?->isActive()) {
            return 'recipient_opted_out';
        }

        $consented = MessagingConsent::where('workspace_id', $workspaceId)
            ->where('channel', $message->channel)
            ->where('recipient_hash', $hash)
            ->whereNull('revoked_at')
            ->where('granted_at', '<=', now())
            ->exists();

        return $consented ? null : 'consent_missing';
    }

    /**
     * Whether the rollout admits anyone to `$channel`. Given a workspace, an
     * enterprise contract that switches the channel on admits that workspace
     * too; it never opens the channel for the installation as a whole.
     */
    public function rolloutConfigured(string $channel, ?int $workspaceId = null): bool
    {
        if (app(EnterpriseContracts::class)->excludesChannel($workspaceId, $channel)) {
            return false;
        }

        return $this->allWorkspacesAllowed($channel) || config('messaging.pilot_workspace_ids', []) !== []
            || ($workspaceId !== null && app(EnterpriseContracts::class)->grantsChannel($workspaceId, $channel));
    }

    private function allWorkspacesAllowed(string $channel): bool
    {
        return $channel === OutboundMessage::CHANNEL_SMS
            && config('messaging.channels.sms.all_workspaces', false) === true;
    }

    public function grant(int $workspaceId, PhoneNumber $phone, string $channel, string $source, bool $restore = false): void
    {
        $this->validateChannel($channel);
        if (! $phone->supportsChannel($channel) || trim($source) === '' || mb_strlen($source) > 200) {
            throw new InvalidArgumentException('A channel-capable phone and a consent source of 1-200 characters are required.');
        }

        $hash = self::fingerprint($phone);
        DB::transaction(function () use ($workspaceId, $channel, $hash, $source, $restore): void {
            if ($restore) {
                $suppression = MessagingSuppression::firstOrCreate([
                    'channel' => $channel,
                    'recipient_hash' => $hash,
                ]);
                $suppression = MessagingSuppression::whereKey($suppression->id)->lockForUpdate()->firstOrFail();
                $suppression->update(['cleared_at' => now()]);

                // Re-consent in one workspace must not resurrect old grants in others.
                MessagingConsent::where('channel', $channel)->where('recipient_hash', $hash)
                    ->whereNull('revoked_at')->update(['revoked_at' => now()]);
            }

            MessagingConsent::updateOrCreate([
                'workspace_id' => $workspaceId,
                'channel' => $channel,
                'recipient_hash' => $hash,
            ], [
                'source' => trim($source),
                'granted_at' => now(),
                'revoked_at' => null,
            ]);
        });

        Log::info('messaging.consent.granted', [
            'workspace_id' => $workspaceId, 'channel' => $channel, 'to' => $phone->masked(), 'restored' => $restore,
        ]);
    }

    public function revoke(int $workspaceId, PhoneNumber $phone, string $channel): void
    {
        $this->validateChannel($channel);
        MessagingConsent::where('workspace_id', $workspaceId)->where('channel', $channel)
            ->where('recipient_hash', self::fingerprint($phone))->update(['revoked_at' => now()]);

        Log::info('messaging.consent.revoked', [
            'workspace_id' => $workspaceId, 'channel' => $channel, 'to' => $phone->masked(),
        ]);
    }

    public function recordOptOutHash(string $recipientHash, string $channel, CarbonImmutable $occurredAt): void
    {
        $this->validateChannel($channel);
        if (! preg_match('/^[a-f0-9]{64}$/D', $recipientHash)) {
            throw new InvalidArgumentException('Invalid messaging recipient fingerprint.');
        }

        DB::transaction(function () use ($recipientHash, $channel, $occurredAt): void {
            $row = MessagingSuppression::firstOrCreate([
                'channel' => $channel, 'recipient_hash' => $recipientHash,
            ]);
            $row = MessagingSuppression::whereKey($row->id)->lockForUpdate()->firstOrFail();
            if ($row->last_opt_out_at === null || $occurredAt->greaterThan($row->last_opt_out_at)) {
                $row->update(['last_opt_out_at' => $occurredAt]);
            }
        });

        Log::info('messaging.recipient.opted_out', ['channel' => $channel]);
    }

    private function validateChannel(string $channel): void
    {
        if (! OutboundMessage::isChannel($channel)) {
            throw new InvalidArgumentException('Unknown messaging consent channel.');
        }
    }
}
