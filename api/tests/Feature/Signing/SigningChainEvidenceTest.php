<?php

use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Services\Signature\SignatureEvidenceBuilder;
use App\Services\Signing\SigningChainEvidence;
use App\Services\Signing\SigningEvidenceKey;
use App\Services\Signing\SigningFlowService;

/*
|--------------------------------------------------------------------------
| Proving the record was not altered afterwards
|--------------------------------------------------------------------------
|
| "That was changed after I approved it" is the claim a dispute actually
| turns on, and it is the one claim a signature product has to be able to
| answer. Without a chain, a certificate is an assertion by our own database:
| anyone with write access could rewrite a decision, a signature or a
| timestamp and nothing would disagree with them.
|
| Every test below tampers with something a forger would realistically want
| to change, and checks that we notice.
|
*/

beforeEach(function () {
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
        'signing.evidence_secret' => 'base64:' . base64_encode(str_repeat('e', 32)),
        'signing.evidence_previous_secrets' => [],
    ]);

    $this->owner = $this->actingAsUser($this->createProUser());
    $this->workspace = $this->createUserWorkspace($this->owner);
    $this->form = $this->createForm($this->owner, $this->workspace, [
        'properties' => [['id' => 'amount', 'name' => 'Amount', 'type' => 'text']],
    ]);
    $this->form->update(['signing_flow_enabled' => true]);

    FormSigningStep::factory()->forForm($this->form)->atOrder(1)
        ->create(['assigned_email' => 'manager@example.com', 'action' => FormSigningStep::ACTION_SIGN]);
    FormSigningStep::factory()->forForm($this->form)->atOrder(2)
        ->create(['assigned_email' => 'director@example.com', 'action' => FormSigningStep::ACTION_APPROVE]);

    $this->submission = $this->form->submissions()->create([
        'data' => ['amount' => '10,000'],
        'status' => 'completed',
        'is_signed' => true,
        'meta' => ['signature_evidence' => ['audit_trail' => ['chain_tip' => str_repeat('a', 64)]]],
    ]);

    SigningFlowService::make()->initiate($this->submission, $this->form->fresh());
    $this->submission->refresh();

    $this->actingAsGuest();
});

function decide(int $order, string $decision, ?string $signature = null): void
{
    // Scoped to the live revision: after a send-back round there are two rows
    // at each order, and the superseded one has no usable link.
    $submission = test()->submission->fresh();
    $participant = $submission->participants()
        ->where('revision', $submission->revision)
        ->where('routing_order', $order)
        ->first();
    $token = SigningFlowService::make()->issueTokenFor($participant);

    test()->postJson(route('signing.submit', $token), array_filter([
        'decision' => $decision,
        'signature' => $signature,
        'consent' => $signature === null ? null : ['accepted' => true, 'disclosure_version' => 'v1'],
    ]))->assertOk();
}

function signWholeChain(): void
{
    decide(1, FormSubmissionParticipant::DECISION_APPROVED, 'data:image/png;base64,iVBORw0KGgo=');
    decide(2, FormSubmissionParticipant::DECISION_APPROVED);
}

function reviewChainDocument(): array
{
    $reviewed = test()->getJson(route('open.forms.submissions.show', [
        test()->form->id, test()->submission->id,
    ]))->assertOk()->json('data');

    return [
        'expected_form_revision' => $reviewed['form_revision'],
        'expected_submission_revision' => $reviewed['submission_revision'],
    ];
}

/**
 * Reproduce the pre-key-ID wire format independently of the current signer.
 */
function useLegacySigningChain(FormSubmission $submission, string $secret, int $fromSequence = 1): void
{
    $canonicalize = function (array &$value) use (&$canonicalize): void {
        foreach ($value as &$child) {
            if (is_array($child)) {
                $canonicalize($child);
            }
        }
        unset($child);
        ksort($value);
    };
    $tip = SigningChainEvidence::anchor($submission);
    $participants = SigningChainEvidence::chained($submission);
    foreach ($participants as $participant) {
        if ($participant->evidence_seq < $fromSequence) {
            $tip = $participant->evidence_chain_tip;
            continue;
        }
        $payload = [
            'seq' => (int) $participant->evidence_seq,
            'participant_id' => (int) $participant->id,
            'submission_id' => (int) $participant->form_submission_id,
            'revision' => (int) $participant->revision,
            'routing_order' => (int) $participant->routing_order,
            'email' => (string) $participant->email,
            'name' => $participant->name,
            'action' => (string) $participant->action,
            'decision' => (string) $participant->decision,
            'decided_at' => optional($participant->completed_at)->toIso8601String(),
            'comment' => $participant->decision_comment,
            'content_hash' => $participant->content_hash,
            'signature_hash' => $participant->signature === null ? null : hash('sha256', $participant->signature),
            'consent' => $participant->meta['consent'] ?? null,
            'decided_ip' => $participant->meta['decided_ip'] ?? null,
        ];
        $canonicalize($payload);
        $tip = hash_hmac('sha256', $tip . json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), $secret);
        $meta = $participant->meta ?? [];
        unset($meta['evidence_key_id']);
        $participant->forceFill(['meta' => $meta, 'evidence_chain_tip' => $tip])->saveQuietly();
    }

    $heads = $submission->evidence_chain_heads ?? [];
    $heads[(string) $submission->revision] = [
        'tip' => $tip,
        'count' => $participants->count(),
        'seal' => hash_hmac('sha256', $submission->id . ':' . $submission->revision . ':' . $participants->count() . ':' . $tip, $secret),
    ];
    $submission->forceFill(['evidence_chain_heads' => $heads])->saveQuietly();
}

