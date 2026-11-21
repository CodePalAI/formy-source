<?php

use App\Jobs\BatchFill\ProcessBatchFillRun;
use App\Models\BatchFill\BatchFillList;
use App\Models\BatchFill\BatchFillRun;
use App\Models\BatchFill\BatchFillRunItem;
use App\Models\Forms\FormSubmission;
use App\Models\Integration\FormIntegration;
use App\Notifications\Forms\FormEmailNotification;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Tests\Helpers\BatchFillFixtures as Fx;

/*
|--------------------------------------------------------------------------
| Batch fill: the dry run and the run
|--------------------------------------------------------------------------
|
| Every ticked row becomes an ordinary response through the same pipeline a
| respondent's answer takes, in list order, exactly once, with only the
| messages the owner left switched on.
*/

beforeEach(function () {
    config(['formy.pricing_enabled' => true, 'feature-flags.enabled' => true]);
    $this->owner = $this->actingAsTierUser('lite');
    $this->workspace = $this->createUserWorkspace($this->owner);
    $this->form = Fx::receiptForm($this, $this->owner, $this->workspace);
    $this->rows = Fx::rows(3);

    $this->putJson(route('open.forms.batch-fill.list.save', $this->form->id), [
        'version' => 0,
        'columns' => Fx::columns(),
        'rows' => $this->rows,
    ])->assertOk();
});

function batchFillPayload(array $overrides = []): array
{
    $form = test()->form->fresh();

    return array_replace([
        'idempotency_key' => (string) Str::uuid(),
        'list_version' => BatchFillList::query()->where('form_id', $form->id)->value('version'),
        'form_revision' => $form->definition_revision,
        'shared_values' => Fx::shared(),
        'rows' => array_map(fn (array $row) => ['key' => $row['key'], 'overrides' => []], test()->rows),
        'options' => ['messages' => ['owner_email' => true, 'respondent_copy' => true, 'sms' => true]],
    ], $overrides);
}

function batchFillCheck(array $payload)
{
    return test()->postJson(route('open.forms.batch-fill.check', test()->form->id), $payload);
}

function batchFillStart(array $payload)
{
    return test()->postJson(route('open.forms.batch-fill.runs.store', test()->form->id), $payload);
}

function addEmailIntegration(string $sendTo): FormIntegration
{
    test()->postJson(route('open.forms.integrations.create', test()->form), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => $sendTo,
            'sender_name' => 'ועד הבית',
            'subject' => 'קבלה',
            'email_content' => 'תודה',
            'include_submission_data' => true,
        ],
    ])->assertSuccessful();

    return FormIntegration::query()->where('form_id', test()->form->id)->latest('id')->firstOrFail();
}

it('passes rows the form accepts, and states what the run will do', function () {
    batchFillCheck(batchFillPayload())
        ->assertOk()
        ->assertJsonPath('ok', true)
        ->assertJsonPath('rows_with_errors', 0)
        ->assertJsonPath('summary.count', 3)
        ->assertJsonPath('summary.numbers.from', '1')
        ->assertJsonPath('summary.numbers.to', '3')
        ->assertJsonPath('summary.totals.' . Fx::AMOUNT, 1450 + 350 + 350);
});

it('judges every row by the form\'s own rules, per cell', function () {
    $payload = batchFillPayload();
    $payload['rows'][1]['overrides'] = [Fx::PAYER => ''];
    unset($payload['shared_values'][Fx::COVERS]);

    $response = batchFillCheck($payload)->assertOk()->assertJsonPath('ok', false);

    expect($response->json('rows_with_errors'))->toBe(3)
        ->and($response->json('rows.1.errors'))->toHaveKeys([Fx::PAYER, Fx::COVERS])
        ->and($response->json('rows.0.errors'))->toHaveKey(Fx::COVERS)
        ->and($response->json('rows.0.errors'))->not->toHaveKey(Fx::PAYER);
});

