<?php

use App\Models\Employees\EmployeeCase;
use App\Models\Employees\EmployeeEvent;
use App\Models\Employees\EmployeeMemberRole;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Mail;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpSpreadsheet\Writer\Xlsx;
use Tests\Feature\Employees\EmployeesFixtures as F;

/*
 * Many hires at once: a table pasted from Excel or an Excel/CSV file is read
 * into rows with a proposed column mapping (Hebrew or English headers, or
 * none), Excel's quirks undone (date serials, ID numbers and phones that lost
 * their leading zero), and the contract types matched. The confirmed rows are
 * then created one by one: the good ones made, the bad ones reported.
 */

beforeEach(function () {
    config(['messaging.driver' => 'log', 'app.front_url' => 'https://formy.test']);
    Mail::fake();

    [$this->owner, $this->workspace] = F::workspace($this);
    $this->gannet = F::contractType($this->workspace);
    $this->assistant = F::contractType($this->workspace, ['name' => 'סייעת', 'role' => 'סייעת גן', 'hourly_rate' => 35]);
    $this->parseUrl = route('employees.cases.bulk.parse', ['workspace' => $this->workspace->id]);
    $this->storeUrl = route('employees.cases.bulk.store', ['workspace' => $this->workspace->id]);
});

function employeesSheet(array $lines, string $delimiter = "\t"): string
{
    return implode("\n", array_map(fn (array $cells) => implode($delimiter, $cells), $lines));
}

it('reads a table pasted from Excel with Hebrew headers', function () {
    $id = F::validId(1234567);
    $text = employeesSheet([
        ['רשימת עובדים חדשים — ספטמבר'],
        ['שם מלא', 'ת"ז', 'נייד', 'דוא"ל', 'סוג חוזה', 'תאריך תחילת עבודה', 'שם הגן'],
        ['דנה לוי', ltrim($id, '0'), '525551234', 'dana@example.test', 'גננת', '45658', 'גן חבצלת'],
        ['רותם אזולאי', '123456782', '052-555-1235', '', ' סייעת גן ', '1/9/2025', 'גן רימון'],
        ['', '', '', '', '', '', ''],
        ['יוסי מזרחי', '987654321', '0525551236', '', 'מטפלת', '2025-09-01', ''],
    ]);

    $response = $this->postJson($this->parseUrl, ['text' => $text])
        ->assertOk()
        ->assertJsonPath('columns', ['שם מלא', 'ת"ז', 'נייד', 'דוא"ל', 'סוג חוזה', 'תאריך תחילת עבודה', 'שם הגן'])
        ->assertJsonPath('mapping', [
            'full_name' => 0, 'id_number' => 1, 'phone' => 2, 'email' => 3, 'contract_type' => 4,
            'start_date' => 5, 'site' => 6, 'hourly_rate' => null, 'role' => null,
        ]);

    expect($response->json('rows'))->toBe([
        ['דנה לוי', $id, '0525551234', 'dana@example.test', 'גננת', '2025-01-01', 'גן חבצלת'],
        ['רותם אזולאי', '123456782', '052-555-1235', '', 'סייעת גן', '2025-09-01', 'גן רימון'],
        ['יוסי מזרחי', '987654321', '0525551236', '', 'מטפלת', '2025-09-01', ''],
    ])
        ->and($response->json('contract_type_matches'))->toBe([
            'גננת' => $this->gannet->id,
            'סייעת גן' => $this->assistant->id,
            'מטפלת' => null,
        ]);
});

it('knows English headers and joins first and last names', function () {
    $text = employeesSheet([
        ['First name', 'Last name', 'ID', 'Mobile', 'E-mail', 'Role', 'Start date'],
        ['Dana', 'Levi', '123456782', '0525551234', 'dana@example.test', 'גננת', '01.09.25'],
    ], ',');

    $response = $this->postJson($this->parseUrl, ['text' => $text])->assertOk();

    expect($response->json('mapping'))->toMatchArray([
        'full_name' => 7, 'id_number' => 2, 'phone' => 3, 'email' => 4, 'contract_type' => 5, 'start_date' => 6, 'role' => null,
    ])
        ->and($response->json('columns.7'))->not->toBe('')
        ->and($response->json('rows.0.7'))->toBe('Dana Levi')
        ->and($response->json('rows.0.6'))->toBe('2025-09-01')
        ->and($response->json('contract_type_matches'))->toBe(['גננת' => $this->gannet->id]);
});

