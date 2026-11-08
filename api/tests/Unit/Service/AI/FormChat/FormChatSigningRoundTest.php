<?php

use App\Service\AI\FormChat\FormChatEditor;
use App\Service\AI\FormChat\FormChatOwnerWords;
use App\Service\AI\FormChat\FormChatSigningRound;
use App\Service\AI\Prompts\Form\GeneratedFormCapabilities;

/*
 * A signing round requested in the chat becomes a proposal the owner
 * confirms, or a refusal that says why. These pin the rules that decide
 * which, without a database: the job's reading of the round is a plain
 * array, and so is the answer.
 */

const ROUND_FIELDS = [
    ['id' => 'client-name', 'type' => 'text', 'name' => 'שם הלקוח'],
    ['id' => 'client-email', 'type' => 'email', 'name' => 'אימייל הלקוח'],
    ['id' => 'manager-email', 'type' => 'email', 'name' => 'אימייל המנהל'],
];

/** A step as the job reads it from the database. */
function savedRoundStep(int $id, int $order, array $overrides = []): array
{
    return array_replace([
        'id' => $id, 'routing_order' => $order, 'action' => 'approve', 'assignment_mode' => 'fixed',
        'assigned_email' => "person{$id}@example.com", 'assigned_name' => null, 'assigned_field_id' => null,
        'assigned_locale' => null, 'delivery_channel' => 'email', 'assigned_phone' => null,
        'assigned_phone_field_id' => null, 'label' => null, 'can_request_changes' => true,
        'require_identity_verification' => false, 'is_optional' => false, 'reminder_after_hours' => null, 'expires_after_hours' => null,
    ], $overrides);
}

/** One step of the answer: everything null but what is given. */
function askedRoundStep(string $action, array $recipient = []): array
{
    return array_replace(
        ['keep' => null, 'action' => $action, 'me' => false, 'email' => null, 'email_field' => null, 'name' => null, 'label' => null],
        $recipient,
    );
}

function roundOperation(array $steps, bool $enabled = true): array
{
    return ['action' => 'set_signing_round', 'enabled' => $enabled, 'steps' => $steps];
}

/**
 * @param  array<string, mixed>  $context  overrides of the job's reading of the round
 */
function proposeRound(array $operation, array $context = [], string $words = '', array $extraParams = [], array $operations = [], ?array $saved = ROUND_FIELDS, array $editor = ROUND_FIELDS): array
{
    $params = [
        FormChatSigningRound::PARAM_CONTEXT => array_replace([
            'saved' => true, 'form_id' => 7, 'revision' => 3, 'enabled' => false,
            'notify_respondent' => true, 'start_conditions' => null, 'steps' => [],
            'max_steps' => null, 'document_supported' => true, 'owner_email' => 'owner@example.com',
        ], $context),
        FormChatOwnerWords::PARAM_KEY => FormChatOwnerWords::fromTurn($words)->toParam(),
    ] + $extraParams;

    return FormChatSigningRound::propose(
        [$operation],
        $params,
        FormChatEditor::mapRefs($editor),
        $operations,
        $saved === null ? null : ['properties' => $saved],
    );
}

function onlyRoundReason(array $result): ?string
{
    expect($result['proposals'])->toBe([]);

    return $result['outcomes'][0]['reason'] ?? null;
}

it('turns "after the client signs, I sign too, and a copy to the office" into a two-step round', function () {
    $result = proposeRound(roundOperation([
        askedRoundStep('sign', ['me' => true]),
        askedRoundStep('cc', ['email' => 'office@example.com', 'label' => 'משרד']),
    ]), words: 'אחרי שהלקוח חותם גם אני חותם, ותשלחו עותק ל-office@example.com');

    expect($result['outcomes'])->toBe([])
        ->and($result['proposals'])->toHaveCount(1);

    $proposal = $result['proposals'][0];
    expect($proposal['action'])->toBe('set_signing_round')
        ->and($proposal['form_id'])->toBe(7)
        ->and($proposal['enabled'])->toBeTrue()
        ->and($proposal['metered'])->toBeTrue()
        ->and($proposal['basis'])->toBe([
            'revision' => 3, 'enabled' => false, 'notify_respondent' => true, 'start_conditions' => null, 'steps' => [],
        ])
        ->and(array_column($proposal['steps'], 'routing_order'))->toBe([1, 2])
        ->and(array_column($proposal['steps'], 'action'))->toBe(['sign', 'cc'])
        ->and(array_column($proposal['steps'], 'assigned_email'))->toBe(['owner@example.com', 'office@example.com'])
        ->and($proposal['steps'][0]['display']['me'])->toBeTrue()
        ->and($proposal['steps'][0]['id'])->toBeNull()
        ->and($proposal['steps'][1]['label'])->toBe('משרד')
        // A new step starts as the builder starts one: email only, no code.
        ->and($proposal['steps'][1]['delivery_channel'])->toBe('email')
        ->and($proposal['steps'][1]['require_identity_verification'])->toBeFalse()
        ->and($proposal['steps'][1]['can_request_changes'])->toBeTrue();
});

