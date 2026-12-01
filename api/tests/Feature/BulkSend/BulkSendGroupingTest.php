<?php

use App\Mail\Forms\SigningInvitationMail;
use App\Models\BulkSend;
use App\Models\BulkSendRecipient;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Service\Plans\PlanPolicy;
use App\Services\BulkSend\BulkSendDocumentBuilder;
use App\Services\BulkSend\BulkSendPreflight;
use App\Services\Pdf\SubmissionPdfRenderer;
use App\Services\Signing\SigningFlowService;
use Illuminate\Support\Facades\Mail;
use Illuminate\Testing\TestResponse;

/*
|--------------------------------------------------------------------------
| Several signers per document from one sheet
|--------------------------------------------------------------------------
|
| A sheet with one row per signer, and a column saying which document each
| row belongs to — an apartment, a unit, a case number. Rows sharing a value
| become one document, signed by those rows' people in row order.
|
| The scenario everything here is measured against: twenty-five apartments,
| one to four owners each, some owners of one apartment sharing a mailbox.
| One upload, twenty-five documents, each opened at once and each running its
| own sequential round — and one unit of quota per apartment, not per owner.
|
*/

beforeEach(function () {
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
    ]);

    Mail::fake();

    $this->owner = $this->actingAsUser($this->createUserOnTier('lite'));
    $this->workspace = $this->createUserWorkspace($this->owner);
    $this->form = $this->createForm($this->owner, $this->workspace, [
        'visibility' => 'public',
        'properties' => [
            ['id' => 'apartment', 'type' => 'text', 'name' => 'דירה'],
            ['id' => 'owner_1', 'type' => 'email', 'name' => 'בעלים 1'],
            ['id' => 'owner_2', 'type' => 'email', 'name' => 'בעלים 2'],
            ['id' => 'owner_3', 'type' => 'email', 'name' => 'בעלים 3'],
            ['id' => 'owner_4', 'type' => 'email', 'name' => 'בעלים 4'],
            ['id' => 'phone_1', 'type' => 'phone_number', 'name' => 'טלפון 1'],
            ['id' => 'phone_2', 'type' => 'phone_number', 'name' => 'טלפון 2'],
            ['id' => 'phone_3', 'type' => 'phone_number', 'name' => 'טלפון 3'],
            ['id' => 'phone_4', 'type' => 'phone_number', 'name' => 'טלפון 4'],
        ],
    ]);
    $this->form->update(['signing_flow_enabled' => true]);
});

/** Owner steps 1..$count in turn; every one after the first is optional. */
function ownerSteps(int $count = 4, array $attributes = []): void
{
    foreach (range(1, $count) as $index) {
        $step = FormSigningStep::factory()->forForm(test()->form)->atOrder($index)->fromField("owner_{$index}");
        if ($index > 1) {
            $step = $step->optional();
        }
        $step->create(array_merge([
            'label' => "בעלים {$index}",
            'assigned_name' => null,
            'assigned_phone_field_id' => "phone_{$index}",
        ], $attributes));
    }
}

function groupedRequest(string $route, array $recipients, array $extra = []): TestResponse
{
    return test()->postJson(route($route, test()->workspace->id), array_merge([
        'form_id' => test()->form->id,
        'grouping' => ['enabled' => true, 'column_label' => 'דירה'],
        'recipients' => $recipients,
    ], $route === 'open.workspaces.bulk-sends.store'
        ? ['expected_form_revision' => test()->form->fresh()->definition_revision]
        : [], $extra));
}

/**
 * Twenty-five apartments with one to four owners each. In every fifth
 * apartment from the second, the first two owners share one mailbox.
 * Rows run owner by owner rather than apartment by apartment, so an
 * apartment's rows are never next to each other in the sheet.
 *
 * @return array{0: list<array<string,mixed>>, 1: array<string, list<array{0:string,1:string}>>}
 */
function apartmentSheet(): array
{
    $owners = [];
    foreach (range(1, 25) as $apartment) {
        $count = ($apartment - 1) % 4 + 1;
        foreach (range(1, $count) as $k) {
            $shared = $apartment % 5 === 2 && $k <= 2 && $count >= 2;
            $owners["דירה {$apartment}"][] = [
                $shared ? "apt{$apartment}-family@example.test" : "apt{$apartment}-owner{$k}@example.test",
                "Owner {$k} of {$apartment}",
                '0522' . sprintf('%03d%03d', $apartment, $k),
            ];
        }
    }

    $rows = [];
    $line = 2;
    foreach (range(0, 3) as $k) {
        foreach ($owners as $apartment => $people) {
            if (! isset($people[$k])) {
                continue;
            }
            [$email, $name, $phone] = $people[$k];
            $rows[] = [
                'email' => $email,
                'name' => $name,
                'phone' => $phone,
                'group' => $apartment,
                'row' => $line++,
                'prefill' => ['apartment' => $apartment],
            ];
        }
    }

    return [$rows, $owners];
}

