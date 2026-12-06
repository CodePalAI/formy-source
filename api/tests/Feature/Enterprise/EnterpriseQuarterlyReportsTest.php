<?php

use App\Mail\Enterprise\EnterpriseNoticeMail;
use App\Models\AdminAuditLog;
use App\Models\Enterprise\EnterpriseContract;
use App\Models\Enterprise\EnterpriseHoursEntry;
use App\Models\Enterprise\EnterpriseReport;
use App\Models\User;
use App\Service\Enterprise\EnterpriseAiQuota;
use App\Service\Enterprise\EnterpriseHoursBank;
use App\Service\Enterprise\EnterpriseQuarterlyReports;
use App\Service\Enterprise\EnterpriseQuota;
use App\Service\Studio\StudioAudit;
use App\Services\Messaging\OutboundMessage;
use App\Services\Pdf\PdfDriver;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Lang;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use PhpOffice\PhpSpreadsheet\IOFactory;
use Tests\Support\EnterpriseFixtures;

/**
 * The quarterly usage report the quote promises: AI by month, user, workspace
 * and operation, packs and what is left, messages, the hours bank item by
 * item, Studio activity and responses, as a Hebrew PDF and a workbook,
 * emailed when a quarter closes and downloadable by staff and the
 * customer's admins.
 */
function reportsAt(string $moment): CarbonImmutable
{
    $at = CarbonImmutable::parse($moment, 'UTC');
    test()->travelTo($at);

    return $at;
}

function reportsStaff(): User
{
    config(['opnform.admin_emails' => ['reports-admin@example.test']]);

    return User::factory()->create(['email' => 'reports-admin@example.test', 'name' => 'Staff Admin']);
}

/**
 * A customer on a contract from 1 March 2026 with two linked workspaces, a
 * customer admin who gets the reports and a member.
 *
 * @return object{customer: \App\Models\Enterprise\EnterpriseCustomer, contract: EnterpriseContract, admin: User, member: User, first: \App\Models\Workspace, second: \App\Models\Workspace}
 */
function reportsCustomer(?CarbonImmutable $ends = null): object
{
    reportsAt('2026-03-01 00:00:00');
    $admin = User::factory()->create(['name' => 'מנהלת הארגון', 'email' => 'org-admin@example.test']);
    $member = User::factory()->create(['name' => 'חבר צוות', 'email' => 'member@example.test']);
    $first = test()->createUserWorkspace($admin);
    $first->forceFill(['name' => 'סביבה ראשית'])->save();
    $second = test()->createUserWorkspace($member);
    $second->forceFill(['name' => 'סביבה שנייה'])->save();

    $customer = EnterpriseFixtures::customer(['name' => 'ארגון לדוגמה']);
    $start = CarbonImmutable::parse('2026-03-01 00:00:00', 'UTC');
    $contract = EnterpriseFixtures::activeContract($customer, [], $start, $ends ?? $start->addYearNoOverflow());
    EnterpriseFixtures::link($customer, $first);
    EnterpriseFixtures::link($customer, $second);
    EnterpriseFixtures::customerAdmin($customer, $admin);

    return (object) compact('customer', 'contract', 'admin', 'member', 'first', 'second');
}

beforeEach(function () {
    config(['enterprise.disk' => 'enterprise-reports-test', 'pdf.driver' => 'null']);
    Storage::fake('enterprise-reports-test');
});

it('cuts each contract year into quarters at the contract dates', function () {
    $setup = reportsCustomer(CarbonImmutable::parse('2027-05-01 00:00:00', 'UTC'));

    $quarters = app(EnterpriseQuarterlyReports::class)->quarters($setup->contract);

    expect(array_map(fn (array $quarter) => [
        $quarter['year'],
        $quarter['quarter'],
        $quarter['start']->utc()->toDateTimeString(),
        $quarter['end']->utc()->toDateTimeString(),
    ], $quarters))->toBe([
        [1, 1, '2026-03-01 00:00:00', '2026-06-01 00:00:00'],
        [1, 2, '2026-06-01 00:00:00', '2026-09-01 00:00:00'],
        [1, 3, '2026-09-01 00:00:00', '2026-12-01 00:00:00'],
        [1, 4, '2026-12-01 00:00:00', '2027-03-01 00:00:00'],
        // The second year is two months long: one short quarter.
        [2, 1, '2027-03-01 00:00:00', '2027-05-01 00:00:00'],
    ]);
});