it('routes a step to the address the respondent enters in a saved email question', function () {
    $result = proposeRound(roundOperation([
        askedRoundStep('approve', ['email_field' => 'b3', 'label' => 'מנהל ישיר']),
    ]));

    $step = $result['proposals'][0]['steps'][0];
    expect($step['assignment_mode'])->toBe('from_field')
        ->and($step['assigned_field_id'])->toBe('manager-email')
        ->and($step['assigned_email'])->toBeNull()
        ->and($step['display']['field'])->toBe('אימייל המנהל');
});

it('keeps what a kept step was set up with, and only what the owner changed', function () {
    $current = [
        savedRoundStep(11, 1, [
            'assigned_email' => 'dana@example.com', 'assigned_name' => 'דנה', 'delivery_channel' => 'whatsapp',
            'assigned_phone' => '+972521234567', 'require_identity_verification' => true, 'reminder_after_hours' => 24,
        ]),
    ];

    $result = proposeRound(roundOperation([
        askedRoundStep('sign', ['keep' => 's1']),
        askedRoundStep('cc', ['email' => 'office@example.com']),
    ]), ['steps' => $current, 'enabled' => true], 'ותוסיפו עותק ל-office@example.com');

    $kept = $result['proposals'][0]['steps'][0];
    expect($kept['id'])->toBe(11)
        ->and($kept['action'])->toBe('sign')
        ->and($kept['assigned_email'])->toBe('dana@example.com')
        ->and($kept['assigned_name'])->toBe('דנה')
        ->and($kept['delivery_channel'])->toBe('whatsapp')
        ->and($kept['assigned_phone'])->toBe('+972521234567')
        ->and($kept['require_identity_verification'])->toBeTrue()
        ->and($kept['reminder_after_hours'])->toBe(24)
        ->and($result['proposals'][0]['removed'])->toBe([]);
});

it('gives a step taken over by someone else none of the previous person\'s phone or channel', function () {
    $current = [savedRoundStep(11, 1, [
        'assigned_email' => 'dana@example.com', 'delivery_channel' => 'whatsapp', 'assigned_phone' => '+972521234567',
        'assigned_locale' => 'en', 'reminder_after_hours' => 24,
    ])];

    $result = proposeRound(roundOperation([
        askedRoundStep('approve', ['keep' => 's1', 'email' => 'yossi@example.com', 'name' => 'יוסי']),
    ]), ['steps' => $current, 'enabled' => true], 'במקום דנה, יוסי: yossi@example.com');

    $step = $result['proposals'][0]['steps'][0];
    expect($step['id'])->toBe(11)
        ->and($step['assigned_email'])->toBe('yossi@example.com')
        ->and($step['assigned_name'])->toBe('יוסי')
        ->and($step['delivery_channel'])->toBe('email')
        ->and($step['assigned_phone'])->toBeNull()
        ->and($step['assigned_locale'])->toBeNull()
        // What belongs to the role, not the person, stays.
        ->and($step['reminder_after_hours'])->toBe(24);
});

it('keeps an optional step optional when the round is rewritten, and says so on the card', function () {
    $current = [
        savedRoundStep(11, 1, ['action' => 'sign']),
        savedRoundStep(12, 2, [
            'action' => 'sign', 'assignment_mode' => 'from_field', 'assigned_email' => null,
            'assigned_field_id' => 'manager-email', 'is_optional' => true,
        ]),
    ];

    $result = proposeRound(roundOperation([
        askedRoundStep('sign', ['keep' => 's2']),
        askedRoundStep('approve', ['keep' => 's1']),
    ]), ['steps' => $current, 'enabled' => true]);

    [$optional, $required] = $result['proposals'][0]['steps'];
    expect($optional['id'])->toBe(12)
        ->and($optional['is_optional'])->toBeTrue()
        ->and($optional['display']['optional'])->toBeTrue()
        ->and($required['is_optional'])->toBeFalse()
        ->and($required['display']['optional'])->toBeFalse();
});

