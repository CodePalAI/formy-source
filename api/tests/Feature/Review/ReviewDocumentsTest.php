<?php

use App\Console\Commands\Review\ReviewPurgeCommand;
use App\Http\Controllers\Review\ReviewDocumentController;
use App\Http\Middleware\EnsureProposalReviewAccess;
use App\Jobs\Review\RunProposalReview;
use App\Models\Review\ReviewDocument;
use App\Models\Review\ReviewFinding;
use App\Models\Review\ReviewWorkspaceAccess;
use App\Models\User;
use App\Service\FeatureFlags\FeatureFlags;
use App\Service\Plans\NativeEntitlementManifest;
use App\Service\Review\ReviewAccess;
use App\Service\Review\ReviewEraser;
use App\Service\Review\ReviewUploader;
use App\Service\Studio\Power\StudioPowerMode;
use App\Service\Studio\Power\StudioPowerSettings;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\FakeStudioCapacity;
use Tests\Helpers\ReviewCheckFixtures\ConstructorUploadController;
use Tests\Helpers\ReviewCheckFixtures\EraseController;
use Tests\Helpers\ReviewCheckFixtures\PrivateHelperController;
use Tests\Helpers\ReviewCheckFixtures\WrappedUploadController;
use Tests\Helpers\ReviewCheckRoutes;
use Tests\Helpers\ReviewFakes;

/**
 * "עין שנייה": who may open it, the queue, a drop of PDFs, staff's say on a
 * finding, delete-now and retention. The pipeline itself runs with a faked
 * engine and a scripted model in ReviewPipelineTest.
 */
beforeEach(function () {
    ReviewFakes::configure();
    Storage::fake('local');
    config(['review.disk' => 'local']);
});

it('is no flag and no plan feature, so opening it never touches the entitlement seal', function () {
    expect(FeatureFlags::definitions())->not->toHaveKey('proposal_review');
    foreach ((array) config('plans.tiers') as $tier => $plan) {
        expect($plan['features'] ?? [])->not->toHaveKey('proposal_review', "tier {$tier}");
    }

    $owner = $this->createUser();
    $workspace = $this->createUserWorkspace($owner);
    $before = app(NativeEntitlementManifest::class)->fingerprint();
    app(ReviewAccess::class)->enable($workspace);
    expect(app(NativeEntitlementManifest::class)->fingerprint())->toBe($before);
});

it('stays closed off the allowlist and opens for every member once the workspace is on it', function () {
    $owner = $this->createUser();
    $workspace = $this->createUserWorkspace($owner);
    $member = $this->createUser();
    $workspace->users()->attach($member->id, ['role' => User::ROLE_USER]);
    $this->actingAsUser($member);

    $this->getJson(route('review.access', $workspace))->assertOk()->assertJsonPath('enabled', false);
    $this->getJson(route('review.documents.index', $workspace))->assertForbidden()
        ->assertJsonPath('message', trans('review.not_available'));

    app(ReviewAccess::class)->enable($workspace);

    $this->getJson(route('review.access', $workspace))->assertOk()->assertJsonPath('enabled', true)->assertJsonPath('can_write', true);
    $this->getJson(route('review.documents.index', $workspace))->assertOk();

    app(ReviewAccess::class)->disable($workspace);
    $this->getJson(route('review.access', $workspace))->assertOk()->assertJsonPath('enabled', false);
    $this->getJson(route('review.documents.index', $workspace))->assertForbidden();
});

