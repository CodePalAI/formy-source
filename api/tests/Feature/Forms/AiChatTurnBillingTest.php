<?php

use App\Jobs\Form\GenerateAiFormChat;
use App\Models\Forms\AI\AiFormCompletion;
use App\Service\AI\FormChat\FormChatEditor;
use App\Service\AI\FormChat\FormChatResult;
use App\Service\Plans\PlanPolicy;

/*
|--------------------------------------------------------------------------
| What a conversational turn is allowed to cost
|--------------------------------------------------------------------------
|
| The allowance is sold as edits to a form. These tests hold it to that.
|
| The case they were written from is unpleasant to read. An owner asked, four
| messages running, where the id of a field lives in the interface. The
| assistant was under instructions not to explain the interface, so it answered
| around the question every time — and every time, the message was charged. The
| customer paid four times to be told, incorrectly, that a setting they were
| looking straight at existed somewhere else.
|
| A turn that changes no block and proposes no form-level change leaves the
| form byte-for-byte as it was. Whatever it wrote back, it did not spend an
| edit, and it is not charged for one.
|
*/

it('refunds a turn that only answered a question', function () {
    $user = $this->actingAsTierUser('lite');

    PlanPolicy::assertCanGenerateAi($user);
    expect(PlanPolicy::aiGenerationsUsed($user->fresh()))->toBe(1);

    $completion = AiFormCompletion::create([
        'user_id' => $user->id,
        'form_prompt' => 'איפה מוצאים את מזהה השדה?',
        'status' => AiFormCompletion::STATUS_PENDING,
        'ip' => '127.0.0.1',
    ]);

    $job = new class ($completion) extends GenerateAiFormChat {
        public function refundNothing(array $changes, array $proposals): void
        {
            $this->refundIfNothingHappened($changes, $proposals);
        }
    };

    $job->refundNothing([], []);

    expect(PlanPolicy::aiGenerationsUsed($user->fresh()))->toBe(0);
});

it('still charges a turn that changed a block', function () {
    $user = $this->actingAsTierUser('lite');

    PlanPolicy::assertCanGenerateAi($user);

    $completion = AiFormCompletion::create([
        'user_id' => $user->id,
        'form_prompt' => 'שנה את הכותרת',
        'status' => AiFormCompletion::STATUS_PENDING,
        'ip' => '127.0.0.1',
    ]);

    $job = new class ($completion) extends GenerateAiFormChat {
        public function refundNothing(array $changes, array $proposals): void
        {
            $this->refundIfNothingHappened($changes, $proposals);
        }
    };

    $job->refundNothing([['type' => 'updated', 'id' => 'a', 'name' => 'שם']], []);

    expect(PlanPolicy::aiGenerationsUsed($user->fresh()))->toBe(1);
});

it('still charges a turn that is waiting on the owner to decide', function () {
    // A proposal is work that was done and held back, not work that was not
    // done. Refunding it would make every held change free.
    $user = $this->actingAsTierUser('lite');

    PlanPolicy::assertCanGenerateAi($user);

    $completion = AiFormCompletion::create([
        'user_id' => $user->id,
        'form_prompt' => 'הפוך את הטופס למצב ממוקד',
        'status' => AiFormCompletion::STATUS_PENDING,
        'ip' => '127.0.0.1',
    ]);

    $job = new class ($completion) extends GenerateAiFormChat {
        public function refundNothing(array $changes, array $proposals): void
        {
            $this->refundIfNothingHappened($changes, $proposals);
        }
    };

    $job->refundNothing([], [['type' => 'style', 'style' => 'focused']]);

    expect(PlanPolicy::aiGenerationsUsed($user->fresh()))->toBe(1);
});

