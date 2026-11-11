<?php

use App\Models\Employees\EmployeeCase;
use App\Models\Employees\EmployeeContractType;
use App\Models\Employees\EmployeeDocumentType;
use App\Models\Employees\EmployeeEvent;
use App\Models\Employees\EmployeeFile;
use App\Models\Employees\EmployeeFilePage;
use App\Models\Employees\EmployeeMemberRole;
use App\Models\Employees\EmployeeSettings;
use App\Service\Employees\Files\SampleSetLoader;
use App\Service\Employees\IsraeliId;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Queue;
use Tests\Feature\Employees\Docs\DocsFakes;
use Tests\Feature\Employees\EmployeesFixtures as F;

/*
 * The "דוגמה" set: six sample contract types and ten made-up hires across
 * every status, with documents that agree with their cases (but one), loaded
 * once and gone in one click without touching real data.
 */

beforeEach(function () {
    $this->disk = DocsFakes::storage();
    DocsFakes::ai(available: false);
    DocsFakes::pdf();
    Queue::fake();
    Notification::fake();
    [$this->owner, $this->workspace] = F::workspace($this);
});

it('ships its assets small and plainly synthetic', function () {
    $manifest = SampleSetLoader::manifest();
    expect($manifest)->not->toBeNull();

    $total = 0;
    foreach (glob(resource_path('employees/samples/*')) as $path) {
        $total += filesize($path);
    }
    expect($total)->toBeLessThan(1_500_000);

    foreach (SampleSetLoader::hires() as $hire) {
        expect(IsraeliId::isValid($hire['id']))->toBeTrue()
            ->and($hire['id'])->toMatch('/^0{6}\d{3}$/');
    }
});

it('loads ten sample hires across every status, once', function () {
    $route = route('employees.sample.store', ['workspace' => $this->workspace->id]);

    $this->postJson($route)->assertOk()->assertExactJson(['loaded' => true, 'contract_types' => 6, 'cases' => 10]);

    $cases = EmployeeCase::query()->where('workspace_id', $this->workspace->id)->get();
    expect($cases)->toHaveCount(10)
        ->and($cases->every(fn (EmployeeCase $case) => $case->is_sample))->toBeTrue()
        ->and($cases->countBy('status')->sortKeys()->all())->toBe([
            EmployeeCase::STATUS_COMPLETED => 1,
            EmployeeCase::STATUS_DRAFT => 1,
            EmployeeCase::STATUS_IN_PROGRESS => 2,
            EmployeeCase::STATUS_RETURNED => 1,
            EmployeeCase::STATUS_REVIEW => 2,
            EmployeeCase::STATUS_SENT => 1,
            EmployeeCase::STATUS_WAITING => 2,
        ])
        ->and($cases->every(fn (EmployeeCase $case) => str_ends_with((string) $case->email, '@example.test')))->toBeTrue();

    $types = EmployeeContractType::query()->where('workspace_id', $this->workspace->id)->get();
    expect($types)->toHaveCount(6)
        ->and($types->every(fn ($type) => $type->is_sample && $type->status === EmployeeContractType::STATUS_READY && $type->pdf_path !== null && count($type->fields ?? []) > 0))->toBeTrue();
    $this->disk->assertExists($types->first()->pdf_path);

    $afterschool = F::documentType($this->workspace, 'afterschool');
    $afterschoolType = $types->firstWhere('name', SampleSetLoader::AFTERSCHOOL_CONTRACT);
    if ($afterschool->required_for === EmployeeDocumentType::REQUIRED_CONTRACT_TYPES) {
        expect(array_map('intval', $afterschool->required_contract_type_ids))->toContain($afterschoolType->id);
    }

    // The bundle: four pages the text classifier proposed into stations, waiting for confirmation.
    $bundleCase = $cases->firstWhere('id_number', SampleSetLoader::hires()[5]['id']);
    $bundle = EmployeeFile::query()->where('case_id', $bundleCase->id)->whereNull('item_id')->firstOrFail();
    $pages = EmployeeFilePage::query()->where('file_id', $bundle->id)->orderBy('page_number')->get();
    expect($pages)->toHaveCount(4)
        ->and($pages->pluck('classification.source')->unique()->all())->toBe(['text'])
        ->and($pages->pluck('classification.key')->all())->toBe(['id_card', 'id_card', 'bank', 'pension'])
        ->and($pages->whereNull('confirmed_at'))->toHaveCount(4);
    $this->disk->assertExists($bundle->path);
    $pages->each(fn (EmployeeFilePage $page) => $this->disk->assertExists($page->image_path));

    // The one ID card that does not match its case.
    $mismatch = $cases->firstWhere('id_number', SampleSetLoader::hires()[8]['id']);
    $warned = EmployeeFilePage::query()->where('case_id', $mismatch->id)->get()
        ->filter(fn (EmployeeFilePage $page) => in_array('id_mismatch', (array) $page->warnings, true));
    expect($warned)->not->toBeEmpty();
    $others = EmployeeFilePage::query()->whereIn('case_id', $cases->where('id', '!=', $mismatch->id)->pluck('id'))->get()
        ->filter(fn (EmployeeFilePage $page) => in_array('id_mismatch', (array) $page->warnings, true));
    expect($others)->toBeEmpty();

    // A second click answers with what is there.
    $this->postJson($route)->assertOk()->assertExactJson(['loaded' => true, 'contract_types' => 6, 'cases' => 10]);
    expect(EmployeeCase::query()->where('workspace_id', $this->workspace->id)->count())->toBe(10);

    Notification::assertNothingSent();
    expect(EmployeeEvent::query()->where('action', 'sample.loaded')->count())->toBe(1);
});

