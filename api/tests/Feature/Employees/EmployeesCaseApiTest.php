<?php

use App\Models\Employees\EmployeeCase;
use App\Models\Employees\EmployeeCaseItem;
use App\Models\Employees\EmployeeEvent;
use App\Models\Employees\EmployeePortalLink;
use Illuminate\Support\Facades\DB;
use Tests\Feature\Employees\EmployeesFixtures as F;

/*
 * The register's files: creating one (with its checklist), editing, archiving,
 * the list's filters and search, and the overview's attention list.
 */

function employeesCaseBody(int $contractTypeId, array $overrides = []): array
{
    return $overrides + [
        'full_name' => '  נועה   לוי ',
        'id_number' => '12345678-2',
        'phone' => '052-555-1234',
        'email' => 'Noa@Example.test',
        'contract_type_id' => $contractTypeId,
        'start_date' => now()->addDays(14)->toDateString(),
        'site' => 'גן רימון',
    ];
}

function employeesItemKeys(EmployeeCase $case): array
{
    return EmployeeCaseItem::query()->where('case_id', $case->id)->with('documentType')->get()
        ->pluck('documentType.key')->sort()->values()->all();
}

it('creates a file with its checklist, prefilled from the contract type', function () {
    [$owner, $workspace] = F::workspace($this);
    $type = F::contractType($workspace, ['role' => 'סייעת', 'hourly_rate' => 42.5]);

    $response = $this->postJson(route('employees.cases.store', ['workspace' => $workspace->id]), employeesCaseBody($type->id))
        ->assertCreated()
        ->assertJsonPath('case.case.full_name', 'נועה לוי')
        ->assertJsonPath('case.case.id_number', '123456782')
        ->assertJsonPath('case.case.phone', '+972525551234')
        ->assertJsonPath('case.case.email', 'noa@example.test')
        ->assertJsonPath('case.case.role', 'סייעת')
        ->assertJsonPath('case.case.hourly_rate', 42.5)
        ->assertJsonPath('case.case.status', 'draft')
        ->assertJsonPath('case.case.owner.id', $owner->id)
        ->assertJsonPath('case.case.created_by.id', $owner->id)
        ->assertJsonPath('case.case.contract_type.id', $type->id)
        ->assertJsonPath('case.case.stations.0.key', 'contract')
        ->assertJsonMissingPath('send');

    $case = EmployeeCase::query()->findOrFail($response->json('case.case.id'));
    expect(employeesItemKeys($case))->toBe(['bank', 'confidentiality', 'conflict', 'contract', 'form_101', 'id_card', 'pension', 'police', 'relatives'])
        ->and($response->json('case.items'))->toHaveCount(9)
        ->and($response->json('case.case.progress'))->toMatchArray(['done' => 0, 'total' => 9]);

    $event = EmployeeEvent::query()->where('case_id', $case->id)->where('action', 'case.created')->firstOrFail();
    expect($event->actor_user_id)->toBe($owner->id)
        ->and($event->meta)->toMatchArray(['contract_type_id' => $type->id, 'source' => 'single'])
        ->and(json_encode($event->meta))->not->toContain('123456782')->not->toContain('נועה');
});

it('keeps an explicit role and rate over the contract type\'s', function () {
    [, $workspace] = F::workspace($this);
    $type = F::contractType($workspace);

    $this->postJson(route('employees.cases.store', ['workspace' => $workspace->id]), employeesCaseBody($type->id, ['role' => 'מחליפה', 'hourly_rate' => 55]))
        ->assertCreated()
        ->assertJsonPath('case.case.role', 'מחליפה')
        ->assertJsonPath('case.case.hourly_rate', 55);
});

