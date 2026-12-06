<?php

use App\Models\Forms\AI\AiFormCompletion;
use App\Service\AI\AiCompletionAcceptance;
use Illuminate\Contracts\Bus\Dispatcher;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\Queue;

it('rolls back the quota claim when completion persistence fails', function () {
    Queue::fake();
    $user = $this->actingAsUser();
    $dispatcher = Mockery::mock(Dispatcher::class);
    $dispatcher->shouldNotReceive('dispatch');

    $service = new AiCompletionAcceptance($dispatcher);

    expect(fn () => $service->accept($user, ['type' => 'form']))
        ->toThrow(QueryException::class);

    expect(\App\Service\Plans\PlanPolicy::aiGenerationsUsed($user))->toBe(0)
        ->and(AiFormCompletion::query()->exists())->toBeFalse();
});

it('marks the completion failed and refunds its original quota period when dispatch fails', function () {
    $user = $this->actingAsUser();
    $dispatcher = Mockery::mock(Dispatcher::class);
    $dispatcher->shouldReceive('dispatch')
        ->once()
        ->andThrow(new RuntimeException('Queue transport unavailable'));

    $service = new AiCompletionAcceptance($dispatcher);

    expect(fn () => $service->accept($user, [
        'form_prompt' => 'Build a contact form',
        'status' => AiFormCompletion::STATUS_PENDING,
        'type' => AiFormCompletion::TYPE_FORM,
        'ip' => '127.0.0.1',
    ]))->toThrow(RuntimeException::class, 'Queue transport unavailable');

    $completion = AiFormCompletion::query()->sole();

    expect($completion->status)->toBe(AiFormCompletion::STATUS_FAILED)
        ->and($completion->error)->toBe(trans('messages.ai_form.failed'))
        ->and(\App\Service\Plans\PlanPolicy::aiGenerationsUsed($user))->toBe(0);
});

it('keeps direct completion fixtures inert until the acceptance boundary dispatches them', function () {
    $user = $this->actingAsUser();
    Queue::fake();

    AiFormCompletion::create([
        'user_id' => $user->id,
        'form_prompt' => 'Fixture only',
        'status' => AiFormCompletion::STATUS_PENDING,
        'type' => AiFormCompletion::TYPE_FORM,
        'ip' => '127.0.0.1',
    ]);

    Queue::assertNothingPushed();
});
