<?php

use App\Jobs\Form\GenerateAiFormChat;
use App\Models\Forms\AI\AiFormCompletion;
use App\Models\Forms\Form;
use App\Service\Plans\PlanPolicy;

/*
 * A signing round asked for in the chat, end to end: the job reads the round
 * the form has, the executor turns the answer into a proposal, and nothing is
 * saved until the owner's confirmation sends that proposal to the builder's
 * own endpoint.
 *
 * Each case asserts the state that results — the round in the database, the
 * receipt the owner reads — because a proposal that looks right and saves
 * the wrong people is the failure this exists to prevent.
 */

beforeEach(function () {
    config(['feature-flags.enabled' => true, 'formy.pricing_enabled' => true]);
});

const ROUND_FORM_FIELDS = [
    ['id' => 'client-name', 'type' => 'text', 'name' => 'שם הלקוח'],
    ['id' => 'client-email', 'type' => 'email', 'name' => 'אימייל הלקוח'],
    ['id' => 'client-signature', 'type' => 'signature', 'name' => 'חתימת הלקוח'],
];

/**
 * Run one turn through the real job, on a saved form unless `saved` is false.
 *
 * @param  array<string, mixed>  $options  tier, saved, steps (rows to seed), form (attributes), prompt, editor, operations, intent
 * @return array{completion: AiFormCompletion, form: ?Form}
 */
