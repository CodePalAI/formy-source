<?php

namespace App\Service\Payments;

use App\Models\Forms\Form;
use App\Models\Payments\PaymentConnection;

/**
 * Whether a form with a payment block can take a new response right now.
 *
 * A response that owes money is only accepted when Formy can also open a
 * payment page for it: otherwise the respondent fills the whole form in and
 * then cannot pay. So the form is unavailable while payments are off for its
 * workspace, while the plan does not include them, and while the connection
 * the block points at cannot create pages.
 *
 * Responses that already owe money are not affected: they may still be paid
 * (PaymentCheckout decides that, per obligation).
 */
final class FormPaymentState
{
    public const READY = 'ready';

    public const UNAVAILABLE = 'unavailable';

    public const REASON_OFF = 'off';

    public const REASON_PLAN_REQUIRED = 'plan_required';

    public const REASON_NO_CONNECTION = 'no_connection';

    public const REASON_CONNECTION_INVALID = 'connection_invalid';

    public const REASON_CONNECTION_REVOKED = 'connection_revoked';

    private function __construct(
        public readonly string $state,
        public readonly ?string $reason,
        public readonly array $block,
        public readonly ?PaymentConnection $connection,
    ) {
    }

    /** Null when the form has no provider payment block. */
    public static function for(Form $form): ?self
    {
        $block = PaymentBlock::ofForm($form);
        if ($block === null) {
            return null;
        }

        $workspace = $form->workspace;
        $connection = null;
        $connectionId = PaymentBlock::connectionId($block);
        if ($workspace !== null && $connectionId !== null) {
            $connection = PaymentConnection::query()
                ->where('workspace_id', $workspace->id)
                ->where('public_id', $connectionId)
                ->first();
        }

        $reason = match (true) {
            $workspace === null => self::REASON_OFF,
            default => match (PaymentsAvailability::stateFor($workspace)) {
                PaymentsAvailability::STATE_AVAILABLE => null,
                PaymentsAvailability::STATE_PLAN_REQUIRED => self::REASON_PLAN_REQUIRED,
                default => self::REASON_OFF,
            },
        };

        $reason ??= match (true) {
            $connection === null => self::REASON_NO_CONNECTION,
            $connection->isRevoked() => self::REASON_CONNECTION_REVOKED,
            !$connection->acceptsNewPayments() => self::REASON_CONNECTION_INVALID,
            default => null,
        };

        return new self($reason === null ? self::READY : self::UNAVAILABLE, $reason, $block, $connection);
    }

    public function isReady(): bool
    {
        return $this->state === self::READY;
    }

    /** Payments go to one of Cardcom's shared public test terminals. */
    public function testMode(): bool
    {
        return $this->connection?->isTestEnvironment() ?? false;
    }

    /** All a respondent's browser learns: whether it can pay, and whether it is a test. */
    public function publicView(): array
    {
        return [
            'state' => $this->state,
            'test_mode' => $this->testMode(),
        ];
    }

    /** What the owner sees: why the form cannot take responses, so they can fix it. */
    public function ownerView(): array
    {
        return [
            'state' => $this->state,
            'reason' => $this->reason,
            'test_mode' => $this->testMode(),
            'connection_id' => $this->connection?->public_id,
        ];
    }
}
