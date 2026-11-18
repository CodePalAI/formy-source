<?php

use App\Jobs\Form\GenerateAiFormChat;
use App\Models\Forms\AI\AiFormCompletion;
use App\Service\AI\FormChat\FormChatLifecycle;
use App\Service\AI\FormChat\FormChatOwnerWords;
use App\Service\Plans\PlanPolicy;
use Carbon\CarbonImmutable;

/*
 * Publishing, closing and the password, requested in the chat: a proposal of
 * exactly what would change, or the reason there is none. Nothing changes on
 * the server — the owner's confirmation sets the values on the form the editor
 * holds, and the form's own save stores them.
 */

function lifecycleOperation(array $values = []): array
{
    return array_replace([
        'action' => 'set_form_lifecycle', 'visibility' => null, 'closes_at' => null,
        'remove_closing_date' => false, 'closed_text' => null, 'password' => null, 'remove_password' => false,
    ], $values);
}

/** Thursday 15 October 2026, 20:00 in Israel. */
function lifecycleNow(): CarbonImmutable
{
    return CarbonImmutable::parse('2026-10-15 20:00', 'Asia/Jerusalem');
}

function proposeLifecycle(array $operation, string $words = '', array $context = []): array
{
    return FormChatLifecycle::propose([$operation], [
        FormChatLifecycle::PARAM_CONTEXT => array_replace(
            ['saved' => true, 'visibility' => 'public', 'closes_at' => null, 'has_password' => false, 'max_submissions_count' => null],
            $context,
        ),
        FormChatOwnerWords::PARAM_KEY => FormChatOwnerWords::fromTurn($words)->toParam(),
    ], lifecycleNow());
}

it('requests a publish, an unpublish and closing now, and nothing it was not asked', function (string $from, string $to) {
    $result = proposeLifecycle(lifecycleOperation(['visibility' => $to]), context: ['visibility' => $from]);

    expect($result['outcomes'])->toBe([])
        ->and($result['proposals'][0]['changes'])->toBe(['visibility' => $to])
        ->and($result['proposals'][0]['before']['visibility'])->toBe($from);
})->with([
    'publish a draft' => ['draft', 'public'],
    'take it offline' => ['public', 'draft'],
    'close it now' => ['public', 'closed'],
]);

it('closes on a date in Israel time, at the end of the day when no time is given', function () {
    $proposal = proposeLifecycle(lifecycleOperation(['closes_at' => '2026-12-01', 'closed_text' => 'ההרשמה נסגרה, תודה!']))['proposals'][0];

    expect($proposal['changes']['closes_at'])->toBe('2026-12-01T23:59:00+02:00')
        ->and($proposal['closes_at_local'])->toBe('2026-12-01 23:59')
        ->and($proposal['changes']['closed_text'])->toBe('<p>ההרשמה נסגרה, תודה!</p>');

    expect(proposeLifecycle(lifecycleOperation(['closes_at' => '2026-10-20T18:30']))['proposals'][0]['changes']['closes_at'])
        ->toBe('2026-10-20T18:30:00+03:00');
});

it('refuses a closing date that has passed or is not a date', function (string $value, string $reason) {
    $result = proposeLifecycle(lifecycleOperation(['closes_at' => $value]));

    expect($result['proposals'])->toBe([])->and($result['outcomes'][0]['reason'])->toBe($reason);
})->with([
    'yesterday' => ['2026-10-14', 'lifecycle_date_past'],
    'an hour ago' => ['2026-10-15T19:00', 'lifecycle_date_past'],
    'a word' => ['next friday', 'lifecycle_invalid_date'],
    'no such day' => ['2026-02-30', 'lifecycle_invalid_date'],
]);

it('sets only a password the owner typed, whole', function () {
    $words = 'תשים לטופס סיסמה: Kfar-2026';

    expect(proposeLifecycle(lifecycleOperation(['password' => 'Kfar-2026']), $words)['proposals'][0]['changes'])->toBe(['password' => 'Kfar-2026'])
        ->and(proposeLifecycle(lifecycleOperation(['password' => 'Kfar']), $words)['outcomes'][0]['reason'])->toBe('lifecycle_unvouched_password')
        ->and(proposeLifecycle(lifecycleOperation(['password' => 'kfar-2026']), $words)['outcomes'][0]['reason'])->toBe('lifecycle_unvouched_password')
        ->and(proposeLifecycle(lifecycleOperation(['password' => 'Shalom123']), 'תשים סיסמה לטופס')['outcomes'][0]['reason'])->toBe('lifecycle_unvouched_password');
});

it('takes a password and a closing date away only when there is one', function () {
    $both = lifecycleOperation(['remove_password' => true, 'remove_closing_date' => true]);

    expect(proposeLifecycle($both, context: ['has_password' => true, 'closes_at' => '2026-12-01T21:59:00+00:00'])['proposals'][0]['changes'])
        ->toBe(['closes_at' => null, 'password' => null])
        ->and(proposeLifecycle($both)['outcomes'][0])->toMatchArray(['status' => 'no_change', 'reason' => 'lifecycle_unchanged']);
});