it('stops giving turns back once the month has had its share', function () {
    // The refund is a real cost: every one of these turns is a model call we
    // paid a provider for. Uncapped, "ask questions, never get charged" is a
    // free chat channel funded by us, and the allowance stops meaning anything.
    $user = $this->actingAsTierUser('lite');

    // A month that has already had its refunds.
    for ($i = 0; $i < 6; $i++) {
        AiFormCompletion::create([
            'user_id' => $user->id,
            'form_prompt' => "question $i",
            'status' => AiFormCompletion::STATUS_COMPLETED,
            'ip' => '127.0.0.1',
        ])->forceFill([
            'refunded_at' => now(),
            'refund_reason' => AiFormCompletion::REFUND_REASON_NO_CHANGE,
        ])->save();
    }

    PlanPolicy::assertCanGenerateAi($user);
    expect(PlanPolicy::aiGenerationsUsed($user->fresh()))->toBe(1);

    $completion = AiFormCompletion::create([
        'user_id' => $user->id,
        'form_prompt' => 'ועוד שאלה',
        'status' => AiFormCompletion::STATUS_PENDING,
        'ip' => '127.0.0.1',
    ]);

    (new class ($completion) extends GenerateAiFormChat {
        public function refundNothing(array $changes, array $proposals): void
        {
            $this->refundIfNothingHappened($changes, $proposals);
        }
    })->refundNothing([], []);

    expect(PlanPolicy::aiGenerationsUsed($user->fresh()))->toBe(1)
        ->and($completion->fresh()->refunded_at)->toBeNull();
});

it('does not give the same turn back twice when the job is retried', function () {
    // The guard used to be a property on the job object. A retried job is a new
    // object, so the guard reset and one generation was credited again — a leak
    // that only appears under queue failures, where nobody is looking.
    $user = $this->actingAsTierUser('lite');

    PlanPolicy::assertCanGenerateAi($user);

    $completion = AiFormCompletion::create([
        'user_id' => $user->id,
        'form_prompt' => 'שאלה',
        'status' => AiFormCompletion::STATUS_PENDING,
        'ip' => '127.0.0.1',
    ]);

    $probe = fn (AiFormCompletion $c) => new class ($c) extends GenerateAiFormChat {
        public function refundNothing(array $changes, array $proposals): void
        {
            $this->refundIfNothingHappened($changes, $proposals);
        }
    };

    $probe($completion)->refundNothing([], []);
    // A fresh instance, as a retry would build.
    $probe($completion->fresh())->refundNothing([], []);

    expect(PlanPolicy::aiGenerationsUsed($user->fresh()))->toBe(0);
});

it('records why a turn was given back', function () {
    // The two refunds are not interchangeable, and a row that only says "given
    // back" cannot answer a customer asking why, or tell us how often the
    // assistant is failing to do anything.
    $user = $this->actingAsTierUser('lite');

    PlanPolicy::assertCanGenerateAi($user);

    $completion = AiFormCompletion::create([
        'user_id' => $user->id,
        'form_prompt' => 'איפה מוצאים את מזהה השדה?',
        'status' => AiFormCompletion::STATUS_PENDING,
        'ip' => '127.0.0.1',
    ]);

    (new class ($completion) extends GenerateAiFormChat {
        public function refundNothing(array $changes, array $proposals): void
        {
            $this->refundIfNothingHappened($changes, $proposals);
        }
    })->refundNothing([], []);

    expect($completion->fresh()->refund_reason)->toBe(AiFormCompletion::REFUND_REASON_NO_CHANGE);
});

it('does not spend the owner\'s free questions on our own outages', function () {
    // The regression this file exists to prevent, in its second form. The cap
    // counted every refund, and a failed generation is refunded too — so a bad
    // afternoon on the provider's side filled the owner's allowance of free
    // questions, and the next thing they asked was charged. They would be
    // paying, without being told, for us being broken.
    $user = $this->actingAsTierUser('lite');

    // A month of nothing but our own failures.
    for ($i = 0; $i < 6; $i++) {
        AiFormCompletion::create([
            'user_id' => $user->id,
            'form_prompt' => "failed $i",
            'status' => AiFormCompletion::STATUS_COMPLETED,
            'ip' => '127.0.0.1',
        ])->forceFill([
            'refunded_at' => now(),
            'refund_reason' => AiFormCompletion::REFUND_REASON_FAILURE,
        ])->save();
    }

    PlanPolicy::assertCanGenerateAi($user);
    expect(PlanPolicy::aiGenerationsUsed($user->fresh()))->toBe(1);

    $completion = AiFormCompletion::create([
        'user_id' => $user->id,
        'form_prompt' => 'ועכשיו שאלה אמיתית',
        'status' => AiFormCompletion::STATUS_PENDING,
        'ip' => '127.0.0.1',
    ]);

    (new class ($completion) extends GenerateAiFormChat {
        public function refundNothing(array $changes, array $proposals): void
        {
            $this->refundIfNothingHappened($changes, $proposals);
        }
    })->refundNothing([], []);

    expect(PlanPolicy::aiGenerationsUsed($user->fresh()))->toBe(0)
        ->and($completion->fresh()->refund_reason)->toBe(AiFormCompletion::REFUND_REASON_NO_CHANGE);
});