it('sends one document per apartment, each signed in turn by that apartment\'s owners', function () {
    ownerSteps(4, ['require_identity_verification' => true]);
    [$rows, $owners] = apartmentSheet();
    $signers = count($rows);

    groupedRequest('open.workspaces.bulk-sends.estimate', $rows)
        ->assertOk()
        // One unit per apartment, however many owners sign it.
        ->assertJsonPath('recipients', 25)
        ->assertJsonPath('total', 25)
        ->assertJsonPath('can_send', true)
        ->assertJsonPath('preflight.grouping.enabled', true)
        ->assertJsonPath('preflight.grouping.column_label', 'דירה')
        ->assertJsonPath('preflight.summary.documents', 25)
        ->assertJsonPath('preflight.summary.signers', $signers)
        ->assertJsonPath('preflight.summary.error', 0)
        ->assertJsonPath('preflight.documents.0.kind', 'group')
        ->assertJsonPath('preflight.documents.0.group', 'דירה 1');

    groupedRequest('open.workspaces.bulk-sends.store', $rows, ['send_now' => true])
        ->assertCreated()
        ->assertJsonPath('bulk_send.group_by_label', 'דירה')
        ->assertJsonPath('bulk_send.total_recipients', 25)
        ->assertJsonPath('bulk_send.sent_count', 25)
        ->assertJsonPath('bulk_send.failed_count', 0);

    expect(FormSubmission::count())->toBe(25)
        ->and(PlanPolicy::signedSubmissionsUsed($this->workspace))->toBe(25);

    // Every apartment's first owner is asked at once; the rest wait their turn.
    Mail::assertQueued(SigningInvitationMail::class, 25);

    $recipients = BulkSendRecipient::with('submission.participants')->get();
    expect($recipients)->toHaveCount(25);

    foreach ($recipients as $recipient) {
        $expected = $owners[$recipient->group_key];
        $submission = $recipient->submission;
        $participants = $submission->participants
            ->where('revision', $submission->revision)
            ->where('routing_order', '>=', 1)
            ->sortBy('routing_order')
            ->values();

        expect($participants)->toHaveCount(count($expected))
            ->and($submission->data['apartment'])->toBe($recipient->group_key)
            ->and($recipient->source_rows)->toHaveCount(count($expected));

        foreach ($expected as $k => [$email, $name]) {
            expect($participants[$k]->email)->toBe($email)
                ->and($participants[$k]->name)->toBe($name)
                ->and($participants[$k]->status)->toBe($k === 0
                    ? FormSubmissionParticipant::STATUS_NOTIFIED
                    : FormSubmissionParticipant::STATUS_PENDING);
        }

        $sharing = count(array_unique(array_column($expected, 0))) < count($expected);
        if ($sharing) {
            // Two owners on one mailbox: each has their own link and their own
            // code, texted to their own phone.
            expect(($participants[0]->meta ?? [])['shared_email'] ?? null)->toBe(2)
                ->and(($participants[1]->meta ?? [])['shared_email'] ?? null)->toBe(2)
                ->and(($participants[0]->meta ?? [])['otp_phone'] ?? null)->toBe('+972522' . substr($expected[0][2], 4))
                ->and(($participants[1]->meta ?? [])['otp_phone'] ?? null)->not->toBe(($participants[0]->meta ?? [])['otp_phone'] ?? null);
        }

        // The owner steps nobody was named for are recorded as skipped,
        // not lost.
        $skipped = ($submission->meta['signing_skipped_steps'] ?? [])[(string) $submission->revision] ?? [];
        expect($skipped)->toHaveCount(4 - count($expected));
    }
});

