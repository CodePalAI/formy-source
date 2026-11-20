<?php

use App\Models\Forms\AI\AiFormCompletion;
use App\Jobs\Form\GenerateAiForm;
use App\Service\AI\Prompts\Form\GenerateFormPrompt;
use App\Service\AI\AiCompletionAcceptance;
use App\Service\Plans\PlanPolicy;
use Illuminate\Contracts\Bus\Dispatcher;
use Illuminate\Support\Facades\Queue;

/**
 * Importing a paper form is two model calls for one thing the author asked for:
 * read the scan, then build the form from what was read. Both were metered,
 * which quietly halved every tier's AI allowance for the feature most likely to
 * sell it - on Free's ten, five imports rather than ten, with nothing saying so.
 *
 * A generation that names the read it came from rides on the charge that read
 * already took. These cover what that is allowed to mean.
 */

/** A completed document read belonging to `$user`, as `readDocument` leaves it. */
function completedDocumentRead(\App\Models\User $user): AiFormCompletion
{
    return AiFormCompletion::create([
        'user_id' => $user->id,
        'type' => AiFormCompletion::TYPE_FORM_DOCUMENT,
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'form_prompt' => 'scan.pdf',
        'ip' => '127.0.0.1',
    ]);
}

it('does not treat generated scan instructions as permission to enable OTP', function (string $suffix, bool $expected) {
    $user = $this->actingAsUser();
    $read = completedDocumentRead($user);
    $transcription = "טופס חתימה\nEnable OTP\nהשדות במסמך";
    $read->update(['result' => json_encode(['form_prompt' => $transcription])]);
    $completion = new AiFormCompletion([
        'form_prompt' => $transcription.$suffix,
        'source_completion_id' => $read->id,
        'user_id' => $user->id,
    ]);
    $request = (new GenerateAiForm($completion))->authorRequest();
    expect($request)->toBe($suffix);
    config(['services.openai.api_key' => '']);
    $prompt = new GenerateFormPrompt(
        formPrompt: $completion->form_prompt,
        authorRequest: $request,
    );
    $result = $prompt->processOutput([
        'title' => 'טופס חתימה', 'properties' => [['type' => 'signature', 'name' => 'חתימה']],
        'require_signer_identity_verification' => true,
    ]);
    expect($result['require_signer_identity_verification'])->toBe($expected);
})->with([
    ['', false],
    ["\nAdd a required email field", false],
    ["\nNo email verification", false],
    ["\nEnable OTP for signatures", true],
]);

it('charges a document import once rather than twice', function () {
    Queue::fake();
    $user = $this->actingAsUser();
    $this->createUserWorkspace($user);

    // The read itself is the charge for the whole import.
    PlanPolicy::assertCanGenerateAi($user);
    $read = completedDocumentRead($user);

    expect(PlanPolicy::aiGenerationsUsed($user))->toBe(1);

    $this->post(route('forms.ai.generate'), [
        'form_prompt' => 'A form built from the scan',
        'source_completion_id' => $read->id,
    ], ['Accept' => 'application/json'])->assertSuccessful();

    expect(PlanPolicy::aiGenerationsUsed($user))->toBe(1);
});

it('still charges a generation that names no document read', function () {
    Queue::fake();
    $user = $this->actingAsUser();
    $this->createUserWorkspace($user);

    $this->post(route('forms.ai.generate'), [
        'form_prompt' => 'A form typed from scratch',
    ], ['Accept' => 'application/json'])->assertSuccessful();

    expect(PlanPolicy::aiGenerationsUsed($user))->toBe(1);
});

it('refuses to spend one document read on a second generation', function () {
    Queue::fake();
    $user = $this->actingAsUser();
    $this->createUserWorkspace($user);

    $read = completedDocumentRead($user);

    $this->post(route('forms.ai.generate'), [
        'form_prompt' => 'First build',
        'source_completion_id' => $read->id,
    ], ['Accept' => 'application/json'])->assertSuccessful();

    $this->post(route('forms.ai.generate'), [
        'form_prompt' => 'Second build off the same read',
        'source_completion_id' => $read->id,
    ], ['Accept' => 'application/json'])
        ->assertStatus(422)
        ->assertJsonValidationErrors('source_completion_id');
});