it('reports the quarter: AI by month, user, workspace and operation, packs, messages, hours, Studio and responses', function () {
    $setup = reportsCustomer();
    $quota = app(EnterpriseQuota::class);
    $contract = $setup->contract;
    $staff = User::factory()->create();

    // AI: a new form and two questions by the admin, a document by the member,
    // a refunded failure, and a charge after the quarter.
    reportsAt('2026-03-10 09:00:00');
    $quota->charge($contract, EnterpriseContract::METRIC_AI, 3, 'r-1', ['workspace_id' => $setup->first->id, 'user_id' => $setup->admin->id, 'operation' => 'studio_generate_first']);
    $quota->charge($contract, EnterpriseContract::METRIC_AI, 1, 'r-2', ['workspace_id' => $setup->first->id, 'user_id' => $setup->admin->id, 'operation' => 'studio_chat']);
    reportsAt('2026-04-15 09:00:00');
    $quota->charge($contract, EnterpriseContract::METRIC_AI, 1, 'r-3', ['workspace_id' => $setup->first->id, 'user_id' => $setup->admin->id, 'operation' => 'studio_chat']);
    $quota->charge($contract, EnterpriseContract::METRIC_AI, 7, 'r-4', ['workspace_id' => $setup->second->id, 'user_id' => $setup->member->id, 'operation' => 'document']);
    $quota->charge($contract, EnterpriseContract::METRIC_AI, 1, 'r-5', ['workspace_id' => $setup->second->id, 'user_id' => $setup->member->id, 'operation' => 'studio_chat']);
    $quota->refund('r-5', 'provider_error');
    $quota->addGrant($contract, EnterpriseContract::METRIC_AI, 'pack', 1000, ['packs' => 1, 'price_agorot' => 100_000, 'invoice_ref' => 'INV-7'], $staff);
    reportsAt('2026-06-03 09:00:00');
    $quota->charge($contract, EnterpriseContract::METRIC_AI, 1, 'r-6', ['workspace_id' => $setup->first->id, 'user_id' => $setup->admin->id, 'operation' => 'studio_chat']);

    // Messages: two SMS and a WhatsApp.
    reportsAt('2026-05-05 09:00:00');
    foreach (['sms', 'sms', 'whatsapp'] as $index => $channel) {
        $quota->charge($contract, EnterpriseContract::METRIC_MESSAGES, 1, 'm-' . $index, [
            'workspace_id' => $setup->first->id,
            'operation' => $channel,
            'meta' => ['channel' => $channel],
        ]);
    }

    // Hours: a feature done in the quarter, a bug fix (free), an estimate
    // still open, and a feature finished after the quarter.
    $hours = app(EnterpriseHoursBank::class);
    reportsAt('2026-03-20 09:00:00');
    $feature = $hours->create($contract, ['title' => 'שדה תעודת זהות', 'category' => 'feature', 'estimate_hours' => 3], $staff);
    $hours->transition($feature, EnterpriseHoursEntry::STATUS_APPROVED, ['approved_by_name' => 'דנה כהן', 'approval_ref' => 'PO-55']);
    reportsAt('2026-04-02 09:00:00');
    $hours->transition($feature, EnterpriseHoursEntry::STATUS_DONE, ['actual_hours' => 2.5]);
    $bugfix = $hours->create($contract, ['title' => 'תיקון תצוגה', 'category' => 'bugfix'], $staff);
    $hours->transition($bugfix, EnterpriseHoursEntry::STATUS_APPROVED, ['approved_by_name' => 'דנה כהן']);
    $hours->transition($bugfix, EnterpriseHoursEntry::STATUS_DONE, ['actual_hours' => 1]);
    $hours->create($contract, ['title' => 'דוח חודשי', 'category' => 'feature', 'estimate_hours' => 4], $staff);
    $late = $hours->create($contract, ['title' => 'ייבוא נוסף', 'category' => 'feature', 'estimate_hours' => 2], $staff);
    $hours->transition($late, EnterpriseHoursEntry::STATUS_APPROVED, ['approval_ref' => 'PO-56']);
    reportsAt('2026-06-10 09:00:00');
    $hours->transition($late, EnterpriseHoursEntry::STATUS_DONE, ['actual_hours' => 2]);

    // Studio: two questions and an upload in the first workspace, a run in
    // the second, and a question after the quarter.
    config(['audit.categories.workspace' => true]);
    reportsAt('2026-04-20 09:00:00');
    StudioAudit::record(StudioAudit::CHAT_ASKED, $setup->first->id, $setup->admin);
    StudioAudit::record(StudioAudit::CHAT_ASKED, $setup->first->id, $setup->admin);
    StudioAudit::record(StudioAudit::UPLOADED, $setup->first->id, $setup->admin);
    StudioAudit::record(StudioAudit::RUN_CREATED, $setup->second->id, $setup->member);
    reportsAt('2026-06-20 09:00:00');
    StudioAudit::record(StudioAudit::CHAT_ASKED, $setup->first->id, $setup->admin);

    // Responses: two in March, one in May, one after the quarter.
    $form = test()->createForm($setup->admin, $setup->first);
    foreach (['2026-03-05 10:00:00', '2026-03-25 10:00:00', '2026-05-31 20:00:00', '2026-06-01 21:30:00'] as $moment) {
        reportsAt($moment);
        $form->submissions()->create(['data' => [], 'status' => 'completed']);
    }

    reportsAt('2026-06-25 09:00:00');
    $reports = app(EnterpriseQuarterlyReports::class);
    $data = $reports->data($contract, $reports->quarter($contract, 1, 1));

    expect($data['period'])->toBe('01/03/2026 – 31/05/2026')
        ->and($data['workspaces'])->toBe(2)
        ->and($data['ai']['used_quarter'])->toBe(12)
        ->and($data['ai']['used_year'])->toBe(12)
        ->and($data['ai']['limit'])->toBe(6000)
        ->and($data['ai']['remaining'])->toBe(5988)
        ->and(array_column($data['ai']['by_month'], 'units', 'label'))->toBe(['03/2026' => 4, '04/2026' => 8])
        ->and(array_column($data['ai']['by_user'], 'units', 'label'))->toBe([
            'חבר צוות <member@example.test>' => 7,
            'מנהלת הארגון <org-admin@example.test>' => 5,
        ])
        ->and(array_column($data['ai']['by_workspace'], 'units', 'label'))->toBe(['סביבה שנייה' => 7, 'סביבה ראשית' => 5])
        ->and(array_column($data['ai']['by_operation'], 'units', 'label'))->toBe([
            'המרת מסמך לטופס מקוון' => 7,
            'טופס חדש בצ׳אט הסטודיו' => 3,
            'שאלה או בקשה בסטודיו' => 2,
        ])
        ->and($data['ai']['grants'])->toHaveCount(1)
        ->and($data['ai']['grants'][0])->toMatchArray(['kind' => 'חבילה', 'units' => 1000, 'price' => '₪1,000', 'invoice_ref' => 'INV-7']);

    expect($data['messages']['used_quarter'])->toBe(3)
        ->and($data['messages']['limit'])->toBe(6000)
        ->and(array_column($data['messages']['by_channel'], 'units', 'label'))->toBe(['SMS' => 2, 'WhatsApp' => 1]);

    expect($data['hours']['bank_hours'])->toBe(20)
        ->and($data['hours']['used_hours'])->toEqual(2.5)
        ->and($data['hours']['remaining_hours'])->toEqual(17.5)
        ->and(array_column($data['hours']['items'], 'title'))->toBe(['שדה תעודת זהות', 'תיקון תצוגה', 'דוח חודשי', 'ייבוא נוסף'])
        ->and($data['hours']['items'][0])->toMatchArray(['actual' => 2.5, 'deducted' => 'מבנק השעות', 'approved' => '20/03/2026 · דנה כהן · PO-55', 'completed' => '02/04/2026'])
        ->and($data['hours']['items'][1]['deducted'])->toBe('לא מנוכה')
        ->and($data['hours']['items'][2]['status'])->toBe('הערכה')
        // Finished after the quarter: approved at its end, without actual hours yet.
        ->and($data['hours']['items'][3])->toMatchArray(['status' => 'אושרה', 'actual' => null, 'completed' => null, 'approved' => '02/04/2026 · PO-56']);

    expect($data['studio']['totals'])->toMatchArray(['questions' => 2, 'uploads' => 1, 'runs' => 1])
        ->and(array_column($data['studio']['rows'], 'workspace'))->toBe(['סביבה ראשית', 'סביבה שנייה']);

    // Local months: 31 May 20:00 UTC is still May in Israel, 1 June 21:30 UTC is June.
    expect(array_column($data['responses']['months'], 'count', 'month'))->toBe(['03/2026' => 2, '04/2026' => 0, '05/2026' => 1])
        ->and($data['responses']['threshold'])->toBe(10000);
});