it('reads historical app-key-derived chains even without a current evidence key', function () {
    signWholeChain();
    useLegacySigningChain(
        $this->submission->fresh(),
        hash('sha256', 'formy-signing-evidence:' . config('app.key'))
    );
    config(['signing.evidence_secret' => null]);

    expect(SigningChainEvidence::verify($this->submission->fresh()))
        ->toMatchArray(['intact' => true, 'checked' => 2]);
});

it('reads historical explicit-secret chains using the rotation keyring', function () {
    signWholeChain();
    $oldSecret = 'historically-short-secret';
    useLegacySigningChain($this->submission->fresh(), $oldSecret);
    config(['signing.evidence_previous_secrets' => [$oldSecret]]);

    expect(SigningChainEvidence::verify($this->submission->fresh())['intact'])->toBeTrue();
});

it('appends to a legacy chain using the current key without rewriting history', function () {
    decide(1, FormSubmissionParticipant::DECISION_APPROVED, 'data:image/png;base64,iVBORw0KGgo=');
    useLegacySigningChain(
        $this->submission->fresh(),
        hash('sha256', 'formy-signing-evidence:' . config('app.key'))
    );
    $manager = $this->submission->fresh()->participants()->where('routing_order', 1)->first();
    $legacyTip = $manager->evidence_chain_tip;

    decide(2, FormSubmissionParticipant::DECISION_APPROVED);
    $submission = $this->submission->fresh();
    $director = $submission->participants()->where('routing_order', 2)->first();

    expect(SigningChainEvidence::verify($submission)['intact'])->toBeTrue()
        ->and($manager->fresh()->evidence_chain_tip)->toBe($legacyTip)
        ->and($manager->fresh()->meta)->not->toHaveKey('evidence_key_id')
        ->and($director->meta['evidence_key_id'])->toBe(SigningEvidenceKey::currentKeyId())
        ->and($submission->evidence_chain_heads['0']['key_id'])->toBe(SigningEvidenceKey::currentKeyId());
});

it('reads old-format links appended by draining workers after a versioned link', function (string $keySource) {
    signWholeChain();
    $before = SigningChainEvidence::chained($this->submission->fresh())->first();
    $key = $keySource === 'app_key'
        ? hash('sha256', 'formy-signing-evidence:' . config('app.key'))
        : config('signing.evidence_secret');
    useLegacySigningChain($this->submission->fresh(), $key, fromSequence: 2);

    $submission = $this->submission->fresh();
    $participants = SigningChainEvidence::chained($submission);
    expect(SigningChainEvidence::verify($submission)['intact'])->toBeTrue()
        ->and($participants->first()->evidence_chain_tip)->toBe($before->evidence_chain_tip)
        ->and($participants->first()->meta['evidence_key_id'])->toBe(SigningEvidenceKey::currentKeyId())
        ->and($participants->last()->meta)->not->toHaveKey('evidence_key_id')
        ->and($submission->evidence_chain_heads['0'])->not->toHaveKey('key_id');
})->with(['app_key', 'explicit_secret']);

it('appends across dedicated-key rotation while preserving the earlier link', function () {
    decide(1, FormSubmissionParticipant::DECISION_APPROVED, 'data:image/png;base64,iVBORw0KGgo=');
    $oldKeyId = SigningEvidenceKey::currentKeyId();
    config([
        'signing.evidence_previous_secrets' => [config('signing.evidence_secret')],
        'signing.evidence_secret' => str_repeat('r', 32),
    ]);

    decide(2, FormSubmissionParticipant::DECISION_APPROVED);
    $submission = $this->submission->fresh();
    $participants = SigningChainEvidence::chained($submission);

    expect(SigningChainEvidence::verify($submission)['intact'])->toBeTrue()
        ->and($participants->first()->meta['evidence_key_id'])->toBe($oldKeyId)
        ->and($participants->last()->meta['evidence_key_id'])->toBe(SigningEvidenceKey::currentKeyId());
});