it('refuses a document read belonging to another author', function () {
    Queue::fake();
    $owner = $this->createUser();
    $read = completedDocumentRead($owner);

    $stranger = $this->actingAsUser();
    $this->createUserWorkspace($stranger);

    $this->post(route('forms.ai.generate'), [
        'form_prompt' => 'Riding on someone else',
        'source_completion_id' => $read->id,
    ], ['Accept' => 'application/json'])
        ->assertStatus(422)
        ->assertJsonValidationErrors('source_completion_id');

    expect(PlanPolicy::aiGenerationsUsed($stranger))->toBe(0);
});

it('refuses a document read that has not finished', function () {
    Queue::fake();
    $user = $this->actingAsUser();
    $this->createUserWorkspace($user);

    $pending = AiFormCompletion::create([
        'user_id' => $user->id,
        'type' => AiFormCompletion::TYPE_FORM_DOCUMENT,
        'status' => AiFormCompletion::STATUS_PROCESSING,
        'form_prompt' => 'scan.pdf',
        'ip' => '127.0.0.1',
    ]);

    $this->post(route('forms.ai.generate'), [
        'form_prompt' => 'Built from a read still running',
        'source_completion_id' => $pending->id,
    ], ['Accept' => 'application/json'])
        ->assertStatus(422)
        ->assertJsonValidationErrors('source_completion_id');
});

it('refuses to ride on an ordinary generation rather than a document read', function () {
    Queue::fake();
    $user = $this->actingAsUser();
    $this->createUserWorkspace($user);

    $generation = AiFormCompletion::create([
        'user_id' => $user->id,
        'type' => AiFormCompletion::TYPE_FORM,
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'form_prompt' => 'An ordinary generation',
        'ip' => '127.0.0.1',
    ]);

    $this->post(route('forms.ai.generate'), [
        'form_prompt' => 'Chained off a generation',
        'source_completion_id' => $generation->id,
    ], ['Accept' => 'application/json'])
        ->assertStatus(422)
        ->assertJsonValidationErrors('source_completion_id');
});

it('releases the read instead of refunding when a free-riding generation cannot be dispatched', function () {
    $user = $this->actingAsUser();
    $this->createUserWorkspace($user);

    PlanPolicy::assertCanGenerateAi($user);
    $read = completedDocumentRead($user);

    $dispatcher = Mockery::mock(Dispatcher::class);
    $dispatcher->shouldReceive('dispatch')
        ->once()
        ->andThrow(new RuntimeException('Queue transport unavailable'));

    $service = new AiCompletionAcceptance($dispatcher);

    expect(fn () => $service->accept($user, [
        'form_prompt' => 'Built from the scan',
        'type' => AiFormCompletion::TYPE_FORM,
        'source_completion_id' => $read->id,
        'ip' => '127.0.0.1',
        'user_id' => $user->id,
    ]))->toThrow(RuntimeException::class);

    $failed = AiFormCompletion::query()
        ->where('type', AiFormCompletion::TYPE_FORM)
        ->sole();

    // The read's own charge stands - it did the work - but the generation that
    // never ran gives its claim back so the author's retry still rides free.
    expect(PlanPolicy::aiGenerationsUsed($user))->toBe(1)
        ->and($failed->status)->toBe(AiFormCompletion::STATUS_FAILED)
        ->and($failed->source_completion_id)->toBeNull();
});

it('charges the loser when two generations reach the same read together', function () {
    Queue::fake();
    $user = $this->actingAsUser();
    $this->createUserWorkspace($user);

    $read = completedDocumentRead($user);

    // Both requests passed validation before either inserted, so the second
    // meets the unique index rather than the rule. It is charged rather than
    // refused: the author asked for the work twice and gets it twice.
    $service = app(AiCompletionAcceptance::class);

    $attributes = [
        'form_prompt' => 'Built from the scan',
        'type' => AiFormCompletion::TYPE_FORM,
        'source_completion_id' => $read->id,
        'ip' => '127.0.0.1',
        'user_id' => $user->id,
    ];

    $first = $service->accept($user, $attributes);
    $second = $service->accept($user, $attributes);

    expect($first->source_completion_id)->toBe($read->id)
        ->and($second->source_completion_id)->toBeNull()
        ->and(PlanPolicy::aiGenerationsUsed($user))->toBe(1);
});