it('omits legacy approved-rate labels without changing quarterly hours or amounts', function () {
    $setup = reportsCustomer();
    $contract = $setup->contract;
    $contract->forceFill([
        'hour_rate_agorot' => 50000,
        'quotas' => array_replace($contract->quotas, ['hours' => 0]),
    ])->save();
    reportsAt('2026-04-10 09:00:00');
    foreach ([[1, null], [2, 4]] as [$version, $cap]) {
        $contract->hoursEntries()->create([
            'title' => 'Rate fixture '.$version, 'category' => 'feature', 'deduct_from' => 'overage',
            'status' => 'done', 'accounting_version' => $version, 'actual_half_hours' => 4,
            'approved_half_hours' => $cap, 'approved_hour_rate_agorot' => 35000,
            'completed_at' => now(),
        ]);
    }
    reportsAt('2026-06-02 09:00:00');
    $reports = app(EnterpriseQuarterlyReports::class);
    $data = $reports->data($contract, $reports->quarter($contract, 1, 1));
    expect($data['hours'])->toMatchArray(['used_hours' => 0, 'overage_hours' => 4, 'overage_agorot' => 170000])
        ->and($data['hours']['items'][0]['approved_rate'])->toBeNull()
        ->and($data['hours']['items'][1]['approved_rate'])->toEqual(350);
    $report = $reports->generate($contract, 1, 1);
    $book = IOFactory::load(Storage::disk('enterprise-reports-test')->path($report->xlsx_path));
    $sheet = $book->getSheetByName(trans('enterprise.report_doc.sheets.hours', [], 'he'));
    expect($sheet->getCell('J2')->getValue())->toBeNull()
        ->and($sheet->getCell('J3')->getValue())->toEqual(350);
    $book->disconnectWorksheets();
    $html = view('enterprise.quarterly-report', ['data' => $data, 'studioColumns' => []])->render();
    expect($html)->toContain($data['hours']['overage'])
        ->and($data['hours']['overage'])->toBe('₪1,700');
});