it('refuses appending when an earlier verification key has been removed', function () {
    decide(1, FormSubmissionParticipant::DECISION_APPROVED, 'data:image/png;base64,iVBORw0KGgo=');
    $submission = $this->submission->fresh();
    $head = $submission->evidence_chain_heads;
    $participant = $submission->participants()->where('routing_order', 2)->first();
    config(['signing.evidence_secret' => str_repeat('r', 32)]);

    expect(fn () => SigningChainEvidence::seal($submission, $participant))
        ->toThrow(RuntimeException::class, 'Cannot append to signing evidence that does not verify.');
    expect($participant->fresh()->evidence_seq)->toBeNull()
        ->and($participant->fresh()->evidence_chain_tip)->toBeNull()
        ->and($submission->fresh()->evidence_chain_heads)->toBe($head);
});

it('preserves a legacy revision when the next revision uses a dedicated key', function () {
    decide(1, FormSubmissionParticipant::DECISION_CHANGES_REQUESTED);
    useLegacySigningChain(
        $this->submission->fresh(),
        hash('sha256', 'formy-signing-evidence:' . config('app.key'))
    );
    $legacyHead = $this->submission->fresh()->evidence_chain_heads['0'];
    $this->actingAs($this->owner, 'api');
    $this->postJson(route('open.forms.signing-flow.resume', [$this->form->id, $this->submission->id]), reviewChainDocument())
        ->assertOk();
    signWholeChain();

    $submission = $this->submission->fresh();
    expect(SigningChainEvidence::verify($submission, 0)['intact'])->toBeTrue()
        ->and(SigningChainEvidence::verify($submission, 1)['intact'])->toBeTrue()
        ->and($submission->evidence_chain_heads['0'])->toBe($legacyHead)
        ->and($submission->evidence_chain_heads['1']['key_id'])->toBe(SigningEvidenceKey::currentKeyId());
});

it('binds legacy and versioned chains to a submission even when document and anchor are identical', function (bool $legacy) {
    signWholeChain();
    if ($legacy) {
        useLegacySigningChain(
            $this->submission->fresh(),
            hash('sha256', 'formy-signing-evidence:' . config('app.key'))
        );
    }
    $source = $this->submission->fresh();
    $firstParticipant = SigningChainEvidence::chained($source)->first();
    $target = $this->form->submissions()->create([
        'data' => $source->data,
        'meta' => $source->meta,
        'status' => 'completed',
        'is_signed' => true,
        'revision' => $source->revision,
    ]);
    $source->participants()->update(['form_submission_id' => $target->id]);
    $target->forceFill(['evidence_chain_heads' => $source->evidence_chain_heads])->saveQuietly();

    expect(SigningChainEvidence::verify($target->fresh()))
        ->toMatchArray(['intact' => false, 'broken_at' => $firstParticipant->id, 'reason' => 'chain_broken']);
})->with(['legacy' => true, 'versioned' => false]);

it('refuses new evidence writes without a current key without mutating the chain', function (bool $legacy) {
    if ($legacy) {
        decide(1, FormSubmissionParticipant::DECISION_APPROVED, 'data:image/png;base64,iVBORw0KGgo=');
        useLegacySigningChain(
            $this->submission->fresh(),
            hash('sha256', 'formy-signing-evidence:' . config('app.key'))
        );
    }
    $submission = $this->submission->fresh();
    $head = $submission->evidence_chain_heads;
    $participant = $submission->participants()->where('routing_order', $legacy ? 2 : 1)->first();
    config(['signing.evidence_secret' => null]);

    expect(fn () => SigningChainEvidence::seal($submission, $participant))
        ->toThrow(RuntimeException::class, 'FORMY_SIGNING_EVIDENCE_SECRET');
    expect($participant->fresh()->evidence_seq)->toBeNull()
        ->and($participant->fresh()->evidence_chain_tip)->toBeNull()
        ->and($submission->fresh()->evidence_chain_heads)->toBe($head)
        ->and(SigningChainEvidence::verify($submission->fresh())['intact'])->toBeTrue();
})->with(['new chain' => false, 'legacy chain' => true]);

it('reads versioned chains using previous keys while the current key is unavailable', function () {
    signWholeChain();
    config([
        'signing.evidence_previous_secrets' => [config('signing.evidence_secret')],
        'signing.evidence_secret' => 'malformed',
    ]);

    expect(SigningChainEvidence::verify($this->submission->fresh())['intact'])->toBeTrue();
});

it('rejects removal alteration or malformed values of the key-id metadata', function (string $target, mixed $keyId) {
    signWholeChain();
    $submission = $this->submission->fresh();
    if ($target === 'link') {
        $participant = SigningChainEvidence::chained($submission)->first();
        $meta = $participant->meta;
        if ($keyId === 'remove') {
            unset($meta['evidence_key_id']);
        } else {
            $meta['evidence_key_id'] = $keyId;
        }
        $participant->forceFill(['meta' => $meta])->saveQuietly();
    } else {
        $heads = $submission->evidence_chain_heads;
        if ($keyId === 'remove') {
            unset($heads['0']['key_id']);
        } else {
            $heads['0']['key_id'] = $keyId;
        }
        $submission->forceFill(['evidence_chain_heads' => $heads])->saveQuietly();
    }

    expect(SigningChainEvidence::verify($submission->fresh())['intact'])->toBeFalse();
})->with(['link', 'head'])->with(['removed' => 'remove', 'changed' => 'v2:unknown', 'null' => [null], 'array' => [[]]]);

