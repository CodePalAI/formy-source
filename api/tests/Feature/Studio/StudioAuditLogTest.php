<?php

use App\Models\AdminAuditLog;
use App\Models\Studio\StudioChatMessage;
use App\Models\Studio\StudioDocument;
use App\Models\Studio\StudioGeneratedForm;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Audit\AuditLogger;
use App\Service\Studio\StudioAudit;
use App\Service\Studio\StudioAuditLog;
use Carbon\CarbonImmutable;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\StudioFakes;
use Tests\Support\EnterpriseFixtures;

/*
 * The studio's audit view: what a workspace admin under contract reads of
 * uploads, downloads, requests (chat questions included) and approvals.
 */

beforeEach(function () {
    Storage::fake();
    StudioFakes::configure();
    StudioFakes::engine();
    config(['audit.categories.workspace' => true]);
});

/**
 * A studio workspace under an active contract, its admin logged in.
 *
 * @return array{0: User, 1: Workspace}
 */
function studioAuditContractWorkspace(): array
{
    [$user, $workspace] = StudioFakes::actingMember();
    $customer = EnterpriseFixtures::customer();
    EnterpriseFixtures::activeContract($customer);
    EnterpriseFixtures::link($customer, $workspace, $user);

    return [$user, $workspace];
}

function studioAuditUpload(Workspace $workspace, string $name): string
{
    return (string) test()->post(route('studio.documents.store', $workspace), [
        'files' => [UploadedFile::fake()->createWithContent($name, DocumentFixtures::docx($name))],
    ], ['Accept' => 'application/json'])->assertOk()->json('accepted.0.document.id');
}

it('shows a workspace admin under contract the studio trail, newest first', function () {
    [$admin, $workspace] = studioAuditContractWorkspace();
    $documentId = studioAuditUpload($workspace, 'טופס בקשה.docx');
    $this->travel(1)->minutes();
    $document = StudioDocument::find($documentId);
    StudioAudit::record(StudioAudit::DOWNLOADED, $workspace->id, $admin, $document, ['version' => 1, 'format' => 'pdf']);

    $response = $this->getJson(route('studio.audit.index', $workspace))->assertOk();

    expect($response->json('data.*.action'))->toBe([StudioAudit::DOWNLOADED, StudioAudit::UPLOADED])
        ->and($response->json('data.0'))->toMatchArray([
            'group' => 'downloads',
            'actor' => ['type' => 'member', 'name' => $admin->name, 'id' => $admin->id],
            'target' => ['type' => 'document', 'id' => $documentId, 'label' => $document->title],
            'details' => ['version' => 1, 'format' => 'pdf'],
        ])
        ->and($response->json('meta.total'))->toBe(2)
        ->and($response->json('groups'))->toBe(['uploads', 'downloads', 'requests', 'approvals', 'changes', 'settings'])
        ->and($response->json('actors'))->toBe([['id' => $admin->id, 'name' => $admin->name]]);
});

it('keeps the trail to the workspace admins of a workspace entitled to it', function () {
    [$admin, $workspace] = studioAuditContractWorkspace();
    $member = User::factory()->create();
    $readonly = User::factory()->create();
    $stranger = User::factory()->create();
    EnterpriseFixtures::addMember($workspace, $member, 'user');
    EnterpriseFixtures::addMember($workspace, $readonly, 'readonly');

    foreach ([$member, $readonly] as $user) {
        $this->actingAs($user)->getJson(route('studio.audit.index', $workspace))->assertForbidden();
        $this->actingAs($user)->get(route('studio.audit.export', $workspace))->assertForbidden();
    }
    expect($this->actingAs($stranger)->getJson(route('studio.audit.index', $workspace))->status())->toBeIn([403, 404]);

    $this->actingAs($admin)->getJson(route('studio.audit.index', $workspace))->assertOk();
});

it('is closed to a studio workspace no contract or account flag entitles to an activity log', function () {
    [, $workspace] = StudioFakes::actingMember();

    $this->getJson(route('studio.audit.index', $workspace))
        ->assertForbidden()
        ->assertJsonPath('message', trans('studio.audit_log.not_available'));
});

