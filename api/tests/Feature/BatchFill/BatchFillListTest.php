<?php

use App\Models\BatchFill\BatchFillList;
use App\Models\BatchFill\BatchFillRow;
use App\Models\Forms\FormSigningStep;
use Illuminate\Support\Str;
use Tests\Helpers\BatchFillFixtures as Fx;

/*
|--------------------------------------------------------------------------
| Batch fill: who may use it, on which forms, and the saved list
|--------------------------------------------------------------------------
|
| The list is personal data the owner keeps on purpose, saved as a whole
| against the version they edited. It holds only fields batch fill can write,
| read the way the form reads an answer, and never a payment card number.
*/

beforeEach(function () {
    config(['formy.pricing_enabled' => true, 'feature-flags.enabled' => true]);
    $this->owner = $this->actingAsTierUser('lite');
    $this->workspace = $this->createUserWorkspace($this->owner);
    $this->form = Fx::receiptForm($this, $this->owner, $this->workspace);
});

function saveBatchFillList(array $rows, int $version = 0, ?array $columns = null)
{
    return test()->putJson(route('open.forms.batch-fill.list.save', test()->form->id), [
        'version' => $version,
        'columns' => $columns ?? Fx::columns(),
        'rows' => $rows,
    ]);
}

it('saves a list, reading each cell the way the form reads an answer', function () {
    $rows = Fx::rows(2);
    $rows[1]['values'][Fx::METHOD] = 'העברה';

    saveBatchFillList($rows)->assertOk()
        ->assertJsonPath('list.version', 1)
        ->assertJsonPath('list.columns', Fx::columns())
        ->assertJsonPath('list.rows.0.values.' . Fx::AMOUNT, 1450)
        ->assertJsonPath('list.rows.1.values.' . Fx::AMOUNT, 350)
        // "העברה" is a whole word of exactly one option, so it is that option.
        ->assertJsonPath('list.rows.1.values.' . Fx::METHOD, 'העברה בנקאית')
        ->assertJsonPath('list.rows.0.key', $rows[0]['key']);

    expect(BatchFillRow::query()->count())->toBe(2);
});

it('keeps a value the form would refuse, flagged, so the owner can fix it', function () {
    $rows = Fx::rows(1);
    $rows[0]['values'][Fx::METHOD] = 'ביטקוין';

    saveBatchFillList($rows)->assertOk()
        ->assertJsonPath('list.rows.0.values.' . Fx::METHOD, 'ביטקוין')
        ->assertJsonPath('list.rows.0.problems.' . Fx::METHOD, 'invalid_option');
});

it('never stores a payment card number', function () {
    $rows = Fx::rows(1);
    $rows[0]['values'][Fx::PAYER] = '4242 4242 4242 4242';

    saveBatchFillList($rows)->assertUnprocessable()->assertJsonValidationErrors(['rows.0.values.' . Fx::PAYER]);

    expect(BatchFillList::query()->count())->toBe(0);
});

it('refuses a column the list cannot hold', function () {
    saveBatchFillList(Fx::rows(1), 0, [Fx::PAYER, Fx::NUMBER])->assertUnprocessable()->assertJsonValidationErrors(['columns']);
});

it('refuses a save made against an older version, and says who saved', function () {
    saveBatchFillList(Fx::rows(2))->assertOk();

    saveBatchFillList(Fx::rows(1), 0)
        ->assertStatus(409)
        ->assertJsonPath('code', 'list_conflict')
        ->assertJsonPath('current_version', 1)
        ->assertJsonPath('updated_by.id', $this->owner->id);
});

it('keeps a row identity across saves, so an undo brings its history back', function () {
    $rows = Fx::rows(3);
    saveBatchFillList($rows)->assertOk();

    // Delete the middle row, then put it back with the same key.
    saveBatchFillList([$rows[0], $rows[2]], 1)->assertOk();
    expect(BatchFillRow::query()->where('key', $rows[1]['key'])->exists())->toBeFalse();

    saveBatchFillList($rows, 2)->assertOk()->assertJsonPath('list.rows.1.key', $rows[1]['key']);
    expect(BatchFillRow::query()->count())->toBe(3);
});

it('caps the list at the configured number of rows', function () {
    config(['batch_fill.max_list_rows' => 2]);

    saveBatchFillList(Fx::rows(3))->assertUnprocessable()->assertJsonValidationErrors(['rows']);
});