it('seals every decision as it is made', function () {
    signWholeChain();

    $tips = $this->submission->fresh()->participants()
        ->whereNotNull('decision')
        ->pluck('evidence_chain_tip');

    expect($tips)->toHaveCount(2)
        ->and($tips->filter())->toHaveCount(2)
        ->and($tips->unique())->toHaveCount(2);
});

it('says an untouched chain is intact', function () {
    signWholeChain();

    expect(SigningChainEvidence::verify($this->submission->fresh())['intact'])->toBeTrue();
});

it('notices a decision being flipped after the fact', function () {
    signWholeChain();

    $submission = $this->submission->fresh();
    $director = $submission->participants()->where('routing_order', 2)->first();

    // Turning a refusal into an approval — or the reverse — is the single
    // most valuable edit a forger could make.
    $director->forceFill(['decision' => FormSubmissionParticipant::DECISION_DECLINED])->saveQuietly();

    $result = SigningChainEvidence::verify($submission->fresh());

    expect($result['intact'])->toBeFalse()
        ->and($result['broken_at'])->toBe($director->id);
});

it('notices a signature being swapped', function () {
    signWholeChain();

    $submission = $this->submission->fresh();
    $manager = $submission->participants()->where('routing_order', 1)->first();

    $manager->forceFill(['signature' => 'data:image/png;base64,c29tZWJvZHllbHNl'])->saveQuietly();

    expect(SigningChainEvidence::verify($submission->fresh())['intact'])->toBeFalse();
});

it('notices the document being changed under a signature', function () {
    signWholeChain();

    $submission = $this->submission->fresh();
    $manager = $submission->participants()->where('routing_order', 1)->first();

    // "That clause was added after I signed" — the content hash is what
    // refutes it, so the chain has to bind it.
    $manager->forceFill(['content_hash' => str_repeat('f', 64)])->saveQuietly();

    expect(SigningChainEvidence::verify($submission->fresh())['intact'])->toBeFalse();
});

it('notices a timestamp being moved', function () {
    signWholeChain();

    $submission = $this->submission->fresh();
    $manager = $submission->participants()->where('routing_order', 1)->first();

    $manager->forceFill(['completed_at' => now()->subYear()])->saveQuietly();

    expect(SigningChainEvidence::verify($submission->fresh())['intact'])->toBeFalse();
});

it('breaks every later link when an earlier one is altered', function () {
    signWholeChain();

    $submission = $this->submission->fresh();
    $manager = $submission->participants()->where('routing_order', 1)->first();
    $directorTipBefore = $submission->participants()->where('routing_order', 2)->first()->evidence_chain_tip;

    $manager->forceFill(['decision_comment' => 'quietly added later'])->saveQuietly();

    $fresh = $submission->fresh();

    // The chain is what makes a single edit unfixable: the forger would have
    // to recompute every subsequent tip too, and the earliest break is
    // reported so it is clear where the record stops being trustworthy.
    $result = SigningChainEvidence::verify($fresh);

    expect($result['intact'])->toBeFalse()
        ->and($result['broken_at'])->toBe($manager->id)
        ->and($fresh->participants()->where('routing_order', 2)->first()->evidence_chain_tip)
        ->toBe($directorTipBefore);
});

it('notices the respondents own signature being tampered with', function () {
    signWholeChain();

    $submission = $this->submission->fresh();
    $submission->forceFill([
        'meta' => ['signature_evidence' => ['audit_trail' => ['chain_tip' => str_repeat('b', 64)]]],
    ])->saveQuietly();

    // The chain is anchored to the respondent's evidence, so the document and
    // the approvals that followed it stand or fall together.
    expect(SigningChainEvidence::verify($submission->fresh())['intact'])->toBeFalse();
});

it('starts from a genesis when the respondent never signed', function () {
    $plain = $this->createForm($this->owner, $this->workspace);
    $submission = $plain->submissions()->create(['data' => ['a' => 'b'], 'status' => 'completed']);

    expect(SigningChainEvidence::anchor($submission))
        ->toBe(SignatureEvidenceBuilder::CHAIN_GENESIS);
});

it('calls an unrouted submission intact rather than broken', function () {
    $plain = $this->createForm($this->owner, $this->workspace);
    $submission = $plain->submissions()->create(['data' => ['a' => 'b'], 'status' => 'completed']);

    // Nothing to verify is not the same as failing verification, and an
    // ordinary form must never be reported as tampered with.
    expect(SigningChainEvidence::verify($submission))
        ->toMatchArray(['intact' => true, 'checked' => 0, 'broken_at' => null]);
});