it('makes the PDF and the workbook, stores them and marks the report ready, the same row on a second run', function () {
    $setup = reportsCustomer();
    $quota = app(EnterpriseQuota::class);
    reportsAt('2026-04-01 09:00:00');
    $quota->charge($setup->contract, EnterpriseContract::METRIC_AI, 3, 'g-1', ['workspace_id' => $setup->first->id, 'user_id' => $setup->admin->id, 'operation' => 'form_generate']);

    $driver = new class () implements PdfDriver {
        public ?string $html = null;

        public function htmlToPdf(string $html): string
        {
            $this->html = $html;

            return "%PDF-1.4\n%%EOF";
        }

        public function producesRealPdfs(): bool
        {
            return false;
        }
    };
    app()->instance(PdfDriver::class, $driver);

    reportsAt('2026-06-02 09:00:00');
    $reports = app(EnterpriseQuarterlyReports::class);
    $staff = User::factory()->create();
    $report = $reports->generate($setup->contract, 1, 1, $staff);

    expect($report->status)->toBe(EnterpriseReport::STATUS_READY)
        ->and($report->generated_by_id)->toBe($staff->id)
        ->and($report->summary)->toMatchArray(['ai_used' => 3, 'ai_limit' => 5000, 'hours_bank' => 20])
        ->and(Storage::disk('enterprise-reports-test')->exists($report->pdf_path))->toBeTrue()
        ->and(Storage::disk('enterprise-reports-test')->exists($report->xlsx_path))->toBeTrue()
        ->and(array_column($reports->files($report), 'name'))->toBe([
            'formy-usage-report-2026-03-01-y1-q1.pdf',
            'formy-usage-report-2026-03-01-y1-q1.xlsx',
        ]);

    // The PDF is Hebrew, right to left, and says what the quarter used.
    $html = (string) $driver->html;
    expect($html)->toContain('dir="rtl"')
        ->and($html)->toContain('data-pdf-paginated="ready"')
        ->and($html)->toContain('דוח שימוש רבעוני')
        ->and($html)->toContain('ארגון לדוגמה')
        ->and($html)->toContain('01/03/2026 – 31/05/2026')
        ->and($html)->toContain('טופס חדש מתיאור');

    // The workbook: right-to-left sheets, the figures as numbers.
    $path = tempnam(sys_get_temp_dir(), 'report') . '.xlsx';
    file_put_contents($path, Storage::disk('enterprise-reports-test')->get($report->xlsx_path));
    $book = IOFactory::load($path);
    unlink($path);
    $summary = $book->getSheet(0);
    expect($summary->getTitle())->toBe('סיכום')
        ->and($summary->getRightToLeft())->toBeTrue()
        ->and($summary->getCell('A2')->getValue())->toBe('לקוח')
        ->and($summary->getCell('B2')->getValue())->toBe('ארגון לדוגמה')
        ->and($summary->getCell('B6')->getValue())->toBe(3)
        ->and($book->getSheetByName('AI לפי פעולה')->getCell('A2')->getValue())->toBe('טופס חדש מתיאור');

    $again = $reports->generate($setup->contract, 1, 1);
    expect($again->id)->toBe($report->id)
        ->and(EnterpriseReport::query()->count())->toBe(1);
});