it('deletes the list against its version', function () {
    saveBatchFillList(Fx::rows(2))->assertOk();

    $this->deleteJson(route('open.forms.batch-fill.list.delete', $this->form->id), ['version' => 1])
        ->assertOk();

    expect(BatchFillList::query()->count())->toBe(0)
        ->and(BatchFillRow::query()->count())->toBe(0);
});

it('reads pasted cells for the preview without saving anything', function () {
    $this->postJson(route('open.forms.batch-fill.normalize', $this->form->id), [
        'columns' => [Fx::PAYER, Fx::AMOUNT, null, Fx::METHOD],
        'rows' => [
            ['משה כהן', '1,450 ₪', 'ignored', 'מזומן'],
            ['רות לוי', 'שלוש מאות', '', 'ביט'],
            ['039337423', '₪350', '', 'מזומן'],
        ],
    ])->assertOk()
        ->assertJsonPath('rows.0.values.' . Fx::AMOUNT, 1450)
        ->assertJsonPath('rows.1.problems.' . Fx::AMOUNT . '.reason', 'invalid_value')
        ->assertJsonPath('rows.1.problems.' . Fx::METHOD . '.reason', 'invalid_option')
        // A valid Israeli identity number is flagged so the owner is told.
        ->assertJsonPath('sensitive', [Fx::PAYER]);

    expect(BatchFillList::query()->count())->toBe(0);
});

it('shows the state with eligibility and the plan, even on Free', function () {
    $free = $this->actingAsGuest()->actingAsUser($this->createUser());
    $workspace = $this->createUserWorkspace($free);
    $form = Fx::receiptForm($this, $free, $workspace);

    $this->getJson(route('open.forms.batch-fill.show', $form->id))
        ->assertOk()
        ->assertJsonPath('entitled', false)
        ->assertJsonPath('plan.target_plan', 'lite')
        ->assertJsonPath('eligibility.eligible', true)
        ->assertJsonPath('list', null);
});

it('refuses changes on Free with the plan payload the upgrade prompt reads', function () {
    $free = $this->actingAsGuest()->actingAsUser($this->createUser());
    $workspace = $this->createUserWorkspace($free);
    $this->form = Fx::receiptForm($this, $free, $workspace);

    saveBatchFillList(Fx::rows(1))
        ->assertForbidden()
        ->assertJsonPath('type', 'plan_limit')
        ->assertJsonPath('code', 'batch_fill')
        ->assertJsonPath('target_plan', 'lite');
});

it('says the installation cannot provide it when switched off, with no plan to sell', function () {
    config(['batch_fill.enabled' => false]);

    saveBatchFillList(Fx::rows(1))
        ->assertForbidden()
        ->assertJsonPath('code', 'batch_fill')
        ->assertJsonPath('target_plan', null)
        ->assertJsonPath('context.reason', 'feature_unavailable');
});

it('is available on every tier when pricing is off', function () {
    config(['formy.pricing_enabled' => false]);
    $free = $this->actingAsGuest()->actingAsUser($this->createUser());
    $workspace = $this->createUserWorkspace($free);
    $this->form = Fx::receiptForm($this, $free, $workspace);

    saveBatchFillList(Fx::rows(1))->assertOk();
});

it('is held back during the signature-form trial, like bulk send', function () {
    $trialing = $this->createUser();
    $this->startSignatureTrial($trialing);
    $this->actingAsGuest()->actingAsUser($trialing);
    $workspace = $this->createUserWorkspace($trialing);
    $this->form = Fx::receiptForm($this, $trialing, $workspace);

    saveBatchFillList(Fx::rows(1))->assertForbidden()->assertJsonPath('code', 'batch_fill');

    $this->getJson(route('open.forms.batch-fill.show', $this->form->id))
        ->assertOk()
        ->assertJsonPath('plan.trial_withheld', true);
});

it('keeps read-only members out entirely', function () {
    $reader = $this->createUser();
    $this->workspace->users()->attach($reader, ['role' => 'readonly']);
    $this->actingAsGuest()->actingAsUser($reader);

    $this->getJson(route('open.forms.batch-fill.show', $this->form->id))->assertForbidden();
    saveBatchFillList(Fx::rows(1))->assertForbidden();
});

