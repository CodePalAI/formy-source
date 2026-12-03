<?php

use App\Models\BulkSend;
use App\Models\BulkSendRecipient;
use App\Models\Contact;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Services\BulkSend\BulkSendPreflight;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Testing\TestResponse;

/*
|--------------------------------------------------------------------------
| The row check
|--------------------------------------------------------------------------
|
| Before a batch goes out, every row is turned into the document it will
| become and run through the same planner the signing round starts from. A
| row that would fail is named by its line in the sheet *before* anything is
| sent; a row the check passes is one the send accepts.
|
| Three promises:
|
|  1. **The check is the send.** What the review shows as going out is
|     exactly what goes out, and what it shows as kept back is never sent and
|     never charged.
|  2. **Rows are named, not dropped.** A bad row is kept in the batch history
|     as "not sent", with the reason, rather than quietly vanishing.
|  3. **A value column never routes.** Whatever the sheet writes into a
|     form's answers, the people a document goes to are the ones its signer
|     columns named.
|
*/

beforeEach(function () {
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
    ]);

    Mail::fake();

    $this->owner = $this->actingAsUser($this->createProUser());
    $this->workspace = $this->createUserWorkspace($this->owner);
    $this->form = $this->createForm($this->owner, $this->workspace, [
        'properties' => [
            ['id' => 'email_field', 'type' => 'email', 'name' => 'Recipient'],
            ['id' => 'second_email', 'type' => 'email', 'name' => 'Second signer'],
            ['id' => 'phone_field', 'type' => 'phone_number', 'name' => 'Phone'],
            ['id' => 'price', 'type' => 'text', 'name' => 'Price'],
        ],
    ]);
    $this->form->update(['signing_flow_enabled' => true]);
});

function rowCheckStep(array $attributes = [], string $field = 'email_field', int $order = 1): FormSigningStep
{
    return FormSigningStep::factory()->forForm(test()->form)->atOrder($order)->fromField($field)
        ->create(array_merge(['assigned_name' => null], $attributes));
}

function rowCheck(array $payload): TestResponse
{
    return test()->postJson(route('open.workspaces.bulk-sends.estimate', test()->workspace->id), array_merge([
        'form_id' => test()->form->id,
    ], $payload));
}

function rowCheckStore(array $payload): TestResponse
{
    return test()->postJson(route('open.workspaces.bulk-sends.store', test()->workspace->id), array_merge([
        'form_id' => test()->form->id,
        'expected_form_revision' => test()->form->fresh()->definition_revision,
    ], $payload));
}

it('names an unusable address by its sheet row instead of dropping it', function () {
    rowCheckStep();

    rowCheck(['recipients' => [
        ['email' => 'dana@example.test', 'row' => 2],
        ['email' => 'not an address', 'row' => 3],
        // An empty cell is a row of the sheet too, not a reason to refuse
        // the whole upload.
        ['email' => '', 'row' => 4],
    ]])
        ->assertOk()
        ->assertJsonPath('recipients', 1)
        ->assertJsonPath('total', 1)
        ->assertJsonPath('invalid_removed', 2)
        ->assertJsonPath('preflight.summary.documents', 3)
        ->assertJsonPath('preflight.summary.sendable', 1)
        ->assertJsonPath('preflight.summary.error', 2)
        ->assertJsonPath('preflight.documents.0.status', 'ready')
        ->assertJsonPath('preflight.documents.1.error', 'invalid_email')
        ->assertJsonPath('preflight.documents.1.rows', [3])
        ->assertJsonPath('preflight.documents.1.dispatched', false)
        ->assertJsonPath('preflight.row_problems.0.row', 3)
        ->assertJsonPath('preflight.row_problems.0.severity', 'error')
        ->assertJsonPath('preflight.row_problems.1.row', 4)
        ->assertJsonPath('preflight.row_problems.1.issues.0.code', 'invalid_email');
});