it('flags a repeated value the form requires to be new, which only a later row would fail on', function () {
    $this->form = Fx::receiptForm($this, $this->owner, $this->workspace, [], [[
        'id' => 'ref', 'name' => 'אסמכתא', 'type' => 'text', 'required' => false,
        'validation' => ['error_conditions' => ['conditions' => [
            'operatorIdentifier' => 'and',
            'children' => [[
                'identifier' => 'ref',
                'value' => ['operator' => 'does_not_exist_in_submissions', 'property_meta' => ['id' => 'ref', 'type' => 'text'], 'value' => true],
            ]],
        ]], 'error_message' => 'כבר קיים'],
    ]]);
    $this->putJson(route('open.forms.batch-fill.list.save', $this->form->id), [
        'version' => 0,
        'columns' => [...Fx::columns(), 'ref'],
        'rows' => array_map(fn (array $row) => array_merge_recursive($row, ['values' => ['ref' => 'A-1']]), $this->rows),
    ])->assertOk();

    $response = batchFillCheck(batchFillPayload())->assertOk();

    expect($response->json('rows.0.errors'))->not->toHaveKey('ref')
        ->and($response->json('rows.1.errors'))->toHaveKey('ref')
        ->and($response->json('rows.2.errors'))->toHaveKey('ref');
});

it('says when the rows do not fit under the response cap', function () {
    $this->form->update(['max_submissions_count' => 2]);

    batchFillCheck(batchFillPayload())->assertOk()
        ->assertJsonPath('ok', false)
        ->assertJsonPath('summary.capacity.remaining', 2);

    batchFillStart(batchFillPayload())->assertUnprocessable()->assertJsonPath('code', 'capacity_exceeded');
});

it('creates one ordinary response per row, numbered in list order', function () {
    $run = batchFillStart(batchFillPayload())->assertCreated()->json('run');

    $submissions = FormSubmission::query()->where('form_id', $this->form->id)->orderBy('id')->get();
    expect($submissions)->toHaveCount(3);

    foreach ($submissions as $index => $submission) {
        $row = $this->rows[$index];
        expect($submission->status)->toBe(FormSubmission::STATUS_COMPLETED)
            ->and($submission->data[Fx::PAYER])->toBe($row['values'][Fx::PAYER])
            ->and($submission->data[Fx::COVERS])->toBe('נובמבר 2026')
            ->and((string) $submission->data[Fx::NUMBER])->toBe((string) ($index + 1))
            ->and($submission->meta['batch_fill'])->toBe([
                'run' => $run['uuid'],
                'row' => $row['key'],
                'by' => $this->owner->id,
            ]);
    }
    expect($submissions[0]->data[Fx::AMOUNT])->toBe(1450);

    $stored = BatchFillRun::query()->where('uuid', $run['uuid'])->firstOrFail();
    expect($stored->status)->toBe(BatchFillRun::STATUS_COMPLETED)
        ->and($stored->created_count)->toBe(3)
        ->and($stored->active_form_id)->toBeNull();

    // A created row's answers leave the run: the response is the record now.
    expect(BatchFillRunItem::query()->whereNotNull('values')->count())->toBe(0)
        ->and(BatchFillRunItem::query()->pluck('submission_number')->all())->toBe(['1', '2', '3']);
});

it('fires the ordinary submission event for every response', function () {
    Event::fake([\App\Events\Forms\FormSubmitted::class]);

    batchFillStart(batchFillPayload())->assertCreated();

    Event::assertDispatchedTimes(\App\Events\Forms\FormSubmitted::class, 3);
    Event::assertDispatched(\App\Events\Forms\FormSubmitted::class, function ($event) {
        return ($event->deliveryContext['batch_fill']['suppress'] ?? null) === []
            && $event->isEdit === false;
    });
});

it('returns the same run for the same confirmation, and creates nothing twice', function () {
    $payload = batchFillPayload();

    $first = batchFillStart($payload)->assertCreated()->json('run.uuid');
    $second = batchFillStart($payload)->assertOk()->json('run.uuid');

    expect($second)->toBe($first)
        ->and(FormSubmission::query()->where('form_id', $this->form->id)->count())->toBe(3)
        ->and(BatchFillRun::query()->count())->toBe(1);
});

it('runs one batch at a time per form', function () {
    Queue::fake([ProcessBatchFillRun::class]);

    batchFillStart(batchFillPayload())->assertCreated();
    batchFillStart(batchFillPayload())->assertStatus(409)->assertJsonPath('code', 'active_run');
});

