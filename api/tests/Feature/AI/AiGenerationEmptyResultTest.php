<?php

use App\Jobs\Form\GenerateAiForm;
use App\Models\Forms\AI\AiFormCompletion;
use App\Service\AI\Prompts\Form\GenerateFormPrompt;
use App\Service\Plans\PlanPolicy;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/*
 * A generation with nothing to build from, or nothing built, is not a form.
 * Both used to be charged: the first built a form out of thin air, the second
 * handed the editor an empty page.
 */

beforeEach(function () {
    Storage::fake();
    Cache::flush();
});

it('refuses a run whose only input is files that are no longer staged, without charging', function () {
    Queue::fake();
    $user = $this->actingAsUser();
    $this->createUserWorkspace($user);

    $this->postJson(route('forms.ai.generate'), ['attachment_ids' => [(string) Str::uuid()]])
        ->assertStatus(422)
        ->assertJsonValidationErrors(['attachment_ids']);

    expect(AiFormCompletion::count())->toBe(0)
        ->and(PlanPolicy::aiGenerationsUsed($user))->toBe(0);
    Queue::assertNotPushed(GenerateAiForm::class);
});

it('fails and refunds a generation that produced no question to answer', function () {
    $user = $this->actingAsUser();
    $this->createUserWorkspace($user);
    // The charge, as the generate request takes it.
    PlanPolicy::assertCanGenerateAi($user);
    expect(PlanPolicy::aiGenerationsUsed($user))->toBe(1);

    $completion = AiFormCompletion::create([
        'user_id' => $user->id,
        'type' => AiFormCompletion::TYPE_FORM,
        'status' => AiFormCompletion::STATUS_PENDING,
        'form_prompt' => 'מכתב פתיחה',
        'ip' => '127.0.0.1',
    ]);

    $job = new class ($completion) extends GenerateAiForm {
        protected function generationPrompt(array $params, array $attachments): GenerateFormPrompt
        {
            $prompt = Mockery::mock(GenerateFormPrompt::class);
            $prompt->shouldReceive('execute')->andReturn([
                'title' => 'מכתב פתיחה',
                'properties' => [
                    ['id' => 'intro', 'type' => 'nf-text', 'name' => 'פתיח', 'content' => '<p>שלום</p>'],
                ],
            ]);
            $prompt->shouldReceive('droppedCopy')->andReturn([]);
            $prompt->shouldReceive('untranslatedCopy')->andReturn([]);

            return $prompt;
        }
    };

    $job->handle();
    $completion->refresh();

    expect($completion->status)->toBe(AiFormCompletion::STATUS_FAILED)
        ->and($completion->result)->toBeNull()
        ->and(PlanPolicy::aiGenerationsUsed($user))->toBe(0);
});