it('checks the ID number\'s check digit and the other fields', function () {
    [, $workspace] = F::workspace($this);
    $type = F::contractType($workspace);
    $url = route('employees.cases.store', ['workspace' => $workspace->id]);

    $this->postJson($url, employeesCaseBody($type->id, ['id_number' => '123456789']))->assertStatus(422)->assertJsonValidationErrors('id_number');
    $this->postJson($url, employeesCaseBody($type->id, ['id_number' => '1234567890']))->assertStatus(422)->assertJsonValidationErrors('id_number');
    $this->postJson($url, employeesCaseBody($type->id, ['phone' => '03-1234567']))->assertStatus(422)->assertJsonValidationErrors('phone');
    $this->postJson($url, employeesCaseBody($type->id, ['full_name' => '']))->assertStatus(422)->assertJsonValidationErrors('full_name');
    $this->postJson($url, employeesCaseBody($type->id, ['phone' => null, 'send' => 'sms']))->assertStatus(422)->assertJsonValidationErrors('phone');

    [, $other] = F::workspace($this, false);
    $foreignType = F::contractType($other);
    $this->postJson($url, employeesCaseBody($foreignType->id))->assertStatus(422)->assertJsonValidationErrors('contract_type_id');

    // A short ID number is padded to nine digits before the check.
    $this->postJson($url, employeesCaseBody($type->id, ['id_number' => '00000018']))
        ->assertCreated()
        ->assertJsonPath('case.case.id_number', '000000018');
});

it('refuses a second open file for the same ID number, pointing at the first', function () {
    [$owner, $workspace] = F::workspace($this);
    $type = F::contractType($workspace);
    $first = F::case($workspace, $owner, ['id_number' => '123456782'], $type);
    $url = route('employees.cases.store', ['workspace' => $workspace->id]);

    $this->postJson($url, employeesCaseBody($type->id, ['id_number' => '12345678-2']))
        ->assertStatus(422)
        ->assertJsonValidationErrors('id_number')
        ->assertJsonPath('errors_meta.existing_case_id', $first->id);

    $this->deleteJson(route('employees.cases.destroy', ['workspace' => $workspace->id, 'case' => $first->id]))->assertOk();
    $this->postJson($url, employeesCaseBody($type->id))->assertCreated();
});

it('lists the after-school form only for the contract types it is required for', function () {
    [$owner, $workspace] = F::workspace($this);
    F::catalog($workspace);
    $afterschool = F::contractType($workspace, ['name' => 'צהרון']);
    $kindergarten = F::contractType($workspace, ['name' => 'גן']);
    F::documentType($workspace, 'afterschool')->forceFill(['required_contract_type_ids' => [$afterschool->id]])->save();

    $withForm = F::case($workspace, $owner, [], $afterschool);
    $without = F::case($workspace, $owner, [], $kindergarten);

    expect(employeesItemKeys($withForm))->toContain('afterschool')->toHaveCount(10)
        ->and(employeesItemKeys($without))->not->toContain('afterschool')->toHaveCount(9);
});

it('re-syncs the checklist when the contract type changes', function () {
    [$owner, $workspace] = F::workspace($this);
    F::catalog($workspace);
    $afterschool = F::contractType($workspace, ['name' => 'צהרון', 'role' => 'מדריכה', 'hourly_rate' => 45]);
    $kindergarten = F::contractType($workspace, ['name' => 'גן']);
    F::documentType($workspace, 'afterschool')->forceFill(['required_contract_type_ids' => [$afterschool->id]])->save();
    $case = F::case($workspace, $owner, [], $kindergarten);
    $url = route('employees.cases.update', ['workspace' => $workspace->id, 'case' => $case->id]);

    $this->patchJson($url, ['contract_type_id' => $afterschool->id])
        ->assertOk()
        ->assertJsonPath('case.case.contract_type.id', $afterschool->id);
    expect(employeesItemKeys($case))->toContain('afterschool');

    $this->patchJson($url, ['contract_type_id' => $kindergarten->id])->assertOk();
    expect(employeesItemKeys($case))->not->toContain('afterschool');

    $this->patchJson($url, ['site' => 'גן שקד', 'notes' => 'מתחילה בספטמבר'])
        ->assertOk()
        ->assertJsonPath('case.case.site', 'גן שקד')
        ->assertJsonPath('case.case.notes', 'מתחילה בספטמבר');

    $updates = EmployeeEvent::query()->where('case_id', $case->id)->where('action', 'case.updated')->get();
    expect($updates)->toHaveCount(3)
        ->and($updates->last()->meta['fields'])->toEqualCanonicalizing(['site', 'notes'])
        ->and(json_encode($updates->last()->meta))->not->toContain('גן שקד');
});