it('refuses a run against a list someone else changed since the check', function () {
    batchFillStart(batchFillPayload(['list_version' => 99]))->assertStatus(409)->assertJsonPath('code', 'list_conflict');
});

it('refuses a run against a form that changed since the check', function () {
    batchFillStart(batchFillPayload(['form_revision' => $this->form->definition_revision + 5]))->assertStatus(412);
});

it('pauses a run when the form changes under it, and continues after a re-check', function () {
    Queue::fake([ProcessBatchFillRun::class]);
    $uuid = batchFillStart(batchFillPayload())->assertCreated()->json('run.uuid');
    $run = BatchFillRun::query()->where('uuid', $uuid)->firstOrFail();

    // Someone edits the form while the run waits in the queue.
    \Illuminate\Support\Facades\DB::table('forms')->where('id', $this->form->id)
        ->update(['definition_revision' => $this->form->definition_revision + 1]);
    (new ProcessBatchFillRun($run->id))->handle();

    expect($run->fresh()->status)->toBe(BatchFillRun::STATUS_PAUSED)
        ->and($run->fresh()->pause_reason)->toBe(BatchFillRun::PAUSE_FORM_CHANGED)
        ->and(FormSubmission::query()->count())->toBe(0);

    $this->postJson(route('open.forms.batch-fill.runs.resume', [$this->form->id, $uuid]), [
        'form_revision' => $this->form->fresh()->definition_revision,
    ])->assertOk();
    (new ProcessBatchFillRun($run->id))->handle();

    expect($run->fresh()->status)->toBe(BatchFillRun::STATUS_COMPLETED)
        ->and(FormSubmission::query()->count())->toBe(3);
});

it('stops at the response cap, skipping the rows that do not fit', function () {
    Queue::fake([ProcessBatchFillRun::class]);
    $uuid = batchFillStart(batchFillPayload())->assertCreated()->json('run.uuid');
    $run = BatchFillRun::query()->where('uuid', $uuid)->firstOrFail();

    // Room runs out while the run waits: responses from the public link,
    // say, against a cap of two.
    \Illuminate\Support\Facades\DB::table('forms')->where('id', $this->form->id)
        ->update(['max_submissions_count' => 2]);
    (new ProcessBatchFillRun($run->id))->handle();

    expect(FormSubmission::query()->count())->toBe(2)
        ->and($run->fresh()->status)->toBe(BatchFillRun::STATUS_COMPLETED)
        ->and(BatchFillRunItem::query()->where('status', BatchFillRunItem::STATUS_SKIPPED)->count())->toBe(1);
});

it('reports a row the form refuses on that row, and lets the owner fix and retry it', function () {
    $payload = batchFillPayload();
    $payload['rows'][1]['overrides'] = [Fx::PAYER => ''];

    $run = batchFillStart($payload)->assertCreated()->json('run');
    $failed = collect($run['items'])->firstWhere('status', 'failed');

    expect($run['created_count'])->toBe(2)
        ->and($run['failed_count'])->toBe(1)
        ->and($failed['row_key'])->toBe($this->rows[1]['key'])
        ->and($failed['errors'])->toHaveKey(Fx::PAYER);

    $retried = $this->postJson(route('open.forms.batch-fill.runs.retry', [$this->form->id, $run['uuid']]), [
        'items' => [['id' => $failed['id'], 'overrides' => [Fx::PAYER => 'דייר 2']]],
    ])->assertOk()->json('run');

    expect($retried['status'])->toBe('completed')
        ->and($retried['created_count'])->toBe(3)
        ->and($retried['failed_count'])->toBe(0)
        ->and(FormSubmission::query()->count())->toBe(3);
});

it('cancels a run, keeping what was created and skipping the rest', function () {
    Queue::fake([ProcessBatchFillRun::class]);
    $uuid = batchFillStart(batchFillPayload())->assertCreated()->json('run.uuid');

    $this->postJson(route('open.forms.batch-fill.runs.cancel', [$this->form->id, $uuid]))
        ->assertOk()
        ->assertJsonPath('run.status', 'cancelled');

    $run = BatchFillRun::query()->where('uuid', $uuid)->firstOrFail();
    (new ProcessBatchFillRun($run->id))->handle();

    expect(FormSubmission::query()->count())->toBe(0)
        ->and(BatchFillRunItem::query()->where('status', BatchFillRunItem::STATUS_SKIPPED)->count())->toBe(3)
        ->and($run->fresh()->active_form_id)->toBeNull();
});