it('shows each grouped document\'s round, signer by signer, in the batch history', function () {
    ownerSteps(3);

    $response = groupedRequest('open.workspaces.bulk-sends.store', [
        ['email' => 'dana@example.test', 'name' => 'Dana', 'group' => 'A', 'row' => 2],
        ['email' => 'omer@example.test', 'name' => 'Omer', 'group' => 'A', 'row' => 3],
    ], ['send_now' => true])->assertCreated();

    $this->getJson(route('open.workspaces.bulk-sends.show', [$this->workspace->id, $response->json('bulk_send.id')]))
        ->assertOk()
        ->assertJsonPath('recipients.0.group_key', 'A')
        ->assertJsonPath('recipients.0.source_rows', [2, 3])
        ->assertJsonPath('recipients.0.signers.1.email', 'omer@example.test')
        ->assertJsonPath('recipients.0.chain.0.name', 'Dana')
        ->assertJsonPath('recipients.0.chain.0.status', 'next')
        ->assertJsonPath('recipients.0.chain.1.name', 'Omer')
        ->assertJsonPath('recipients.0.chain.1.status', 'waiting')
        ->assertJsonPath('recipients.0.chain.2.status', 'skipped')
        ->assertJsonPath('recipients.0.chain.2.label', 'בעלים 3')
        ->assertJsonMissingPath('recipients.0.submission');
});

it('signs in row order, whichever order the steps were created in', function () {
    ownerSteps(2);

    $response = groupedRequest('open.workspaces.bulk-sends.estimate', [
        ['email' => 'second@example.test', 'group' => '7', 'row' => 2],
        ['email' => 'first@example.test', 'group' => '8', 'row' => 3],
        ['email' => 'third@example.test', 'group' => '7', 'row' => 4],
    ])->assertOk();

    expect(collect($response->json('preflight.documents.0.signers'))->pluck('email')->all())
        ->toBe(['second@example.test', 'third@example.test'])
        ->and($response->json('preflight.documents.0.rows'))->toBe([2, 4]);
});

it('fills the recipient\'s slot with whoever comes first in the round, not the first row', function () {
    // An email-field step that runs before the recipient's step. "Row order
    // is signing order" means the group's first row is whoever signs first.
    FormSigningStep::factory()->forForm($this->form)->atOrder(1)->fromField('owner_1')
        ->create(['assigned_name' => null]);
    FormSigningStep::factory()->forForm($this->form)->atOrder(2)->create([
        'assignment_mode' => FormSigningStep::ASSIGNMENT_RECIPIENT,
        'assigned_email' => null,
        'assigned_name' => null,
    ]);

    $slots = BulkSendDocumentBuilder::for($this->form->fresh())->slots();
    expect(array_column($slots, 'mode'))->toBe([
        FormSigningStep::ASSIGNMENT_FROM_FIELD,
        FormSigningStep::ASSIGNMENT_RECIPIENT,
    ]);

    $response = groupedRequest('open.workspaces.bulk-sends.estimate', [
        ['email' => 'first@example.test', 'group' => 'A', 'row' => 2],
        ['email' => 'second@example.test', 'group' => 'A', 'row' => 3],
    ])->assertOk()->assertJsonPath('preflight.summary.error', 0);

    expect(collect($response->json('preflight.documents.0.signers'))->pluck('email')->all())
        ->toBe(['first@example.test', 'second@example.test']);
});

it('refuses an apartment with more owners than the form has signers for, and says where to add one', function () {
    ownerSteps(2);

    $response = groupedRequest('open.workspaces.bulk-sends.estimate', [
        ['email' => 'a@example.test', 'group' => '1', 'row' => 2],
        ['email' => 'b@example.test', 'group' => '1', 'row' => 3],
        ['email' => 'c@example.test', 'group' => '1', 'row' => 4],
        ['email' => 'd@example.test', 'group' => '2', 'row' => 5],
    ])->assertOk()
        ->assertJsonPath('recipients', 1)
        ->assertJsonPath('preflight.documents.0.error', 'too_many_signers')
        ->assertJsonPath('preflight.documents.0.issues.0.rows', [4])
        ->assertJsonPath('preflight.documents.0.issues.0.params.count', 3)
        ->assertJsonPath('preflight.documents.0.issues.0.params.max', 2)
        // Lite allows five steps; the form has two.
        ->assertJsonPath('preflight.documents.0.issues.0.params.plan_max', 5);

    expect($response->json('preflight.documents.0.issues.0.message'))->toContain('5');
});