it('keeps a changed ID number unique and valid on edit', function () {
    [$owner, $workspace] = F::workspace($this);
    $a = F::case($workspace, $owner, ['id_number' => '123456782']);
    $b = F::case($workspace, $owner, ['id_number' => F::validId(2345678)]);
    $url = route('employees.cases.update', ['workspace' => $workspace->id, 'case' => $b->id]);

    $this->patchJson($url, ['id_number' => '123456782'])->assertStatus(422)->assertJsonPath('errors_meta.existing_case_id', $a->id);
    $this->patchJson($url, ['id_number' => '123456789'])->assertStatus(422)->assertJsonValidationErrors('id_number');
    $this->patchJson($url, ['full_name' => 'דנה כהן-לוי'])->assertOk();
});

it('archives a file, revoking its links and hiding it from the register', function () {
    [$owner, $workspace] = F::workspace($this);
    $case = F::sent(F::case($workspace, $owner));
    $token = F::token($case);

    $this->deleteJson(route('employees.cases.destroy', ['workspace' => $workspace->id, 'case' => $case->id]))
        ->assertOk()
        ->assertExactJson(['archived' => true]);

    expect($case->refresh()->archived_at)->not->toBeNull()
        ->and(EmployeePortalLink::query()->where('case_id', $case->id)->whereNull('revoked_at')->count())->toBe(0);
    $this->getJson(route('employee-portal.show', ['token' => $token]))->assertNotFound();
    expect($this->getJson(route('employees.cases.index', ['workspace' => $workspace->id]))->json('data'))->toBe([]);
    $this->getJson(route('employees.cases.show', ['workspace' => $workspace->id, 'case' => $case->id]))->assertNotFound();
    expect(EmployeeEvent::query()->where('case_id', $case->id)->where('action', 'case.archived')->first()->meta)
        ->toMatchArray(['links_revoked' => 1]);
});

it('never reaches another workspace\'s file', function () {
    [$otherOwner, $other] = F::workspace($this, false);
    $foreign = F::case($other, $otherOwner);
    [, $workspace] = F::workspace($this);
    $ids = ['workspace' => $workspace->id, 'case' => $foreign->id];

    $this->getJson(route('employees.cases.show', $ids))->assertNotFound();
    $this->getJson(route('employees.cases.summary', $ids))->assertNotFound();
    $this->patchJson(route('employees.cases.update', $ids), ['site' => 'x'])->assertNotFound();
    $this->deleteJson(route('employees.cases.destroy', $ids))->assertNotFound();
    $this->postJson(route('employees.cases.send', $ids), ['channel' => 'copy'])->assertNotFound();
    $item = F::item($foreign, 'relatives');
    $this->postJson(route('employees.items.approve', $ids + ['item' => $item->id]))->assertNotFound();

    // An item of this workspace's file under another file's id is also a 404.
    $mine = F::case($workspace, $workspace->users()->first());
    $this->postJson(route('employees.items.approve', ['workspace' => $workspace->id, 'case' => $mine->id, 'item' => $item->id]))->assertNotFound();
    expect($foreign->refresh()->archived_at)->toBeNull();
});

it('filters, searches and sorts the register', function () {
    [$owner, $workspace] = F::workspace($this);
    $gan = F::contractType($workspace, ['name' => 'גן']);
    $tzaharon = F::contractType($workspace, ['name' => 'צהרון']);
    $dana = F::case($workspace, $owner, ['full_name' => 'Dana Cohen', 'id_number' => '012345674', 'site' => 'גן חבצלת'], $gan);
    $yael = F::sent(F::case($workspace, $owner, ['full_name' => 'יעל אברהם', 'id_number' => F::validId(55512345), 'site' => 'גן רימון'], $tzaharon));
    $avi = F::case($workspace, $owner, ['full_name' => 'אבי ברק', 'id_number' => F::validId(77712345), 'site' => 'גן חבצלת'], $gan);
    $url = fn (array $query) => route('employees.cases.index', ['workspace' => $workspace->id] + $query);
    $ids = fn (array $query) => array_column($this->getJson($url($query))->assertOk()->json('data'), 'id');

    expect($ids([]))->toHaveCount(3)
        ->and($ids(['status' => 'draft']))->toEqualCanonicalizing([$dana->id, $avi->id])
        ->and($ids(['status' => 'active']))->toBe([$yael->id])
        ->and($ids(['contract_type_id' => $tzaharon->id]))->toBe([$yael->id])
        ->and($ids(['site' => 'גן חבצלת']))->toEqualCanonicalizing([$dana->id, $avi->id])
        ->and($ids(['q' => 'dana']))->toBe([$dana->id])
        ->and($ids(['q' => 'אבר']))->toBe([$yael->id])
        ->and($ids(['q' => '0123']))->toBe([$dana->id])
        ->and($ids(['q' => '12345']))->toBe([$dana->id])
        ->and($ids(['q' => '555']))->toBe([$yael->id])
        ->and($ids(['sort' => 'name']))->toBe([$dana->id, $avi->id, $yael->id]);

    $this->getJson($url(['status' => 'nope']))->assertStatus(422);

    $page = $this->getJson($url(['per_page' => 2]))->assertOk();
    expect($page->json('data'))->toHaveCount(2)
        ->and($page->json('meta'))->toMatchArray(['current_page' => 1, 'last_page' => 2, 'per_page' => 2, 'total' => 3]);
});