it('locks the run before its row, in the order a stop locks them, so the two never deadlock', function () {
    Queue::fake([ProcessBatchFillRun::class]);
    $uuid = batchFillStart(batchFillPayload(['rows' => [['key' => $this->rows[0]['key'], 'overrides' => []]]]))
        ->assertCreated()->json('run.uuid');
    $run = BatchFillRun::query()->where('uuid', $uuid)->firstOrFail();

    $statements = [];
    \Illuminate\Support\Facades\DB::listen(function ($query) use (&$statements) {
        $statements[] = $query->sql;
    });
    (new ProcessBatchFillRun($run->id))->handle();

    $runLock = collect($statements)->search(fn (string $sql) => str_contains($sql, 'select "id", "status" from "batch_fill_runs"'));
    $itemLock = collect($statements)->search(fn (string $sql) => str_contains($sql, 'from "batch_fill_run_items" where "batch_fill_run_items"."id" = ? and "run_id" = ?'));
    $insert = collect($statements)->search(fn (string $sql) => str_starts_with($sql, 'insert into "form_submissions"'));

    expect($runLock)->toBeInt()
        ->and($itemLock)->toBeInt()
        ->and($insert)->toBeInt()
        ->and($runLock)->toBeLessThan($itemLock)
        ->and($itemLock)->toBeLessThan($insert)
        ->and(FormSubmission::query()->count())->toBe(1);

    // A stop takes the run first too, then its rows.
    $statements = [];
    $this->postJson(route('open.forms.batch-fill.runs.cancel', [$this->form->id, $uuid]))->assertOk();
    $cancelRun = collect($statements)->search(fn (string $sql) => str_starts_with($sql, 'select * from "batch_fill_runs" where "batch_fill_runs"."id" = ?'));
    $cancelItems = collect($statements)->search(fn (string $sql) => str_starts_with($sql, 'update "batch_fill_run_items"'));
    expect($cancelRun)->toBeInt();
    if ($cancelItems !== false) {
        expect($cancelRun)->toBeLessThan($cancelItems);
    }
});

it('creates nothing for a row once its run has stopped, and the runner ends there', function () {
    Queue::fake([ProcessBatchFillRun::class]);
    $uuid = batchFillStart(batchFillPayload())->assertCreated()->json('run.uuid');
    $run = BatchFillRun::query()->where('uuid', $uuid)->firstOrFail();
    $item = $run->items()->orderBy('position')->firstOrFail();
    // Stopped between the runner reading it and the row being written.
    $run->forceFill(['status' => BatchFillRun::STATUS_PAUSED, 'pause_reason' => BatchFillRun::PAUSE_PLAN])->save();

    expect(fn () => \App\Jobs\Form\StoreFormSubmissionJob::forBatchFill(
        $this->owner,
        $this->form->fresh(),
        (int) $run->form_revision,
        (array) $item->values,
        new \App\Services\BatchFill\BatchFillItemRef($run->id, $run->uuid, $item->id, $item->row_key, []),
    )->handle())->toThrow(\App\Exceptions\BatchFillException::class);

    expect(FormSubmission::query()->count())->toBe(0)
        ->and($item->fresh()->status)->toBe(BatchFillRunItem::STATUS_PENDING);
});

it('never turns a stopped run back into a paused or finished one', function () {
    Queue::fake([ProcessBatchFillRun::class]);
    $uuid = batchFillStart(batchFillPayload())->assertCreated()->json('run.uuid');
    $this->postJson(route('open.forms.batch-fill.runs.cancel', [$this->form->id, $uuid]))->assertOk();
    $run = BatchFillRun::query()->where('uuid', $uuid)->firstOrFail();

    (new ProcessBatchFillRun($run->id))->handle();

    expect($run->fresh()->status)->toBe(BatchFillRun::STATUS_CANCELLED)
        ->and(FormSubmission::query()->count())->toBe(0);
});

