<?php

use App\Models\Employees\EmployeeContractType;
use App\Models\Employees\EmployeeEvent;
use App\Service\Employees\Files\ContractReader;
use Illuminate\Http\UploadedFile;
use Tests\Feature\Employees\Docs\DocsFakes;
use Tests\Feature\Employees\EmployeesFixtures as F;

/*
 * Reading a contract file: its title, the role and the hourly rate, so a
 * dropped stack of contracts becomes contract types HR only has to check.
 * Text rules first; the model only fills what they left open.
 */

it('reads the hourly rate in the ways Hebrew contracts write it', function (string $text, ?float $rate) {
    expect(ContractReader::rate($text))->toBe($rate);
})->with([
    ['השכר יעמוד על 40 ₪ לשעה', 40.0],
    ['שכר העובד: 45 ש"ח לשעה', 45.0],
    ['תמורת 52 ש״ח לשעה ברוטו', 52.0],
    ['תעריף של 38.50 שקלים לשעה', 38.5],
    ['₪41 לשעה', 41.0],
    ['שכר שעתי: 47 ₪', 47.0],
    ['שכר לשעה בסך 60 ש"ח', 60.0],
    ['ישולמו 44 לשעת עבודה', 44.0],
    ['40 ש"ח ברוטו לשעה', 40.0],
    // Visual-order text out of some PDFs.
    ['העשל ח"ש 43', 43.0],
    // Not an hourly rate.
    ['משכורת חודשית של 6,500 ₪', null],
    ['דמי נסיעה 12 ₪ ליום', null],
    ['', null],
]);

it('reads the role and the contract title', function () {
    $text = "הסכם העסקה – מדריכי צהרונים\nבין: עמותת הדוגמה\nהעובד/ת יועסק/ת בתפקיד מדריך/ה בצהרון החל מיום 1.9";

    expect(ContractReader::title($text))->toBe('הסכם העסקה – מדריכי צהרונים')
        ->and(ContractReader::role($text))->toBe('מדריך/ה בצהרון')
        ->and(ContractReader::role('תפקיד: רכזת חינוך'))->toBe('רכזת חינוך')
        ->and(ContractReader::role('תפקיד: ________'))->toBeNull()
        ->and(ContractReader::nameFromFile('Contract_Afterschool-2026.pdf'))->toBe('Contract Afterschool 2026');
});

it('asks the model only for what the text left open, and copes without it', function () {
    $ai = DocsFakes::ai(contract: ['name' => 'חוזה סייעות', 'role' => 'סייעת', 'hourly_rate' => 44.0, 'confidence' => 0.8]);

    $read = app(ContractReader::class)->read("הסכם העסקה אישי\nתפקיד: גננת\nשכר: 48 ₪ לשעה", 'x.pdf', 1);
    expect($read)->toMatchArray(['name' => 'הסכם העסקה אישי', 'role' => 'גננת', 'hourly_rate' => 48.0])
        ->and($ai->calls)->toBe(0);

    $read = app(ContractReader::class)->read('נוסח כללי ללא פרטים', 'סייעות 2026.pdf', 1);
    expect($read)->toMatchArray(['name' => 'חוזה סייעות', 'role' => 'סייעת', 'hourly_rate' => 44.0])
        ->and($ai->calls)->toBe(1);

    DocsFakes::ai(available: false);
    $read = app(ContractReader::class)->read('נוסח כללי ללא פרטים', 'סייעות 2026.pdf', 1);
    expect($read)->toMatchArray(['name' => 'סייעות 2026', 'role' => null, 'hourly_rate' => null])
        ->and($read['confidence'])->toBeLessThan(0.5);
});

