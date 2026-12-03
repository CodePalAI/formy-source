<?php

use App\Jobs\Review\RunProposalReview;
use App\Models\Review\ReviewDocument;
use App\Models\Review\ReviewFinding;
use App\Service\Review\ReviewFailure;
use App\Service\Review\ReviewPipeline;
use App\Service\Review\ReviewValidators;
use App\Service\Studio\Engine\DocsEngineClient;
use App\Service\Studio\Engine\EngineFile;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\ReviewFakes;

/**
 * The whole check, end to end, with the engine faked and the model scripted:
 * progress as it happens, the answer persisted, people masked, card numbers
 * gone, and failures that never look like a result.
 */
beforeEach(function () {
    ReviewFakes::configure();
    Storage::fake('local');
    config(['review.disk' => 'local', 'queue.default' => 'sync']);
});

function reviewDocumentFor($workspace, $user): ReviewDocument
{
    $document = ReviewDocument::query()->create([
        'workspace_id' => $workspace->id, 'user_id' => $user->id, 'status' => 'queued', 'filename' => 'הצעה.pdf',
        'sha256' => hash('sha256', (string) microtime(true)), 'expires_at' => now()->addDays(30),
    ]);
    $path = "review/{$workspace->id}/{$document->id}/original.pdf";
    Storage::disk('local')->put($path, "%PDF-1.7\n%%EOF");
    $document->forceFill(['storage_path' => $path])->save();

    return $document;
}

it('checks a proposal: identifies it, reads every page, reasons, verifies, and writes the answer', function () {
    ReviewFakes::engine(2);
    [$user, $workspace] = ReviewFakes::actingMember();
    $model = ReviewFakes::model([
        'identify' => ['is_proposal' => true, 'carrier_he' => 'מגדל חברה לביטוח', 'product_he' => 'ביטוח בריאות', 'form_code' => '123', 'version' => '07/2026', 'confidence' => 0.9, 'agent_name' => 'רון לוי', 'agent_number' => '5555', 'people' => [['role' => 'מועמד ראשי', 'name' => 'דנה כהן']]],
        'read' => [
            ReviewFakes::read(
                [
                    ['t' => 'תאריך תחילת ביטוח חסר', 'rule' => 'start_date', 'box' => [460, 160, 550, 180]],
                    ['t' => 'מספר זהות קצר', 'rule' => 'id_number', 'cat' => 'id_number', 'check' => 'invalid', 'value' => '12345678', 'who' => 'מועמד ראשי', 'box' => [700, 380, 790, 400]],
                    ['t' => 'מספר הכרטיס 4580123412341234 מולא', 'rule' => 'payment', 'cat' => 'payment', 'check' => 'other', 'sev' => 'review', 'box' => [100, 700, 300, 720]],
                ],
                [['id' => 'f1', 'kind' => 'signature', 'who' => 'מועמד ראשי', 'state' => 'signed', 'refs' => [], 't' => 'חתום 14/06/2026', 'box' => [100, 900, 300, 930]]],
                [['role' => 'מועמד ראשי', 'last_name' => 'כהן', 'first_name' => 'דנה', 'id_number' => '12345678', 'birth_date' => '05/11/1990', 'mobile' => '0501234567']],
            ),
            ReviewFakes::read([['t' => 'חסרה חתימת המועמד הראשי', 'rule' => 'signatures', 'cat' => 'signature', 'check' => 'unsigned', 'box' => [400, 850, 580, 880]]]),
        ],
        'reason' => ['people' => [['who' => 'מועמד ראשי — דנה כהן', 'insured' => true, 'adult' => true, 'must_sign' => true, 'note' => '']], 'keep' => [
            ['issue' => 'p1.i1', 'sev' => 'blocking', 'rule' => null, 'title' => null],
            ['issue' => 'p1.i2', 'sev' => 'blocking', 'rule' => null, 'title' => null],
            ['issue' => 'p1.i3', 'sev' => 'review', 'rule' => null, 'title' => null],
            ['issue' => 'p2.i1', 'sev' => 'blocking', 'rule' => null, 'title' => null],
        ], 'drop' => [], 'added' => []],
        'verify' => ['verdict' => 'confirmed', 'observed' => 'השדה ריק', 't' => null, 'box' => null],
    ]);

    $document = reviewDocumentFor($workspace, $user);
    RunProposalReview::dispatchSync($document->id);
    $document->refresh();

    expect($document->status)->toBe('done')
        ->and($document->stage)->toBe('done')
        ->and($document->verdict)->toBe('blocked')
        ->and($document->counts)->toMatchArray(['blocking' => 3, 'review' => 0, 'note' => 1])
        ->and($document->form)->toMatchArray(['carrier_key' => 'migdal', 'carrier_he' => 'מגדל', 'product_he' => 'ביטוח בריאות'])
        ->and($document->agent)->toMatchArray(['name' => 'רון לוי', 'number' => '5555'])
        ->and($document->page_count)->toBe(2)
        ->and($document->summary_he)->toContain('לא מוכנה להגשה')
        ->and($document->agent_message_he)->toStartWith('שלום רון,')
        ->and($document->agent_message_he)->toContain("עמ' 1:")
        ->and(collect($document->checks)->firstWhere('rule_id', 'start_date')['status'])->toBe('fail');

    $findings = $document->findings()->get();
    expect($findings->pluck('number')->all())->toBe([1, 2, 3, 4])
        ->and($findings->firstWhere('rule_id', 'start_date')->verified)->toBeTrue()
        ->and($findings->firstWhere('category', 'signature')->page)->toBe(2);

    // Privacy: no ID in clear, no card number anywhere.
    expect($document->people[0])->toMatchArray(['name' => 'דנה כהן', 'id_masked' => '••••5678', 'id_status' => 'length'])
        ->and(json_encode(DB::table('review_documents')->where('id', $document->id)->first(), JSON_UNESCAPED_UNICODE))->not->toContain('12345678')
        ->and(json_encode(DB::table('review_findings')->where('document_id', $document->id)->get(), JSON_UNESCAPED_UNICODE))->not->toContain('4580123412341234');

    // Thumbnails were kept; page drawings and crops were not.
    Storage::disk('local')->assertExists("review/{$workspace->id}/{$document->id}/thumbs/p1.jpg");
    expect(Storage::disk('local')->allFiles("review/{$workspace->id}/{$document->id}"))->toHaveCount(3);

    // Every page was read, the reasoner ran once, and "missing" claims were looked at again.
    expect(collect($model->calls)->countBy('purpose')->all())->toMatchArray(['identify' => 1, 'read' => 2, 'reason' => 1]);

    $this->getJson(route('review.documents.show', ['workspace' => $workspace, 'document' => $document->id]))
        ->assertOk()
        ->assertJsonPath('document.verdict', 'blocked')
        ->assertJsonPath('document.findings.0.number', 1)
        ->assertJsonPath('document.people.0.id_masked', '••••5678')
        ->assertJsonMissingPath('document.people.0.id_hash')
        ->assertJsonPath('document.generic', true);
});

