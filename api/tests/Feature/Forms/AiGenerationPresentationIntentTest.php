<?php

use App\Models\Forms\AI\AiFormCompletion;
use Illuminate\Support\Facades\Queue;

/*
 * A description that asks for one question at a time is built focused when
 * nobody chose an experience on the composer's control, and the answer says
 * so, so the composer can show the change. A choice made on the control is
 * never overridden. See PresentationIntent.
 */

beforeEach(function () {
    Queue::fake();
    $user = $this->actingAsUser();
    $this->createUserWorkspace($user);
});

function generateWith(array $params, string $prompt)
{
    return test()->postJson(route('forms.ai.generate'), [
        'form_prompt' => $prompt,
        'generation_params' => $params,
    ])->assertSuccessful();
}

it('builds focused when the default applied and the description asks for it', function () {
    $response = generateWith(
        ['presentation_style' => 'classic', 'presentation_style_source' => 'default'],
        'שאלון משוב קצר, שאלה אחת בכל פעם',
    );

    expect($response->json('presentation_style'))->toBe('focused')
        ->and(AiFormCompletion::findOrFail($response->json('ai_form_completion_id'))->generation_params)
        ->toMatchArray(['presentation_style' => 'focused', 'presentation_style_source' => 'prompt']);
});

it('keeps the author\'s own choice of classic', function () {
    $response = generateWith(
        ['presentation_style' => 'classic', 'presentation_style_source' => 'author'],
        'שאלון משוב קצר, שאלה אחת בכל פעם',
    );

    expect($response->json('presentation_style'))->toBe('classic')
        ->and(AiFormCompletion::findOrFail($response->json('ai_form_completion_id'))->generation_params['presentation_style'])
        ->toBe('classic');
});

it('leaves a description that asks for nothing classic', function () {
    $response = generateWith(['presentation_style' => 'classic'], 'טופס הרשמה בשלושה שלבים');

    expect($response->json('presentation_style'))->toBe('classic');
});
