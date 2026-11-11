<?php

namespace App\Service\Enterprise;

use App\Models\Enterprise\EnterpriseContract;
use App\Models\Workspace;
use App\Service\Plans\MessagingCreditReceipt;
use Illuminate\Support\Str;

/**
 * The SMS and WhatsApp messages an enterprise contract covers in a contract
 * year, pooled across its workspaces: one per message sent, reminders and
 * one-time codes included. At the cap the phone channels stop and email,
 * which is unlimited, carries on (the dispatcher's existing fallback), until
 * Formy staff raise the cap.
 */
class EnterpriseMessagingQuota
{
    public const METRIC = EnterpriseContract::METRIC_MESSAGES;

    public function __construct(
        private readonly EnterpriseContracts $contracts,
        private readonly EnterpriseQuota $quota,
    ) {
    }

    /** The contract that meters this workspace's messages: in its term, with a cap. */
    public function contractFor(Workspace|int|null $workspace): ?EnterpriseContract
    {
        if ($workspace === null || ! $this->contracts->enabled()) {
            return null;
        }

        $contract = $this->contracts->entitledContract($workspace);

        return $contract !== null && $contract->quota(self::METRIC) !== null ? $contract : null;
    }

    /**
     * Take one message from the contract's pool. Null when no contract meters
     * the workspace, and the plan's own allowance applies.
     *
     * @param  array{channel?: ?string, purpose?: ?string, segments?: ?int}  $meta
     */
    public function reserve(Workspace $workspace, array $meta = []): ?MessagingCreditReceipt
    {
        $contract = $this->contractFor($workspace);
        if ($contract === null) {
            return null;
        }

        $key = 'message:' . Str::uuid()->toString();
        $meta = array_filter([
            'channel' => $meta['channel'] ?? null,
            'purpose' => $meta['purpose'] ?? null,
            'segments' => isset($meta['segments']) ? max(1, (int) $meta['segments']) : null,
        ], static fn ($value) => $value !== null);

        try {
            $this->quota->charge($contract, self::METRIC, 1, $key, [
                'workspace_id' => $workspace->id,
                'operation' => (string) ($meta['channel'] ?? 'message'),
                'source_type' => isset($meta['purpose']) ? 'message:' . $meta['purpose'] : 'message',
                'meta' => $meta === [] ? null : $meta,
            ]);
        } catch (EnterpriseQuotaExceeded) {
            return MessagingCreditReceipt::denied($workspace->id);
        }

        return MessagingCreditReceipt::contract($workspace->id, $key);
    }

    /** Give back a message that never left. Returns the units given back. */
    public function refund(string $key, string $reason = 'not_sent'): int
    {
        return $this->quota->refund($key, $reason);
    }

    /**
     * @return array<string, mixed>
     */
    public function snapshot(EnterpriseContract $contract): array
    {
        return $this->quota->snapshot($contract, self::METRIC);
    }

    /**
     * SMS segments a body takes: 160 characters in one (153 each when
     * split), 70 (67) once it holds anything outside GSM-7, as Hebrew does.
     */
    public static function segments(string $body): int
    {
        $length = mb_strlen($body);
        if ($length === 0) {
            return 1;
        }

        $unicode = preg_match('/[^\x{0A}\x{0D}\x{20}-\x{7E}£¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉÄÖÑÜ§¿äöñüà]/u', $body) === 1;
        [$single, $part] = $unicode ? [70, 67] : [160, 153];

        return $length <= $single ? 1 : (int) ceil($length / $part);
    }
}