it('keeps a formula typed into a title as text in the workbook', function () {
    $setup = reportsCustomer();
    reportsAt('2026-03-10 09:00:00');
    app(EnterpriseHoursBank::class)->create($setup->contract, ['title' => '=HYPERLINK("http://example.test","x")', 'category' => 'feature'], null);

    reportsAt('2026-06-02 09:00:00');
    $report = app(EnterpriseQuarterlyReports::class)->generate($setup->contract, 1, 1);

    $path = tempnam(sys_get_temp_dir(), 'report') . '.xlsx';
    file_put_contents($path, Storage::disk('enterprise-reports-test')->get($report->xlsx_path));
    $cell = IOFactory::load($path)->getSheetByName('בנק שעות')->getCell('A2');
    unlink($path);

    expect($cell->getDataType())->toBe('s')
        ->and($cell->getValue())->toBe('=HYPERLINK("http://example.test","x")');
});

it('still makes the workbook when the PDF cannot be rendered, and keeps the reason', function () {
    $setup = reportsCustomer();
    reportsAt('2026-06-02 09:00:00');
    $reports = app(EnterpriseQuarterlyReports::class);
    $first = $reports->generate($setup->contract, 1, 1);
    expect($reports->file($first, 'pdf'))->not->toBeNull();

    app()->instance(PdfDriver::class, new class () implements PdfDriver {
        public function htmlToPdf(string $html): string
        {
            throw new RuntimeException('chromium is not available');
        }

        public function producesRealPdfs(): bool
        {
            return true;
        }
    });

    $report = app(EnterpriseQuarterlyReports::class)->generate($setup->contract, 1, 1);

    // The PDF of the first run is gone with it: it no longer matches.
    expect($report->status)->toBe(EnterpriseReport::STATUS_READY)
        ->and($report->error)->toBe('PDF: chromium is not available')
        ->and($report->pdf_path)->toBeNull()
        ->and(Storage::disk('enterprise-reports-test')->exists($first->pdf_path))->toBeFalse()
        ->and(array_column($reports->files($report), 'name'))->toBe(['formy-usage-report-2026-03-01-y1-q1.xlsx']);
});