it('keeps a rejected row in the history as not sent, and never charges for it', function () {
    rowCheckStep();

    $response = rowCheckStore([
        'send_now' => true,
        'recipients' => [
            ['email' => 'dana@example.test', 'row' => 2],
            ['email' => 'not an address', 'row' => 3],
        ],
    ])->assertCreated()
        ->assertJsonPath('preflight.summary.sendable', 1)
        ->assertJsonPath('bulk_send.total_recipients', 2)
        ->assertJsonPath('bulk_send.sent_count', 1)
        ->assertJsonPath('bulk_send.failed_count', 0);

    $bulk = BulkSend::findOrFail($response->json('bulk_send.id'));
    $skipped = $bulk->recipients()->where('status', BulkSendRecipient::STATUS_SKIPPED)->sole();

    expect($skipped->error_code)->toBe('invalid_email')
        ->and($skipped->error)->not->toBeEmpty()
        ->and($skipped->source_rows)->toBe([3])
        ->and($skipped->form_submission_id)->toBeNull()
        ->and(FormSubmission::count())->toBe(1)
        ->and($bulk->signature_cost)->toBe(1)
        ->and(\App\Service\Plans\PlanPolicy::signedSubmissionsUsed($this->workspace))->toBe(1);

    // Kept apart from failures: there is nothing to retry, so pressing send
    // again neither resends it nor reopens the batch.
    $this->postJson(route('open.workspaces.bulk-sends.send', [$this->workspace->id, $bulk->id]))
        ->assertStatus(409);
    expect($skipped->fresh()->status)->toBe(BulkSendRecipient::STATUS_SKIPPED);

    $this->getJson(route('open.workspaces.bulk-sends.index', $this->workspace->id))
        ->assertOk()
        ->assertJsonPath('bulk_sends.0.skipped_count', 1);
    $this->getJson(route('open.workspaces.bulk-sends.show', [$this->workspace->id, $bulk->id]))
        ->assertOk()
        ->assertJsonPath('bulk_send.skipped_count', 1);
});

it('reports a repeated address against the row it repeats, and stores it once', function () {
    rowCheckStep();

    rowCheck(['recipients' => [
        ['email' => 'dana@example.test', 'row' => 2],
        ['email' => 'omer@example.test', 'row' => 3],
        ['email' => ' Dana@Example.test ', 'row' => 4],
    ]])
        ->assertOk()
        ->assertJsonPath('recipients', 2)
        ->assertJsonPath('duplicates_removed', 1)
        ->assertJsonPath('preflight.documents.2.error', 'duplicate_email')
        ->assertJsonPath('preflight.documents.2.issues.0.params.row', 2)
        ->assertJsonPath('preflight.duplicates.0.row', 4)
        ->assertJsonPath('preflight.duplicates.0.first_row', 2);

    $response = rowCheckStore(['recipients' => [
        ['email' => 'dana@example.test', 'row' => 2],
        ['email' => 'omer@example.test', 'row' => 3],
        ['email' => 'dana@example.test', 'row' => 4],
    ]])->assertCreated()
        ->assertJsonPath('preflight.duplicate_count', 1);

    expect(BulkSend::findOrFail($response->json('bulk_send.id'))->recipients()->count())->toBe(2);
});

it('warns, without holding the document back, when a texted step has no usable number', function () {
    rowCheckStep([
        'delivery_channel' => FormSigningStep::CHANNEL_SMS,
        'assigned_phone_field_id' => 'phone_field',
    ]);

    $response = rowCheck(['recipients' => [
        ['email' => 'a@example.test', 'phone' => '052-234-5678', 'row' => 2],
        ['email' => 'b@example.test', 'phone' => 'call me', 'row' => 3],
        ['email' => 'c@example.test', 'row' => 4],
    ]])->assertOk()
        ->assertJsonPath('preflight.summary.sendable', 3)
        ->assertJsonPath('preflight.summary.ready', 1)
        ->assertJsonPath('preflight.summary.warning', 2)
        ->assertJsonPath('preflight.documents.0.signers.0.channel', FormSigningStep::CHANNEL_SMS);

    expect(collect($response->json('preflight.documents.1.issues'))->pluck('code')->all())->toBe(['phone_unparseable'])
        ->and(collect($response->json('preflight.documents.2.issues'))->pluck('code')->all())->toBe(['phone_missing_for_sms'])
        // Falls back to email, as the round itself would.
        ->and($response->json('preflight.documents.1.signers.0.channel'))->toBe(FormSigningStep::CHANNEL_EMAIL);
});

