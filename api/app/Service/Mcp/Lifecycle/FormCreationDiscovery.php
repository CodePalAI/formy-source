<?php

namespace App\Service\Mcp\Lifecycle;

use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpCredentialValidator;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\OperationLimits;
use App\Service\Mcp\Operations\OperationPayloads;
use App\Service\Mcp\Schemas\FormsLifecycle\CreateSchemas;
use Closure;
use Illuminate\Database\Events\TransactionCommitted;
use Illuminate\Database\Events\TransactionRolledBack;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use LogicException;
use stdClass;

final class FormCreationDiscovery
{
    private ?FormCreationDiscoveryFrame $frame = null;
    private bool $observing = false;

    public function __construct(
        private readonly FormCreationClaims $claims,
        private readonly McpCredentialValidator $credentials,
        private readonly OperationPayloads $payloads,
        private readonly OperationLimits $limits,
    ) {
    }

    public function __serialize(): array
    {
        throw new LogicException('Creation discovery cannot be serialized.');
    }

    public function run(McpCredentialContext $context, stdClass $arguments, string $requestHash, Closure $work): mixed
    {
        $this->assertCanonical();
        if ($this->frame !== null || DB::transactionLevel() !== 0 || DB::connection()->getPdo()->inTransaction()) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        $context = $this->credentials->revalidate($context);
        $input = CreateSchemas::validateInput($arguments);
        if (! hash_equals($requestHash, $this->payloads->digest($input, $this->limits->get('request_bytes')))) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        [$identity, $key] = $this->claims->identity($context, $input);
        $hint = $this->claims->discover($identity, $key);
        $this->observeTransactions();
        $frame = new FormCreationDiscoveryFrame($this, $context, $input, $requestHash, $identity, $key, $hint);
        $this->frame = $frame;
        try {
            return $work($context);
        } finally {
            $frame->close();
            $this->frame = null;
        }
    }

    public function forArguments(stdClass $arguments, ?McpCredentialContext $context = null): FormCreationDiscoveryFrame
    {
        $this->assertCanonical();
        $frame = $this->frame ?? throw new OperationException(OperationFailure::InvalidState);
        $frame->assertArguments($arguments);
        if ($context !== null) {
            $frame->assertCredential($context);
        }

        return $frame;
    }

    public function forPlan(FormCreatePlan $plan, McpCredentialContext $context): FormCreationDiscoveryFrame
    {
        $this->assertCanonical();
        $frame = $this->frame ?? throw new OperationException(OperationFailure::InvalidState);
        $frame->assertCredential($context);
        $plan->assertInput($frame->input());

        return $frame;
    }

    public function owns(FormCreationDiscoveryFrame $frame): bool
    {
        return app()->bound(self::class) && app(self::class) === $this && $this->frame === $frame;
    }

    private function assertCanonical(): void
    {
        if (! app()->bound(self::class) || app(self::class) !== $this) {
            throw new OperationException(OperationFailure::InvalidState);
        }
    }

    private function observeTransactions(): void
    {
        if ($this->observing) {
            return;
        }
        $this->observing = true;
        Event::listen(
            [TransactionCommitted::class, TransactionRolledBack::class],
            function (TransactionCommitted|TransactionRolledBack $event): void {
                $frame = $this->frame;
                if ($frame !== null && $event->connection === $frame->connection
                    && ($event instanceof TransactionRolledBack || $event->connection->transactionLevel() === 0)) {
                    $frame->close();
                }
            },
        );
    }
}