it('keeps each revision on its own chain', function () {
    decide(1, FormSubmissionParticipant::DECISION_CHANGES_REQUESTED);

    // The owner corrects the document and sends it round again. The
    // participant endpoints are public, so it does not matter that the owner
    // stays authenticated for the rest of the test.
    $this->actingAs($this->owner, 'api');
    $this->postJson(route('open.forms.signing-flow.resume', [$this->form->id, $this->submission->id]), reviewChainDocument())
        ->assertOk();

    signWholeChain();

    // The superseded round is evidence in its own right — someone objected to
    // a version that existed — and must still verify independently.
    expect(SigningChainEvidence::verify($this->submission->fresh(), 1)['intact'])->toBeTrue()
        ->and(SigningChainEvidence::verify($this->submission->fresh(), 0)['intact'])->toBeTrue();
});

it('tells the owner on the dashboard whether the record is intact', function () {
    signWholeChain();

    $this->actingAs($this->owner, 'api');

    $signing = $this->getJson(route('open.forms.submissions.index', $this->form->id))
        ->assertOk()
        ->json('data.0.signing');

    // They need to know before they act on the document, not after they have
    // printed it and relied on it.
    expect($signing['integrity']['intact'])->toBeTrue()
        ->and($signing['integrity']['checked'])->toBe(2);
});

it('refuses a signature given without intent to sign', function () {
    $participant = $this->submission->fresh()->participants()->where('routing_order', 1)->first();
    $token = SigningFlowService::make()->issueTokenFor($participant);

    // A signature with no consent record is a picture of a signature. Intent
    // is what makes it one, and it is the property the secure tier turns on.
    $this->postJson(route('signing.submit', $token), [
        'decision' => FormSubmissionParticipant::DECISION_APPROVED,
        'signature' => 'data:image/png;base64,iVBORw0KGgo=',
    ])->assertStatus(422);

    expect($participant->fresh()->decision)->toBeNull();
});

it('keeps each signers consent personal to them', function () {
    decide(1, FormSubmissionParticipant::DECISION_APPROVED, 'data:image/png;base64,iVBORw0KGgo=');

    $manager = $this->submission->fresh()->participants()->where('routing_order', 1)->first();
    $consent = $manager->meta['consent'] ?? null;

    // Inheriting the respondent's acceptance would mean nobody in the chain
    // but the first person ever actually agreed to anything.
    expect($consent)->not->toBeNull()
        ->and($consent['accepted'])->toBeTrue()
        ->and($consent['disclosure_version'])->toBe('v1')
        ->and($consent['recorded_at'])->not->toBeNull();
});

it('does not demand consent from somebody only approving', function () {
    decide(1, FormSubmissionParticipant::DECISION_APPROVED, 'data:image/png;base64,iVBORw0KGgo=');

    // An approver is recording a decision, not signing. Requiring an
    // intent-to-sign disclosure from them would misdescribe what they did.
    decide(2, FormSubmissionParticipant::DECISION_APPROVED);

    expect($this->submission->fresh()->routing_status)->toBe(FormSubmission::ROUTING_COMPLETED);
});

it('stays intact when a parallel group decides within the same second', function () {
    $form = $this->createForm($this->owner, $this->workspace);
    $form->update(['signing_flow_enabled' => true]);

    // Two people at the same stage, and the one created *second* acts first.
    FormSigningStep::factory()->forForm($form)->atOrder(1)
        ->create(['assigned_email' => 'a@example.test', 'action' => FormSigningStep::ACTION_APPROVE]);
    FormSigningStep::factory()->forForm($form)->atOrder(1)
        ->create(['assigned_email' => 'b@example.test', 'action' => FormSigningStep::ACTION_APPROVE]);

    $submission = $form->submissions()->create([
        'data' => ['x' => 'y'], 'status' => 'completed', 'is_signed' => true,
    ]);
    $due = SigningFlowService::make()->initiate($submission, $form->fresh());

    $second = collect($due)->firstWhere('email', 'b@example.test');
    $first = collect($due)->firstWhere('email', 'a@example.test');

    // Frozen clock: both decisions land on the same completed_at, which is
    // all a second-precision column can record anyway.
    $this->travelTo(now());

    foreach ([$second, $first] as $participant) {
        $token = SigningFlowService::make()->issueTokenFor($participant);
        $this->postJson(route('signing.submit', $token), [
            'decision' => FormSubmissionParticipant::DECISION_APPROVED,
        ])->assertOk();
    }

    // Inferring the order from the timestamp would tie, fall back to id, and
    // disagree with the order the links were actually built in — declaring a
    // record tampered with that nobody has touched.
    expect(SigningChainEvidence::verify($submission->fresh())['intact'])->toBeTrue();
});

it('notices the last decision being deleted', function () {
    signWholeChain();

    $submission = $this->submission->fresh();
    $submission->participants()->where('routing_order', 2)->delete();

    // Dropping an inconvenient refusal is the cheapest edit an insider can
    // make; without a committed head the shorter chain still re-derives.
    $result = SigningChainEvidence::verify($submission->fresh());

    expect($result['intact'])->toBeFalse();
});