it('names a required signer nobody was given', function () {
    // The second owner is required here, so a one-owner group cannot go.
    foreach ([1, 2] as $index) {
        FormSigningStep::factory()->forForm($this->form)->atOrder($index)->fromField("owner_{$index}")
            ->create(['assigned_name' => null, 'label' => "בעלים {$index}"]);
    }

    groupedRequest('open.workspaces.bulk-sends.estimate', [
        ['email' => 'a@example.test', 'group' => '1', 'row' => 2],
    ])->assertOk()
        ->assertJsonPath('preflight.documents.0.error', 'signer_email_missing')
        ->assertJsonPath('preflight.documents.0.issues.0.params.step', 'בעלים 2');
});

it('reports a row with nothing in the grouping column, and keeps the others', function () {
    ownerSteps(2);

    groupedRequest('open.workspaces.bulk-sends.estimate', [
        ['email' => 'a@example.test', 'group' => '1', 'row' => 2],
        ['email' => 'b@example.test', 'group' => '   ', 'row' => 3],
    ])->assertOk()
        ->assertJsonPath('recipients', 1)
        ->assertJsonPath('preflight.documents.1.error', 'missing_group_value')
        ->assertJsonPath('preflight.documents.1.rows', [3]);
});

it('holds the whole document back when one of its owners has no usable address', function () {
    ownerSteps(2);

    groupedRequest('open.workspaces.bulk-sends.estimate', [
        ['email' => 'a@example.test', 'group' => '1', 'row' => 2],
        ['email' => 'not an address', 'group' => '1', 'row' => 3],
    ])->assertOk()
        ->assertJsonPath('recipients', 0)
        ->assertJsonPath('preflight.documents.0.error', 'invalid_email')
        ->assertJsonPath('preflight.documents.0.issues.0.rows', [3]);
});

it('treats "Apt 1" and " apt  1 " as the same apartment', function () {
    ownerSteps(2);

    $response = groupedRequest('open.workspaces.bulk-sends.store', [
        ['email' => 'a@example.test', 'group' => 'Apt 1', 'row' => 2],
        ['email' => 'b@example.test', 'group' => ' apt  1 ', 'row' => 3],
    ])->assertCreated()->assertJsonPath('preflight.summary.documents', 1);

    $recipient = BulkSend::findOrFail($response->json('bulk_send.id'))->recipients()->sole();
    expect($recipient->group_key)->toBe('Apt 1')
        ->and($recipient->dedupe_key)->toBe('g:apt 1')
        ->and(collect($recipient->signers)->pluck('email')->all())->toBe(['a@example.test', 'b@example.test']);
});

it('lets one person own two apartments: two documents, both stored', function () {
    ownerSteps(2);

    $response = groupedRequest('open.workspaces.bulk-sends.store', [
        ['email' => 'landlord@example.test', 'group' => '1', 'row' => 2],
        ['email' => 'landlord@example.test', 'group' => '2', 'row' => 3],
    ], ['send_now' => true])->assertCreated()
        ->assertJsonPath('bulk_send.sent_count', 2);

    expect(BulkSend::findOrFail($response->json('bulk_send.id'))->recipients()->count())->toBe(2);
});

it('warns about owners who share a mailbox, and about the same owner listed twice', function () {
    ownerSteps(3, ['require_identity_verification' => true]);

    $response = groupedRequest('open.workspaces.bulk-sends.estimate', [
        ['email' => 'family@example.test', 'name' => 'Dana', 'phone' => '0522345678', 'group' => '1', 'row' => 2],
        ['email' => 'family@example.test', 'name' => 'Omer', 'phone' => '0542345678', 'group' => '1', 'row' => 3],
        ['email' => 'family@example.test', 'name' => 'dana ', 'group' => '1', 'row' => 4],
    ])->assertOk()
        ->assertJsonPath('preflight.summary.sendable', 1)
        ->assertJsonPath('preflight.documents.0.status', 'warning');

    $codes = collect($response->json('preflight.documents.0.issues'))->pluck('code');
    expect($codes)->toContain('shared_email')
        ->and($codes)->toContain('duplicate_signer')
        ->and($codes)->toContain('otp_sms_for_shared_email');
});

it('keeps the first row\'s value when an apartment\'s rows disagree, and says so', function () {
    ownerSteps(2);

    $response = groupedRequest('open.workspaces.bulk-sends.estimate', [
        ['email' => 'a@example.test', 'group' => '1', 'row' => 2, 'prefill' => ['apartment' => '1']],
        ['email' => 'b@example.test', 'group' => '1', 'row' => 3, 'prefill' => ['apartment' => '1א']],
    ])->assertOk()
        ->assertJsonPath('preview.0.prefill.apartment', '1')
        ->assertJsonPath('preflight.documents.0.prefill.apartment', '1');

    $conflict = collect($response->json('preflight.documents.0.issues'))->firstWhere('code', 'group_values_conflict');
    expect($conflict['severity'])->toBe('warning')
        ->and($conflict['rows'])->toBe([2, 3])
        ->and($conflict['field_label'])->toBe('דירה');
});