it('makes each closed quarter once and emails the report recipients, with both files', function () {
    Mail::fake();
    $setup = reportsCustomer();

    reportsAt('2026-05-31 23:00:00');
    test()->artisan('formy:enterprise-quarterly-reports')->assertSuccessful();
    expect(EnterpriseReport::query()->count())->toBe(0);
    Mail::assertNothingSent();

    reportsAt('2026-06-01 06:00:00');
    test()->artisan('formy:enterprise-quarterly-reports')
        ->expectsOutputToContain('1 generated, 1 sent, 0 failed')
        ->assertSuccessful();

    $report = EnterpriseReport::query()->sole();
    expect([$report->contract_year, $report->quarter, $report->status])->toBe([1, 1, EnterpriseReport::STATUS_READY])
        ->and($report->sent_at)->not->toBeNull()
        ->and($report->sent_count)->toBe(1);
    Mail::assertSent(EnterpriseNoticeMail::class, fn (EnterpriseNoticeMail $mail) => $mail->hasTo('org-admin@example.test')
        && count($mail->files) === 2
        && str_contains($mail->subjectLine, 'ארגון לדוגמה'));
    Mail::assertSent(EnterpriseNoticeMail::class, 1);

    reportsAt('2026-06-02 06:00:00');
    test()->artisan('formy:enterprise-quarterly-reports')
        ->expectsOutputToContain('0 generated, 0 sent, 0 failed')
        ->assertSuccessful();
    Mail::assertSent(EnterpriseNoticeMail::class, 1);
});

it('makes old quarters on a late run without emailing them', function () {
    Mail::fake();
    $setup = reportsCustomer();

    // Q1 closed on 1 June and Q2 on 1 September: 19 days is past the window.
    reportsAt('2026-09-20 06:00:00');
    test()->artisan('formy:enterprise-quarterly-reports')
        ->expectsOutputToContain('2 generated, 0 sent, 0 failed')
        ->assertSuccessful();

    expect(EnterpriseReport::query()->where('status', EnterpriseReport::STATUS_READY)->count())->toBe(2)
        ->and(EnterpriseReport::query()->whereNotNull('sent_at')->count())->toBe(0);
    Mail::assertNothingSent();
});

it('emails a report again the next day when nobody could get it', function () {
    Mail::fake();
    $setup = reportsCustomer();
    $setup->customer->customerUsers()->update(['receives_reports' => false]);
    $setup->customer->forceFill(['owner_user_id' => null])->save();

    reportsAt('2026-06-01 06:00:00');
    test()->artisan('formy:enterprise-quarterly-reports')->expectsOutputToContain('1 generated, 0 sent')->assertSuccessful();
    Mail::assertNothingSent();

    $setup->customer->customerUsers()->update(['receives_reports' => true]);
    reportsAt('2026-06-02 06:00:00');
    test()->artisan('formy:enterprise-quarterly-reports')->expectsOutputToContain('0 generated, 1 sent')->assertSuccessful();
    Mail::assertSent(EnterpriseNoticeMail::class, fn (EnterpriseNoticeMail $mail) => $mail->hasTo('org-admin@example.test'));
});

it('does nothing when pricing is off', function () {
    config(['formy.pricing_enabled' => false]);
    reportsCustomer();
    reportsAt('2026-06-01 06:00:00');

    test()->artisan('formy:enterprise-quarterly-reports')->expectsOutputToContain('pricing is off')->assertSuccessful();
    expect(EnterpriseReport::query()->count())->toBe(0);
});