it('is opened and closed from the console, by workspace or by the account that administers it', function () {
    $owner = $this->createUser(['email' => 'owner@agency.test']);
    $workspace = $this->createUserWorkspace($owner);
    $second = $this->createUserWorkspace($owner);

    expect(Artisan::call('review:access', ['workspace' => (string) $workspace->id, '--enable' => true, '--note' => 'pilot']))->toBe(0);
    expect(ReviewWorkspaceAccess::find($workspace->id)?->note)->toBe('pilot')
        ->and(ReviewWorkspaceAccess::find($second->id))->toBeNull();

    Artisan::call('review:access', ['--list' => true]);
    expect(Artisan::output())->toContain((string) $workspace->id)->toContain('pilot');

    expect(Artisan::call('review:access', ['--user' => ['owner@agency.test'], '--enable' => true]))->toBe(0);
    expect(ReviewWorkspaceAccess::find($second->id))->not->toBeNull()
        ->and(ReviewWorkspaceAccess::query()->where('workspace_id', $workspace->id)->count())->toBe(1);

    expect(Artisan::call('review:access', ['--user' => [(string) $owner->id], '--disable' => true]))->toBe(0);
    expect(ReviewWorkspaceAccess::query()->whereIn('workspace_id', [$workspace->id, $second->id])->count())->toBe(0);

    expect(Artisan::call('review:access', ['workspace' => (string) $workspace->id, '--disable' => true]))->toBe(0);
    expect(Artisan::output())->toContain('was not open');

    expect(Artisan::call('review:access', ['workspace' => '999999', '--enable' => true]))->toBe(1)
        ->and(Artisan::call('review:access', ['--user' => ['nobody@agency.test'], '--enable' => true]))->toBe(1)
        ->and(Artisan::call('review:access', ['workspace' => (string) $workspace->id]))->toBe(1);
});

it('never opens a workspace to someone who is not a member', function () {
    $owner = $this->createUser();
    $workspace = $this->createUserWorkspace($owner);
    app(ReviewAccess::class)->enable($workspace);
    $this->actingAsUser($this->createUser());
    $this->getJson(route('review.access', $workspace))->assertForbidden();
    $this->getJson(route('review.documents.index', $workspace))->assertForbidden();
});

it('lets Formy staff prepare a demo in their own workspace off the allowlist', function () {
    $staff = $this->createUser(['email' => 'staff@formy.test']);
    config(['opnform.moderator_emails' => ['staff@formy.test']]);
    $own = $this->createUserWorkspace($staff);
    $this->actingAsUser($staff);
    $this->getJson(route('review.access', $own))->assertOk()->assertJsonPath('enabled', true);
});

it('lets a read-only member look but not drop or decide', function () {
    $owner = $this->createUser();
    $workspace = $this->createUserWorkspace($owner);
    app(ReviewAccess::class)->enable($workspace);
    $reader = $this->createUser();
    $reader->workspaces()->attach($workspace->id, ['role' => User::ROLE_READONLY]);
    $this->actingAsUser($reader);

    $this->getJson(route('review.access', $workspace))->assertOk()->assertJsonPath('can_write', false);
    $this->postJson(route('review.documents.store', $workspace), ['files' => [ReviewFakes::pdf()]])
        ->assertForbidden()->assertJsonPath('message', trans('review.read_only'));
});

it('takes a drop of PDFs, queues each, refuses what is not a PDF, and does not check the same file twice', function () {
    Bus::fake();
    [, $workspace] = ReviewFakes::actingMember();

    $response = $this->post(route('review.documents.store', $workspace), [
        'files' => [ReviewFakes::pdf('א.pdf', 'a'), ReviewFakes::pdf('ב.pdf', 'b'), \Illuminate\Http\UploadedFile::fake()->createWithContent('x.docx', 'PK not a pdf')],
    ], ['Accept' => 'application/json'])->assertCreated();

    expect($response->json('accepted'))->toHaveCount(2)
        ->and($response->json('rejected.0.message'))->toBe(trans('review.upload.not_pdf'));
    Bus::assertDispatchedTimes(RunProposalReview::class, 2);

    $document = ReviewDocument::query()->firstWhere('filename', 'א.pdf');
    expect($document->status)->toBe('queued')
        ->and($document->expires_at->isAfter(now()->addDays(29)))->toBeTrue();
    Storage::disk('local')->assertExists($document->storage_path);

    $again = $this->post(route('review.documents.store', $workspace), ['files' => [ReviewFakes::pdf('א-שוב.pdf', 'a')]], ['Accept' => 'application/json'])->assertCreated();
    expect($again->json('accepted.0.duplicate'))->toBeTrue()
        ->and($again->json('accepted.0.document.id'))->toBe($document->id);
    Bus::assertDispatchedTimes(RunProposalReview::class, 2);
});