it('lets another member continue a run its creator can no longer run, as themselves', function () {
    Queue::fake([ProcessBatchFillRun::class]);
    $uuid = batchFillStart(batchFillPayload())->assertCreated()->json('run.uuid');
    $run = BatchFillRun::query()->where('uuid', $uuid)->firstOrFail();

    // The treasurer who started it is made read-only before it runs.
    $this->workspace->users()->updateExistingPivot($this->owner->id, ['role' => 'readonly']);
    (new ProcessBatchFillRun($run->id))->handle();
    expect($run->fresh()->status)->toBe(BatchFillRun::STATUS_PAUSED)
        ->and($run->fresh()->pause_reason)->toBe(BatchFillRun::PAUSE_NOT_ALLOWED)
        ->and(FormSubmission::query()->count())->toBe(0);

    $chair = $this->createUser();
    $this->workspace->users()->attach($chair, ['role' => 'admin']);
    $this->actingAsGuest()->actingAsUser($chair);
    $this->postJson(route('open.forms.batch-fill.runs.resume', [$this->form->id, $uuid]), [
        'form_revision' => $this->form->fresh()->definition_revision,
    ])->assertOk();
    (new ProcessBatchFillRun($run->id))->handle();

    $by = FormSubmission::query()->get()->map(fn (FormSubmission $submission) => $submission->meta['batch_fill']['by'] ?? null)->unique()->values()->all();
    expect($run->fresh()->status)->toBe(BatchFillRun::STATUS_COMPLETED)
        ->and(FormSubmission::query()->count())->toBe(3)
        ->and($by)->toBe([$chair->id])
        ->and($run->fresh()->created_by)->toBe($this->owner->id);
});

it('sends only the messages the owner left switched on', function () {
    addEmailIntegration($this->owner->email);
    addEmailIntegration('<span mention="true" mention-field-id="' . Fx::EMAIL . '" mention-fallback=""></span>');
    Notification::fake();

    $payload = batchFillPayload(['options' => ['messages' => ['owner_email' => true, 'respondent_copy' => false, 'sms' => true]]]);

    batchFillCheck($payload)->assertOk()
        ->assertJsonPath('summary.messages.owner_email.count', 3)
        ->assertJsonPath('summary.messages.respondent_copy.count', 3);

    batchFillStart($payload)->assertCreated();

    $recipients = [];
    Notification::assertSentOnDemand(FormEmailNotification::class, function ($notification, $channels, $notifiable) use (&$recipients) {
        $recipients[] = $notifiable->routes['mail'] ?? null;

        return true;
    });
    expect($recipients)->toBe(array_fill(0, 3, $this->owner->email));
});

it('sends the copy to each payer when the owner leaves it on', function () {
    addEmailIntegration('<span mention="true" mention-field-id="' . Fx::EMAIL . '" mention-fallback=""></span>');
    Notification::fake();

    batchFillStart(batchFillPayload())->assertCreated();

    foreach (['tenant1@example.com', 'tenant2@example.com', 'tenant3@example.com'] as $tenant) {
        Notification::assertSentOnDemand(
            FormEmailNotification::class,
            fn ($notification, $channels, $notifiable) => ($notifiable->routes['mail'] ?? null) === $tenant,
        );
    }
});

