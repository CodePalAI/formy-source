<?php

use App\Models\Employees\EmployeeEvent;
use App\Models\Employees\EmployeeFilePage;
use App\Models\Employees\EmployeeMemberRole;
use Illuminate\Http\UploadedFile;
use Tests\Feature\Employees\Docs\DocsFakes;
use Tests\Feature\Employees\EmployeesFixtures as F;

/*
 * The summary PDF: one typeset Hebrew page about the hire. A member who may
 * not open documents gets it without the phone, email or bank details. A
 * server that cannot render a real PDF says so (503) instead of handing out
 * a blank one.
 */

beforeEach(function () {
    DocsFakes::storage();
    DocsFakes::ai(available: false);
    $this->driver = DocsFakes::pdf();

    [$this->owner, $this->workspace] = F::workspace($this);
    $this->case = F::sent(F::case($this->workspace, $this->owner, [
        'full_name' => 'נועה לוי',
        'id_number' => '123456782',
        'phone' => '+972525551234',
    ]));
    $this->url = route('employees.cases.summary-pdf', ['workspace' => $this->workspace->id, 'case' => $this->case->id]);

    $bank = F::item($this->case, 'bank');
    $fileId = $this->post(route('employees.cases.files.store', ['workspace' => $this->workspace->id, 'case' => $this->case->id]), [
        'file' => UploadedFile::fake()->createWithContent('bank.jpg', DocsFakes::jpeg()),
        'intent' => 'item',
        'item_id' => $bank->id,
        'submit' => '1',
    ], ['Accept' => 'application/json'])->assertCreated()->json('file.id');
    EmployeeFilePage::query()->where('file_id', $fileId)->update([
        'extracted' => json_encode(['bank_name' => 'בנק לאומי', 'branch' => '812', 'account' => '7766554'], JSON_UNESCAPED_UNICODE),
    ]);
});

it('renders the summary as typeset Hebrew and hands out a named, private link', function () {
    $link = $this->getJson($this->url)
        ->assertOk()
        ->assertJsonPath('filename', 'סיכום קליטה_נועה לוי_123456782.pdf')
        ->assertJsonStructure(['url', 'filename']);

    $html = $this->driver->html[0];
    expect($this->driver->html)->toHaveCount(1)
        ->and($html)->toContain('<html lang="he" dir="rtl">')
        ->toContain('@font-face')->toContain("font-family: 'Rubik'")
        ->toContain('נועה לוי')
        ->toContain('123456782')
        ->toContain(trans('employees.status.' . $this->case->refresh()->status))
        ->toContain('אישור ניהול חשבון בנק')
        ->toContain('7766554')
        ->toContain('052-555-1234');

    $download = $this->get($link->json('url'))->assertOk()->assertHeader('Content-Type', 'application/pdf');
    expect($download->streamedContent())->toStartWith('%PDF')
        ->and($download->headers->get('Content-Disposition'))->toContain("filename*=UTF-8''" . rawurlencode('סיכום קליטה_נועה לוי_123456782.pdf'));

    // Unchanged data is not rendered twice.
    $this->getJson($this->url)->assertOk();
    expect($this->driver->html)->toHaveCount(1);

    $events = EmployeeEvent::query()->where('action', 'summary.downloaded')->get();
    expect($events)->toHaveCount(2)
        ->and($events->first()->actor_user_id)->toBe($this->owner->id)
        ->and($events->first()->meta)->toBeNull();
});

it('leaves the phone, email and bank details out for a viewer', function () {
    $viewer = F::member($this, $this->workspace, role: EmployeeMemberRole::VIEWER);
    F::login($this, $viewer);

    $this->getJson($this->url)->assertOk();

    $html = $this->driver->html[0];
    expect($html)->toContain('נועה לוי')
        ->not->toContain('7766554')
        ->not->toContain('בנק לאומי')
        ->not->toContain('+972525551234')
        ->not->toContain('dana@example.test')
        ->not->toContain('חשבון בנק</h3>');
});

it('answers 503 when the server cannot produce a real PDF', function () {
    DocsFakes::pdf(real: false);

    $this->getJson($this->url)
        ->assertStatus(503)
        ->assertJsonPath('message', 'pdf_unavailable')
        ->assertJsonPath('error', trans('employees.pdf_unavailable'));

    expect(EmployeeEvent::query()->where('action', 'summary.downloaded')->count())->toBe(0);
});