it('never carries "optional" over to the next person a step goes to', function () {
    $current = [
        savedRoundStep(11, 1, ['action' => 'sign']),
        savedRoundStep(12, 2, [
            'assignment_mode' => 'from_field', 'assigned_email' => null,
            'assigned_field_id' => 'manager-email', 'is_optional' => true,
        ]),
    ];

    $result = proposeRound(roundOperation([
        askedRoundStep('sign', ['keep' => 's1']),
        askedRoundStep('approve', ['keep' => 's2', 'email_field' => 'b2']),
        askedRoundStep('approve', ['email_field' => 'b3']),
    ]), ['steps' => $current, 'enabled' => true]);

    $steps = $result['proposals'][0]['steps'];
    expect($steps[1]['id'])->toBe(12)
        ->and($steps[1]['assigned_field_id'])->toBe('client-email')
        ->and($steps[1]['is_optional'])->toBeFalse()
        // A step the chat adds is required, as the builder's own "הוספת שלב" makes it.
        ->and($steps[2]['id'])->toBeNull()
        ->and($steps[2]['is_optional'])->toBeFalse();
});

it('tells the model which steps are optional', function () {
    $listing = FormChatSigningRound::promptListing([
        FormChatSigningRound::PARAM_CONTEXT => [
            'saved' => true, 'form_id' => 7, 'enabled' => true, 'max_steps' => null,
            'owner_email' => 'owner@example.com', 'document_supported' => true,
            'steps' => [
                savedRoundStep(11, 1, ['action' => 'sign']),
                savedRoundStep(12, 2, ['action' => 'sign', 'assignment_mode' => 'from_field', 'assigned_email' => null, 'assigned_field_id' => 'manager-email', 'is_optional' => true]),
            ],
        ],
    ], FormChatEditor::mapRefs(ROUND_FIELDS));

    expect($listing)->toContain('- s2: sign — the address answered in b3 — optional: skipped when that answer is left blank')
        ->not->toContain('- s1: sign — <person11@example.com> — optional');
});

it('treats someone already in the round, written out again, as the same step', function () {
    $current = [savedRoundStep(11, 1, ['assigned_email' => 'dana@example.com', 'reminder_after_hours' => 48])];

    $result = proposeRound(roundOperation([
        askedRoundStep('sign', ['email' => 'Dana@Example.com']),
        askedRoundStep('cc', ['me' => true]),
    ]), ['steps' => $current, 'enabled' => true], 'ותשלחו גם לי עותק');

    expect($result['proposals'][0]['steps'][0]['id'])->toBe(11)
        ->and($result['proposals'][0]['steps'][0]['reminder_after_hours'])->toBe(48)
        ->and($result['proposals'][0]['removed'])->toBe([]);
});

it('lists the steps a proposal removes, so the card can say who leaves the round', function () {
    $current = [
        savedRoundStep(11, 1, ['assigned_email' => 'dana@example.com']),
        savedRoundStep(12, 2, ['assigned_email' => 'yossi@example.com', 'action' => 'cc']),
    ];

    $result = proposeRound(roundOperation([askedRoundStep('approve', ['keep' => 's1'])]), ['steps' => $current, 'enabled' => true]);

    expect($result['proposals'][0]['removed'])->toHaveCount(1)
        ->and($result['proposals'][0]['removed'][0]['email'])->toBe('yossi@example.com')
        ->and($result['proposals'][0]['basis']['steps'])->toBe($current);
});

it('switches a round off without losing its steps', function () {
    $current = [savedRoundStep(11, 1)];

    $proposal = proposeRound(
        roundOperation([askedRoundStep('approve', ['keep' => 's1'])], false),
        ['steps' => $current, 'enabled' => true],
    )['proposals'][0];

    expect($proposal['enabled'])->toBeFalse()
        ->and($proposal['metered'])->toBeFalse()
        ->and($proposal['steps'][0]['id'])->toBe(11);
});

it('reports the round it already is as no change, with nothing to confirm', function () {
    $current = [savedRoundStep(11, 1, ['assigned_email' => 'dana@example.com', 'action' => 'sign'])];

    $result = proposeRound(
        roundOperation([askedRoundStep('sign', ['keep' => 's1'])]),
        ['steps' => $current, 'enabled' => true],
    );

    expect($result['proposals'])->toBe([])
        ->and($result['outcomes'][0])->toMatchArray([
            'action' => 'set_signing_round', 'status' => 'no_change', 'reason' => 'signing_round_unchanged',
        ]);
});