it('never lets a value column readdress a grouped signer', function () {
    ownerSteps(2);

    groupedRequest('open.workspaces.bulk-sends.store', [
        ['email' => 'a@example.test', 'group' => '1', 'row' => 2, 'prefill' => ['owner_2' => 'intruder@example.test']],
        ['email' => 'b@example.test', 'group' => '1', 'row' => 3, 'prefill' => ['owner_1' => 'intruder@example.test']],
    ], ['send_now' => true])->assertCreated();

    expect(FormSubmissionParticipant::query()->where('routing_order', '>=', 1)->orderBy('routing_order')->pluck('email')->all())
        ->toBe(['a@example.test', 'b@example.test']);
});

it('ignores grouping for a fill batch, where every row is its own copy', function () {
    $response = groupedRequest('open.workspaces.bulk-sends.estimate', [
        ['email' => 'a@example.test', 'group' => '1', 'row' => 2],
        ['email' => 'b@example.test', 'group' => '1', 'row' => 3],
    ], ['mode' => BulkSend::MODE_FILL])->assertOk()
        ->assertJsonPath('preflight.grouping.enabled', false)
        ->assertJsonPath('preflight.summary.documents', 2);
});

it('tells the import screen how many signers one document can carry', function () {
    ownerSteps(3);
    FormSigningStep::factory()->forForm($this->form)->atOrder(4)->create([
        'assignment_mode' => FormSigningStep::ASSIGNMENT_FIXED,
        'assigned_email' => 'office@example.test',
    ]);

    $form = collect($this->getJson(route('open.workspaces.bulk-sends.forms', $this->workspace->id))
        ->assertOk()
        ->json('forms'))->firstWhere('id', $this->form->id);

    expect($form['signer_slots'])->toHaveCount(3)
        ->and($form['signer_slots'][0])->toMatchArray(['index' => 0, 'field_id' => 'owner_1', 'required' => true])
        ->and($form['signer_slots'][1])->toMatchArray(['index' => 1, 'field_id' => 'owner_2', 'required' => false])
        ->and(collect($form['signing_steps'])->pluck('is_optional')->all())->toBe([false, true, true, false]);
});

it('runs grouped documents through the same check the send uses', function () {
    ownerSteps(2);
    $rows = [
        ['email' => 'a@example.test', 'group' => '1', 'row' => 2],
        ['email' => 'b@example.test', 'group' => '1', 'row' => 3],
        ['email' => 'c@example.test', 'group' => '2', 'row' => 4],
        ['email' => 'd@example.test', 'group' => '3', 'row' => 5],
        ['email' => 'e@example.test', 'group' => '3', 'row' => 6],
        ['email' => 'f@example.test', 'group' => '3', 'row' => 7],
    ];

    $check = groupedRequest('open.workspaces.bulk-sends.estimate', $rows)->assertOk();
    expect(collect($check->json('preflight.documents'))->where('dispatched', true)->pluck('group')->all())
        ->toBe(['1', '2']);

    $response = groupedRequest('open.workspaces.bulk-sends.store', $rows, ['send_now' => true])
        ->assertCreated()
        ->assertJsonPath('bulk_send.sent_count', 2);

    $skipped = BulkSend::findOrFail($response->json('bulk_send.id'))
        ->recipients()->where('status', BulkSendRecipient::STATUS_SKIPPED)->sole();
    expect($skipped->group_key)->toBe('3')
        ->and($skipped->error_code)->toBe(BulkSendPreflight::TOO_MANY_SIGNERS)
        ->and($skipped->source_rows)->toBe([5, 6, 7])
        ->and(FormSubmission::count())->toBe(2);
});

it('keys a batch row by its group, or by its address when it has none', function () {
    ownerSteps(1);
    $bulk = BulkSend::findOrFail(groupedRequest('open.workspaces.bulk-sends.store', [
        ['email' => 'a@example.test', 'group' => '1', 'row' => 2],
    ])->assertCreated()->json('bulk_send.id'));

    $single = $bulk->recipients()->create(['email' => ' Dana@Example.test ']);
    expect($single->dedupe_key)->toBe('dana@example.test');

    // The same address opening a second apartment's round is a second
    // document, not a duplicate.
    $grouped = $bulk->recipients()->create(['email' => 'dana@example.test', 'group_key' => 'Apt 2']);
    expect($grouped->dedupe_key)->toBe('g:apt 2');

    // One apartment is still one document.
    expect(fn () => $bulk->recipients()->create(['email' => 'x@example.test', 'group_key' => ' APT  2']))
        ->toThrow(\Illuminate\Database\QueryException::class);
});