it('lets staff list the quarters, make a closed one, email and download it, every step audited', function () {
    Mail::fake();
    $setup = reportsCustomer();
    $staff = reportsStaff();
    $contract = $setup->contract;

    reportsAt('2026-06-05 09:00:00');
    $this->actingAs($staff)->getJson("/admin/enterprise/contracts/{$contract->id}/reports")
        ->assertOk()
        ->assertJsonCount(4, 'data')
        ->assertJsonPath('data.0.closed', true)
        ->assertJsonPath('data.0.report', null)
        ->assertJsonPath('data.1.closed', false)
        ->assertJsonPath('recipients', ['org-admin@example.test']);

    $this->actingAs($staff)->postJson("/admin/enterprise/contracts/{$contract->id}/reports", ['year' => 1, 'quarter' => 2])
        ->assertStatus(422)->assertJsonValidationErrors('quarter');
    $this->actingAs($staff)->postJson("/admin/enterprise/contracts/{$contract->id}/reports", ['year' => 3, 'quarter' => 1])
        ->assertStatus(422)->assertJsonValidationErrors('quarter');

    $id = $this->actingAs($staff)->postJson("/admin/enterprise/contracts/{$contract->id}/reports", ['year' => 1, 'quarter' => 1])
        ->assertCreated()
        ->assertJsonPath('data.status', EnterpriseReport::STATUS_READY)
        ->assertJsonPath('data.formats', ['pdf', 'xlsx'])
        ->assertJsonPath('data.generated_by.id', $staff->id)
        ->json('data.id');

    // A copy to staff does not count as sent: the customer still gets it.
    $this->actingAs($staff)->postJson("/admin/enterprise/reports/{$id}/send", ['email' => 'reports-admin@example.test'])
        ->assertOk()->assertJsonPath('sent', 1)->assertJsonPath('data.sent_at', null);
    $this->actingAs($staff)->postJson("/admin/enterprise/reports/{$id}/send")
        ->assertOk()->assertJsonPath('sent', 1)->assertJsonPath('data.sent_count', 1);
    Mail::assertSent(EnterpriseNoticeMail::class, 2);

    $pdf = $this->actingAs($staff)->get("/admin/enterprise/reports/{$id}/download?format=pdf")->assertOk();
    expect($pdf->headers->get('content-type'))->toBe('application/pdf')
        ->and($pdf->headers->get('content-disposition'))->toContain('formy-usage-report-2026-03-01-y1-q1.pdf');
    $xlsx = $this->actingAs($staff)->get("/admin/enterprise/reports/{$id}/download?format=xlsx")->assertOk();
    expect($xlsx->headers->get('content-type'))->toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    $this->actingAs($staff)->getJson("/admin/enterprise/reports/{$id}/download?format=docx")->assertStatus(422);

    foreach (['enterprise.report.generate', 'enterprise.report.send', 'enterprise.report.download'] as $action) {
        expect(AdminAuditLog::query()->where('action', $action)->exists())->toBeTrue($action);
    }
    expect(AdminAuditLog::query()->where('action', 'enterprise.report.send')->latest('id')->first()->meta)
        ->toMatchArray(['report_id' => $id, 'recipients' => 1, 'contract_id' => $contract->id]);
});

it('audits a report it could not make as a failure, so the activity log never calls it made', function () {
    $setup = reportsCustomer();
    $staff = reportsStaff();
    reportsAt('2026-06-05 09:00:00');
    // Storage the files cannot be written to: a disk with no driver.
    config(['enterprise.disk' => 'enterprise-reports-unavailable']);

    $this->actingAs($staff)->postJson("/admin/enterprise/contracts/{$setup->contract->id}/reports", ['year' => 1, 'quarter' => 1])
        ->assertStatus(500)
        ->assertJsonPath('message', trans('enterprise.errors.report_failed'));

    expect(EnterpriseReport::query()->where('enterprise_contract_id', $setup->contract->id)->sole()->status)->toBe(EnterpriseReport::STATUS_FAILED)
        ->and(AdminAuditLog::query()->where('action', 'enterprise.report.generate')->exists())->toBeFalse()
        ->and(AdminAuditLog::query()->where('action', 'enterprise.report.generate_failed')->sole()->meta)
        ->toMatchArray(['year' => 1, 'quarter' => 1, 'status' => EnterpriseReport::STATUS_FAILED]);
});

it('refuses the report endpoints to anyone but staff', function () {
    $setup = reportsCustomer();
    reportsAt('2026-06-05 09:00:00');
    $report = app(EnterpriseQuarterlyReports::class)->generate($setup->contract, 1, 1);

    $this->getJson("/admin/enterprise/contracts/{$setup->contract->id}/reports")->assertStatus(401);
    $this->actingAs($setup->admin)->getJson("/admin/enterprise/contracts/{$setup->contract->id}/reports")->assertStatus(403);
    $this->actingAs($setup->admin)->postJson("/admin/enterprise/contracts/{$setup->contract->id}/reports", ['year' => 1, 'quarter' => 1])->assertStatus(403);
    $this->actingAs($setup->admin)->postJson("/admin/enterprise/reports/{$report->id}/send")->assertStatus(403);
    $this->actingAs($setup->admin)->get("/admin/enterprise/reports/{$report->id}/download")->assertStatus(403);
});