it('says the proposal is ready only when every page was read and nothing is open', function () {
    ReviewFakes::engine(1);
    [$user, $workspace] = ReviewFakes::actingMember();
    ReviewFakes::model(['read' => ReviewFakes::read([], [['id' => 'f1', 'kind' => 'signature', 'who' => 'מועמד ראשי', 'state' => 'signed', 'refs' => [], 't' => 'חתום', 'box' => null]])]);

    $document = reviewDocumentFor($workspace, $user);
    RunProposalReview::dispatchSync($document->id);

    expect($document->fresh()->verdict)->toBe('ready')
        ->and($document->fresh()->agent_message_he)->toContain('מוכנה להגשה');
});

it('marks a page that could not be read instead of skipping it', function () {
    ReviewFakes::engine(2);
    [$user, $workspace] = ReviewFakes::actingMember();
    ReviewFakes::model(['read' => [ReviewFakes::read(), new RuntimeException('provider hiccup'), new RuntimeException('again')]]);

    $document = reviewDocumentFor($workspace, $user);
    RunProposalReview::dispatchSync($document->id);
    $document->refresh();

    expect($document->status)->toBe('done')
        ->and($document->verdict)->toBe('review')
        ->and($document->findings()->pluck('title_he')->implode(' '))->toContain('לא נקרא')
        ->and($document->progress['partial'])->toBeTrue();
});