it('reports a form that routes nowhere as the form\'s problem rather than the sheet\'s', function () {
    // A fixed step with no usable address fails every document the same way.
    // No row can fix it, so nothing is filtered out: it is reported, the
    // estimate refuses the batch, and a send that comes anyway fails it the
    // way it always has.
    FormSigningStep::factory()->forForm($this->form)->create([
        'assignment_mode' => FormSigningStep::ASSIGNMENT_FIXED,
        'assigned_email' => 'not-an-address',
    ]);

    rowCheck(['recipients' => [
        ['email' => 'a@example.test', 'row' => 2],
        ['email' => 'b@example.test', 'row' => 3],
    ]])
        ->assertOk()
        ->assertJsonPath('recipients', 2)
        ->assertJsonPath('can_send', false)
        ->assertJsonPath('blockers', ['chain_unroutable'])
        ->assertJsonPath('preflight.summary.sendable', 0)
        ->assertJsonPath('preflight.documents.0.error', 'routes_nowhere')
        ->assertJsonPath('preflight.documents.0.dispatched', true);

    $response = rowCheckStore(['send_now' => true, 'recipients' => [
        ['email' => 'a@example.test', 'row' => 2],
        ['email' => 'b@example.test', 'row' => 3],
    ]])->assertCreated()
        ->assertJsonPath('bulk_send.sent_count', 0)
        ->assertJsonPath('bulk_send.failed_count', 2);

    expect(BulkSend::findOrFail($response->json('bulk_send.id'))
        ->recipients()->where('status', BulkSendRecipient::STATUS_SKIPPED)->count())->toBe(0);
});

it('points out when an ungrouped sheet would send every step to the same person', function () {
    rowCheckStep();
    rowCheckStep([], 'second_email', 2);

    $response = rowCheck(['recipients' => [
        ['email' => 'a@example.test', 'row' => 2],
    ]])->assertOk();

    $issue = collect($response->json('preflight.issues'))->firstWhere('code', 'same_address_all_steps');
    expect($issue)->not->toBeNull()
        ->and($issue['severity'])->toBe('info')
        ->and($issue['document'])->toBeNull();
});

it('never lets a value column choose who signs or which phone is texted', function () {
    rowCheckStep([
        'delivery_channel' => FormSigningStep::CHANNEL_SMS,
        'assigned_phone_field_id' => 'phone_field',
    ]);

    $recipients = [[
        'email' => 'dana@example.test',
        'row' => 2,
        // A sheet whose value columns happen to be matched onto the address
        // and phone questions. Neither may route the document.
        'prefill' => [
            'email_field' => 'someone-else@example.test',
            'phone_field' => '+972509999999',
            'price' => '1,200',
        ],
    ]];

    rowCheck(['recipients' => $recipients])
        ->assertOk()
        ->assertJsonPath('preflight.documents.0.signers.0.email', 'dana@example.test')
        ->assertJsonPath('preflight.documents.0.signers.0.phone', null)
        ->assertJsonPath('preview.0.prefill.price', '1,200');

    rowCheckStore(['send_now' => true, 'recipients' => $recipients])->assertCreated();

    $submission = FormSubmission::sole();
    $participant = $submission->participants()->where('routing_order', '>=', 1)->sole();

    expect($participant->email)->toBe('dana@example.test')
        ->and($participant->phone)->toBeNull()
        ->and($submission->data['email_field'])->toBe('dana@example.test')
        ->and($submission->data)->not->toHaveKey('phone_field')
        ->and($submission->data['price'])->toBe('1,200');
});

it('checks what the send sends: every document it passes goes out, and nothing else', function () {
    rowCheckStep();

    $recipients = [
        ['email' => 'a@example.test', 'row' => 2],
        ['email' => 'broken', 'row' => 3],
        ['email' => 'b@example.test', 'row' => 4],
        ['email' => 'a@example.test', 'row' => 5],
        ['email' => 'c@example.test', 'row' => 6],
    ];

    $check = rowCheck(['recipients' => $recipients])->assertOk();
    $passed = collect($check->json('preflight.documents'))
        ->where('dispatched', true)
        ->pluck('signers.0.email')
        ->sort()->values()->all();

    rowCheckStore(['send_now' => true, 'recipients' => $recipients])->assertCreated();

    $sent = FormSubmissionParticipant::query()
        ->where('routing_order', '>=', 1)
        ->pluck('email')
        ->sort()->values()->all();

    expect($sent)->toBe($passed)
        ->and($sent)->toBe(['a@example.test', 'b@example.test', 'c@example.test']);
});