it('shows the customer admins their ready reports and lets them download them, and nobody else', function () {
    $setup = reportsCustomer();
    reportsAt('2026-09-05 09:00:00');
    $reports = app(EnterpriseQuarterlyReports::class);
    $ready = $reports->generate($setup->contract, 1, 1);
    EnterpriseReport::query()->create([
        'enterprise_contract_id' => $setup->contract->id,
        'contract_year' => 1,
        'quarter' => 2,
        'period_start' => '2026-06-01 00:00:00',
        'period_end' => '2026-09-01 00:00:00',
        'status' => EnterpriseReport::STATUS_FAILED,
        'error' => 'internal detail',
    ]);

    $workspace = $setup->first;
    $this->actingAs($setup->admin)->getJson("/open/workspaces/{$workspace->id}/enterprise/reports")
        ->assertOk()
        ->assertJsonCount(1, 'data')
        ->assertJsonPath('data.0.id', $ready->id)
        ->assertJsonPath('data.0.formats', ['pdf', 'xlsx'])
        ->assertJsonMissingPath('data.0.error')
        ->assertJsonMissingPath('data.0.generated_by');

    $download = $this->actingAs($setup->admin)->get("/open/workspaces/{$workspace->id}/enterprise/reports/{$ready->id}/download?format=xlsx")->assertOk();
    expect($download->headers->get('content-disposition'))->toContain('formy-usage-report-2026-03-01-y1-q1.xlsx');

    // A workspace admin who is not one of the customer's admins.
    EnterpriseFixtures::addMember($workspace, $setup->member, 'admin');
    $this->actingAs($setup->member)->getJson("/open/workspaces/{$workspace->id}/enterprise/reports")->assertStatus(403);
    $this->actingAs($setup->member)->get("/open/workspaces/{$workspace->id}/enterprise/reports/{$ready->id}/download")->assertStatus(403);

    // Not a member at all.
    $stranger = User::factory()->create();
    $this->actingAs($stranger)->getJson("/open/workspaces/{$workspace->id}/enterprise/reports")->assertStatus(403);

    // Another customer's report is not found from this workspace.
    $other = reportsCustomerElsewhere();
    $this->actingAs($setup->admin)->get("/open/workspaces/{$workspace->id}/enterprise/reports/{$other->id}/download")->assertStatus(404);

    // A workspace no contract covers.
    $plain = test()->createUserWorkspace($setup->admin);
    $this->actingAs($setup->admin)->getJson("/open/workspaces/{$plain->id}/enterprise/reports")->assertStatus(404);
});

it('names every metered operation in Hebrew and English, so no raw key reaches a report or a breakdown', function () {
    $operations = collect((new ReflectionClass(EnterpriseAiQuota::class))->getConstants())
        ->filter(fn ($value, string $name) => str_starts_with($name, 'OP_'))
        ->values()
        ->merge(collect(OutboundMessage::CHANNELS)->map(fn (string $channel) => 'message_' . $channel))
        ->all();

    $missing = [];
    foreach (['he', 'en'] as $locale) {
        foreach ($operations as $operation) {
            if (! Lang::has('enterprise.operations.' . $operation, $locale, false)) {
                $missing[] = "{$locale}: {$operation}";
            }
        }
    }

    expect($operations)->toContain('document', 'message_sms', 'message_whatsapp')
        ->and($missing)->toBe([]);
});

function reportsCustomerElsewhere(): EnterpriseReport
{
    $owner = User::factory()->create();
    $workspace = test()->createUserWorkspace($owner);
    $customer = EnterpriseFixtures::customer();
    $contract = EnterpriseFixtures::activeContract($customer, [], CarbonImmutable::parse('2026-03-01 00:00:00', 'UTC'));
    EnterpriseFixtures::link($customer, $workspace);

    return app(EnterpriseQuarterlyReports::class)->generate($contract, 1, 1);
}