it('fails with a message a person can act on when the engine is away or the file is protected', function () {
    [$user, $workspace] = ReviewFakes::actingMember();
    ReviewFakes::model();

    ReviewFakes::engine(1, ['prepare' => Http::response(['error' => ['code' => 'encrypted', 'message' => 'protected', 'message_he' => 'הקובץ מוגן בסיסמה', 'status' => 422]], 422)]);
    $document = reviewDocumentFor($workspace, $user);
    RunProposalReview::dispatchSync($document->id);
    expect($document->fresh()->status)->toBe('failed')
        ->and($document->fresh()->error_code)->toBe('encrypted')
        ->and($document->fresh()->verdict)->toBeNull();

    config(['services.docs_engine.url' => null]);
    $second = reviewDocumentFor($workspace, $user);
    RunProposalReview::dispatchSync($second->id);
    expect($second->fresh()->status)->toBe('failed')
        ->and($second->fresh()->error_message_he)->toBe(\App\Service\Review\ReviewFailure::MESSAGES['engine_unavailable']);
});

it('makes one engine call at a time, and fails out loud with a retry when its turn never comes', function () {
    [$user, $workspace] = ReviewFakes::actingMember();
    ReviewFakes::model();
    ReviewFakes::engine(1);

    $held = Cache::lock(ReviewPipeline::ENGINE_LOCK, 40);
    expect($held->get())->toBeTrue();
    $document = reviewDocumentFor($workspace, $user);
    $started = microtime(true);
    RunProposalReview::dispatchSync($document->id);
    $held->release();

    expect(microtime(true) - $started)->toBeLessThan(5.0)
        ->and($document->fresh()->status)->toBe('failed')
        ->and($document->fresh()->error_code)->toBe('engine_busy')
        ->and($document->fresh()->error_message_he)->toBe(ReviewFailure::MESSAGES['engine_busy'])
        ->and((new ReviewFailure('engine_busy'))->isTransient())->toBeTrue();
    Http::assertNothingSent();
});

it('lets go of the engine lock when a call fails or times out', function () {
    [$user, $workspace] = ReviewFakes::actingMember();
    ReviewFakes::model();
    ReviewFakes::engine(1, ['prepare' => fn () => throw new ConnectionException('cURL error 28: Operation timed out after 30001 milliseconds')]);

    $document = reviewDocumentFor($workspace, $user);
    RunProposalReview::dispatchSync($document->id);

    expect($document->fresh()->status)->toBe('failed')
        ->and($document->fresh()->error_message_he)->toBe(ReviewFailure::MESSAGES['engine_unavailable']);
    $lock = Cache::lock(ReviewPipeline::ENGINE_LOCK, 40);
    expect($lock->get())->toBeTrue();
    $lock->release();
});

it('checks proposals of up to 12 pages and says so in Hebrew for a longer one', function () {
    [$user, $workspace] = ReviewFakes::actingMember();
    ReviewFakes::model();

    ReviewFakes::engine(13);
    $long = reviewDocumentFor($workspace, $user);
    RunProposalReview::dispatchSync($long->id);
    expect($long->fresh()->status)->toBe('failed')
        ->and($long->fresh()->error_code)->toBe('too_many_pages')
        ->and($long->fresh()->error_message_he)->toBe('ניתן לבדוק כרגע עד 12 עמודים.');
});

it('says in Hebrew what the engine refused past its caps', function () {
    [$user, $workspace] = ReviewFakes::actingMember();
    ReviewFakes::model();

    ReviewFakes::engine(1, ['prepare' => Http::sequence()
        ->push(['error' => ['code' => 'review_too_many_pages', 'message' => 'at most 12 pages', 'message_he' => 'ניתן לבדוק כרגע עד 12 עמודים', 'status' => 422]], 422)
        ->push(['error' => ['code' => 'review_limit', 'message' => 'dpi', 'message_he' => 'רזולוציה', 'status' => 422]], 422)]);
    $refused = reviewDocumentFor($workspace, $user);
    RunProposalReview::dispatchSync($refused->id);
    expect($refused->fresh()->error_code)->toBe('too_many_pages')
        ->and($refused->fresh()->error_message_he)->toBe('ניתן לבדוק כרגע עד 12 עמודים.');

    $capped = reviewDocumentFor($workspace, $user);
    RunProposalReview::dispatchSync($capped->id);
    expect($capped->fresh()->error_code)->toBe('engine_limit')
        ->and($capped->fresh()->error_message_he)->toBe(ReviewFailure::MESSAGES['engine_limit']);
});

