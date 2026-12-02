<?php

use App\Http\Resources\FormResource;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use Illuminate\Support\Facades\DB;

function receiptField(array $extra = []): array
{
    return [
        'id' => 'receipt',
        'type' => 'text',
        'name' => 'מספר קבלה',
        'hidden' => true,
        'required' => false,
        'generates_auto_increment_id' => true,
        'auto_increment_prefix' => '2027-',
        'auto_increment_min_digits' => 4,
        ...$extra,
    ];
}

function numberedReceiptForm($test, array $field = [], array $data = []): Form
{
    $user = $test->actingAsProUser();
    $workspace = $test->createUserWorkspace($user);

    return $test->createForm($user, $workspace, [
        'properties' => [
            receiptField($field),
            ['id' => 'payer', 'type' => 'text', 'name' => 'שם המשלם', 'placeholder' => 'שם מלא'],
        ],
        ...$data,
    ]);
}

function storeReceipts(Form $form, array $values): void
{
    foreach ($values as $value) {
        $form->submissions()->create(['data' => ['receipt' => $value], 'status' => FormSubmission::STATUS_COMPLETED]);
    }
}

function answerReceipt($test, Form $form): string
{
    $form = $form->fresh();
    $test->postJson(route('forms.answer', $form->slug), [
        'payer' => 'Dana',
        'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    return $form->submissions()->orderByDesc('id')->first()->data['receipt'];
}

it('shows what the next response receives', function () {
    $form = numberedReceiptForm($this);
    DB::table('forms')->where('id', $form->id)->update(['auto_increment_sequence' => 43]);

    $this->getJson(route('open.forms.auto-number.show', $form))
        ->assertOk()
        ->assertJsonPath('available', true)
        ->assertJsonPath('next', 44)
        ->assertJsonPath('shared', false)
        ->assertJsonPath('fields.0.id', 'receipt')
        ->assertJsonPath('fields.0.prefix', '2027-')
        ->assertJsonPath('fields.0.min_digits', 4)
        ->assertJsonPath('fields.0.next_value', '2027-0044')
        ->assertJsonPath('definition_revision', $form->fresh()->definition_revision);
});

it('previews a change and names the next free number when one is taken', function () {
    $form = numberedReceiptForm($this);
    storeReceipts($form, ['2027-0001', '2027-0002', '2027-0003']);
    DB::table('forms')->where('id', $form->id)->update(['auto_increment_sequence' => 3]);

    $this->postJson(route('open.forms.auto-number.preview', $form), ['next' => 2])
        ->assertOk()
        ->assertJsonPath('conflict.field_id', 'receipt')
        ->assertJsonPath('conflict.value', '2027-0002')
        ->assertJsonPath('next_free', 4)
        ->assertJsonPath('next_free_values.0.value', '2027-0004');

    $this->postJson(route('open.forms.auto-number.preview', $form), [
        'next' => 1,
        'fields' => [['id' => 'receipt', 'prefix' => '2028-', 'min_digits' => 4]],
    ])
        ->assertOk()
        ->assertJsonPath('conflict', null)
        ->assertJsonPath('fields.0.value', '2028-0001');

    expect($form->fresh()->auto_increment_sequence)->toBe(3);
});

it('moves the counter without touching the form definition', function () {
    $form = numberedReceiptForm($this);
    $revision = $form->definition_revision;

    $this->putJson(route('open.forms.auto-number.update', $form), [
        'expected_revision' => $revision,
        'next' => 1044,
    ])
        ->assertOk()
        ->assertJsonPath('numbering.next', 1044)
        ->assertJsonPath('numbering.fields.0.next_value', '2027-1044')
        ->assertJsonPath('form.definition_revision', $revision);

    expect($form->fresh()->definition_revision)->toBe($revision)
        ->and($form->fresh()->auto_increment_sequence)->toBe(1043)
        ->and($form->versions()->count())->toBe(0)
        ->and(answerReceipt($this, $form))->toBe('2027-1044');
});

it('starts a new series in one write that changes nothing else', function () {
    $form = numberedReceiptForm($this);
    storeReceipts($form, ['2027-0001', '2027-0002']);
    DB::table('forms')->where('id', $form->id)->update(['auto_increment_sequence' => 2]);
    $before = $form->fresh();

    $this->putJson(route('open.forms.auto-number.update', $form), [
        'expected_revision' => $before->definition_revision,
        'next' => 1,
        'fields' => [['id' => 'receipt', 'prefix' => '2028-', 'min_digits' => 4]],
    ])
        ->assertOk()
        ->assertJsonPath('numbering.fields.0.next_value', '2028-0001')
        ->assertJsonPath('form.definition_revision', $before->definition_revision + 1);

    $after = $form->fresh();
    expect($after->definition_revision)->toBe($before->definition_revision + 1)
        ->and($after->auto_increment_sequence)->toBe(0)
        ->and($after->properties[0])->toBe(receiptField(['auto_increment_prefix' => '2028-']))
        ->and($after->properties[1])->toBe($before->properties[1])
        ->and($after->title)->toBe($before->title)
        ->and($form->versions()->count())->toBe(1)
        ->and(answerReceipt($this, $form))->toBe('2028-0001')
        ->and(answerReceipt($this, $form))->toBe('2028-0002');
});

it('refuses a number a response already holds and names the next free one', function () {
    $form = numberedReceiptForm($this);
    storeReceipts($form, ['2027-0001', '2027-0002', '2027-0003']);
    DB::table('forms')->where('id', $form->id)->update(['auto_increment_sequence' => 3]);

    $this->putJson(route('open.forms.auto-number.update', $form), [
        'expected_revision' => $form->definition_revision,
        'next' => 2,
    ])
        ->assertStatus(422)
        ->assertJsonPath('code', 'auto_number_taken')
        ->assertJsonPath('conflict.value', '2027-0002')
        ->assertJsonPath('next_free', 4)
        ->assertJsonPath('next_free_values.0.value', '2027-0004')
        ->assertJsonValidationErrors('next');

    expect($form->fresh()->auto_increment_sequence)->toBe(3);
});

it('refuses a prefix that would issue a number again, and leaves the definition as it was', function () {
    $form = numberedReceiptForm($this, ['auto_increment_prefix' => '2028-']);
    storeReceipts($form, ['2027-0001', '2027-0002']);
    $revision = $form->fresh()->definition_revision;

    $this->putJson(route('open.forms.auto-number.update', $form), [
        'expected_revision' => $revision,
        'fields' => [['id' => 'receipt', 'prefix' => '2027-', 'min_digits' => 4]],
    ])
        ->assertStatus(422)
        ->assertJsonPath('conflict.value', '2027-0001')
        ->assertJsonPath('next_free', 3);

    expect($form->fresh()->definition_revision)->toBe($revision)
        ->and($form->fresh()->properties[0]['auto_increment_prefix'])->toBe('2028-');
});

it('refuses a change reviewed against an older definition', function () {
    $form = numberedReceiptForm($this);
    $stale = $form->definition_revision;
    $form->update(['title' => 'Edited elsewhere']);

    $this->putJson(route('open.forms.auto-number.update', $form), [
        'expected_revision' => $stale,
        'next' => 10,
    ])->assertStatus(412)->assertJsonPath('code', 'form_revision_conflict');

    expect($form->fresh()->auto_increment_sequence)->toBe(0);
});

it('validates prefixes, paddings, numbers and fields', function () {
    $form = numberedReceiptForm($this);
    $revision = $form->definition_revision;

    $this->putJson(route('open.forms.auto-number.update', $form), [
        'expected_revision' => $revision,
        'fields' => [['id' => 'receipt', 'prefix' => '2027%', 'min_digits' => 11]],
    ])->assertStatus(422)->assertJsonValidationErrors(['fields.0.prefix', 'fields.0.min_digits']);

    $this->putJson(route('open.forms.auto-number.update', $form), [
        'expected_revision' => $revision,
        'next' => 0,
    ])->assertStatus(422)->assertJsonValidationErrors('next');

    $this->putJson(route('open.forms.auto-number.update', $form), [
        'expected_revision' => $revision,
        'fields' => [['id' => 'payer', 'prefix' => 'X']],
    ])->assertStatus(422)->assertJsonValidationErrors('fields');

    $this->putJson(route('open.forms.auto-number.update', $form), [
        'expected_revision' => $revision,
    ])->assertStatus(422)->assertJsonValidationErrors('next');
});

it('keeps running numbers to the plans that include them', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['properties' => [receiptField()]]);

    $this->getJson(route('open.forms.auto-number.show', $form))
        ->assertOk()
        ->assertJsonPath('available', false);

    $this->putJson(route('open.forms.auto-number.update', $form), [
        'expected_revision' => $form->definition_revision,
        'next' => 1044,
    ])->assertStatus(403);

    expect($form->fresh()->auto_increment_sequence)->toBe(0);
});