it('searches the queue by name and by ID number without storing the ID', function () {
    [$user, $workspace] = ReviewFakes::actingMember();
    $hash = \App\Service\Review\ReviewValidators::idHash('123456782');
    $mine = ReviewDocument::query()->create([
        'workspace_id' => $workspace->id, 'user_id' => $user->id, 'status' => 'done', 'verdict' => 'blocked',
        'filename' => 'a.pdf', 'sha256' => str_repeat('a', 64), 'search_terms' => "a.pdf | דנה כהן | id:{$hash}",
        'counts' => ['blocking' => 2, 'review' => 0, 'passed' => 10, 'dismissed' => 0],
    ]);
    ReviewDocument::query()->create([
        'workspace_id' => $workspace->id, 'user_id' => $user->id, 'status' => 'done', 'verdict' => 'ready',
        'filename' => 'b.pdf', 'sha256' => str_repeat('b', 64), 'search_terms' => 'b.pdf | משה לוי',
    ]);

    expect($this->getJson(route('review.documents.index', ['workspace' => $workspace, 'q' => 'דנה']))->json('data.*.id'))->toBe([$mine->id])
        ->and($this->getJson(route('review.documents.index', ['workspace' => $workspace, 'q' => '123456782']))->json('data.*.id'))->toBe([$mine->id])
        ->and($this->getJson(route('review.documents.index', ['workspace' => $workspace, 'verdict' => 'ready']))->json('data'))->toHaveCount(1)
        ->and($this->getJson(route('review.documents.index', $workspace))->json('counts'))->toMatchArray(['all' => 2, 'blocked' => 1, 'ready' => 1]);
    expect(ReviewDocument::query()->where('search_terms', 'like', '%123456782%')->exists())->toBeFalse();
});

it('changes the verdict when staff dismiss a finding, and keeps the reason', function () {
    [$user, $workspace] = ReviewFakes::actingMember();
    $document = ReviewDocument::query()->create([
        'workspace_id' => $workspace->id, 'user_id' => $user->id, 'status' => 'done', 'verdict' => 'blocked',
        'filename' => 'a.pdf', 'sha256' => str_repeat('c', 64), 'counts' => ['blocking' => 1, 'review' => 1, 'passed' => 5, 'dismissed' => 0],
    ]);
    $blocking = ReviewFinding::query()->create(['document_id' => $document->id, 'workspace_id' => $workspace->id, 'number' => 1, 'rule_id' => 'signatures', 'severity' => 'blocking', 'category' => 'signature', 'title_he' => 'חסרה חתימה', 'page' => 1, 'bbox' => [1, 1, 50, 50]]);
    ReviewFinding::query()->create(['document_id' => $document->id, 'workspace_id' => $workspace->id, 'number' => 2, 'rule_id' => 'consistency', 'severity' => 'review', 'category' => 'consistency', 'title_he' => 'שם שונה', 'page' => 2, 'bbox' => [1, 1, 50, 50]]);

    $this->patchJson(route('review.findings.update', ['workspace' => $workspace, 'finding' => $blocking->id]), ['status' => 'dismissed'])
        ->assertUnprocessable();
    $this->patchJson(route('review.findings.update', ['workspace' => $workspace, 'finding' => $blocking->id]), ['status' => 'dismissed', 'reason' => 'נחתם בנפרד'])
        ->assertOk()
        ->assertJsonPath('finding.status', 'dismissed')
        ->assertJsonPath('document.verdict', 'review')
        ->assertJsonPath('document.counts.dismissed', 1);
    expect($blocking->fresh()->dismissed_reason)->toBe('נחתם בנפרד')
        ->and($blocking->fresh()->dismissed_by)->toBe($user->id);

    $this->patchJson(route('review.findings.update', ['workspace' => $workspace, 'finding' => $blocking->id]), ['status' => 'open'])
        ->assertOk()->assertJsonPath('document.verdict', 'blocked');
    $this->patchJson(route('review.findings.update', ['workspace' => $workspace, 'finding' => $blocking->id]), ['seen' => true])
        ->assertOk()->assertJsonPath('finding.seen', true);
});