it('removes the whole set in one click and leaves real data alone', function () {
    $this->postJson(route('employees.sample.store', ['workspace' => $this->workspace->id]))->assertOk();
    $sampleCases = EmployeeCase::query()->where('workspace_id', $this->workspace->id)->pluck('id');
    $sampleTypes = EmployeeContractType::query()->where('workspace_id', $this->workspace->id)->get();

    // A real hire on a sample contract type, with a real file.
    $real = F::case($this->workspace, $this->owner, ['full_name' => 'עובד אמיתי'], $sampleTypes->firstWhere('name', 'גננת'));
    $item = F::item($real, 'bank');
    $this->post(route('employees.cases.files.store', ['workspace' => $this->workspace->id, 'case' => $real->id]), [
        'file' => UploadedFile::fake()->createWithContent('bank.jpg', DocsFakes::jpeg()),
        'intent' => 'item',
        'item_id' => $item->id,
    ], ['Accept' => 'application/json'])->assertCreated();
    $realFile = EmployeeFile::query()->where('case_id', $real->id)->firstOrFail();

    $this->deleteJson(route('employees.sample.destroy', ['workspace' => $this->workspace->id]))
        ->assertOk()
        ->assertExactJson(['removed' => true, 'contract_types' => 5, 'cases' => 10]);

    expect(EmployeeCase::query()->whereIn('id', $sampleCases)->count())->toBe(0)
        ->and(EmployeeFile::query()->whereIn('case_id', $sampleCases)->count())->toBe(0)
        ->and(EmployeeCase::query()->whereKey($real->id)->exists())->toBeTrue()
        ->and(EmployeeContractType::query()->where('workspace_id', $this->workspace->id)->count())->toBe(1)
        ->and(EmployeeContractType::query()->where('workspace_id', $this->workspace->id)->first()->archived_at)->not->toBeNull()
        ->and(EmployeeSettings::forWorkspace($this->workspace->id)->sample_loaded_at)->toBeNull();

    foreach ($sampleCases as $id) {
        expect($this->disk->allFiles("employees/{$this->workspace->id}/cases/{$id}"))->toBe([]);
    }
    foreach ($sampleTypes->where('name', '!=', 'גננת') as $type) {
        expect($this->disk->allFiles("employees/{$this->workspace->id}/contract-types/{$type->id}"))->toBe([]);
    }
    $this->disk->assertExists($realFile->path);

    $afterschool = F::documentType($this->workspace, 'afterschool');
    expect(array_intersect(array_map('intval', (array) $afterschool->required_contract_type_ids), $sampleTypes->where('name', '!=', 'גננת')->pluck('id')->all()))->toBe([]);
    expect(EmployeeEvent::query()->where('action', 'sample.removed')->value('meta'))->toBe(['contract_types' => 5, 'cases' => 10]);

    // And it can be loaded again.
    $this->postJson(route('employees.sample.store', ['workspace' => $this->workspace->id]))->assertOk()->assertJsonPath('cases', 10);
});

it('is not open to a member who cannot change settings', function () {
    $viewer = F::member($this, $this->workspace, role: EmployeeMemberRole::VIEWER);
    F::login($this, $viewer);

    $this->postJson(route('employees.sample.store', ['workspace' => $this->workspace->id]))->assertForbidden();
    $this->deleteJson(route('employees.sample.destroy', ['workspace' => $this->workspace->id]))->assertForbidden();
    expect(EmployeeCase::query()->count())->toBe(0);
});