it('notices a name being rewritten on the certificate', function () {
    signWholeChain();

    $submission = $this->submission->fresh();
    $manager = $submission->participants()->where('routing_order', 1)->first();

    // The name is printed beside the decision, so it is part of who the
    // document says agreed to it.
    $manager->forceFill(['name' => 'Somebody Else'])->saveQuietly();

    expect(SigningChainEvidence::verify($submission->fresh())['intact'])->toBeFalse();
});

it('notices the consent record being rewritten', function () {
    signWholeChain();

    $submission = $this->submission->fresh();
    $manager = $submission->participants()->where('routing_order', 1)->first();

    $manager->forceFill([
        'meta' => array_merge($manager->meta ?? [], [
            'consent' => ['accepted' => true, 'disclosure_version' => 'forged'],
        ]),
    ])->saveQuietly();

    // Consent is legally load-bearing, so it must not be rewritable either.
    expect(SigningChainEvidence::verify($submission->fresh())['intact'])->toBeFalse();
});

it('verifies a listing without a query per row', function () {
    signWholeChain();

    $loaded = FormSubmission::with('participants')->find($this->submission->id);

    \Illuminate\Support\Facades\DB::enableQueryLog();
    SigningChainEvidence::verify($loaded);
    $queries = \Illuminate\Support\Facades\DB::getQueryLog();
    \Illuminate\Support\Facades\DB::disableQueryLog();

    // The listing eager-loads participants and then verifies every row; a
    // query here would put the N+1 straight back.
    expect($queries)->toHaveCount(0);
});

it('refuses a signature posted against a step that only asks for approval', function () {
    $participant = $this->submission->fresh()->participants()->where('routing_order', 2)->first();

    decide(1, FormSubmissionParticipant::DECISION_APPROVED, 'data:image/png;base64,iVBORw0KGgo=');

    $token = SigningFlowService::make()->issueTokenFor($participant->fresh());

    // The signature is stored on the strength of the decision and printed on
    // the certificate for anyone who gave one, so it must carry intent
    // whatever the step happens to be called.
    $this->postJson(route('signing.submit', $token), [
        'decision' => FormSubmissionParticipant::DECISION_APPROVED,
        'signature' => 'data:image/png;base64,iVBORw0KGgo=',
    ])->assertStatus(422);
});

it('does not accuse a freshly resumed revision that nobody has signed yet', function () {
    decide(1, FormSubmissionParticipant::DECISION_CHANGES_REQUESTED);

    $this->actingAs($this->owner, 'api');
    $this->postJson(route('open.forms.signing-flow.resume', [$this->form->id, $this->submission->id]), reviewChainDocument())
        ->assertOk();

    // Between the resume and the first new decision the live revision has no
    // links at all. Carrying the previous revision's head forward would call
    // an untouched document tampered with, for however long the first signer
    // takes to act.
    expect(SigningChainEvidence::verify($this->submission->fresh())['intact'])->toBeTrue();
});

it('still notices truncation after the head has been deleted too', function () {
    signWholeChain();

    $submission = $this->submission->fresh();
    $submission->participants()->where('routing_order', 2)->delete();
    $submission->forceFill(['evidence_chain_heads' => null])->saveQuietly();

    // Deleting the head is one more UPDATE than the edit already made, so
    // gating the check on the head being present would fail open exactly
    // when it matters.
    expect(SigningChainEvidence::verify($submission->fresh())['intact'])->toBeFalse();
});

it('protects a superseded revision from being quietly shortened', function () {
    signWholeChain();

    // Send it round again so revision 0 becomes history.
    $manager = $this->submission->fresh()->participants()
        ->where('revision', 0)->where('routing_order', 1)->first();
    $manager->forceFill(['status' => FormSubmissionParticipant::STATUS_CHANGES_REQUESTED])->saveQuietly();
    $this->submission->refresh()->forceFill(['routing_status' => FormSubmission::ROUTING_CHANGES_REQUESTED])->saveQuietly();

    $this->actingAs($this->owner, 'api');
    $this->postJson(route('open.forms.signing-flow.resume', [$this->form->id, $this->submission->id]), reviewChainDocument())
        ->assertOk();

    $submission = $this->submission->fresh();

    expect(SigningChainEvidence::verify($submission, 0)['intact'])->toBeTrue();

    $submission->participants()->where('revision', 0)->orderByDesc('evidence_seq')->first()?->delete();

    // "She approved revision 0, not revision 1" is precisely what the
    // revision model exists to preserve, so an old round must be as hard to
    // shorten as the live one.
    expect(SigningChainEvidence::verify($submission->fresh(), 0)['intact'])->toBeFalse();
});