it('pins a grouped batch\'s form version where only code that understands grouping reads it', function () {
    ownerSteps(2);
    $base = $this->form->fresh()->definition_revision;
    $apartment = [
        ['email' => 'dana@example.test', 'name' => 'Dana', 'group' => 'Apt 1', 'row' => 2],
        ['email' => 'omer@example.test', 'name' => 'Omer', 'group' => 'Apt 1', 'row' => 3],
    ];

    $grouped = BulkSend::findOrFail(groupedRequest('open.workspaces.bulk-sends.store', $apartment)
        ->assertCreated()->json('bulk_send.id'));

    // Code from before grouping knows a document by `email` alone, and refuses
    // a batch with no `form_revision` before it claims or sends anything (the
    // legacy case in BulkSendRevisionTest). With that column empty, such code
    // can only turn this batch down, never send both of its slots to Dana.
    expect($grouped->form_revision)->toBeNull()
        ->and($grouped->grouped_form_revision)->toBe($base)
        ->and($grouped->admittedFormRevision())->toBe($base);

    $grouped->grouped_form_revision = $base + 1;
    expect(fn () => $grouped->save())->toThrow(LogicException::class);

    $ungrouped = BulkSend::findOrFail(groupedRequest('open.workspaces.bulk-sends.store', [
        ['email' => 'solo@example.test', 'row' => 2],
    ], ['grouping' => ['enabled' => false]])->assertCreated()->json('bulk_send.id'));
    expect($ungrouped->form_revision)->toBe($base)
        ->and($ungrouped->grouped_form_revision)->toBeNull();

    $this->postJson(route('open.workspaces.bulk-sends.send', [$this->workspace->id, $grouped->id]))
        ->assertOk();
    $participants = BulkSendRecipient::where('bulk_send_id', $grouped->id)->sole()
        ->submission->participants
        ->where('routing_order', '>=', 1)
        ->sortBy('routing_order')
        ->values();
    expect($participants->pluck('email')->all())->toBe(['dana@example.test', 'omer@example.test']);

    // The pin still holds: a grouped batch prepared before the form changed
    // does not go out against the changed form.
    $later = BulkSend::findOrFail(groupedRequest('open.workspaces.bulk-sends.store', $apartment)
        ->assertCreated()->json('bulk_send.id'));
    $this->form->update(['title' => 'Changed after preparation']);
    expect(fn () => \App\Services\BulkSend\BulkSendService::make()->dispatch($this->owner, $later))
        ->toThrow(\App\Exceptions\FormRevisionException::class);
    expect($later->fresh()->status)->toBe(BulkSend::STATUS_DRAFT)
        ->and($later->recipients()->whereNotNull('form_submission_id')->count())->toBe(0)
        ->and(FormSubmission::count())->toBe(1);
});

/*
| The whole scenario, end to end
*/

/**
 * Sixty-one rows for twenty-five apartments of one to four owners, apartment
 * by apartment, with three apartments that need attention: in 7 the first
 * two owners share a mailbox, 12 has an owner whose address is not one, and
 * 19 has five owners on a form with four signers.
 *
 * @return list<array<string,mixed>>
 */
function scenarioSheet(): array
{
    $rows = [];
    $line = 2;
    foreach (range(1, 25) as $apartment) {
        $count = match ($apartment) {
            19 => 5,
            20 => 2,
            default => ($apartment - 1) % 4 + 1,
        };
        foreach (range(1, $count) as $k) {
            $rows[] = [
                'email' => match (true) {
                    $apartment === 7 && $k <= 2 => 'apt7-family@example.test',
                    $apartment === 12 && $k === 3 => 'apt12-owner3.example.test',
                    default => "apt{$apartment}-owner{$k}@example.test",
                },
                'name' => "Owner {$k} of {$apartment}",
                'phone' => '0522' . sprintf('%03d%03d', $apartment, $k),
                'group' => "דירה {$apartment}",
                'row' => $line++,
                'prefill' => ['apartment' => "דירה {$apartment}"],
            ];
        }
    }

    return $rows;
}