it('filters by kind, by member and by day in the studio timezone', function () {
    [$admin, $workspace] = studioAuditContractWorkspace();
    $member = User::factory()->create(['name' => 'חבר צוות']);
    EnterpriseFixtures::addMember($workspace, $member, 'user');

    // Within the contract's term, which began ten days ago.
    $day = CarbonImmutable::now('Asia/Jerusalem')->addDay()->startOfDay();
    $this->travelTo($day->setTime(23, 30));
    StudioAudit::record(StudioAudit::CHAT_ASKED, $workspace->id, $member, null, ['surface' => 'template_describe', 'length' => 12]);
    $this->travelTo($day->addDay()->setTime(0, 30));
    StudioAudit::record(StudioAudit::RUN_APPROVED, $workspace->id, $admin, null, ['approved' => 3]);
    StudioAudit::record(StudioAudit::EXPORTED, $workspace->id, $admin, null, ['kind' => 'list', 'documents' => 40]);

    $actions = fn (array $query) => $this->getJson(route('studio.audit.index', ['workspace' => $workspace] + $query))->assertOk()->json('data.*.action');

    expect($actions(['group' => 'requests']))->toBe([StudioAudit::CHAT_ASKED])
        ->and($actions(['group' => 'approvals']))->toBe([StudioAudit::RUN_APPROVED])
        ->and($actions(['actor_id' => $member->id]))->toBe([StudioAudit::CHAT_ASKED])
        // 23:30 in Jerusalem is 20:30 or 21:30 UTC: still that day there.
        ->and($actions(['from' => $day->format('Y-m-d'), 'to' => $day->format('Y-m-d')]))->toBe([StudioAudit::CHAT_ASKED])
        ->and($actions(['from' => $day->addDay()->format('Y-m-d')]))->toBe([StudioAudit::EXPORTED, StudioAudit::RUN_APPROVED]);

    $this->getJson(route('studio.audit.index', ['workspace' => $workspace, 'group' => 'questions']))->assertUnprocessable();
    $this->getJson(route('studio.audit.index', ['workspace' => $workspace, 'from' => $day->addDay()->format('Y-m-d'), 'to' => $day->format('Y-m-d')]))->assertUnprocessable();
});

it('shows a question as asked, never what it said or which conversation it was', function () {
    [$admin, $workspace] = studioAuditContractWorkspace();
    $turn = (new StudioChatMessage())->forceFill(['id' => (string) Str::uuid()]);
    $draft = (new StudioGeneratedForm())->forceFill(['id' => (string) Str::uuid()]);
    StudioAudit::record(StudioAudit::CHAT_ASKED, $workspace->id, $admin, $turn, [
        'surface' => 'library', 'conversation_id' => (string) Str::uuid(), 'turn_id' => $turn->id, 'length' => 31,
    ]);
    StudioAudit::record(StudioAudit::CHAT_ASKED, $workspace->id, $admin, $draft, [
        'surface' => 'new_form', 'generated_form_id' => $draft->id, 'turn_id' => (string) Str::uuid(), 'length' => 8,
    ]);

    $rows = $this->getJson(route('studio.audit.index', $workspace))->assertOk()->json('data');

    expect($rows)->toHaveCount(2)
        ->and($rows[0]['target'])->toBe(['type' => 'generated_form', 'id' => null, 'label' => null])
        ->and($rows[0]['details'])->toBe(['surface' => 'new_form', 'length' => 8])
        ->and($rows[1]['target'])->toBe(['type' => 'turn', 'id' => null, 'label' => null])
        ->and($rows[1]['details'])->toBe(['surface' => 'library', 'length' => 31])
        ->and(json_encode($rows))->not->toContain($turn->id)->not->toContain($draft->id);
});

it('names Formy staff as a role and a deleted form by the title it had', function () {
    [$admin, $workspace] = studioAuditContractWorkspace();
    $documentId = studioAuditUpload($workspace, 'טופס שנמחק.docx');
    config(['opnform.admin_emails' => ['studio-staff@example.test']]);
    $staff = User::factory()->create(['email' => 'studio-staff@example.test', 'name' => 'Staff Person']);
    $document = StudioDocument::find($documentId);
    StudioAudit::record(StudioAudit::DELETED, $workspace->id, $staff, $document, ['document_id' => $documentId, 'title' => 'טופס שנמחק']);
    $document->forceDelete();

    $row = $this->actingAs($admin)->getJson(route('studio.audit.index', ['workspace' => $workspace, 'group' => 'changes']))->assertOk()->json('data.0');

    expect($row['actor'])->toBe(['type' => 'staff', 'name' => null, 'id' => null])
        ->and($row['target'])->toBe(['type' => 'document', 'id' => $documentId, 'label' => 'טופס שנמחק'])
        ->and($row['details'])->toBe([])
        ->and(json_encode($row))->not->toContain('Staff Person')->not->toContain('studio-staff@');
});