it('treats a contact who is also on the sheet as one document, quietly', function () {
    rowCheckStep();
    $contact = Contact::factory()->create([
        'workspace_id' => $this->workspace->id,
        'email' => 'dana@example.test',
    ]);

    rowCheck([
        'contact_ids' => [$contact->id],
        'recipients' => [['email' => 'dana@example.test', 'row' => 2, 'prefill' => ['price' => '90']]],
    ])
        ->assertOk()
        ->assertJsonPath('recipients', 1)
        ->assertJsonPath('duplicates_removed', 1)
        ->assertJsonPath('preflight.merged_count', 1)
        ->assertJsonPath('preflight.summary.error', 0)
        ->assertJsonPath('preview.0.prefill.price', '90');
});

it('counts, apart from the rows it shows, the contacts it merged or could not use', function () {
    rowCheckStep();
    $dana = Contact::factory()->create(['workspace_id' => $this->workspace->id, 'email' => 'dana@example.test']);
    $broken = Contact::factory()->create(['workspace_id' => $this->workspace->id, 'email' => 'not-an-address']);

    // The repeated and the broken sheet rows are documents the check lists,
    // so only the address-book ones are counted here.
    rowCheck([
        'contact_ids' => [$dana->id, $broken->id],
        'recipients' => [
            ['email' => 'yossi@example.test', 'row' => 2],
            ['email' => 'yossi@example.test', 'row' => 3],
            ['email' => 'broken@', 'row' => 4],
        ],
    ])
        ->assertOk()
        ->assertJsonPath('recipients', 2)
        ->assertJsonPath('duplicates_removed', 1)
        ->assertJsonPath('invalid_removed', 2)
        ->assertJsonPath('preflight.merged_count', 0)
        ->assertJsonPath('preflight.invalid_contact_count', 1)
        ->assertJsonPath('preflight.summary.error', 2);
});

it('checks five thousand rows in well under a second, without a query per row', function () {
    rowCheckStep([
        'delivery_channel' => FormSigningStep::CHANNEL_SMS,
        'assigned_phone_field_id' => 'phone_field',
    ]);
    $form = $this->form->fresh()->load('signingSteps');

    $rows = [];
    for ($i = 1; $i <= 5000; $i++) {
        $rows[] = [
            'email' => "person{$i}@example.test",
            'name' => "Person {$i}",
            'phone' => '0522' . str_pad((string) $i, 6, '0', STR_PAD_LEFT),
            'row' => $i + 1,
            'prefill' => ['price' => (string) $i],
        ];
    }

    // Processor time rather than the wall clock, so a test runner sharing
    // the machine with other suites cannot make the check look slow.
    $cpu = function (): float {
        $usage = getrusage();

        return $usage['ru_utime.tv_sec'] + $usage['ru_utime.tv_usec'] / 1e6
            + $usage['ru_stime.tv_sec'] + $usage['ru_stime.tv_usec'] / 1e6;
    };

    DB::flushQueryLog();
    DB::enableQueryLog();
    $started = $cpu();
    $preflight = BulkSendPreflight::run($form, $rows);
    $seconds = $cpu() - $started;
    $queries = count(DB::getQueryLog());
    DB::disableQueryLog();

    // 2.5 s, not 1: a hosted 2-vCPU runner spent 1.2 s of processor time
    // on this on 2026-10-27 (CI run 40511624118) and failed a green suite.
    // A check that grew with the square of the rows would still take orders
    // of magnitude longer, and the query count is the guard against a
    // query per row.
    expect($preflight->dispatchCount())->toBe(5000)
        ->and($seconds)->toBeLessThan(2.5)
        ->and($queries)->toBeLessThan(10);
});

it('refuses a grouping value or label longer than a batch row can hold', function () {
    rowCheckStep();

    rowCheck([
        'grouping' => ['enabled' => true, 'column_label' => 'Apartment'],
        'recipients' => [['email' => 'a@example.test', 'group' => str_repeat('x', 192)]],
    ])->assertStatus(422)->assertJsonValidationErrors(['recipients.0.group']);

    rowCheck([
        'grouping' => ['enabled' => true, 'column_label' => str_repeat('x', 101)],
        'recipients' => [['email' => 'a@example.test', 'group' => '1']],
    ])->assertStatus(422)->assertJsonValidationErrors(['grouping.column_label']);
});