it('rewrites the agent message after a dismissal until staff edit it, then leaves it theirs', function () {
    [$user, $workspace] = ReviewFakes::actingMember();
    $document = ReviewDocument::query()->create([
        'workspace_id' => $workspace->id, 'user_id' => $user->id, 'status' => 'done', 'verdict' => 'blocked',
        'filename' => 'a.pdf', 'sha256' => str_repeat('d', 64), 'counts' => ['blocking' => 2, 'review' => 0, 'passed' => 3, 'dismissed' => 0],
        'agent' => ['name' => 'יוסי זגר'], 'agent_message_he' => 'נוסח ישן',
    ]);
    $first = ReviewFinding::query()->create(['document_id' => $document->id, 'workspace_id' => $workspace->id, 'number' => 1, 'rule_id' => 'signatures', 'severity' => 'blocking', 'category' => 'signature', 'title_he' => 'חסרה חתימת המועמד', 'fix_he' => 'להחתים', 'page' => 2, 'bbox' => [1, 1, 50, 50]]);
    ReviewFinding::query()->create(['document_id' => $document->id, 'workspace_id' => $workspace->id, 'number' => 2, 'rule_id' => 'start_date', 'severity' => 'blocking', 'category' => 'missing_field', 'title_he' => 'חסר תאריך תחילה', 'page' => 1, 'bbox' => [1, 1, 50, 50]]);

    $message = $this->patchJson(route('review.findings.update', ['workspace' => $workspace, 'finding' => $first->id]), ['status' => 'dismissed', 'reason' => 'נחתם בנפרד'])
        ->assertOk()
        ->assertJsonPath('document.agent_message_edited', false)
        ->json('document.agent_message_he');
    expect($message)->toContain('שלום יוסי')->toContain('חסר תאריך תחילה')->not->toContain('חסרה חתימת המועמד');

    $this->patchJson(route('review.documents.update', ['workspace' => $workspace, 'document' => $document->id]), ['agent_message_he' => 'נוסח שלי'])
        ->assertOk()->assertJsonPath('document.agent_message_edited', true);
    $this->patchJson(route('review.findings.update', ['workspace' => $workspace, 'finding' => $first->id]), ['status' => 'open'])
        ->assertOk()->assertJsonPath('document.agent_message_he', 'נוסח שלי');
});