it('keeps another workspace out of the numbering', function () {
    $owner = $this->createProUser();
    $form = $this->createForm($owner, $this->createUserWorkspace($owner), ['properties' => [receiptField()]]);
    $this->actingAsProUser();

    $this->getJson(route('open.forms.auto-number.show', $form))->assertForbidden();
    $this->putJson(route('open.forms.auto-number.update', $form), [
        'expected_revision' => $form->definition_revision,
        'next' => 5,
    ])->assertForbidden();
});

it('starts a new form at the number it was created with', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $payload = (new FormResource($this->makeForm($user, $workspace, [
        'properties' => [receiptField()],
    ])))->toArray(request());

    $created = Form::findOrFail($this->postJson(route('open.forms.store'), [
        ...$payload,
        'auto_increment_next' => 1044,
    ])->assertSuccessful()->json('form.id'));

    expect($created->auto_increment_sequence)->toBe(1043)
        ->and(answerReceipt($this, $created))->toBe('2027-1044');
});

it('ignores a starting number for a form that numbers nothing or a plan that does not', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $payload = (new FormResource($this->makeForm($user, $workspace, [
        'properties' => [receiptField()],
    ])))->toArray(request());

    $created = Form::findOrFail($this->postJson(route('open.forms.store'), [
        ...$payload,
        'auto_increment_next' => 1044,
    ])->assertSuccessful()->json('form.id'));

    expect($created->auto_increment_sequence)->toBe(0);
});