it('turns a stack of contract files into contract types to check', function () {
    DocsFakes::storage();
    DocsFakes::ai(available: false);
    [, $workspace] = F::workspace($this);
    $spot = ['key' => 'full_name', 'label' => 'שם העובד/ת', 'page' => 1, 'x' => 0.5, 'y' => 0.2, 'w' => 0.3, 'h' => 0.03];

    $response = $this->post(route('employees.contract-types.bulk', ['workspace' => $workspace->id]), [
        'files' => [
            UploadedFile::fake()->createWithContent('צהרונים.pdf', DocsFakes::pdfBytes(2)),
            UploadedFile::fake()->createWithContent('broken.pdf', DocsFakes::pdfBytes(1)),
        ],
        'texts' => ["הסכם העסקה – מדריכי צהרונים\nתפקיד: מדריך/ה\n40 ₪ לשעה", ''],
        'pages' => [
            [UploadedFile::fake()->createWithContent('1.jpg', DocsFakes::jpeg()), UploadedFile::fake()->createWithContent('2.jpg', DocsFakes::jpeg())],
            [UploadedFile::fake()->createWithContent('1.png', DocsFakes::png())],
        ],
        'spots' => [json_encode([$spot, ['key' => 'bogus', 'page' => 1, 'x' => 0, 'y' => 0, 'w' => 1, 'h' => 1]]), '[]'],
    ], ['Accept' => 'application/json'])->assertCreated();

    $response->assertJsonCount(1, 'data')
        ->assertJsonPath('data.0.name', 'הסכם העסקה – מדריכי צהרונים')
        ->assertJsonPath('data.0.role', 'מדריך/ה')
        ->assertJsonPath('data.0.hourly_rate', 40)
        ->assertJsonPath('data.0.status', EmployeeContractType::STATUS_NEEDS_REVIEW)
        ->assertJsonPath('data.0.has_pages', true)
        ->assertJsonPath('data.0.fields.0.key', 'full_name')
        ->assertJsonCount(1, 'data.0.fields')
        ->assertJsonPath('failed.0.index', 1)
        ->assertJsonPath('failed.0.message', trans('employees.docs.upload.bad_page_image'));

    expect(EmployeeContractType::query()->where('workspace_id', $workspace->id)->count())->toBe(1);
    $type = EmployeeContractType::query()->where('workspace_id', $workspace->id)->firstOrFail();

    $file = $this->getJson(route('employees.contract-types.file', ['workspace' => $workspace->id, 'contractType' => $type->id]))
        ->assertOk()
        ->assertJsonPath('name', 'צהרונים.pdf')
        ->assertJsonPath('page_count', 2)
        ->assertJsonCount(2, 'pages')
        ->json();
    $this->get($file['pages'][0]['image_url'])->assertOk()->assertHeader('Content-Type', 'image/jpeg');

    // HR renames it; a replaced file keeps HR's name and takes the new blanks.
    $type->forceFill(['name' => 'צהרונים', 'status' => EmployeeContractType::STATUS_READY])->save();
    $this->post(route('employees.contract-types.file.store', ['workspace' => $workspace->id, 'contractType' => $type->id]), [
        'file' => UploadedFile::fake()->createWithContent('v2.pdf', DocsFakes::pdfBytes(1)),
        'texts' => ['הסכם העסקה חדש 55 ₪ לשעה'],
        'spots' => [json_encode([array_merge($spot, ['y' => 0.4])])],
    ], ['Accept' => 'application/json'])->assertOk()
        ->assertJsonPath('data.name', 'צהרונים')
        ->assertJsonPath('data.status', EmployeeContractType::STATUS_NEEDS_REVIEW)
        ->assertJsonPath('data.fields.0.y', 0.4)
        ->assertJsonPath('data.file.name', 'v2.pdf');

    $events = EmployeeEvent::query()->whereIn('action', ['contract_type.created', 'contract_type.updated'])->pluck('meta');
    expect($events[0])->toBe(['name' => 'הסכם העסקה – מדריכי צהרונים', 'source' => 'file'])
        ->and($events[1])->toBe(['name' => 'צהרונים', 'fields' => ['file']]);
});

it('says so when none of the contract files could be taken', function () {
    DocsFakes::storage();
    [, $workspace] = F::workspace($this);

    $this->post(route('employees.contract-types.bulk', ['workspace' => $workspace->id]), [
        'files' => [UploadedFile::fake()->createWithContent('a.pdf', DocsFakes::pdfBytes(1))],
        'pages' => [[UploadedFile::fake()->createWithContent('1.png', DocsFakes::png())]],
    ], ['Accept' => 'application/json'])->assertStatus(422)->assertJsonPath('failed.0.index', 0);

    expect(EmployeeContractType::query()->count())->toBe(0);
});