it('lists each review with its pages and marks every page a finding with several places touches', function () {
    [$user, $workspace] = ReviewFakes::actingMember();
    $document = ReviewDocument::query()->create([
        'workspace_id' => $workspace->id, 'user_id' => $user->id, 'status' => 'done', 'verdict' => 'review',
        'filename' => 'b.pdf', 'sha256' => str_repeat('e', 64), 'page_count' => 3,
        'pages' => [['index' => 1, 'width' => 595, 'height' => 842, 'thumb' => false], ['index' => 2, 'width' => 595, 'height' => 842, 'thumb' => false], ['index' => 3, 'width' => 595, 'height' => 842, 'thumb' => false]],
        'counts' => ['blocking' => 0, 'review' => 1, 'note' => 1, 'passed' => 4, 'dismissed' => 0],
    ]);
    ReviewFinding::query()->create(['document_id' => $document->id, 'workspace_id' => $workspace->id, 'number' => 1, 'rule_id' => 'id_number', 'severity' => 'review', 'category' => 'id_number', 'title_he' => 'ספרת הביקורת אינה תקינה ב־2 מספרי זהות', 'page' => 1, 'bbox' => [1, 1, 50, 50],
        'locations' => [['page' => 1, 'bbox' => [1, 1, 50, 50], 'label_he' => 'א'], ['page' => 3, 'bbox' => [1, 1, 50, 50], 'label_he' => 'ב']]]);
    ReviewFinding::query()->create(['document_id' => $document->id, 'workspace_id' => $workspace->id, 'number' => 2, 'rule_id' => 'contact', 'severity' => 'note', 'category' => 'missing_field', 'title_he' => 'חסר מיקוד', 'page' => 2, 'bbox' => [1, 1, 50, 50]]);

    $item = $this->getJson(route('review.documents.index', $workspace))->assertOk()->json('data.0');
    expect(array_column($item['pages'], 'index'))->toBe([1, 2, 3])
        ->and($item['page_marks'])->toMatchArray([1 => ['review' => 1], 2 => ['note' => 1], 3 => ['review' => 1]])
        ->and($item['verdict_he'])->toBe('לבדיקה לפני הגשה — נקודה אחת');
    $this->getJson(route('review.documents.show', ['workspace' => $workspace, 'document' => $document->id]))
        ->assertOk()->assertJsonPath('document.findings.0.locations.1.page', 3);
});

it('erases a proposal now, and the purge removes what passed its retention', function () {
    [$user, $workspace] = ReviewFakes::actingMember();
    $make = function (string $sha, array $extra = []) use ($user, $workspace) {
        $document = ReviewDocument::query()->create($extra + [
            'workspace_id' => $workspace->id, 'user_id' => $user->id, 'status' => 'done', 'filename' => 'a.pdf', 'sha256' => str_repeat($sha, 64),
            'people' => [['name' => 'דנה כהן']], 'summary_he' => 'סיכום', 'expires_at' => now()->addDays(30),
        ]);
        $document->forceFill(['storage_path' => "review/{$workspace->id}/{$document->id}/original.pdf"])->save();
        Storage::disk('local')->put($document->storage_path, '%PDF-1.7');
        Storage::disk('local')->put("review/{$workspace->id}/{$document->id}/thumbs/p1.jpg", 'jpg');
        ReviewFinding::query()->create(['document_id' => $document->id, 'workspace_id' => $workspace->id, 'number' => 1, 'rule_id' => 'signatures', 'severity' => 'blocking', 'category' => 'signature', 'title_he' => 'חסרה חתימה', 'page' => 1, 'bbox' => [1, 1, 50, 50]]);

        return $document;
    };

    $now = $make('d');
    $this->deleteJson(route('review.documents.destroy', ['workspace' => $workspace, 'document' => $now->id]))->assertOk();
    Storage::disk('local')->assertMissing("review/{$workspace->id}/{$now->id}/original.pdf");
    Storage::disk('local')->assertMissing("review/{$workspace->id}/{$now->id}/thumbs/p1.jpg");
    $tombstone = ReviewDocument::withTrashed()->find($now->id);
    expect($tombstone->trashed())->toBeTrue()
        ->and($tombstone->people)->toBeNull()
        ->and($tombstone->summary_he)->toBeNull()
        ->and(ReviewFinding::query()->where('document_id', $now->id)->count())->toBe(0);
    $this->getJson(route('review.documents.show', ['workspace' => $workspace, 'document' => $now->id]))->assertNotFound();

    $expired = $make('e', ['expires_at' => now()->subMinute()]);
    $kept = $make('f');
    $this->artisan('review:purge')->assertSuccessful();
    expect(ReviewDocument::withTrashed()->find($expired->id))->toBeNull()
        ->and(ReviewDocument::query()->find($kept->id))->not->toBeNull();
    Storage::disk('local')->assertMissing("review/{$workspace->id}/{$expired->id}/original.pdf");

    $this->travel(2)->days();
    $this->artisan('review:purge')->assertSuccessful();
    expect(ReviewDocument::withTrashed()->find($now->id))->toBeNull();
});