it('loads a page of the register in a fixed number of queries', function () {
    [$owner, $workspace] = F::workspace($this);
    F::case($workspace, $owner);
    $url = route('employees.cases.index', ['workspace' => $workspace->id]);

    $count = function () use ($url) {
        DB::flushQueryLog();
        DB::enableQueryLog();
        $this->getJson($url)->assertOk();
        $n = count(DB::getQueryLog());
        DB::disableQueryLog();

        return $n;
    };

    $count();
    $one = $count();
    foreach (range(1, 6) as $i) {
        F::case($workspace, $owner, ['id_number' => F::validId(4000000 + $i)]);
    }

    expect($count())->toBe($one);
});

it('lists what needs attention on the overview, by reason', function () {
    [$owner, $workspace] = F::workspace($this);

    $notOpened = F::sent(F::case($workspace, $owner, ['full_name' => 'לא נפתח']));
    F::token($notOpened);
    $notOpened->forceFill(['sent_at' => now()->subDays(3)])->save();

    $review = F::sent(F::case($workspace, $owner, ['full_name' => 'ממתין לבדיקה', 'id_number' => F::validId(3100000)]));
    F::token($review);
    $review->forceFill(['first_opened_at' => now()])->save();
    F::item($review, 'bank')->forceFill(['state' => 'review', 'submitted_at' => now()->subDay()])->save();

    $overdue = F::sent(F::case($workspace, $owner, ['full_name' => 'פנסיה באיחור', 'id_number' => F::validId(3200000), 'start_date' => now()->subMonths(2)->startOfMonth()->toDateString()]));
    F::token($overdue);
    $overdue->forceFill(['first_opened_at' => now()])->save();

    $returned = F::sent(F::case($workspace, $owner, ['full_name' => 'הוחזר', 'id_number' => F::validId(3300000)]));
    F::token($returned);
    F::item($returned, 'police')->forceFill(['state' => 'rejected', 'reviewed_at' => now()->subDays(2), 'rejection_reason' => 'לא קריא'])->save();
    \App\Service\Employees\CaseStatus::refresh($returned);

    $noLink = F::sent(F::case($workspace, $owner, ['full_name' => 'אין קישור', 'id_number' => F::validId(3400000)]));
    $noLink->forceFill(['first_opened_at' => now()])->save();

    F::case($workspace, $owner, ['full_name' => 'טיוטה', 'id_number' => F::validId(3500000)]);

    $response = $this->getJson(route('employees.overview', ['workspace' => $workspace->id]))->assertOk();
    $reasons = collect($response->json('attention'))->map(fn ($e) => $e['case']['id'] . ':' . $e['reason'])->all();

    expect($reasons)->toContain($notOpened->id . ':not_opened')
        ->toContain($review->id . ':review_waiting')
        ->toContain($overdue->id . ':pension_overdue')
        ->toContain($returned->id . ':rejected_unfixed')
        ->toContain($noLink->id . ':link_expired')
        ->and($response->json('attention_total'))->toBe(count($reasons))
        ->and($response->json('attention.0.reason'))->toBe('pension_overdue')
        ->and($response->json('counts.draft'))->toBe(1)
        ->and($response->json('counts.returned'))->toBe(1)
        ->and($response->json('counts.total'))->toBe(6)
        ->and($response->json('review_queue_count'))->toBe(1)
        ->and($response->json('setup.catalog_ready'))->toBeTrue();

    $attentionIds = array_column($this->getJson(route('employees.cases.index', ['workspace' => $workspace->id, 'attention' => 1]))->json('data'), 'id');
    expect($attentionIds)->toEqualCanonicalizing([$notOpened->id, $review->id, $overdue->id, $returned->id, $noLink->id]);
});
