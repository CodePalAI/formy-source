<?php

namespace App\Service\Mcp\Operations;

use stdClass;

final readonly class EffectOutcome
{
    public function __construct(
        public EffectState $state,
        public stdClass $receipt,
        public ?OperationFailure $failure = null,
    ) {
        if (! in_array($state, [EffectState::Accepted, EffectState::Delivered, EffectState::Succeeded, EffectState::Failed, EffectState::Uncertain], true)
            || ($state === EffectState::Failed && $failure === null)
            || ($state === EffectState::Uncertain && $failure !== OperationFailure::ProviderUncertain)
            || (in_array($state, [EffectState::Accepted, EffectState::Delivered, EffectState::Succeeded], true) && $failure !== null)) {
            throw new OperationException(OperationFailure::InvalidState);
        }
    }
}