it('refuses an address the owner did not write, even one that would have been right', function (string $words) {
    $result = proposeRound(roundOperation([askedRoundStep('approve', ['email' => 'dana@example.com'])]), words: $words);

    expect(onlyRoundReason($result))->toBe('unvouched_recipient')
        ->and($result['outcomes'][0]['value'])->toBe('dana@example.com');
})->with([
    'a name only' => ['תוסיפו את דנה מהמשרד לאישור'],
    'a longer address' => ['תוסיפו את yodana@example.com לאישור'],
    'a longer domain' => ['תוסיפו את dana@example.com.cy לאישור'],
]);

it('accepts the owner\'s address, and one already in the round, without their being typed', function () {
    $current = [savedRoundStep(11, 1, ['assigned_email' => 'dana@example.com'])];

    $result = proposeRound(roundOperation([
        askedRoundStep('cc', ['email' => 'owner@example.com']),
        askedRoundStep('approve', ['keep' => 's1', 'email' => 'dana@example.com']),
    ]), ['steps' => $current, 'enabled' => true]);

    expect($result['outcomes'])->toBe([])
        ->and(array_column($result['proposals'][0]['steps'], 'assigned_email'))->toBe(['owner@example.com', 'dana@example.com']);
});

it('refuses a malformed address, and a new step with nobody to send it to', function (array $recipient, string $reason) {
    expect(onlyRoundReason(proposeRound(roundOperation([askedRoundStep('approve', $recipient)]), words: 'not-an-address')))->toBe($reason);
})->with([
    'malformed' => [['email' => 'not-an-address'], 'signing_invalid_email'],
    'nobody' => [[], 'signing_no_recipient'],
    'two at once' => [['me' => true, 'email' => 'owner@example.com'], 'invalid_operation'],
]);

it('refuses a step for a question that is not saved yet, or is not an email question', function (string $ref, array $operations, string $reason, string $field) {
    $editor = [...ROUND_FIELDS, ['id' => 'new-email', 'type' => 'email', 'name' => 'אימייל נוסף']];

    $result = proposeRound(
        roundOperation([askedRoundStep('approve', ['email_field' => $ref])]),
        operations: $operations,
        editor: $editor,
    );

    expect(onlyRoundReason($result))->toBe($reason)
        ->and($result['outcomes'][0]['field'])->toBe($field);
})->with([
    'in the editor only' => ['b4', [], 'signing_field_not_saved', 'אימייל נוסף'],
    'added in this turn' => ['n1', [['action' => 'add', 'block' => ['type' => 'email', 'core' => ['ref' => 'n1', 'name' => 'אימייל המאשר']]]], 'signing_field_not_saved', 'אימייל המאשר'],
    'not an email question' => ['b1', [], 'signing_field_not_email', 'שם הלקוח'],
]);

it('does not touch a locked question it routes by, it only reads it', function () {
    $editor = ROUND_FIELDS;
    $editor[2]['ai_locked'] = true;

    $result = proposeRound(
        roundOperation([askedRoundStep('approve', ['email_field' => 'b3'])]),
        saved: $editor,
        editor: $editor,
    );

    expect($result['outcomes'])->toBe([])
        ->and($result['proposals'][0]['steps'][0]['assigned_field_id'])->toBe('manager-email');
});

it('refuses a form never saved, before anything else', function () {
    $result = proposeRound(roundOperation([askedRoundStep('sign', ['me' => true])]), ['saved' => false], saved: null);

    expect(onlyRoundReason($result))->toBe('signing_form_not_saved');
});

it('refuses past the plan\'s participant cap, and names the cap', function () {
    $steps = array_map(fn (int $i) => askedRoundStep('cc', ['email' => "p{$i}@example.com"]), range(1, 4));
    $words = implode(' ', array_map(fn (int $i) => "p{$i}@example.com", range(1, 4)));

    $caps = [['tier' => 'lite', 'cap' => 3], ['tier' => 'basic', 'cap' => 10], ['tier' => 'pro', 'cap' => null]];

    $result = proposeRound(roundOperation([askedRoundStep('sign', ['me' => true]), ...$steps]), ['max_steps' => 2, 'upgrade_caps' => $caps], $words);

    // Five participants: Lite takes three, so the first plan to take them is Basic.
    expect(onlyRoundReason($result))->toBe('signing_step_limit')
        ->and($result['outcomes'][0]['value'])->toBe('2')
        ->and($result['outcomes'][0]['field'])->toBe('basic');
});

