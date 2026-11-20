<?php

namespace Tests\Helpers;

use App\Service\Mcp\Operations\EffectExecutor;
use App\Service\Mcp\Operations\EffectInvocation;
use App\Service\Mcp\Operations\EffectNotSent;
use App\Service\Mcp\Operations\EffectOutcome;
use App\Service\Mcp\Operations\EffectState;
use Illuminate\Support\Facades\DB;
use RuntimeException;

/** Records synthetic effects locally; it never contacts a provider. */
final class McpOperationTestExecutor implements EffectExecutor
{
    public int $calls = 0;

    public string $behavior = 'accepted';

    public function execute(EffectInvocation $invocation): EffectOutcome
    {
        $this->calls++;
        if (DB::transactionLevel() !== 0 || $invocation->timeoutSeconds !== 30) {
            throw new RuntimeException('Synthetic provider called inside a database transaction.');
        }
        if ($this->behavior === 'not_sent') {
            throw new EffectNotSent();
        }
        DB::table('mcp_test_provider_effects')->insertOrIgnore([
            'effect_key' => $invocation->effectKey,
            'recipient_id' => $invocation->payload->recipient_id,
        ]);
        if ($this->behavior === 'timeout_after_send') {
            throw new RuntimeException('synthetic-private-provider-timeout');
        }

        return new EffectOutcome(EffectState::from($this->behavior), (object) ['receipt_id' => 'test-receipt']);
    }
}