it('leaves an ordinary public response exactly as it was, messages included', function () {
    addEmailIntegration($this->owner->email);
    addEmailIntegration('<span mention="true" mention-field-id="' . Fx::EMAIL . '" mention-fallback=""></span>');
    // A run with every message switched off exists for this form, and must
    // reach no response but its own.
    batchFillStart(batchFillPayload(['options' => ['messages' => ['owner_email' => false, 'respondent_copy' => false, 'sms' => false]]]))
        ->assertCreated();
    $before = BatchFillRunItem::query()->orderBy('id')->get(['id', 'status', 'submission_id'])->toArray();
    Notification::fake();
    Event::fake([\App\Events\Forms\FormSubmitted::class]);

    $form = $this->form->fresh();
    $this->actingAsGuest();
    $this->postJson(route('forms.answer', $form->slug), [
        Fx::PAYER => 'שכן מהרחוב',
        Fx::APARTMENT => '9',
        Fx::AMOUNT => 350,
        Fx::METHOD => 'מזומן',
        Fx::COVERS => 'נובמבר 2026',
        Fx::PAID_ON => '2026-11-02',
        Fx::EMAIL => 'neighbour@example.com',
        'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    $public = FormSubmission::query()->latest('id')->firstOrFail();
    expect($public->meta ?? [])->not->toHaveKey('batch_fill');
    Event::assertDispatched(\App\Events\Forms\FormSubmitted::class, function ($event) {
        expect($event->deliveryContext)->toBe(['version' => 1, 'drive_delivery_ids' => []]);

        return true;
    });

    // The listener the event reaches sends both messages, as it always did.
    Event::dispatched(\App\Events\Forms\FormSubmitted::class)->each(
        fn (array $dispatch) => app(\App\Listeners\Forms\NotifyFormSubmission::class)->handle($dispatch[0]),
    );
    $recipients = [];
    Notification::assertSentOnDemand(FormEmailNotification::class, function ($notification, $channels, $notifiable) use (&$recipients) {
        $recipients[] = $notifiable->routes['mail'] ?? null;

        return true;
    });
    expect($recipients)->toEqualCanonicalizing([$this->owner->email, 'neighbour@example.com'])
        ->and(BatchFillRunItem::query()->orderBy('id')->get(['id', 'status', 'submission_id'])->toArray())->toBe($before);
});

it('draws copies on the hourly outbound allowance, and pauses when it runs out', function () {
    config(['signing.abuse.max_invitations_per_workspace_per_hour' => 1]);
    addEmailIntegration('<span mention="true" mention-field-id="' . Fx::EMAIL . '" mention-fallback=""></span>');
    Notification::fake();

    batchFillCheck(batchFillPayload())->assertOk()
        ->assertJsonPath('summary.messages.respondent_copy.invite_cap.pauses_after', 1);

    $run = batchFillStart(batchFillPayload())->assertCreated()->json('run');

    expect($run['status'])->toBe('paused')
        ->and($run['pause_reason'])->toBe('invite_cap')
        ->and($run['resume_at'])->not->toBeNull()
        ->and(FormSubmission::query()->count())->toBe(1);
});

it('asks for an acknowledgement before a run sets Morning off', function () {
    FormIntegration::query()->create([
        'form_id' => $this->form->id,
        'integration_id' => 'morning',
        'status' => FormIntegration::STATUS_ACTIVE,
        'data' => ['document_type' => 305],
        'logic' => [],
    ]);

    batchFillCheck(batchFillPayload())->assertOk()
        ->assertJsonPath('summary.morning.count', 3)
        ->assertJsonPath('summary.morning.document_types', [305]);

    batchFillStart(batchFillPayload())->assertUnprocessable()->assertJsonPath('code', 'morning_acknowledgement_required');
    batchFillStart(batchFillPayload(['acknowledge_morning' => true]))->assertCreated();
});

it('shows each row its last response, and forgets one that was deleted', function () {
    batchFillStart(batchFillPayload())->assertCreated();

    $state = $this->getJson(route('open.forms.batch-fill.show', $this->form->id))->assertOk();
    expect($state->json('list.rows.0.last.number'))->toBe('1')
        ->and($state->json('list.rows.2.last.number'))->toBe('3')
        ->and($state->json('last_run.shared_values.' . Fx::COVERS))->toBe('נובמבר 2026');

    FormSubmission::query()->where('form_id', $this->form->id)->orderBy('id')->first()->delete();

    $state = $this->getJson(route('open.forms.batch-fill.show', $this->form->id))->assertOk();
    expect($state->json('list.rows.0.last'))->toBeNull();
});

it('keeps read-only members from starting a run', function () {
    $reader = $this->createUser();
    $this->workspace->users()->attach($reader, ['role' => 'readonly']);
    $this->actingAsGuest()->actingAsUser($reader);

    batchFillStart(batchFillPayload())->assertForbidden();
    expect(BatchFillRun::query()->count())->toBe(0);
});

it('never runs on a form that became ineligible after the run started', function () {
    Queue::fake([ProcessBatchFillRun::class]);
    $uuid = batchFillStart(batchFillPayload())->assertCreated()->json('run.uuid');
    $run = BatchFillRun::query()->where('uuid', $uuid)->firstOrFail();

    // Written underneath the revision on purpose: the admission check inside
    // the lock must catch it on its own, whatever else would.
    $properties = $this->form->properties;
    $properties[] = ['id' => 'sig', 'name' => 'חתימה', 'type' => 'signature', 'required' => false];
    \Illuminate\Support\Facades\DB::table('forms')->where('id', $this->form->id)
        ->update(['properties' => json_encode($properties)]);
    (new ProcessBatchFillRun($run->id))->handle();

    expect($run->fresh()->pause_reason)->toBe(BatchFillRun::PAUSE_FORM_INELIGIBLE)
        ->and(FormSubmission::query()->count())->toBe(0);
});

it('drops answers of rows that never became responses, then old runs', function () {
    $payload = batchFillPayload();
    $payload['rows'][0]['overrides'] = [Fx::PAYER => ''];
    batchFillStart($payload)->assertCreated();

    BatchFillRun::query()->update(['finished_at' => now()->subDays(31)]);
    $this->artisan('formy:batch-fill-prune')->assertSuccessful();
    expect(BatchFillRunItem::query()->whereNotNull('values')->count())->toBe(0)
        ->and(BatchFillRun::query()->count())->toBe(1);

    BatchFillRun::query()->update(['finished_at' => now()->subDays(401)]);
    $this->artisan('formy:batch-fill-prune')->assertSuccessful();
    expect(BatchFillRun::query()->count())->toBe(0);
});

it('hands a stalled run to a fresh job', function () {
    Queue::fake([ProcessBatchFillRun::class]);
    batchFillStart(batchFillPayload())->assertCreated();
    BatchFillRun::query()->update(['status' => BatchFillRun::STATUS_RUNNING, 'heartbeat_at' => now()->subHour()]);

    $this->artisan('formy:batch-fill-sweep')->assertSuccessful();

    Queue::assertPushed(ProcessBatchFillRun::class, 2);
});

it('says on each response that batch fill made it, and who ran it', function () {
    batchFillStart(batchFillPayload())->assertCreated();

    $response = $this->getJson(route('open.forms.submissions.index', $this->form->id))->assertOk();
    $row = collect($response->json('data'))->first();

    expect($row['meta']['batch_fill']['created_by'])->toBe(['id' => $this->owner->id, 'name' => $this->owner->name])
        ->and($row['data']['meta.batch_fill'])->toBe($this->owner->name);
});

it('offers who created each response as an export column', function () {
    batchFillStart(batchFillPayload())->assertCreated();

    $fields = app(\App\Service\Forms\SubmissionExportWriter::class)
        ->fields($this->form->fresh(), [Fx::PAYER => true, 'meta.batch_fill' => true], 'csv');

    expect(collect($fields)->pluck('id')->all())->toContain('meta.batch_fill');

    // Through the export the responses tab calls, with the column it offers.
    $response = $this->postJson(route('open.forms.submissions.export', [
        'form' => $this->form,
        'format' => 'csv',
        'columns' => [Fx::PAYER => true, 'meta.batch_fill' => true],
    ]))->assertSuccessful();

    expect($response->streamedContent())
        ->toContain(trans('messages.form_submission.batch_fill_column'))
        ->toContain($this->owner->name);
});

it('tells the form page whether to offer the tab', function () {
    $this->getJson(route('open.forms.show', $this->form->slug))
        ->assertOk()
        ->assertJsonPath('batch_fill.eligible', true)
        ->assertJsonPath('batch_fill.has_list', true);
});

it('leaves the tab out of the list of forms, which has no tabs and would pay for it per form', function () {
    Fx::receiptForm($this, $this->owner, $this->workspace);
    Fx::receiptForm($this, $this->owner, $this->workspace);

    $queries = 0;
    \Illuminate\Support\Facades\DB::listen(function ($query) use (&$queries) {
        if (str_contains($query->sql, 'batch_fill_lists') || str_contains($query->sql, 'form_signing_steps')) {
            $queries++;
        }
    });
    $response = $this->getJson(route('open.forms.index-all'))->assertOk()->json();
    $forms = array_is_list($response) ? $response : ($response['data'] ?? []);

    expect($forms)->toHaveCount(3)
        ->and(collect($forms)->every(fn (array $form) => !array_key_exists('batch_fill', $form)))->toBeTrue()
        ->and($queries)->toBe(0);
});