it('refuses more than twenty participants on any plan', function () {
    $steps = array_map(fn (int $i) => askedRoundStep('cc', ['email' => "p{$i}@example.com"]), range(1, 21));
    $words = implode(' ', array_map(fn (int $i) => "p{$i}@example.com", range(1, 21)));

    $result = proposeRound(roundOperation($steps), words: $words);

    expect(onlyRoundReason($result))->toBe('signing_too_many_steps')
        ->and($result['outcomes'][0]['value'])->toBe('20');
});

it('refuses on a plan without signing rounds', function () {
    $result = proposeRound(
        roundOperation([askedRoundStep('sign', ['me' => true])]),
        extraParams: [GeneratedFormCapabilities::PARAM_KEY => ['signing_flows' => false]],
    );

    expect(onlyRoundReason($result))->toBe('capability_unavailable');
});

it('refuses a round of nothing but copies, and a step key the round does not have', function (array $operation, string $reason) {
    expect(onlyRoundReason(proposeRound($operation, ['steps' => [savedRoundStep(11, 1)], 'enabled' => true], 'office@example.com')))->toBe($reason);
})->with([
    'copies only' => [roundOperation([askedRoundStep('cc', ['email' => 'office@example.com'])]), 'signing_needs_actionable'],
    'switched on with no steps' => [roundOperation([]), 'signing_needs_actionable'],
    'unknown key' => [roundOperation([askedRoundStep('approve', ['keep' => 's4'])]), 'signing_unknown_step'],
    'one step kept twice' => [roundOperation([askedRoundStep('approve', ['keep' => 's1']), askedRoundStep('sign', ['keep' => 's1'])]), 'signing_unknown_step'],
]);

it('leaves a round with steps side by side to the builder', function () {
    $current = [savedRoundStep(11, 1), savedRoundStep(12, 1)];

    expect(onlyRoundReason(proposeRound(
        roundOperation([askedRoundStep('approve', ['keep' => 's1'])]),
        ['steps' => $current, 'enabled' => true],
    )))->toBe('signing_round_parallel');
});

it('refuses a signature on a form declared a will', function () {
    expect(onlyRoundReason(proposeRound(
        roundOperation([askedRoundStep('sign', ['me' => true])]),
        ['document_supported' => false],
    )))->toBe('signing_document_unsupported');
});

it('takes one round per answer and refuses a second', function () {
    $params = [
        FormChatSigningRound::PARAM_CONTEXT => [
            'saved' => true, 'form_id' => 7, 'revision' => 3, 'enabled' => false, 'steps' => [],
            'max_steps' => null, 'document_supported' => true, 'owner_email' => 'owner@example.com',
        ],
    ];
    $one = roundOperation([askedRoundStep('sign', ['me' => true])]);

    $result = FormChatSigningRound::propose([$one, $one], $params, FormChatEditor::mapRefs(ROUND_FIELDS), [], ['properties' => ROUND_FIELDS]);

    expect($result['proposals'])->toHaveCount(1)
        ->and($result['outcomes'][0])->toMatchArray(['operation_index' => 1, 'reason' => 'conflicting_operations']);
});

it('shows the model the round under the keys it keeps steps by, and what the plan allows', function () {
    $listing = FormChatSigningRound::promptListing([
        FormChatSigningRound::PARAM_CONTEXT => [
            'saved' => true, 'form_id' => 7, 'enabled' => true, 'max_steps' => 3,
            'owner_email' => 'owner@example.com', 'document_supported' => true,
            'steps' => [
                savedRoundStep(11, 1, ['action' => 'sign', 'assigned_email' => 'owner@example.com']),
                savedRoundStep(12, 2, ['action' => 'cc', 'assignment_mode' => 'from_field', 'assigned_email' => null, 'assigned_field_id' => 'manager-email', 'label' => 'מנהל']),
            ],
        ],
    ], FormChatEditor::mapRefs(ROUND_FIELDS));

    expect($listing)->toContain('Signing round ON, 2 step(s)')
        ->toContain('- s1: sign — <owner@example.com> (the owner\'s own address)')
        ->toContain('- s2: cc — the address answered in b3 — step title "מנהל"')
        ->toContain('allows in one round: 3');

    expect(FormChatSigningRound::promptListing([], []))->toContain('never been saved');
});