it('fails a check that stopped moving, out loud, and lets staff retry it', function () {
    Bus::fake();
    [$user, $workspace] = ReviewFakes::actingMember();
    $document = ReviewDocument::query()->create([
        'workspace_id' => $workspace->id, 'user_id' => $user->id, 'status' => 'processing', 'stage' => 'checking',
        'filename' => 'a.pdf', 'sha256' => str_repeat('9', 64),
    ]);
    $this->travel(20)->minutes();
    $this->artisan('review:watchdog')->assertSuccessful();

    expect($document->fresh()->status)->toBe('failed')
        ->and($document->fresh()->error_message_he)->toBe(\App\Service\Review\ReviewFailure::MESSAGES['timeout']);

    $this->postJson(route('review.documents.retry', ['workspace' => $workspace, 'document' => $document->id]))
        ->assertOk()->assertJsonPath('document.status', 'queued');
    Bus::assertDispatched(RunProposalReview::class);
});

it('404s ids that are not uuids or belong to another workspace', function () {
    [, $workspace] = ReviewFakes::actingMember();
    $this->getJson("/review/{$workspace->id}/documents/not-a-uuid")->assertNotFound();
    $other = ReviewDocument::query()->create([
        'workspace_id' => $this->createUserWorkspace($this->createUser())->id, 'status' => 'done', 'filename' => 'x.pdf', 'sha256' => str_repeat('1', 64),
    ]);
    $this->getJson(route('review.documents.show', ['workspace' => $workspace, 'document' => $other->id]))->assertNotFound();
});

/*
 * Studio's power switch `off` (docs/studio-power-runbook.md) closes new checks
 * to customers: each needs the docs engine the switch keeps asleep. What is
 * already checked stays theirs to read, edit, decide on and delete.
 */