it('guesses the columns of a table with no header from their values', function () {
    $text = employeesSheet([
        ['דנה לוי', '123456782', '0525551234', 'dana@example.test', '01/09/2025'],
        ['רותם אזולאי', F::validId(9876543), '0525551235', 'rotem@example.test', '02/09/2025'],
    ]);

    $response = $this->postJson($this->parseUrl, ['text' => $text])->assertOk();

    expect($response->json('columns'))->toHaveCount(5)
        ->and($response->json('rows'))->toHaveCount(2)
        ->and($response->json('mapping'))->toMatchArray([
            'full_name' => 0, 'id_number' => 1, 'phone' => 2, 'email' => 3, 'start_date' => 4, 'contract_type' => null,
        ])
        ->and($response->json('contract_type_matches'))->toBe([]);
});

it('reads an Excel file, date cells and numbers included', function () {
    $sheet = new Spreadsheet();
    $sheet->getActiveSheet()->fromArray([
        ['שם', 'תעודת זהות', 'טלפון', 'תאריך התחלה', 'תעריף לשעה'],
        ['דנה לוי', 12345674, 525551234, 45901, 42.5],
    ]);
    $path = storage_path('framework/testing/employees-bulk-' . uniqid() . '.xlsx');
    @mkdir(dirname($path), 0777, true);
    (new Xlsx($sheet))->save($path);

    try {
        $response = $this->post($this->parseUrl, ['file' => new UploadedFile($path, 'עובדים.xlsx', null, null, true)], ['Accept' => 'application/json'])
            ->assertOk();
    } finally {
        @unlink($path);
    }

    expect($response->json('mapping'))->toMatchArray(['full_name' => 0, 'id_number' => 1, 'phone' => 2, 'start_date' => 3, 'hourly_rate' => 4])
        ->and($response->json('rows.0'))->toBe(['דנה לוי', '012345674', '0525551234', '2025-09-01', '42.5']);
});

it('reads a CSV saved by Hebrew Excel', function () {
    $csv = "\xEF\xBB\xBF" . employeesSheet([['שם', 'ת.ז.', 'טלפון'], ['דנה לוי', '123456782', '0525551234']], ',');
    $response = $this->post($this->parseUrl, ['file' => UploadedFile::fake()->createWithContent('list.csv', $csv)], ['Accept' => 'application/json'])
        ->assertOk();
    expect($response->json('columns'))->toBe(['שם', 'ת.ז.', 'טלפון'])
        ->and($response->json('rows.0'))->toBe(['דנה לוי', '123456782', '0525551234']);

    $legacy = iconv('UTF-8', 'WINDOWS-1255', employeesSheet([['שם', 'תז'], ['דנה לוי', '123456782']], ','));
    $this->post($this->parseUrl, ['file' => UploadedFile::fake()->createWithContent('legacy.csv', $legacy)], ['Accept' => 'application/json'])
        ->assertOk()
        ->assertJsonPath('rows.0.0', 'דנה לוי');
});

it('refuses an empty, unreadable or oversized sheet in Hebrew', function () {
    config(['app.locale' => 'he']);
    app()->setLocale('he');

    $this->postJson($this->parseUrl, [])->assertStatus(422)
        ->assertJsonPath('errors.text.0', 'צרפו קובץ Excel או CSV, או הדביקו את הטבלה.');
    $this->postJson($this->parseUrl, ['text' => ",,\n,,"])->assertStatus(422)
        ->assertJsonPath('errors.text.0', 'לא מצאנו שורות בטבלה.');
    $this->postJson($this->parseUrl, ['text' => "שם\tת\"ז"])->assertStatus(422)->assertJsonValidationErrors('text');

    $rows = [['שם', 'ת"ז']];
    foreach (range(1, 501) as $i) {
        $rows[] = ['עובד ' . $i, F::validId(10000000 + $i)];
    }
    $this->postJson($this->parseUrl, ['text' => employeesSheet($rows)])->assertStatus(422)
        ->assertJsonPath('errors.text.0', 'אפשר לייבא עד 500 עובדים בכל פעם.');

    $this->post($this->parseUrl, ['file' => UploadedFile::fake()->createWithContent('list.xlsx', 'not a spreadsheet')], ['Accept' => 'application/json'])
        ->assertStatus(422)->assertJsonValidationErrors('file');
    $this->post($this->parseUrl, ['file' => UploadedFile::fake()->create('list.pdf', 10, 'application/pdf')], ['Accept' => 'application/json'])
        ->assertStatus(422)->assertJsonValidationErrors('file');
});

