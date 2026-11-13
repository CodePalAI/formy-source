<?php

use App\Service\Plans\PlanPolicy;
use App\Services\Messaging\Contracts\MessagingProvider;
use App\Services\Messaging\MessageDispatcher;
use App\Services\Messaging\MessageResult;
use App\Services\Messaging\OutboundMessage;
use App\Services\Messaging\PhoneNumber;

/*
|--------------------------------------------------------------------------
| A credit buys a delivered message, or it is given back
|--------------------------------------------------------------------------
|
| The reservation is taken before the provider is called, because checking and
| then incrementing lets a concurrent burst all read the same under-limit value
| and every one of them send — real money at Twilio's end. The other half of
| that bargain is that anything short of delivery hands the credit back.
|
| The failed-result path was already honoured. The throwing path was not: the
| refund sat after the call, so an SDK fault charged a workspace for a message
| nobody received. The interface forbids throwing for an *expected* provider
| failure, but an SDK fault is not one, and every caller already treats a throw
| as "fall back to email" — `SignerIdentityVerifier::deliver()` names "driver
| throwing" among the cases it recovers from.
*/

/** A driver that fails in the way the interface does not cover. */
class ThrowingMessagingProvider implements MessagingProvider
{
    public function send(OutboundMessage $message): MessageResult
    {
        throw new RuntimeException('provider sdk fault');
    }

    public function supports(string $channel): bool
    {
        return true;
    }

    public function name(): string
    {
        return 'throwing';
    }
}

/** A driver that reports an honest failure, the case the interface does cover. */
class FailingMessagingProvider implements MessagingProvider
{
    public function send(OutboundMessage $message): MessageResult
    {
        return MessageResult::failed(
            provider: 'failing',
            errorCode: 'rejected',
            errorMessage: 'rejected',
            retryable: false,
        );
    }

    public function supports(string $channel): bool
    {
        return true;
    }

    public function name(): string
    {
        return 'failing';
    }
}

/** A driver that delivers, so the charge is deserved. */
class DeliveringMessagingProvider implements MessagingProvider
{
    public function send(OutboundMessage $message): MessageResult
    {
        return MessageResult::sent('delivering', 'SM123');
    }

    public function supports(string $channel): bool
    {
        return true;
    }

    public function name(): string
    {
        return 'delivering';
    }
}

beforeEach(function () {
    config(['formy.pricing_enabled' => true]);

    // Every tier metered, so the reservation path actually runs whichever tier
    // the fixture user lands on.
    foreach (['free', 'lite', 'basic', 'pro', 'enterprise'] as $tier) {
        config([
            "plans.tiers.{$tier}.limits.messaging_credits_per_month" => 5,
            "plans.tiers.{$tier}.features.phone_delivery" => true,
        ]);
    }

    $this->owner = $this->createProUser();
    $this->workspace = $this->createUserWorkspace($this->owner);
});

function probeMessage(): OutboundMessage
{
    return new OutboundMessage(
        to: PhoneNumber::parse('0522345678', 'IL'),
        channel: OutboundMessage::CHANNEL_SMS,
        body: 'מסמך ממתין לחתימתך',
    );
}

it('gives the credit back when the driver throws', function () {
    $before = PlanPolicy::messagingCreditsUsed($this->workspace);

    expect(fn () => (new MessageDispatcher(new ThrowingMessagingProvider()))
        ->send(probeMessage(), $this->workspace->id))
        ->toThrow(RuntimeException::class);

    expect(PlanPolicy::messagingCreditsUsed($this->workspace))->toBe($before);
});

it('gives the credit back when the driver reports a failure', function () {
    $before = PlanPolicy::messagingCreditsUsed($this->workspace);

    $result = (new MessageDispatcher(new FailingMessagingProvider()))
        ->send(probeMessage(), $this->workspace->id);

    expect($result->delivered)->toBeFalse();
    expect(PlanPolicy::messagingCreditsUsed($this->workspace))->toBe($before);
});

it('keeps the credit when the message is delivered', function () {
    $before = PlanPolicy::messagingCreditsUsed($this->workspace);

    $result = (new MessageDispatcher(new DeliveringMessagingProvider()))
        ->send(probeMessage(), $this->workspace->id);

    expect($result->delivered)->toBeTrue();
    expect(PlanPolicy::messagingCreditsUsed($this->workspace))->toBe($before + 1);
});

it('does not spend the allowance down over repeated driver faults', function () {
    // The shape of the leak in production: a provider outage means every
    // attempt throws, and each one used to cost a credit. Five faults against
    // a five-credit allowance left the workspace unable to send by SMS at all
    // once the provider recovered.
    $dispatcher = new MessageDispatcher(new ThrowingMessagingProvider());

    for ($i = 0; $i < 5; $i++) {
        try {
            $dispatcher->send(probeMessage(), $this->workspace->id);
        } catch (RuntimeException) {
            // expected
        }
    }

    expect(PlanPolicy::messagingCreditsUsed($this->workspace))->toBe(0);

    // And the allowance is genuinely still there to be used.
    $result = (new MessageDispatcher(new DeliveringMessagingProvider()))
        ->send(probeMessage(), $this->workspace->id);

    expect($result->delivered)->toBeTrue();
});