describe('while Studio is off', function () {
    /** The switch in $mode; `configured` binds a cluster to manage, as in production. */
    $power = function (StudioPowerMode $mode, bool $configured = true): void {
        if ($configured) {
            FakeStudioCapacity::bind(0, 0);
        }
        app(StudioPowerSettings::class)->update($mode, null, null);
    };

    /** A done check and a failed one, with a PDF on the disk: something to recheck and something to retry. */
    $checks = function ($user, $workspace): array {
        return array_map(function (array $extra) use ($user, $workspace) {
            $document = ReviewDocument::query()->create($extra + [
                'workspace_id' => $workspace->id, 'user_id' => $user->id, 'filename' => 'a.pdf', 'expires_at' => now()->addDays(30),
            ]);
            $document->forceFill(['storage_path' => "review/{$workspace->id}/{$document->id}/original.pdf"])->save();
            Storage::disk('local')->put($document->storage_path, '%PDF-1.7');

            return $document;
        }, [
            ['status' => 'done', 'verdict' => 'blocked', 'sha256' => str_repeat('5', 64), 'counts' => ['blocking' => 1, 'review' => 0, 'passed' => 3, 'dismissed' => 0]],
            ['status' => 'failed', 'sha256' => str_repeat('6', 64), 'error_message_he' => 'נכשל'],
        ]);
    };

    it('refuses a customer\'s new checks, says why, and stores and queues nothing', function () use ($power, $checks) {
        Bus::fake();
        [$user, $workspace] = ReviewFakes::actingMember();
        [$done, $failed] = $checks($user, $workspace);
        $power(StudioPowerMode::Off);
        $files = Storage::disk('local')->allFiles();
        $paused = ['message' => trans('review.paused'), 'code' => 'review_paused'];

        $this->post(route('review.documents.store', $workspace), ['files' => [ReviewFakes::pdf()]], ['Accept' => 'application/json'])
            ->assertForbidden()->assertExactJson($paused);
        $this->post(route('review.documents.recheck', ['workspace' => $workspace, 'document' => $done->id]), ['files' => [ReviewFakes::pdf('מתוקן.pdf', 'fixed')]], ['Accept' => 'application/json'])
            ->assertForbidden()->assertExactJson($paused);
        $this->postJson(route('review.documents.retry', ['workspace' => $workspace, 'document' => $failed->id]))
            ->assertForbidden()->assertExactJson($paused);

        Bus::assertNotDispatched(RunProposalReview::class);
        expect(ReviewDocument::query()->count())->toBe(2)
            ->and($failed->fresh()->status)->toBe('failed')
            ->and(Storage::disk('local')->allFiles())->toBe($files);
        $this->getJson(route('review.access', $workspace))->assertOk()
            ->assertJsonPath('enabled', true)
            ->assertJsonPath('can_write', true)
            ->assertJsonPath('paused', true);
    });

    it('keeps everything already checked open to the customer', function () use ($power, $checks) {
        [$user, $workspace] = ReviewFakes::actingMember();
        [$done, $failed] = $checks($user, $workspace);
        $finding = ReviewFinding::query()->create(['document_id' => $done->id, 'workspace_id' => $workspace->id, 'number' => 1, 'rule_id' => 'signatures', 'severity' => 'blocking', 'category' => 'signature', 'title_he' => 'חסרה חתימה', 'page' => 1, 'bbox' => [1, 1, 50, 50]]);
        $power(StudioPowerMode::Off);

        $this->getJson(route('review.documents.index', $workspace))->assertOk()->assertJsonCount(2, 'data');
        $this->getJson(route('review.documents.show', ['workspace' => $workspace, 'document' => $done->id]))->assertOk();
        $this->patchJson(route('review.documents.update', ['workspace' => $workspace, 'document' => $done->id]), ['agent_message_he' => 'נוסח שלי'])
            ->assertOk()->assertJsonPath('document.agent_message_edited', true);
        $this->patchJson(route('review.findings.update', ['workspace' => $workspace, 'finding' => $finding->id]), ['status' => 'dismissed', 'reason' => 'נחתם בנפרד'])
            ->assertOk()->assertJsonPath('finding.status', 'dismissed');
        $this->deleteJson(route('review.documents.destroy', ['workspace' => $workspace, 'document' => $failed->id]))->assertOk();
        expect(ReviewDocument::query()->find($failed->id))->toBeNull();
    });

    it('keeps new checks open to Formy staff', function () use ($power, $checks) {
        Bus::fake();
        config(['opnform.moderator_emails' => ['review-staff@formy.test']]);
        [$staff, $workspace] = ReviewFakes::actingMember($this->createUser(['email' => 'review-staff@formy.test']));
        [$done, $failed] = $checks($staff, $workspace);
        $power(StudioPowerMode::Off);

        $this->getJson(route('review.access', $workspace))->assertOk()->assertJsonPath('paused', false);
        $this->post(route('review.documents.store', $workspace), ['files' => [ReviewFakes::pdf()]], ['Accept' => 'application/json'])
            ->assertCreated()->assertJsonCount(1, 'accepted');
        $this->post(route('review.documents.recheck', ['workspace' => $workspace, 'document' => $done->id]), ['files' => [ReviewFakes::pdf('מתוקן.pdf', 'fixed')]], ['Accept' => 'application/json'])
            ->assertCreated();
        $this->postJson(route('review.documents.retry', ['workspace' => $workspace, 'document' => $failed->id]))
            ->assertOk()->assertJsonPath('document.status', 'queued');
        Bus::assertDispatchedTimes(RunProposalReview::class, 3);
    });

    it('pauses nothing in the other modes, or where the switch manages nothing', function (StudioPowerMode $mode, bool $configured) use ($power) {
        Bus::fake();
        [, $workspace] = ReviewFakes::actingMember();
        $power($mode, $configured);

        $this->getJson(route('review.access', $workspace))->assertOk()->assertJsonPath('paused', false);
        $this->post(route('review.documents.store', $workspace), ['files' => [ReviewFakes::pdf()]], ['Accept' => 'application/json'])
            ->assertCreated();
        Bus::assertDispatched(RunProposalReview::class);
    })->with([
        'fixed' => [StudioPowerMode::Fixed, true],
        'auto' => [StudioPowerMode::Auto, true],
        'always_on' => [StudioPowerMode::AlwaysOn, true],
        'off with no cluster' => [StudioPowerMode::Off, false],
    ]);

    it('answers a member who may not write with read-only first, and a workspace off the allowlist with no access', function () use ($power) {
        $owner = $this->createUser();
        $workspace = $this->createUserWorkspace($owner);
        app(ReviewAccess::class)->enable($workspace);
        $reader = $this->createUser();
        $reader->workspaces()->attach($workspace->id, ['role' => User::ROLE_READONLY]);
        $closed = $this->createUserWorkspace($reader);
        $this->actingAsUser($reader);
        $power(StudioPowerMode::Off);

        $this->post(route('review.documents.store', $workspace), ['files' => [ReviewFakes::pdf()]], ['Accept' => 'application/json'])
            ->assertForbidden()->assertJsonPath('message', trans('review.read_only'));
        $this->getJson(route('review.access', $workspace))->assertOk()->assertJsonPath('can_write', false)->assertJsonPath('paused', true);
        $this->getJson(route('review.access', $closed))->assertOk()->assertJsonPath('enabled', false)->assertJsonPath('paused', false);
        $this->post(route('review.documents.store', $closed), ['files' => [ReviewFakes::pdf()]], ['Accept' => 'application/json'])
            ->assertForbidden()->assertJsonPath('message', trans('review.not_available'));
    });

    it('gates every route that can queue a check, so a new one cannot skip the pause', function () {
        $scan = new ReviewCheckRoutes([app_path()]);
        $routes = $scan->routes();

        expect($scan->queuers)->toContain(ReviewDocumentController::class, ReviewUploader::class)
            ->not->toContain(ReviewEraser::class)
            ->not->toContain(ReviewPurgeCommand::class)
            ->and($routes->map(fn ($route) => $route->getName())->all())->toEqualCanonicalizing(EnsureProposalReviewAccess::CHECKS);
        $routes->each(fn ($route) => expect($route->gatherMiddleware())->toContain('review.access'));
    });

    it('finds a check route however it reaches the job, and not a route whose Review service queues nothing', function () {
        Route::post('/_review-check/constructor/{workspace}', [ConstructorUploadController::class, 'store'])->name('fixture.constructor');
        Route::post('/_review-check/helper/{document}', [PrivateHelperController::class, 'again'])->name('fixture.helper');
        Route::post('/_review-check/wrapped/{workspace}', [WrappedUploadController::class, 'store'])->name('fixture.wrapped');
        Route::post('/_review-check/retry/{workspace}/{document}', [ReviewDocumentController::class, 'retry'])->name('fixture.retry');
        Route::post('/_review-check/closure/{document}', fn (string $document) => RunProposalReview::dispatch($document))->name('fixture.closure');
        Route::delete('/_review-check/erase/{document}', [EraseController::class, 'destroy'])->name('fixture.erase');

        $found = (new ReviewCheckRoutes([app_path(), base_path('tests/Helpers/ReviewCheckFixtures')]))
            ->routes()->map(fn ($route) => $route->getName())->all();

        expect($found)->toContain('fixture.constructor', 'fixture.helper', 'fixture.wrapped', 'fixture.retry', 'fixture.closure')
            ->not->toContain('fixture.erase');
    });
});