it('creates the good rows and reports the bad ones by position', function () {
    config(['app.locale' => 'he']);
    app()->setLocale('he');
    $existing = F::case($this->workspace, $this->owner, ['id_number' => F::validId(5550001)]);
    $foreignType = F::contractType(F::workspace($this, false)[1]);
    $good = fn (string $name, string $id, array $extra = []) => $extra + [
        'full_name' => $name, 'id_number' => $id, 'phone' => '052-555-1234', 'contract_type_id' => $this->gannet->id, 'start_date' => '2025-09-01',
    ];

    $response = $this->postJson($this->storeUrl, [
        'batch' => 'ספטמבר 2025',
        'rows' => [
            $good('דנה לוי', '123456782', ['site' => 'גן חבצלת', 'email' => 'dana@example.test']),
            $good('רותם אזולאי', '123456789'),
            $good('', F::validId(5550002)),
            $good('יוסי מזרחי', '123456782'),
            $good('שירה כהן', $existing->id_number),
            $good('נועה בר', F::validId(5550003), ['contract_type_id' => $foreignType->id]),
            $good('אורי לוי', F::validId(5550004), ['contract_type_id' => $this->assistant->id, 'hourly_rate' => '38.5', 'role' => 'סייעת בכירה']),
        ],
    ])->assertCreated();

    $created = $response->json('created');
    $skipped = collect($response->json('skipped'))->keyBy('row');
    expect($created)->toHaveCount(2)
        ->and($skipped->keys()->all())->toBe([1, 2, 3, 4, 5])
        ->and($skipped[1]['errors'])->toHaveKey('id_number')
        ->and($skipped[2]['errors'])->toHaveKey('full_name')
        ->and($skipped[3]['errors']['id_number'])->toBe(['מספר הזהות הזה מופיע כבר בשורה אחרת.'])
        ->and($skipped[4]['errors'])->toHaveKey('id_number')
        ->and($skipped[5]['errors'])->toHaveKey('contract_type_id')
        ->and($response->json('sent'))->toBe(0)
        ->and($response->json('failed_sends'))->toBe(0);

    $dana = EmployeeCase::query()->findOrFail($created[0]);
    expect($dana->full_name)->toBe('דנה לוי')
        ->and($dana->phone)->toBe('+972525551234')
        ->and($dana->batch)->toBe('ספטמבר 2025')
        ->and($dana->role)->toBe('גננת')
        ->and((float) $dana->hourly_rate)->toBe(40.0)
        ->and($dana->status)->toBe(EmployeeCase::STATUS_DRAFT)
        ->and($dana->items()->count())->toBe(9);

    $ori = EmployeeCase::query()->findOrFail($created[1]);
    expect($ori->role)->toBe('סייעת בכירה')
        ->and((float) $ori->hourly_rate)->toBe(38.5);

    $events = EmployeeEvent::query()->where('action', 'case.created')->whereIn('case_id', $created)->get();
    expect($events)->toHaveCount(2)
        ->and($events->first()->meta)->toMatchArray(['source' => 'bulk', 'batch' => true])
        ->and(json_encode($events->pluck('meta'), JSON_UNESCAPED_UNICODE))->not->toContain('ספטמבר');
});

it('sends the new files their links and counts what did not go out', function () {
    $rows = [
        ['full_name' => 'דנה לוי', 'id_number' => '123456782', 'email' => 'dana@example.test', 'contract_type_id' => $this->gannet->id],
        ['full_name' => 'רותם אזולאי', 'id_number' => F::validId(6660001), 'phone' => '052-555-1235', 'contract_type_id' => $this->gannet->id],
    ];

    $this->postJson($this->storeUrl, ['rows' => $rows, 'send' => 'email'])
        ->assertCreated()
        ->assertJsonCount(2, 'created')
        ->assertJsonPath('sent', 1)
        ->assertJsonPath('failed_sends', 1);
    Mail::assertQueued(\App\Mail\Employees\EmployeeInvitationMail::class, 1);

    $sent = EmployeeCase::query()->where('id_number', '123456782')->sole();
    expect($sent->status)->toBe(EmployeeCase::STATUS_SENT);
});

it('checks the import itself', function () {
    $this->postJson($this->storeUrl, [])->assertStatus(422)->assertJsonValidationErrors('rows');
    $this->postJson($this->storeUrl, ['rows' => []])->assertStatus(422)->assertJsonValidationErrors('rows');
    $this->postJson($this->storeUrl, ['rows' => [['full_name' => 'x']], 'send' => 'fax'])->assertStatus(422)->assertJsonValidationErrors('send');
    $this->postJson($this->storeUrl, ['rows' => array_fill(0, 501, ['full_name' => 'x'])])->assertStatus(422)->assertJsonValidationErrors('rows');
    expect(EmployeeCase::query()->count())->toBe(0);
});

it('keeps a reviewer from importing', function () {
    F::login($this, F::member($this, $this->workspace, User::ROLE_USER, EmployeeMemberRole::REVIEWER));

    $this->postJson($this->parseUrl, ['text' => "שם\tת\"ז\nדנה\t123456782"])->assertForbidden();
    $this->postJson($this->storeUrl, ['rows' => [['full_name' => 'דנה לוי', 'id_number' => '123456782', 'contract_type_id' => $this->gannet->id]]])
        ->assertForbidden();
});