function scenarioRowOf(array $rows, string $email): int
{
    return collect($rows)->firstWhere('email', $email)['row'];
}

function scenarioDecision(string $name, array $extra = []): array
{
    return array_merge([
        'decision' => FormSubmissionParticipant::DECISION_APPROVED,
        'signature' => "typed:{$name}",
        'consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
    ], $extra);
}

it('checks, sends and signs the whole sheet: 23 documents out, 2 held back with their rows', function () {
    config(['signing.evidence_secret' => 'base64:' . base64_encode(str_repeat('s', 32))]);

    // The first owner is the recipient; owners 2-4 come from email fields,
    // and each of them is optional.
    FormSigningStep::factory()->forForm($this->form)->atOrder(1)->create([
        'assignment_mode' => FormSigningStep::ASSIGNMENT_RECIPIENT,
        'assigned_email' => null,
        'assigned_name' => null,
        'label' => 'בעלים 1',
    ]);
    foreach ([2, 3, 4] as $index) {
        FormSigningStep::factory()->forForm($this->form)->atOrder($index)->fromField("owner_{$index}")->optional()
            ->create(['label' => "בעלים {$index}", 'assigned_name' => null, 'assigned_phone_field_id' => "phone_{$index}"]);
    }

    $rows = scenarioSheet();
    expect($rows)->toHaveCount(61);
    $invalidRow = scenarioRowOf($rows, 'apt12-owner3.example.test');
    $fifthOwnerRow = scenarioRowOf($rows, 'apt19-owner5@example.test');

    // The check, before anything is sent.
    $check = groupedRequest('open.workspaces.bulk-sends.estimate', $rows)
        ->assertOk()
        ->assertJsonPath('recipients', 23)
        ->assertJsonPath('total', 23)
        ->assertJsonPath('can_send', true)
        ->assertJsonPath('preflight.summary.documents', 25)
        ->assertJsonPath('preflight.summary.sendable', 23)
        ->assertJsonPath('preflight.summary.error', 2)
        ->assertJsonPath('preflight.summary.signers', 61);

    $documents = collect($check->json('preflight.documents'))->keyBy('group');
    $issue = fn (string $group, string $code) => collect($documents[$group]['issues'])->firstWhere('code', $code);
    expect($documents)->toHaveCount(25)
        ->and($documents['דירה 12']['error'])->toBe(BulkSendPreflight::INVALID_EMAIL)
        ->and($issue('דירה 12', BulkSendPreflight::INVALID_EMAIL)['rows'])->toBe([$invalidRow])
        ->and($documents['דירה 19']['error'])->toBe(BulkSendPreflight::TOO_MANY_SIGNERS)
        ->and($issue('דירה 19', BulkSendPreflight::TOO_MANY_SIGNERS)['rows'])->toBe([$fifthOwnerRow])
        ->and($documents['דירה 7']['error'])->toBeNull()
        ->and($issue('דירה 7', BulkSendPreflight::SHARED_EMAIL))->not->toBeNull()
        ->and(collect($check->json('preflight.row_problems'))->where('severity', 'error')->pluck('row')->all())
        ->toBe([$invalidRow, $fifthOwnerRow]);

    // The send: one unit of quota per apartment that went out.
    $sent = groupedRequest('open.workspaces.bulk-sends.store', $rows, ['send_now' => true])
        ->assertCreated()
        ->assertJsonPath('bulk_send.total_recipients', 25)
        ->assertJsonPath('bulk_send.sent_count', 23)
        ->assertJsonPath('bulk_send.failed_count', 0)
        ->assertJsonPath('preflight.summary.error', 2);

    expect(FormSubmission::count())->toBe(23)
        ->and(PlanPolicy::signedSubmissionsUsed($this->workspace))->toBe(23);

    // Every round opens with its first owner only.
    Mail::assertQueued(SigningInvitationMail::class, 23);

    $bulk = BulkSend::findOrFail($sent->json('bulk_send.id'));
    $held = $bulk->recipients()->where('status', BulkSendRecipient::STATUS_SKIPPED)->orderBy('id')->get();
    expect($held->pluck('group_key')->all())->toBe(['דירה 12', 'דירה 19'])
        ->and($held->pluck('error_code')->all())->toBe([BulkSendPreflight::INVALID_EMAIL, BulkSendPreflight::TOO_MANY_SIGNERS]);

    // What went out is what the check said would: the same people on the
    // same steps in the same order, and the same steps skipped. (On this form
    // a step's place in the round is its routing order.)
    $recipients = $bulk->recipients()->whereNotNull('form_submission_id')
        ->with('submission.participants.step')->get()->keyBy('group_key');
    expect($recipients)->toHaveCount(23);

    foreach ($documents->where('dispatched', true) as $group => $document) {
        $submission = $recipients[$group]->submission;
        $participants = $submission->participants
            ->where('revision', $submission->revision)
            ->where('routing_order', '>=', 1)
            ->sortBy('routing_order')
            ->values();
        $predicted = collect($document['signers'])->where('status', 'will_send')->values();

        expect($participants->map(fn ($p) => [$p->routing_order, $p->step?->label, $p->email, $p->name, $p->phone])->all())
            ->toBe($predicted->map(fn ($s) => [$s['order'], $s['label'], $s['email'], $s['name'], $s['phone']])->all());

        $skipped = ($submission->meta['signing_skipped_steps'] ?? [])[(string) $submission->revision] ?? [];
        expect(array_column($skipped, 'routing_order'))
            ->toBe(collect($document['signers'])->where('status', 'skipped')->pluck('order')->values()->all());
    }

    // Apartment 7: two owners on one mailbox. Each has a link of their own,
    // and each must say who is signing before deciding.
    $apartment = $recipients['דירה 7']->submission;
    [$first, $second, $third] = $apartment->participants->sortBy('routing_order')->values()->all();
    expect([$first->email, $second->email])->toBe(['apt7-family@example.test', 'apt7-family@example.test'])
        ->and($first->status)->toBe(FormSubmissionParticipant::STATUS_NOTIFIED)
        ->and($second->status)->toBe(FormSubmissionParticipant::STATUS_PENDING)
        ->and($third->status)->toBe(FormSubmissionParticipant::STATUS_PENDING);

    $this->actingAsGuest();
    $token = SigningFlowService::make()->issueTokenFor($first->fresh());
    $this->getJson(route('signing.show', $token))
        ->assertOk()
        ->assertJsonPath('participant.shared_email', true)
        ->assertJsonPath('participant.identity_statement_required', true);
    $this->postJson(route('signing.submit', $token), scenarioDecision('Owner 1 of 7'))->assertStatus(422);
    $this->postJson(route('signing.submit', $token), scenarioDecision('Owner 1 of 7', [
        'typed_name' => 'Owner 1 of 7',
        'declared' => true,
    ]))->assertOk();

    // The second owner is asked only now, at the same mailbox, with another link.
    expect($second->fresh()->status)->toBe(FormSubmissionParticipant::STATUS_NOTIFIED)
        ->and($third->fresh()->status)->toBe(FormSubmissionParticipant::STATUS_PENDING);
    $links = [];
    Mail::assertQueued(SigningInvitationMail::class, function (SigningInvitationMail $mail) use (&$links) {
        if ($mail->participant->email === 'apt7-family@example.test') {
            $links[$mail->participant->id] = $mail->signingUrl;
        }

        return true;
    });
    expect(array_keys($links))->toEqualCanonicalizing([$first->id, $second->id])
        ->and(array_unique($links))->toHaveCount(2);

    $this->postJson(route('signing.submit', SigningFlowService::make()->issueTokenFor($second->fresh())), scenarioDecision('Owner 2 of 7', [
        'typed_name' => 'Owner 2 of 7',
        'declared' => true,
    ]))->assertOk();
    expect($third->fresh()->status)->toBe(FormSubmissionParticipant::STATUS_NOTIFIED);

    // The certificate names both, with what each stated, and the owner step
    // nobody was named for.
    $renderer = app(SubmissionPdfRenderer::class);
    $evidence = new ReflectionMethod($renderer, 'buildParticipantEvidence');
    $evidence->setAccessible(true);
    $chain = $evidence->invoke($renderer, $apartment->fresh());
    expect($chain)->toHaveCount(2)
        ->and(array_column($chain, 'shared_email'))->toBe([true, true])
        ->and($chain[0]['identity_statement']['typed_name'])->toBe('Owner 1 of 7')
        ->and($chain[0]['identity_statement']['matches_expected'])->toBeTrue()
        ->and($chain[1]['identity_statement']['typed_name'])->toBe('Owner 2 of 7');

    $skips = new ReflectionMethod($renderer, 'buildSkippedSteps');
    $skips->setAccessible(true);
    expect(array_column($skips->invoke($renderer, $apartment->fresh()), 'label'))->toBe(['בעלים 4']);
});