it('never asks the engine past its caps, and gives every call 30 seconds at most', function () {
    config([
        'services.docs_engine.timeouts.review_prepare' => 30,
        'services.docs_engine.timeouts.review_render' => 30,
        'services.docs_engine.timeouts.review_crop' => 30,
    ]);
    ReviewFakes::engine(20);
    $engine = app(DocsEngineClient::class);
    $file = EngineFile::fromContents('הצעה.pdf', "%PDF-1.7\n%%EOF");

    $engine->reviewPrepare($file, 400, range(1, 20));
    $engine->reviewRender($file, range(1, 20), 220);
    $engine->reviewCrops($file, [['id' => 'a', 'page' => 1, 'bbox' => [0, 0, 500, 500], 'dpi' => 600], ['id' => 'b', 'page' => 1, 'bbox' => [0, 0, 100, 100]]], 450);

    $sent = collect(Http::recorded())->map(fn ($pair) => [$pair[0]->url(), $pair[0]->data()]);
    [, $prepare] = $sent->first(fn ($call) => str_ends_with($call[0], '/v1/review/prepare'));
    [, $render] = $sent->first(fn ($call) => str_ends_with($call[0], '/v1/review/render'));
    [, $crop] = $sent->first(fn ($call) => str_ends_with($call[0], '/v1/review/crop'));
    expect($prepare['dpi'])->toBe(150)->and(count($prepare['render_pages']))->toBe(12)->and($prepare['deadline_seconds'])->toBeLessThanOrEqual(30)
        ->and($render['dpi'])->toBe(150)->and(count($render['pages']))->toBe(12)->and($render['deadline_seconds'])->toBeLessThanOrEqual(30)
        ->and($crop['dpi'])->toBe(300)->and($crop['crops'][0]['dpi'])->toBe(300)->and($crop['crops'][1])->not->toHaveKey('dpi')
        ->and($crop['deadline_seconds'])->toBeLessThanOrEqual(30);

    expect((int) config('review.render.dpi'))->toBeLessThanOrEqual(150)
        ->and((int) config('review.limits.max_pages'))->toBeLessThanOrEqual(12)
        ->and((int) config('review.verify.dpi'))->toBeLessThanOrEqual(300)
        ->and((int) config('review.compare.dpi'))->toBeLessThanOrEqual(300);
});

it('compares a corrected version with the one it replaces', function () {
    ReviewFakes::engine(1);
    [$user, $workspace] = ReviewFakes::actingMember();
    $previous = reviewDocumentFor($workspace, $user);
    $previous->forceFill(['status' => 'done', 'verdict' => 'blocked'])->save();
    foreach ([[1, [100, 100, 200, 120], 'חסר תאריך', 'start_date', 'missing_field'], [2, [100, 500, 200, 520], 'חסרה חתימה', 'signatures', 'signature']] as [$n, $box, $title, $rule, $category]) {
        ReviewFinding::query()->create(['document_id' => $previous->id, 'workspace_id' => $workspace->id, 'number' => $n, 'rule_id' => $rule, 'severity' => 'blocking', 'category' => $category, 'title_he' => $title, 'page' => 1, 'bbox' => $box]);
    }
    ReviewFakes::model(['read' => ReviewFakes::read([['t' => 'חסרה חתימה', 'rule' => 'signatures', 'cat' => 'signature', 'check' => 'unsigned', 'box' => [100, 500, 200, 520]]]),
        'reason' => ['people' => [], 'keep' => [['issue' => 'p1.i1', 'sev' => 'blocking', 'rule' => null, 'title' => null]], 'drop' => [], 'added' => []]]);

    $response = $this->post(route('review.documents.recheck', ['workspace' => $workspace, 'document' => $previous->id]), ['files' => [ReviewFakes::pdf('מתוקן.pdf', 'fixed')]], ['Accept' => 'application/json'])
        ->assertCreated();
    $corrected = ReviewDocument::query()->find($response->json('document.id'));

    expect($corrected->previous_id)->toBe($previous->id)
        ->and($corrected->version)->toBe(2)
        ->and($corrected->comparison['previous_total'])->toBe(2)
        ->and(collect($corrected->comparison['resolved'])->pluck('title_he')->all())->toBe(['חסר תאריך'])
        ->and($corrected->comparison['remaining'])->toHaveCount(1);
});

it('never stores a card number the model copied, anywhere', function () {
    expect(ReviewValidators::redactCards('4580 1234 5678 9012'))->toBe(ReviewValidators::CARD_REDACTED);
});