it('keeps people outside the workspace out', function () {
    $this->actingAsGuest()->actingAsUser($this->createUser());

    $this->getJson(route('open.forms.batch-fill.show', $this->form->id))->assertForbidden();
});

it('explains why a form cannot be batch filled', function (array $extra, array $data, string $code) {
    $form = Fx::receiptForm($this, $this->owner, $this->workspace, $data, $extra);

    $this->getJson(route('open.forms.batch-fill.show', $form->id))
        ->assertOk()
        ->assertJsonPath('eligibility.eligible', false)
        ->assertJsonPath('eligibility.blockers.0.code', $code);
})->with([
    'a signature field' => [[['id' => 'sig', 'name' => 'חתימה', 'type' => 'signature', 'required' => false]], [], 'signature_field'],
    'a payment field' => [[['id' => 'pay', 'name' => 'תשלום', 'type' => 'payment', 'required' => false]], [], 'payment_field'],
    'a required upload' => [[['id' => 'up', 'name' => 'קבלה סרוקה', 'type' => 'files', 'required' => true]], [], 'required_upload'],
    'a required table' => [[['id' => 'mx', 'name' => 'טבלה', 'type' => 'matrix', 'required' => true, 'rows' => ['a'], 'columns' => ['b']]], [], 'unsupported_required_field'],
    'record matching' => [[], ['database_fields_update' => [Fx::APARTMENT]], 'record_matching'],
]);

it('refuses a form that runs a signing round, pointing the owner elsewhere', function () {
    FormSigningStep::create([
        'form_id' => $this->form->id,
        'routing_order' => 1,
        'action' => FormSigningStep::ACTION_SIGN,
        'assignment_mode' => FormSigningStep::ASSIGNMENT_FIXED,
        'assigned_email' => 'signer@example.com',
        'assigned_name' => 'Signer',
    ]);

    $this->getJson(route('open.forms.batch-fill.show', $this->form->id))
        ->assertOk()
        ->assertJsonPath('eligibility.blockers.0.code', 'signing_flow');

    saveBatchFillList(Fx::rows(1))->assertUnprocessable()->assertJsonPath('code', 'ineligible');
});

it('lets an optional upload stay empty without blocking the form', function () {
    $form = Fx::receiptForm($this, $this->owner, $this->workspace, [], [
        ['id' => 'up', 'name' => 'צילום', 'type' => 'files', 'required' => false],
    ]);

    $this->getJson(route('open.forms.batch-fill.show', $form->id))
        ->assertOk()
        ->assertJsonPath('eligibility.eligible', true);
});

it('counts room under the response cap fresh, not from the cache', function () {
    $this->form->update(['max_submissions_count' => 5]);

    $this->getJson(route('open.forms.batch-fill.show', $this->form->id))
        ->assertOk()
        ->assertJsonPath('eligibility.capacity.max', 5)
        ->assertJsonPath('eligibility.capacity.remaining', 5);
});

it('declares every batch fill table to go with its form and workspace', function () {
    // The suite runs SQLite with foreign keys off, so the cascade itself runs
    // on PostgreSQL in production; what is pinned here is that it is declared.
    $cascades = function (string $table): array {
        return collect(\Illuminate\Support\Facades\Schema::getForeignKeys($table))
            ->mapWithKeys(fn (array $key) => [$key['foreign_table'] . '.' . implode(',', $key['columns']) => strtolower((string) $key['on_delete'])])
            ->all();
    };

    expect($cascades('batch_fill_lists'))
        ->toMatchArray(['forms.form_id' => 'cascade', 'workspaces.workspace_id' => 'cascade'])
        ->and($cascades('batch_fill_rows'))
        ->toMatchArray(['batch_fill_lists.list_id' => 'cascade', 'contacts.contact_id' => 'set null'])
        ->and($cascades('batch_fill_runs'))
        ->toMatchArray(['forms.form_id' => 'cascade', 'workspaces.workspace_id' => 'cascade', 'batch_fill_lists.list_id' => 'set null'])
        ->and($cascades('batch_fill_run_items'))
        ->toMatchArray(['batch_fill_runs.run_id' => 'cascade', 'form_submissions.submission_id' => 'set null']);
});

it('generates a key for a row that arrives without one', function () {
    $rows = Fx::rows(1);
    unset($rows[0]['key']);

    $key = saveBatchFillList($rows)->assertOk()->json('list.rows.0.key');

    expect(Str::isUuid($key))->toBeTrue();
});