it('cannot be forged by someone who only has the database', function () {
    signWholeChain();

    $submission = $this->submission->fresh();
    $manager = $submission->participants()->where('routing_order', 1)->first();

    // Recompute the chain the way an insider would, using the algorithm but
    // not the key.
    $forgedDecision = FormSubmissionParticipant::DECISION_DECLINED;
    $manager->forceFill(['decision' => $forgedDecision])->saveQuietly();

    $unkeyed = hash('sha256', SigningChainEvidence::anchor($submission));
    $manager->forceFill(['evidence_chain_tip' => $unkeyed])->saveQuietly();

    // The links are keyed with a secret that does not live in the database,
    // so recomputing them from the data alone does not produce a chain that
    // verifies.
    expect(SigningChainEvidence::verify($submission->fresh())['intact'])->toBeFalse();
});

it('preserves existing chains when a rotated key is retained', function () {
    signWholeChain();

    $previousSecret = config('signing.evidence_secret');
    config([
        'signing.evidence_secret' => str_repeat('n', 32),
        'signing.evidence_previous_secrets' => [$previousSecret],
    ]);

    expect(SigningChainEvidence::verify($this->submission->fresh())['intact'])->toBeTrue();

    config(['signing.evidence_previous_secrets' => []]);
    expect(SigningChainEvidence::verify($this->submission->fresh())['intact'])->toBeFalse();
});

it('cannot have its head repointed to hide a deleted refusal', function () {
    signWholeChain();

    $submission = $this->submission->fresh();
    $survivor = SigningChainEvidence::chained($submission)->first();

    // The whole point of the head: drop the last decision — in practice the
    // refusal at the end — then repoint the head at the surviving link. Two
    // SELECTs and an UPDATE, and no key, until the head itself is keyed.
    $submission->participants()->where('routing_order', 2)->delete();
    $submission->forceFill(['evidence_chain_heads' => [
        '0' => ['tip' => $survivor->evidence_chain_tip, 'count' => 1],
    ]])->saveQuietly();

    expect(SigningChainEvidence::verify($submission->fresh())['intact'])->toBeFalse();
});

it('cannot have a real chain transplanted onto a different document', function () {
    signWholeChain();

    $source = $this->submission->fresh();

    // A second document the attacker controls the contents of.
    $target = $this->form->submissions()->create([
        'data' => ['amount' => '10,000,000'],
        'status' => 'completed',
        'is_signed' => true,
    ]);

    // Relocate the genuine approvals and their heads. No forging: every
    // hashed field travels untouched.
    $source->participants()->update(['form_submission_id' => $target->id]);
    $target->forceFill(['evidence_chain_heads' => $source->evidence_chain_heads])->saveQuietly();

    // Manufacturing approvals nobody gave on this document is worse than
    // deleting ones they did, so the chain has to say which document it
    // belongs to.
    expect(SigningChainEvidence::verify($target->fresh())['intact'])->toBeFalse();
});

it('notices the document being edited after everyone signed', function () {
    signWholeChain();

    $submission = $this->submission->fresh();
    expect($submission->routing_status)->toBe(FormSubmission::ROUTING_COMPLETED);

    // No database access and no key: the ordinary owner edit route, once the
    // chain has finished.
    $submission->forceFill(['data' => ['amount' => '10,000 plus a 90% penalty']])->saveQuietly();

    $result = SigningChainEvidence::verify($submission->fresh());

    // The links still prove the decisions were not rewritten; the point is
    // that the document they were given on no longer says the same thing.
    expect($result['intact'])->toBeFalse()
        ->and($result['reason'])->toBe('content_changed');
});

it('refuses the owner edit that would do it', function () {
    signWholeChain();

    $this->actingAs($this->owner, 'api');

    // Locking only while the chain runs lifts the lock at exactly the moment
    // the signatures exist.
    $this->putJson(route('open.forms.submissions.update', [
        $this->form->id, $this->submission->id,
    ]), ['amount' => 'rewritten'] + reviewChainDocument())->assertStatus(423);
});

it('still lets the owner correct a document that was sent back', function () {
    decide(1, FormSubmissionParticipant::DECISION_CHANGES_REQUESTED);

    $this->actingAs($this->owner, 'api');

    // The one state where editing is the entire point.
    $this->putJson(route('open.forms.submissions.update', [
        $this->form->id, $this->submission->id,
    ]), ['amount' => 'corrected'] + reviewChainDocument())->assertOk();
});

it('does not accuse a document that was corrected mid-round', function () {
    decide(1, FormSubmissionParticipant::DECISION_CHANGES_REQUESTED);

    $submission = $this->submission->fresh();
    $submission->forceFill(['data' => ['amount' => 'corrected']])->saveQuietly();

    // A correction round exists so the text can change; the next revision's
    // signatures are taken against the corrected version.
    expect(SigningChainEvidence::verify($submission->fresh())['intact'])->toBeTrue();
});