function roundTurn(array $roundOperation, array $options = []): array
{
    $tier = $options['tier'] ?? 'lite';
    // Free is the absence of a subscription, not a product of its own.
    $user = $tier === 'free' ? test()->actingAsUser(test()->createUser()) : test()->actingAsTierUser($tier);
    $workspace = test()->createUserWorkspace($user);
    PlanPolicy::assertCanGenerateAi($user);

    $form = ($options['saved'] ?? true) === false ? null : test()->createForm($user, $workspace, array_replace([
        'visibility' => 'public',
        'properties' => ROUND_FORM_FIELDS,
    ], $options['form'] ?? []));
    foreach ($options['steps'] ?? [] as $index => $step) {
        $form->signingSteps()->create(array_replace([
            'routing_order' => $index + 1, 'action' => 'approve', 'assignment_mode' => 'fixed',
        ], $step));
    }
    if (($options['steps'] ?? []) !== []) {
        $form->forceFill(['signing_flow_enabled' => true])->save();
    }

    $completion = AiFormCompletion::create([
        'user_id' => $user->id,
        'type' => AiFormCompletion::TYPE_FORM_CHAT,
        'form_prompt' => $options['prompt'] ?? 'אחרי שהלקוח חותם גם אני חותם, ותשלחו עותק ל-office@example.com',
        'form_id' => $form?->id,
        'ip' => '127.0.0.1',
        'status' => AiFormCompletion::STATUS_PENDING,
        'context' => [
            'form' => ['title' => 'הסכם שירות', 'properties' => $options['editor'] ?? ROUND_FORM_FIELDS],
            'workspace_id' => $workspace->id,
        ],
    ]);
    $answer = [
        'intent' => $options['intent'] ?? 'edit', 'summary' => 'הסבב הוגדר ונשמר.', 'answer' => null, 'limitations' => [],
        'operations' => $options['operations'] ?? [], 'form_title' => null, 'needs_conditional_logic' => false,
        'form_operations' => [$roundOperation], 'follow_ups' => [], 'prefill_links' => [],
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

    return ['completion' => $completion->fresh()->mergeCasts(['result' => 'array']), 'form' => $form?->fresh()];
}

function roundStepAnswer(string $action, array $recipient = []): array
{
    return array_replace(
        ['keep' => null, 'action' => $action, 'me' => false, 'email' => null, 'email_field' => null, 'name' => null, 'label' => null],
        $recipient,
    );
}

function roundAnswer(array $steps, bool $enabled = true): array
{
    return ['action' => 'set_signing_round', 'enabled' => $enabled, 'steps' => $steps];
}

function roundProposal(AiFormCompletion $completion): ?array
{
    foreach ($completion->result['proposals'] ?? [] as $proposal) {
        if (($proposal['action'] ?? null) === 'set_signing_round') {
            return $proposal;
        }
    }

    return null;
}

/** What the client sends when the owner confirms: the proposal, as the builder's own payload. */
function confirmRound(array $proposal)
{
    return test()->putJson(route('open.forms.signing-steps.update', $proposal['form_id']), [
        'expected_revision' => $proposal['basis']['revision'],
        'signing_flow_enabled' => $proposal['enabled'],
        'notify_respondent' => $proposal['notify_respondent'],
        'start_conditions' => $proposal['start_conditions'],
        'steps' => array_map(static fn (array $step): array => array_diff_key($step, ['display' => true]), $proposal['steps']),
    ]);
}

it('prepares the round the owner described and saves none of it', function () {
    ['completion' => $completion, 'form' => $form] = roundTurn(roundAnswer([
        roundStepAnswer('sign', ['me' => true]),
        roundStepAnswer('cc', ['email' => 'office@example.com', 'label' => 'משרד']),
    ]));
    $result = $completion->result;
    $proposal = roundProposal($completion);

    expect($proposal)->not->toBeNull()
        ->and($proposal['form_id'])->toBe($form->id)
        ->and($proposal['basis']['revision'])->toBe($form->definition_revision)
        ->and(array_column($proposal['steps'], 'assigned_email'))->toBe([$completion->user->email, 'office@example.com'])
        // Confirmation is required: the database holds no round yet.
        ->and($form->signingSteps()->count())->toBe(0)
        ->and($form->signing_flow_enabled)->toBeFalse()
        // And nothing says otherwise. The model's "saved" is not the receipt.
        ->and($result['execution']['status'])->toBe('pending_confirmation')
        ->and($result['execution']['counts']['applied'])->toBe(0)
        ->and($result['summary'])->toBe(trans('messages.ai_form_chat.outcome_pending_confirmation'))
        ->and($result['summary'])->not->toContain('נשמר')
        ->and($completion->wasRefunded())->toBeFalse();
});

it('saves exactly the proposed round once the owner confirms it through the builder\'s endpoint', function () {
    ['completion' => $completion, 'form' => $form] = roundTurn(roundAnswer([
        roundStepAnswer('sign', ['me' => true]),
        roundStepAnswer('approve', ['email_field' => 'b2', 'label' => 'אישור הלקוח']),
        roundStepAnswer('cc', ['email' => 'office@example.com']),
    ]));

    confirmRound(roundProposal($completion))->assertOk();

    $steps = $form->signingSteps()->orderBy('routing_order')->get();
    expect($form->fresh()->signing_flow_enabled)->toBeTrue()
        ->and($steps->pluck('action')->all())->toBe(['sign', 'approve', 'cc'])
        ->and($steps->pluck('assignment_mode')->all())->toBe(['fixed', 'from_field', 'fixed'])
        ->and($steps[0]->assigned_email)->toBe($completion->user->email)
        ->and($steps[1]->assigned_field_id)->toBe('client-email')
        ->and($steps[1]->label)->toBe('אישור הלקוח')
        ->and($steps[2]->assigned_email)->toBe('office@example.com');
});

it('keeps a kept participant\'s own settings through the confirmation', function () {
    ['completion' => $completion, 'form' => $form] = roundTurn(roundAnswer([
        roundStepAnswer('approve', ['keep' => 's1']),
        roundStepAnswer('cc', ['email' => 'office@example.com']),
    ]), ['steps' => [[
        'assigned_email' => 'manager@example.com', 'assigned_name' => 'דנה',
        'require_identity_verification' => true, 'reminder_after_hours' => 24,
    ]]]);
    $original = $form->signingSteps()->first();

    confirmRound(roundProposal($completion))->assertOk();

    $kept = $form->signingSteps()->orderBy('routing_order')->first();
    expect($kept->id)->toBe($original->id)
        ->and($kept->require_identity_verification)->toBeTrue()
        ->and($kept->reminder_after_hours)->toBe(24)
        ->and($form->signingSteps()->count())->toBe(2);
});

it('refuses to write over a round changed after it was proposed', function () {
    ['completion' => $completion, 'form' => $form] = roundTurn(roundAnswer([
        roundStepAnswer('sign', ['me' => true]),
    ]));
    // The owner saves something else in the meantime.
    $form->signingSteps()->create(['routing_order' => 1, 'action' => 'approve', 'assignment_mode' => 'fixed', 'assigned_email' => 'manager@example.com']);
    $form->markRelatedDefinitionChanged();
    $form->save();

    confirmRound(roundProposal($completion))->assertStatus(412);

    expect($form->signingSteps()->pluck('assigned_email')->all())->toBe(['manager@example.com']);
});

it('reports a round asked for as it already is as no change, and refunds the turn', function () {
    ['completion' => $completion] = roundTurn(roundAnswer([
        roundStepAnswer('approve', ['keep' => 's1']),
    ]), ['steps' => [['assigned_email' => 'manager@example.com']]]);

    expect(roundProposal($completion))->toBeNull()
        ->and($completion->result['execution']['status'])->toBe('no_change')
        ->and($completion->result['outcomes'][0])->toMatchArray(['status' => 'no_change', 'reason' => 'signing_round_unchanged'])
        ->and($completion->wasRefunded())->toBeTrue();
});

it('refuses an address the owner never wrote, and saves nothing', function () {
    ['completion' => $completion, 'form' => $form] = roundTurn(roundAnswer([
        roundStepAnswer('approve', ['email' => 'ohad@shpak-law.co.il', 'name' => 'עו"ד אוהד']),
    ]), ['prompt' => 'תוסיפו את עו"ד אוהד ממשרד שפק לאישור']);

    expect(roundProposal($completion))->toBeNull()
        ->and($completion->result['execution']['status'])->toBe('blocked')
        ->and($completion->result['outcomes'][0])->toMatchArray(['reason' => 'unvouched_recipient', 'value' => 'ohad@shpak-law.co.il'])
        ->and($form->signingSteps()->count())->toBe(0);
});

it('refuses a round on a form never saved', function () {
    ['completion' => $completion] = roundTurn(roundAnswer([roundStepAnswer('sign', ['me' => true])]), ['saved' => false]);

    expect(roundProposal($completion))->toBeNull()
        ->and($completion->result['outcomes'][0]['reason'])->toBe('signing_form_not_saved');
});

it('refuses past the plan\'s participant cap and names it', function () {
    $emails = ['a@example.com', 'b@example.com', 'c@example.com', 'd@example.com'];
    ['completion' => $completion, 'form' => $form] = roundTurn(
        roundAnswer(array_map(fn (string $email) => roundStepAnswer('approve', ['email' => $email]), $emails)),
        ['tier' => 'free', 'prompt' => 'ארבעה מאשרים: ' . implode(', ', $emails)],
    );

    expect(roundProposal($completion))->toBeNull()
        ->and($completion->result['outcomes'][0])->toMatchArray(['reason' => 'signing_step_limit', 'value' => '3', 'field' => 'lite'])
        ->and($form->signingSteps()->count())->toBe(0);
});

it('routes by a locked email question without touching it', function () {
    $locked = ROUND_FORM_FIELDS;
    $locked[1]['ai_locked'] = true;

    ['completion' => $completion] = roundTurn(
        roundAnswer([roundStepAnswer('approve', ['email_field' => 'b2'])]),
        [
            'form' => ['properties' => $locked],
            'editor' => $locked,
            // Renaming it in the same turn is still refused: the lock is the owner's.
            'operations' => [['action' => 'update', 'ref' => 'b2', 'changed_keys' => ['name'], 'block' => ['type' => 'email', 'core' => ['name' => 'מייל']]]],
        ],
    );

    expect(roundProposal($completion)['steps'][0]['assigned_field_id'])->toBe('client-email')
        ->and($completion->result['properties'])->toBeNull()
        ->and(collect($completion->result['outcomes'])->firstWhere('action', 'update')['reason'])->toBe('locked');
});

it('refuses a question added in the same turn until the form is saved', function () {
    ['completion' => $completion] = roundTurn(
        roundAnswer([roundStepAnswer('approve', ['email_field' => 'new_manager'])]),
        ['operations' => [[
            'action' => 'add', 'after_ref' => 'b2',
            'block' => ['type' => 'email', 'core' => ['ref' => 'new_manager', 'name' => 'אימייל המנהל', 'required' => true]],
        ]]],
    );

    expect(roundProposal($completion))->toBeNull()
        ->and(collect($completion->result['outcomes'])->firstWhere('action', 'set_signing_round'))
        ->toMatchArray(['reason' => 'signing_field_not_saved', 'field' => 'אימייל המנהל']);
});

it('carries no proposal on a turn that only answered a question', function () {
    ['completion' => $completion, 'form' => $form] = roundTurn(
        roundAnswer([roundStepAnswer('sign', ['me' => true])]),
        ['intent' => 'answer'],
    );

    expect(roundProposal($completion))->toBeNull()
        ->and($completion->result['outcomes'][0]['reason'])->toBe('intent_conflict')
        ->and($form->signingSteps()->count())->toBe(0);
});