it('gives a failed generation back once, whichever hook gets there first', function () {
    // `onError()` is reachable from the catch inside handle() and again from
    // Laravel's failed() hook. Both call this. Exactly one may credit.
    $user = $this->actingAsTierUser('lite');

    PlanPolicy::assertCanGenerateAi($user);
    expect(PlanPolicy::aiGenerationsUsed($user->fresh()))->toBe(1);

    $completion = AiFormCompletion::create([
        'user_id' => $user->id,
        'form_prompt' => 'צור טופס',
        'status' => AiFormCompletion::STATUS_PROCESSING,
        'ip' => '127.0.0.1',
    ]);

    $probe = fn (AiFormCompletion $c) => new class ($c) extends GenerateAiFormChat {
        public function refundFailure(): void
        {
            $this->refundFailedGeneration();
        }
    };

    $probe($completion)->refundFailure();
    $probe($completion->fresh())->refundFailure();

    expect(PlanPolicy::aiGenerationsUsed($user->fresh()))->toBe(0)
        ->and($completion->fresh()->refund_reason)->toBe(AiFormCompletion::REFUND_REASON_FAILURE);
});

/*
| The chat tells the author, in words, that a failed turn was not counted
| against their quota. That sentence is only true because `onError()` refunds
| *before* it writes STATUS_FAILED: `refundFailedGeneration()` returns early on
| an already-failed completion, so the two statements are order-dependent and
| swapping them would stop every refund silently while the interface kept
| promising one. The test above exercises the refund directly and would not
| notice. This one goes in through the public failure hook, which is the path a
| provider outage actually takes.
*/
it('gives the turn back before it writes the failure down', function () {
    $user = $this->actingAsTierUser('lite');

    PlanPolicy::assertCanGenerateAi($user);
    expect(PlanPolicy::aiGenerationsUsed($user->fresh()))->toBe(1);

    $completion = AiFormCompletion::create([
        'user_id' => $user->id,
        'form_prompt' => 'הוסף בלוק טקסט עם תנאי התשלום',
        'status' => AiFormCompletion::STATUS_PROCESSING,
        'ip' => '127.0.0.1',
    ]);

    (new GenerateAiFormChat($completion))->failed(new \RuntimeException('provider rejected the schema'));

    expect(PlanPolicy::aiGenerationsUsed($user->fresh()))->toBe(0)
        ->and($completion->fresh()->status)->toBe(AiFormCompletion::STATUS_FAILED)
        ->and($completion->fresh()->refund_reason)->toBe(AiFormCompletion::REFUND_REASON_FAILURE);
});

/*
| A turn is not allowed to *claim* work it did not do either. The same
| conversation ends with the owner writing "אבל לא הוספת את מה שביקשתי" — but
| you didn't add what I asked for — because the summary said otherwise.
*/

function summariseTurn(string $summary, array $operations, array $changes, array $proposals): string
{
    $outcomes = array_map(static fn (array $change): array => [
        'status' => FormChatEditor::touchedTheForm([$change]) ? 'applied' : 'rejected',
        'reason' => FormChatEditor::touchedTheForm([$change]) ? null : $change['type'],
    ], $changes);
    if ($operations !== [] && $outcomes === [] && $proposals === []) {
        $outcomes[] = ['status' => 'rejected', 'reason' => 'invalid_block'];
    }
    $intent = $operations !== [] || $changes !== [] || $proposals !== [] ? 'edit' : 'answer';
    $execution = FormChatResult::execution($outcomes, FormChatEditor::touchedTheForm($changes), $proposals !== [], $intent);

    return FormChatResult::summary($execution, $summary, $intent);
}

it('says the form did not change when every requested edit was dropped', function () {
    $summary = summariseTurn(
        'הוספתי בלוק טקסט עם תנאי התשלום לפני אזור תנאי השירות.',
        [['action' => 'add', 'block' => ['type' => 'nf-text']]],
        [],
        []
    );

    expect($summary)
        ->not->toContain('הוספתי בלוק טקסט')
        ->toBe(trans('messages.ai_form_chat.outcome_blocked'));
});