it('restarts numbering in a duplicate and keeps how the numbers read', function () {
    $form = numberedReceiptForm($this);
    storeReceipts($form, ['2027-0001']);
    DB::table('forms')->where('id', $form->id)->update([
        'auto_increment_sequence' => 41,
        'auto_increment_state' => json_encode(['fp' => 'x', 'free_from' => 2]),
    ]);

    $copy = Form::findOrFail($this->postJson(route('open.forms.duplicate', $form->id), [
        'expected_revision' => $form->fresh()->definition_revision,
    ])->assertSuccessful()->json('new_form.id'));

    expect($copy->auto_increment_sequence)->toBe(0)
        ->and($copy->auto_increment_state)->toBeNull()
        ->and($copy->properties[0]['auto_increment_prefix'])->toBe('2027-')
        ->and($copy->properties[0]['auto_increment_min_digits'])->toBe(4)
        ->and(answerReceipt($this, $copy))->toBe('2027-0001');
});

it('validates numbering settings saved with the form, and keeps them out of item lists', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['properties' => [receiptField()]]);
    $save = fn (array $properties) => $this->putJson(route('open.forms.update', $form), array_merge(
        formDefinitionWriteData($form->fresh()),
        ['workspace_id' => $form->workspace_id, 'properties' => $properties],
    ));

    $save([receiptField(['auto_increment_prefix' => '2027‏-', 'auto_increment_min_digits' => 11])])
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['properties.0.auto_increment_prefix', 'properties.0.auto_increment_min_digits']);

    $save([[
        'id' => 'lines', 'name' => 'תשלומים', 'type' => 'repeater',
        'repeater' => ['version' => 2, 'fields' => [
            ['id' => 'ref', 'name' => 'אסמכתא', 'type' => 'text', 'auto_increment_prefix' => 'R-'],
        ]],
    ]])->assertUnprocessable()->assertJsonValidationErrors('properties.0.repeater.fields.0.auto_increment_prefix');

    $save([receiptField(['auto_increment_prefix' => 'קבלה-', 'auto_increment_min_digits' => 3])])->assertOk();
    expect($form->fresh()->properties[0]['auto_increment_prefix'])->toBe('קבלה-');
});

it('does not publish the counter with the form', function () {
    $form = numberedReceiptForm($this, [], ['visibility' => 'public']);
    DB::table('forms')->where('id', $form->id)->update(['auto_increment_sequence' => 43]);

    $public = $this->getJson(route('forms.show', $form->slug))->assertOk()->json();

    expect($public)->not->toHaveKeys(['auto_increment_sequence', 'auto_increment_state']);
});