it('does not permanently accuse a superseded revision of a stale snapshot', function () {
    // Round one, then a correction, then round two against the new text.
    decide(1, FormSubmissionParticipant::DECISION_CHANGES_REQUESTED);

    $this->actingAs($this->owner, 'api');
    $this->putJson(route('open.forms.submissions.update', [
        $this->form->id, $this->submission->id,
    ]), ['amount' => 'corrected'] + reviewChainDocument())->assertOk();
    $this->postJson(route('open.forms.signing-flow.resume', [$this->form->id, $this->submission->id]), reviewChainDocument())
        ->assertOk();

    signWholeChain();

    $submission = $this->submission->fresh();

    // Revision 1 was signed against the corrected text, so it matches.
    expect(SigningChainEvidence::verify($submission, 1)['intact'])->toBeTrue();

    // Revision 0's snapshot is deliberately stale — it is the record of what
    // the objector was shown before the correction. Accusing it of tampering
    // would condemn the feature's own history to reading as forged.
    $old = SigningChainEvidence::verify($submission, 0);

    expect($old['reason'])->not->toBe('content_changed');
});

it('lets the owner rescue a flow cancelled before anyone acted', function () {
    SigningFlowService::make()->cancel($this->submission->fresh(), FormSubmission::ROUTING_CANCELLED);

    $this->actingAs($this->owner, 'api');

    // Cancelling is the escape hatch for "wrong people, wrong text". Sealing
    // it off leaves the document dead: uneditable and unroutable, with
    // nobody's name on it.
    $this->putJson(route('open.forms.submissions.update', [
        $this->form->id, $this->submission->id,
    ]), ['amount' => 'corrected'] + reviewChainDocument())->assertOk();
});

it('keeps a cancelled flow locked once somebody had already signed', function () {
    decide(1, FormSubmissionParticipant::DECISION_APPROVED, 'data:image/png;base64,iVBORw0KGgo=');

    $submission = $this->submission->fresh();
    $submission->forceFill(['routing_status' => FormSubmission::ROUTING_IN_PROGRESS])->saveQuietly();
    SigningFlowService::make()->cancel($submission->fresh(), FormSubmission::ROUTING_CANCELLED);

    $this->actingAs($this->owner, 'api');

    // Somebody's name is on this one, so abandoning the round does not make
    // the text theirs to rewrite.
    $this->putJson(route('open.forms.submissions.update', [
        $this->form->id, $this->submission->id,
    ]), ['amount' => 'rewritten'] + reviewChainDocument())->assertStatus(423);
});

it('locks a resumed document again and keeps the earlier round intact', function () {
    // Revision 0 gets a real signature, then the document is sent back.
    decide(1, FormSubmissionParticipant::DECISION_APPROVED, 'data:image/png;base64,iVBORw0KGgo=');
    $submission = $this->submission->fresh();
    $submission->forceFill(['routing_status' => FormSubmission::ROUTING_IN_PROGRESS])->saveQuietly();

    $director = $submission->participants()->where('routing_order', 2)->first();
    $token = SigningFlowService::make()->issueTokenFor($director);
    $this->postJson(route('signing.submit', $token), [
        'decision' => FormSubmissionParticipant::DECISION_CHANGES_REQUESTED,
        'comment' => 'fix the amount',
    ])->assertOk();

    $this->actingAs($this->owner, 'api');
    $this->postJson(route('open.forms.signing-flow.resume', [$this->form->id, $this->submission->id]), reviewChainDocument())
        ->assertOk();

    // The new round is already out for signature, so the document is locked
    // again the moment it is resumed — the window for correcting it was the
    // changes-requested state, and it has closed.
    $this->putJson(route('open.forms.submissions.update', [
        $this->form->id, $this->submission->id,
    ]), ['amount' => 'corrected again'] + reviewChainDocument())->assertStatus(423);

    $fresh = $this->submission->fresh();
    $old = $fresh->participants()->where('revision', 0)->whereNotNull('decision')->get();

    expect($old)->not->toBeEmpty()
        ->and(SigningChainEvidence::verify($fresh, 0)['intact'])->toBeTrue();
});

it('lets the respondent edit again if the round was abandoned before anyone acted', function () {
    SigningFlowService::make()->cancel($this->submission->fresh(), FormSubmission::ROUTING_CANCELLED);

    // Same rule as the owner's: nobody's name is on this, so it is an
    // ordinary submission again. Leaving the respondent permanently locked
    // out of their own edit link would be the dead-document state, mirrored.
    expect($this->submission->fresh()->isLockedForExternalWrites())->toBeFalse();
});

it('keeps everyone out while the owner is correcting a document', function () {
    decide(1, FormSubmissionParticipant::DECISION_CHANGES_REQUESTED);

    $submission = $this->submission->fresh();

    // The owner may edit; a respondent re-submitting underneath them would
    // overwrite the very correction the chain is waiting for.
    expect($submission->isLockedForOwnerEdits())->toBeFalse()
        ->and($submission->isLockedForExternalWrites())->toBeTrue();
});