it('leaves an answer to a question exactly as written', function () {
    // No operations were requested, so nothing was dropped and there is
    // nothing to correct. Appending a warning here would turn every honest
    // answer into a false alarm.
    $summary = summariseTurn('מזהה השדה מופיע בהגדרות השדה.', [], [], []);

    expect($summary)->toBe('מזהה השדה מופיע בהגדרות השדה.');
});

it('reports a locked refusal from the executor rather than trusting model prose', function () {
    $summary = summariseTurn(
        'השארתי את אזור תנאי השירות כמו שהוא.',
        [['action' => 'update', 'ref' => 'b3']],
        [['type' => FormChatEditor::CHANGE_REFUSED, 'ref' => 'b3']],
        []
    );

    expect($summary)->toBe(trans('messages.ai_form_chat.outcome_blocked'));
});

it('leaves a turn that only proposed a form-level change alone', function () {
    $summary = summariseTurn(
        'כדי לעבור לרציף צריך את האישור שלכם.',
        [['action' => 'update', 'ref' => 'b1']],
        [],
        [['action' => 'set_presentation_style']]
    );

    expect($summary)->toBe(trans('messages.ai_form_chat.outcome_pending_confirmation'));
});

/*
| A rename the column cannot hold is the same false success in different
| clothes: the summary is written before anything is applied, so a turn whose
| only act was proposing a 300-character name would announce the new name and
| leave the old one on screen.
*/

it('says the form did not change when the only thing asked for was an impossible name', function () {
    $summary = summariseTurn(
        'שיניתי את שם הטופס.',
        [],
        [['type' => FormChatEditor::CHANGE_RENAME_TOO_LONG, 'name' => str_repeat('א', 300)]],
        []
    );

    expect($summary)
        ->not->toContain('שיניתי את שם הטופס.')
        ->toBe(trans('messages.ai_form_chat.outcome_blocked'));
});

it('leaves a turn that renamed the form alone', function () {
    // The rename really happened, so there is nothing to correct.
    $summary = summariseTurn(
        'שיניתי את שם הטופס.',
        [],
        [['type' => FormChatEditor::CHANGE_RENAMED, 'name' => 'אישור התקשרות']],
        []
    );

    expect($summary)->toBe(trans('messages.ai_form_chat.outcome_changed'));
});

it('reports a partial result when blocks changed but the rename was rejected', function () {
    // The blocks really changed, so "the form did not change" would be false.
    // The rejected name is reported on its own line in the change list.
    $summary = summariseTurn(
        'הוספתי את בלוק תנאי התשלום.',
        [['action' => 'add', 'block' => ['type' => 'nf-text']]],
        [
            ['type' => FormChatEditor::CHANGE_ADDED, 'name' => 'תנאי תשלום'],
            ['type' => FormChatEditor::CHANGE_RENAME_TOO_LONG, 'name' => str_repeat('א', 300)],
        ],
        []
    );

    expect($summary)->toBe(trans('messages.ai_form_chat.outcome_partial'));
});

/*
| Applying a name and describing it are one decision, so they cannot disagree.
*/

it('pairs an applied name with the line that reports it', function () {
    $outcome = FormChatEditor::renameOutcome('אישור התקשרות', ['form_title' => 'טופס ללא שם']);

    expect($outcome['applied'])->toBe('אישור התקשרות')
        ->and($outcome['change'])->toBe([
            'type' => FormChatEditor::CHANGE_RENAMED,
            'name' => 'אישור התקשרות',
        ]);
});

it('reports a rejected name without applying it', function () {
    $tooLong = str_repeat('א', FormChatEditor::MAX_TITLE_LENGTH + 1);

    $outcome = FormChatEditor::renameOutcome($tooLong, ['form_title' => 'טופס ללא שם']);

    expect($outcome['applied'])->toBeNull()
        ->and($outcome['change']['type'])->toBe(FormChatEditor::CHANGE_RENAME_TOO_LONG);
});

it('says nothing at all when no rename was asked for', function () {
    // Including the case that looks like a rename and is not: the name the
    // form already has. Nothing changed, so there is nothing to report.
    expect(FormChatEditor::renameOutcome(null, ['form_title' => 'טופס']))
        ->toBe(['applied' => null, 'change' => null]);

    expect(FormChatEditor::renameOutcome('טופס', ['form_title' => 'טופס']))
        ->toBe(['applied' => null, 'change' => null]);
});