it('exports the filtered trail as a CSV Excel reads as Hebrew', function () {
    [$admin, $workspace] = studioAuditContractWorkspace();
    studioAuditUpload($workspace, 'טופס.docx');
    StudioAudit::record(StudioAudit::EXPORTED, $workspace->id, $admin, null, ['kind' => 'list', 'documents' => 1200]);
    // A run finishes in a queued job, with nobody signed in.
    AuditLogger::record(StudioAudit::RUN_EXECUTED, [
        'category' => AdminAuditLog::CATEGORY_WORKSPACE,
        'workspace_id' => $workspace->id,
        'actor' => null,
        'meta' => ['counts' => ['green' => 2, 'red' => 1, 'secret' => 9]],
    ]);

    $response = $this->get(route('studio.audit.export', ['workspace' => $workspace, 'group' => 'downloads', 'locale' => 'he']))->assertOk();
    $csv = $response->streamedContent();

    expect($response->headers->get('content-type'))->toContain('text/csv')
        ->and($response->headers->get('content-disposition'))->toContain('.csv')
        ->and(str_starts_with($csv, "\xEF\xBB\xBF"))->toBeTrue();

    $lines = array_map('str_getcsv', array_values(array_filter(explode("\n", substr($csv, 3)))));
    expect($lines)->toHaveCount(2)
        ->and($lines[0])->toBe(['תאריך ושעה', 'סוג', 'פעולה', 'מי', 'על מה', 'מזהה', 'פרטים'])
        ->and(array_slice($lines[1], 1, 3))->toBe(['הורדות', 'ייצוא', $admin->name])
        ->and($lines[1][6])->toBe('רשימה ל-Excel · 1,200 טפסים');

    $all = array_map('str_getcsv', array_values(array_filter(explode("\n", substr(
        $this->get(route('studio.audit.export', ['workspace' => $workspace, 'locale' => 'en']))->assertOk()->streamedContent(),
        3,
    )))));
    // Oldest first, the way an audit is read through.
    expect(array_column($all, 2))->toBe(['Action', 'Form uploaded', 'Export', 'Run finished'])
        ->and(array_slice($all[3], 1))->toBe(['Changes', 'Run finished', 'System', '', '', 'Verified: 2 · Original kept: 1']);
});

it('writes no cell of the CSV that Excel would read as a formula, whatever a member named a form, a template or themself', function () {
    [$admin, $workspace] = studioAuditContractWorkspace();
    $admin->forceFill(['name' => '=HYPERLINK("http://x","y")'])->save();
    // Signed in as the member renamed: each row keeps the name its actor had then.
    $this->actingAs($admin);
    $documentId = studioAuditUpload($workspace, 'טופס.docx');
    StudioDocument::query()->whereKey($documentId)->update(['title' => '+cmd']);
    StudioAudit::record(StudioAudit::DELETED, $workspace->id, $admin, null, ['title' => '-1+1']);
    StudioAudit::record(StudioAudit::TEMPLATE_DELETED, $workspace->id, $admin, null, ['name' => '@SUM(A1)']);
    // A backslash before a quote: with an escape character, Excel would start a cell of its own at "=1+1".
    StudioAudit::record(StudioAudit::DELETED, $workspace->id, $admin, null, ['title' => 'x\\",=1+1,"']);
    StudioAudit::record(StudioAudit::DOWNLOADED, $workspace->id, $admin, StudioDocument::find($documentId), ['format' => '=cmd']);

    $csv = $this->get(route('studio.audit.export', ['workspace' => $workspace, 'locale' => 'en']))->assertOk()->streamedContent();
    // Read as Excel reads it: a quote in a cell is doubled, and a backslash is only a backslash.
    $rows = array_map(
        static fn (string $line) => str_getcsv($line, ',', '"', ''),
        array_slice(array_values(array_filter(explode("\n", substr($csv, 3)))), 1),
    );

    expect($rows)->toHaveCount(5)
        ->and(array_values(array_filter(array_merge(...$rows), static fn (string $cell) => preg_match('/^[=+\-@\t\r]/', $cell) === 1)))->toBe([])
        ->and(array_unique(array_column($rows, 3)))->toBe(['\'=HYPERLINK("http://x","y")'])
        ->and(array_column($rows, 4))->toBe(["'+cmd", "'-1+1", "'@SUM(A1)", 'x\\",=1+1,"', "'+cmd"])
        ->and($rows[4][6])->toBe("'=CMD")
        // The page shows them as they were typed: only the spreadsheet is kept from reading them.
        ->and($this->getJson(route('studio.audit.index', $workspace))->json('data.0.actor.name'))->toBe('=HYPERLINK("http://x","y")');
});

it('shows every action the studio records, each with a label in Hebrew and English', function () {
    $recorded = array_values(array_filter(
        (new ReflectionClass(StudioAudit::class))->getConstants(),
        static fn ($value) => is_string($value) && str_starts_with($value, 'studio.'),
    ));

    expect(StudioAuditLog::actions())->toEqualCanonicalizing($recorded);

    foreach (['he', 'en'] as $locale) {
        foreach (StudioAuditLog::actions() as $action) {
            $key = 'studio.audit_log.actions.' . str_replace('.', '_', $action);
            expect(trans($key, [], $locale))->not->toBe($key);
        }
        foreach (array_keys(StudioAuditLog::GROUPS) as $group) {
            expect(trans('studio.audit_log.groups.' . $group, [], $locale))->not->toBe('studio.audit_log.groups.' . $group);
        }
    }
});