it('reports the state the form is already in as no change', function () {
    expect(proposeLifecycle(lifecycleOperation(['visibility' => 'public']))['outcomes'][0])
        ->toMatchArray(['status' => 'no_change', 'reason' => 'lifecycle_unchanged'])
        ->and(proposeLifecycle(lifecycleOperation(['closes_at' => '2026-12-01T23:59']), context: ['closes_at' => '2026-12-01T21:59:00+00:00'])['outcomes'][0]['reason'])
        ->toBe('lifecycle_unchanged');
});

it('refuses a request that contradicts itself, and a second one in the same answer', function () {
    expect(proposeLifecycle(lifecycleOperation(['password' => 'x1', 'remove_password' => true]), 'x1')['outcomes'][0]['reason'])->toBe('invalid_operation')
        ->and(proposeLifecycle(lifecycleOperation(['visibility' => 'archived']))['outcomes'][0]['reason'])->toBe('invalid_operation');

    $twice = FormChatLifecycle::propose(
        [lifecycleOperation(['visibility' => 'draft']), lifecycleOperation(['visibility' => 'closed'])],
        [FormChatLifecycle::PARAM_CONTEXT => ['saved' => true, 'visibility' => 'public']],
        lifecycleNow(),
    );
    expect($twice['proposals'])->toHaveCount(1)
        ->and($twice['outcomes'][0])->toMatchArray(['operation_index' => 1, 'reason' => 'conflicting_operations']);
});

it('tells the model the state, the date and the cap it may need', function () {
    $listing = FormChatLifecycle::promptListing([FormChatLifecycle::PARAM_CONTEXT => [
        'saved' => true, 'visibility' => 'public', 'closes_at' => '2026-12-01T21:59:00+00:00', 'has_password' => true, 'max_submissions_count' => 50,
    ]], lifecycleNow());

    expect($listing)->toContain('State: published.')
        ->toContain('Closes automatically at: 2026-12-01 23:59 Israel time.')
        ->toContain('max_submissions_count): 50.')
        ->toContain('Password: set.')
        ->toContain('Now in Israel: 2026-10-15 20:00, Thursday.')
        ->not->toContain('Kfar');
});

it('reads the saved form\'s state, and changes nothing in a turn', function () {
    config(['feature-flags.enabled' => true, 'formy.pricing_enabled' => true]);
    $user = $this->actingAsTierUser('lite');
    $workspace = $this->createUserWorkspace($user);
    PlanPolicy::assertCanGenerateAi($user);
    $form = $this->createForm($user, $workspace, [
        'visibility' => 'public', 'password' => 'old-secret', 'closes_at' => '2026-12-01 18:00:00',
        'properties' => [['id' => 'name', 'type' => 'text', 'name' => 'שם']],
    ]);

    expect(FormChatLifecycle::context($form->fresh()))->toMatchArray(['saved' => true, 'visibility' => 'public', 'has_password' => true])
        ->and(FormChatLifecycle::context(null))->toMatchArray(['saved' => false, 'visibility' => 'draft']);

    $completion = AiFormCompletion::create([
        'user_id' => $user->id, 'type' => AiFormCompletion::TYPE_FORM_CHAT, 'form_prompt' => 'תורידו את הטופס מפרסום ותורידו את הסיסמה',
        'form_id' => $form->id, 'ip' => '127.0.0.1', 'status' => AiFormCompletion::STATUS_PENDING,
        'context' => ['form' => ['title' => 'טופס', 'properties' => $form->properties], 'workspace_id' => $workspace->id],
    ]);
    $answer = [
        'intent' => 'edit', 'summary' => 'הטופס הורד מפרסום.', 'answer' => null, 'limitations' => [], 'operations' => [],
        'form_title' => null, 'needs_conditional_logic' => false, 'follow_ups' => [], 'prefill_links' => [],
        'form_operations' => [lifecycleOperation(['visibility' => 'draft', 'remove_password' => true])],
    ];
    (new class ($completion, $answer) extends GenerateAiFormChat {
        public function __construct(AiFormCompletion $completion, private array $answer)
        {
            parent::__construct($completion);
        }

        protected function generateEdit(array $structure, array $properties, array $context, array $params): array
        {
            return $this->answer;
        }

        protected function generateLogic(array $properties): array
        {
            return [];
        }
    })->handle();
    $result = $completion->fresh()->mergeCasts(['result' => 'array'])->result;

    expect($result['proposals'][0]['changes'])->toBe(['visibility' => 'draft', 'password' => null])
        ->and($result['execution']['status'])->toBe('pending_confirmation')
        ->and($result['summary'])->toBe(trans('messages.ai_form_chat.outcome_pending_confirmation'))
        // Confirmation is the client's: the saved form is exactly as it was.
        ->and($form->fresh()->visibility)->toBe('public')
        ->and($form->fresh()->password)->toBe('old-secret');
});
