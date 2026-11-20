<?php

use App\Models\Employees\EmployeeDocumentType;
use Tests\Feature\Employees\EmployeesFixtures as F;

/*
 * A document type's index number names its files for good, so it stays
 * unique in the workspace even after the type is archived (spec §2.12).
 */

function employeesDocumentTypeBody(array $overrides = []): array
{
    return $overrides + [
        'name' => 'אישור לימודים',
        'index_number' => '300',
        'kind' => 'upload',
    ];
}

it('creates a document type under a free index number', function () {
    [, $workspace] = F::workspace($this);
    F::catalog($workspace);

    $this->postJson(route('employees.document-types.store', ['workspace' => $workspace->id]), employeesDocumentTypeBody())
        ->assertCreated()
        ->assertJsonPath('data.index_number', '300')
        ->assertJsonPath('data.name', 'אישור לימודים');
});

it('refuses an index number another type uses, naming that type in Hebrew', function () {
    [, $workspace] = F::workspace($this);
    F::catalog($workspace);
    config(['app.locale' => 'he']);
    $this->app->setLocale('he');

    $this->postJson(route('employees.document-types.store', ['workspace' => $workspace->id]), employeesDocumentTypeBody(['index_number' => '170']))
        ->assertStatus(422)
        ->assertJsonPath('errors.index_number.0', 'מספר המפתוח 170 כבר משמש את ״צילום ת"ז כולל ספח״');
});

it('keeps an archived type\'s index number taken', function () {
    [, $workspace] = F::workspace($this);
    F::catalog($workspace);
    $store = route('employees.document-types.store', ['workspace' => $workspace->id]);

    $id = $this->postJson($store, employeesDocumentTypeBody())->assertCreated()->json('data.id');
    $this->deleteJson(route('employees.document-types.destroy', ['workspace' => $workspace->id, 'documentType' => $id]))->assertOk();
    expect(EmployeeDocumentType::query()->find($id)->archived_at)->not->toBeNull();

    $this->postJson($store, employeesDocumentTypeBody(['name' => 'סוג אחר']))
        ->assertStatus(422)
        ->assertJsonValidationErrors('index_number');

    $listed = collect($this->getJson(route('employees.document-types.index', ['workspace' => $workspace->id]))->json('data'))->firstWhere('id', $id);
    expect($listed['archived_at'])->not->toBeNull();
});

it('lets a type keep its own number on edit but not take another\'s', function () {
    [, $workspace] = F::workspace($this);
    F::catalog($workspace);
    $bank = F::documentType($workspace, 'bank');
    $url = route('employees.document-types.update', ['workspace' => $workspace->id, 'documentType' => $bank->id]);

    $this->patchJson($url, ['index_number' => '180', 'name' => 'אישור ניהול חשבון'])->assertOk()->assertJsonPath('data.name', 'אישור ניהול חשבון');
    $this->patchJson($url, ['index_number' => '100'])->assertStatus(422)->assertJsonValidationErrors('index_number');
});

it('scopes the uniqueness to the workspace', function () {
    [, $other] = F::workspace($this, false);
    F::catalog($other);
    [, $workspace] = F::workspace($this);
    F::catalog($workspace);

    $this->postJson(route('employees.document-types.store', ['workspace' => $workspace->id]), employeesDocumentTypeBody())->assertCreated();
    F::login($this, $other->users()->first());
    $this->postJson(route('employees.document-types.store', ['workspace' => $other->id]), employeesDocumentTypeBody())->assertCreated();
});

it('accepts only one to six digits', function (mixed $value) {
    [, $workspace] = F::workspace($this);

    $this->postJson(route('employees.document-types.store', ['workspace' => $workspace->id]), employeesDocumentTypeBody(['index_number' => $value]))
        ->assertStatus(422)
        ->assertJsonValidationErrors('index_number');
})->with(['', 'abc', '1234567', '-5', '12.5']);

it('cannot reach another workspace\'s document type', function () {
    [, $other] = F::workspace($this, false);
    F::catalog($other);
    $foreign = F::documentType($other, 'bank');
    [, $workspace] = F::workspace($this);

    $this->patchJson(route('employees.document-types.update', ['workspace' => $workspace->id, 'documentType' => $foreign->id]), ['name' => 'x y'])
        ->assertNotFound();
});
