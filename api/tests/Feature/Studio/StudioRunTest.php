<?php

use App\Jobs\Studio\SendStudioRunCompletedMail;
use App\Mail\Studio\StudioRunCompletedMail;
use App\Models\Studio\StudioDocument;
use App\Models\Studio\StudioRun;
use App\Models\Studio\StudioRunItem;
use App\Service\Studio\StudioReasonCodes;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\ScriptedCompleter;
use Tests\Helpers\StudioFakes;

/**
 * A run from start to finish: preview, start, one job per document through
 * match → decisions → apply, grading, review, rollback, email. The engine is
 * faked per README; the decisions it receives are the reviewed ones.
 */
const RUN_TEXT_A = "המוסד לביטוח לאומי\nטופס בקשה. יש להגיש למוסד לביטוח לאומי עד סוף החודש.\nאני נותן בזה את הסכמתי למוסד לביטוח לאומי לקבל מידע רפואי.\nאם המוסד יפקיד את הכסף לחשבון הבנק.";
const RUN_TEXT_B = 'מהמוסד לביטוח לאומי נמסר.';

beforeEach(function () {
    Storage::fake();
    Mail::fake();
    StudioFakes::configure();
    $this->applied = [];

    StudioFakes::engine([
        'inspect' => fn (Request $request) => StudioFakes::inspect([
            'text' => str_starts_with((string) $request['filename'], 'b') ? RUN_TEXT_B : RUN_TEXT_A,
        ]),
        'match' => fn (Request $request) => ['engine_version' => '0.1.0', 'matches' => str_starts_with((string) $request['filename'], 'b')
            ? [runMatch('b1', 'name', 'מהמוסד לביטוח לאומי', '', 'נמסר')]
            : [
                runMatch('a1', 'name', 'המוסד לביטוח לאומי', '', 'טופס בקשה'),
                runMatch('a2', 'name', 'למוסד לביטוח לאומי', 'יש להגיש', 'עד סוף החודש'),
                runMatch('a3', 'name', 'למוסד לביטוח לאומי', 'אני נותן בזה את הסכמתי', 'לקבל מידע רפואי'),
                runMatch('a4', 'ambiguous', 'המוסד', 'אם', 'יפקיד את הכסף לחשבון הבנק', true),
            ]],
        'apply' => function (Request $request) {
            $this->applied[] = ['filename' => $request['filename'], 'decisions' => (array) $request['decisions'], 'plan' => $request['plan']];

            if (str_starts_with((string) $request['filename'], 'b')) {
                return ['engine_version' => '0.1.0', 'changed' => true, 'ops' => [],
                    'qa' => ['grade' => 'red', 'checks' => [['id' => 'raster', 'ok' => false, 'detail' => 'pixels', 'detail_he' => 'שינוי מחוץ לאזור העריכה']], 'reasons_he' => ['שינוי מחוץ לאזור העריכה']],
                    'previews' => []];
            }

            return [
                'engine_version' => '0.1.0',
                'changed' => true,
                'ops' => [['op_id' => 'op1', 'occurrence_id' => 'a1', 'rule_id' => 'r1', 'type' => 'replace_text', 'page' => 1,
                    'bbox' => [300, 40, 500, 60], 'before' => 'המוסד לביטוח לאומי', 'after' => 'הביטוח הלאומי', 'method' => 'embedded_font']],
                'skipped' => [],
                'qa' => ['grade' => 'green', 'checks' => [['id' => 'text_diff', 'ok' => true, 'detail' => 'ok', 'detail_he' => 'הטקסט השתנה רק במקום הנכון']], 'reasons_he' => []],
                'previews' => [['page' => 1, 'bbox' => [0, 0, 600, 200], 'before_b64' => base64_encode(StudioFakes::png()), 'after_b64' => base64_encode(StudioFakes::png())]],
                'output_b64' => base64_encode('%PDF-1.7 edited'),
                'output_format' => 'pdf',
            ];
        },
    ]);

    StudioFakes::llm(function (ScriptedCompleter $call) {
        if (StudioFakes::isPlan($call)) {
            return StudioFakes::planAnswer();
        }

        return StudioFakes::disambiguate($call, fn (string $id, string $context) => match (true) {
            str_contains(StudioFakes::sentence($context), 'הסכמתי') => ['replace', 'legal_instrument', 0.95],
            default => ['replace', 'brand_reference', 0.9],
        });
    });

    [$this->user, $this->workspace] = StudioFakes::actingMember();
    // The demo library: its statutory phrases and emblem come from its profile.
    StudioFakes::btlProfile($this->workspace);
    // These plans ask the legal question (`studio:legal-question --on`); off, the default, is StudioLegalQuestionTest's.
    \App\Service\Studio\StudioLegalQuestion::switchTo(true, 'test');

    $this->a = $this->post(route('studio.documents.store', $this->workspace), [
        'files' => [UploadedFile::fake()->createWithContent('a.pdf', DocumentFixtures::pdf(1))],
    ], ['Accept' => 'application/json'])->json('accepted.0.document.id');
    $this->b = $this->post(route('studio.documents.store', $this->workspace), [
        'files' => [UploadedFile::fake()->createWithContent('b.pdf', DocumentFixtures::pdf(2))],
    ], ['Accept' => 'application/json'])->json('accepted.0.document.id');

    $this->runId = $this->postJson(route('studio.runs.store', $this->workspace), [
        'instruction' => 'שנו את המוסד לביטוח לאומי להביטוח הלאומי',
        'document_ids' => [$this->a, $this->b],
    ])->assertCreated()->json('run.id');
});

function runMatch(string $id, string $kind, string $text, string $before, string $after, bool $needsDecision = false): array
{
    return [
        'occurrence_id' => $id, 'rule_id' => 'r1', 'kind' => $kind, 'variant' => $text, 'text' => $text,
        'replacement' => null, 'needs_decision' => $needsDecision, 'page' => 1, 'bbox' => [300, 40, 500, 60],
        'line_break' => false, 'context' => ['before' => $before, 'match' => $text, 'after' => $after], 'hints' => [],
    ];
}

function startRun(array $body = []): \Illuminate\Testing\TestResponse
{
    return test()->postJson(route('studio.runs.start', [test()->workspace, test()->runId]), $body + ['answers' => ['legal_contexts' => 'review']]);
}

it('previews three samples without creating a version', function () {
    $response = $this->postJson(route('studio.runs.preview', [$this->workspace, $this->runId]), ['document_ids' => [$this->a]])
        ->assertStatus(202);

    $run = $this->getJson(route('studio.runs.show', [$this->workspace, $this->runId]))->assertOk()->json('run');
    $item = $run['preview']['items'][0];

    expect($run['status'])->toBe('ready')
        ->and($run['preview']['status'])->toBe('ready')
        ->and($item['document']['id'])->toBe($this->a)
        ->and($item['status'])->toBe('yellow')
        ->and($item['qa']['reasons_he'])->toContain(trans_choice('studio.qa.legal_kept', 1, ['count' => 1], 'he'))
        ->and($item['pages'][0]['boxes'][0])->toEqual(['x' => 0.5, 'y' => 0.2, 'w' => 0.3333, 'h' => 0.1])
        ->and($item['pages'][0]['before_url'])->toContain('/studio-files')
        ->and($item['changes'][0])->toMatchArray(['rule_id' => 'r1', 'before' => 'המוסד לביטוח לאומי', 'after' => 'הביטוח הלאומי']);

    expect(StudioDocument::find($this->a)->versions()->count())->toBe(1);
});

it('passes where a new Word line went through to the item, and says "every page" only when it is on every page', function () {
    StudioFakes::engine(['apply' => fn () => [
        'engine_version' => '0.1.0',
        'changed' => true,
        'ops' => [['occurrence_id' => 'r2-insert', 'rule_id' => 'r2', 'type' => 'insert_line', 'page' => null, 'bbox' => null, 'part' => 'word/footer2.xml',
            'parts' => ['word/footer2.xml'], 'placement' => 'footer_some_pages', 'not_on' => ['first'], 'before' => '', 'after' => 'לבירורים: 03-1234567', 'method' => 'clone_paragraph']],
        'skipped' => [],
        'qa' => ['grade' => 'green', 'checks' => [], 'reasons_he' => []],
        'previews' => [],
        'output_b64' => base64_encode('%PDF-1.7 edited'),
        'output_format' => 'pdf',
    ]]);

    $this->postJson(route('studio.runs.preview', [$this->workspace, $this->runId]), ['document_ids' => [$this->a]])->assertStatus(202);
    $change = $this->getJson(route('studio.runs.show', [$this->workspace, $this->runId]))->assertOk()->json('run.preview.items.0.changes.0');

    expect($change)->toMatchArray([
        'rule_id' => 'r2',
        'after' => 'לבירורים: 03-1234567',
        'placement' => 'footer_some_pages',
        'not_on' => ['first'],
        'placement_he' => 'השורה נוספה בתחתית כל העמודים, חוץ מהעמוד הראשון.',
    ]);
});

it('files a Word line the real engine put in a frame, or found nowhere to put, for review, in Hebrew', function (string $fixture, string $status, string $reason) {
    $answer = json_decode((string) file_get_contents(base_path("tests/fixtures/studio-engine/word-insert-{$fixture}.json")), true);
    StudioFakes::engine(['apply' => fn () => $answer + ($answer['changed'] ? ['output_b64' => base64_encode('%PDF-1.7 edited'), 'output_format' => 'pdf', 'previews' => []] : ['previews' => []])]);

    $this->postJson(route('studio.runs.preview', [$this->workspace, $this->runId]), ['document_ids' => [$this->a]])->assertStatus(202);
    $item = $this->getJson(route('studio.runs.show', [$this->workspace, $this->runId]))->assertOk()->json('run.preview.items.0');

    expect($item['status'])->toBe($status)
        ->and($item['qa']['reason_codes'])->toContain('review_needed')
        ->and(array_diff($item['qa']['reason_codes'], StudioReasonCodes::NOT_TECHNICAL))->toBe([])
        ->and($item['qa']['reasons_he'])->toContain($reason)
        ->and(implode(' ', $item['qa']['reasons_he']))->not->toMatch('/[A-Za-z]/');
})->with([
    'in a text box' => ['frame-textbox', 'yellow', 'השורה החדשה נוספה בתוך תיבת טקסט או תא בטבלה – כדאי לבדוק את המיקום'],
    'in a footer cell' => ['frame-cell', 'yellow', 'השורה החדשה נוספה בתוך תיבת טקסט או תא בטבלה – כדאי לבדוק את המיקום'],
    'nowhere, beside a change made' => ['no-anchor-mixed', 'yellow', 'לא נמצאה בקובץ כותרת תחתונה שלידה אפשר להוסיף את השורה החדשה'],
]);

it('sends the engine the reviewed decisions, never the default for legal text', function () {
    startRun()->assertStatus(202);

    $decisions = collect($this->applied)->firstWhere('filename', 'a.pdf')['decisions'];

    // a3 is the name inside a consent: legal text under "review" stays.
    // a4 is the bank clause the model called a brand reference: replaced.
    expect($decisions)->toMatchArray(['a3' => 'keep', 'a4' => 'replace'])
        ->and($decisions)->not->toHaveKey('a2');

    $plan = collect($this->applied)->firstWhere('filename', 'a.pdf')['plan'];
    expect(collect($plan['rules'])->pluck('id')->all())->toBe(['r1', 'r2'])
        ->and($plan['rules'][0]['legal_contexts'])->toBe('review');
});

it('runs every document, grades each, and keeps the original where QA failed', function () {
    $run = startRun(['notify_email' => true])->assertStatus(202)->json('run');

    expect($run['status'])->toBe('completed_with_issues')
        ->and($run['counts'])->toMatchArray(['total' => 2, 'done' => 2, 'yellow' => 1, 'red' => 1, 'approved' => 0]);

    $a = StudioRunItem::where('run_id', $this->runId)->where('document_id', $this->a)->where('is_preview', false)->first();
    $b = StudioRunItem::where('run_id', $this->runId)->where('document_id', $this->b)->where('is_preview', false)->first();

    expect($a->status)->toBe('yellow')
        ->and($a->resultVersion->number)->toBe(2)
        ->and($a->resultVersion->parent_version_id)->toBe($a->base_version_id)
        ->and($a->resultVersion->run_id)->toBe($this->runId)
        ->and($a->idempotency_key)->toBe(hash('sha256', $a->baseVersion->sha256 . '|' . StudioRun::find($this->runId)->approved_plan_hash))
        ->and($a->qa['reason_codes'])->toBe(['legal_review'])
        ->and($b->status)->toBe('red')
        ->and($b->qa['reason_codes'])->toBe(['render_mismatch'])
        ->and($b->result_version_id)->toBeNull()
        ->and($b->qa['reasons_he'])->toContain('שינוי מחוץ לאזור העריכה', trans('studio.qa.original_kept', [], 'he'));

    // Nothing reaches the library until someone approves it.
    expect(StudioDocument::find($this->a)->current_version_id)->toBe($a->base_version_id);

    Mail::assertSent(StudioRunCompletedMail::class, fn ($mail) => $mail->hasTo($this->user->email));
    // One of each, said as one: "מסמך אחד", never "1 מסמכים".
    $html = (new StudioRunCompletedMail(StudioRun::find($this->runId), $this->user))->render();
    expect($html)->toContain('טופס אחד מחכה לבדיקה שלכם')->toContain('בטופס אחד המקור נשמר, והוא לא שונה')->not->toContain('1 טפסים')->not->toContain('מסמך אחד')
        // Only the grades that have any, in the inbox line and in the list: never «אומתו: 0», never «אין טפסים…».
        ->toContain('2 טפסים טופלו · לבדיקה: 1 · המקור נשמר: 1')->not->toContain('אומתו: 0')->not->toContain('אין טפסים')
        ->toContain('התוצאות:')
        // The run opens in its own workspace, whichever one the person has open.
        ->toContain(e(front_url('/studio/runs/' . $this->runId . '?workspace_id=' . $this->workspace->id)));
});

// B's render of the 404 runs (October 23): with no form red, the email said «🔴 אין טפסים שלא שונו» over
// «ב-43 טפסים לא היה מה לשנות», two lines that read as contradicting each other.
it('leaves out of the email every grade with no forms, the forms with nothing to change said on their own', function () {
    $run = StudioRun::findOrFail($this->runId);
    $run->forceFill(['status' => StudioRun::STATUS_COMPLETED, 'counts' => ['total' => 45, 'done' => 45, 'green' => 2, 'yellow' => 0, 'red' => 0, 'unchanged' => 43]])->save();

    $html = (new StudioRunCompletedMail($run->fresh(), $this->user))->render();

    expect($html)->toContain('45 טפסים טופלו · אומתו: 2')
        ->toContain('2 טפסים עברו את כל הבדיקות ומוכנים לאישור')
        ->toContain('ב-43 טפסים לא היה מה לשנות')
        ->not->toContain('🔴')->not->toContain('🟡')->not->toContain('אין טפסים')
        ->not->toContain('לבדיקה: 0')->not->toContain('המקור נשמר: 0');

    // Nothing graded at all (a run stopped before any form): no list, only the way to the run.
    $run->forceFill(['status' => StudioRun::STATUS_CANCELLED, 'counts' => ['total' => 45, 'done' => 0, 'green' => 0, 'yellow' => 0, 'red' => 0, 'unchanged' => 0]])->save();
    $html = (new StudioRunCompletedMail($run->fresh(), $this->user))->render();
    expect($html)->not->toContain('התוצאות:')->not->toContain('🟢')->not->toContain('אין טפסים')
        ->toContain(e(front_url('/studio/runs/' . $this->runId . '?workspace_id=' . $this->workspace->id)));
});

it('sends no email unless asked to', function () {
    startRun()->assertStatus(202);

    Mail::assertNotSent(StudioRunCompletedMail::class);
});

/*
 * B-H19: the completion email is queued off the batch's close, tried again
 * when the mail provider fails, waiting longer each time, and never sent
 * twice, however often its job runs.
 */
it('queues the completion email, once, when asked for it', function () {
    Queue::fake([SendStudioRunCompletedMail::class]);

    startRun(['notify_email' => true])->assertStatus(202);
    app(\App\Service\Studio\StudioRunService::class)->finalize($this->runId);

    Queue::assertPushed(SendStudioRunCompletedMail::class, 1);
    Queue::assertPushed(SendStudioRunCompletedMail::class, fn (SendStudioRunCompletedMail $job) => $job->runId === $this->runId
        && $job->tries === 6 && $job->backoff() === [30, 120, 600, 1800, 3600]);
});

it('tries the completion email again after the mail provider fails, and never sends it twice', function () {
    $run = StudioRun::findOrFail($this->runId);
    $run->forceFill(['status' => StudioRun::STATUS_COMPLETED, 'options' => ['notify_email' => true] + (array) $run->options])->save();
    $mailer = new class () {
        public int $tries = 0;

        public array $sent = [];

        public function send($mailable): void
        {
            if (++$this->tries === 1) {
                throw new \Symfony\Component\Mailer\Exception\TransportException('Throttling: maximum sending rate exceeded');
            }
            $this->sent[] = $mailable;
        }
    };
    Mail::shouldReceive('to')->with(Mockery::on(fn ($user) => $user->is($this->user)))->andReturn($mailer);
    $job = new SendStudioRunCompletedMail($this->runId);

    // The provider fails: the job fails, to be tried again, and nothing is marked sent.
    expect(fn () => $job->handle())->toThrow(\Symfony\Component\Mailer\Exception\TransportException::class)
        ->and($run->fresh()->notified_at)->toBeNull();

    // Tried again: sent, and marked. A try after that sends nothing.
    $job->handle();
    $job->handle();
    (new SendStudioRunCompletedMail($this->runId))->handle();

    expect($mailer->tries)->toBe(2)
        ->and($mailer->sent)->toHaveCount(1)
        ->and($mailer->sent[0])->toBeInstanceOf(StudioRunCompletedMail::class)
        ->and($run->fresh()->notified_at)->not->toBeNull();
});

/*
 * The API review (October 23): `notified_at` was never cleared, so a run whose
 * failed documents ran again closed again without the email the person asked
 * for.
 */
it('emails again when the failed documents run again and the run closes again, and an earlier try sends nothing while it runs', function () {
    startRun(['notify_email' => true])->assertStatus(202);
    Mail::assertSent(StudioRunCompletedMail::class, 1);
    expect(StudioRun::findOrFail($this->runId)->notified_at)->not->toBeNull();

    $this->postJson(route('studio.runs.retry-failed', [$this->workspace, $this->runId]))->assertStatus(202)->assertJsonPath('run.status', 'completed_with_issues');
    Mail::assertSent(StudioRunCompletedMail::class, 2);
    expect(StudioRun::findOrFail($this->runId)->notified_at)->not->toBeNull();

    // Open again, its documents running: a try of the email from before sends nothing.
    $run = StudioRun::findOrFail($this->runId);
    $run->forceFill(['status' => StudioRun::STATUS_RUNNING, 'notified_at' => null])->save();
    (new SendStudioRunCompletedMail($this->runId))->handle();
    Mail::assertSent(StudioRunCompletedMail::class, 2);
    expect($run->fresh()->notified_at)->toBeNull();
});

// The API re-review (October 23): the failed documents run again while the first email was still
// sending, and the job marked it sent after the retry had cleared it: the retry closed with no email.
it('marks an email sent only for the close it told, when the failed documents run again while it sends', function () {
    $run = StudioRun::findOrFail($this->runId);
    $run->forceFill(['status' => StudioRun::STATUS_COMPLETED_WITH_ISSUES, 'finished_at' => now()->subMinute(), 'options' => ['notify_email' => true] + (array) $run->options])->save();
    $mailer = new class () {
        public array $sent = [];

        public ?Closure $during = null;

        public function send($mailable): void
        {
            $this->sent[] = $mailable;
            if ($this->during !== null) {
                ($this->during)();
                $this->during = null;
            }
        }
    };
    Mail::shouldReceive('to')->andReturn($mailer);
    // While it sends, the failed documents run again, as retry() opens the run.
    $mailer->during = fn () => StudioRun::query()->whereKey($this->runId)->update(['status' => StudioRun::STATUS_RUNNING, 'finished_at' => null, 'notified_at' => null]);

    (new SendStudioRunCompletedMail($this->runId))->handle();
    expect($mailer->sent)->toHaveCount(1)
        ->and($run->fresh()->notified_at)->toBeNull();

    // Closed again: its own email goes, and is marked.
    StudioRun::query()->whereKey($this->runId)->update(['status' => StudioRun::STATUS_COMPLETED, 'finished_at' => now()]);
    (new SendStudioRunCompletedMail($this->runId))->handle();
    (new SendStudioRunCompletedMail($this->runId))->handle();
    expect($mailer->sent)->toHaveCount(2)
        ->and($run->fresh()->notified_at)->not->toBeNull();
});

it('reports progress cheaply, with the latest documents', function () {
    startRun()->assertStatus(202);

    $this->getJson(route('studio.runs.progress', [$this->workspace, $this->runId]))
        ->assertOk()
        ->assertJsonPath('counts.done', 2)
        ->assertJsonPath('progress', 100)
        ->assertJsonCount(2, 'recent')
        ->assertJsonMissingPath('recent.0.pages');

    $this->getJson(route('studio.runs.items', [$this->workspace, $this->runId, 'grade' => 'red']))
        ->assertOk()
        ->assertJsonCount(1, 'data')
        ->assertJsonPath('data.0.document.id', $this->b);
});

it('reuses the preview of the same version under the same plan', function () {
    $this->postJson(route('studio.runs.preview', [$this->workspace, $this->runId]), ['document_ids' => [$this->a]])->assertStatus(202);
    $before = count($this->applied);

    startRun()->assertStatus(202);

    expect(collect(array_slice($this->applied, $before))->pluck('filename')->all())->toBe(['b.pdf']);
    $item = StudioRunItem::where('run_id', $this->runId)->where('document_id', $this->a)->where('is_preview', false)->first();
    expect($item->status)->toBe('yellow')
        ->and($item->qa['notes_he'])->toContain(trans('studio.qa.reused_preview', [], 'he'))
        ->and($item->qa['reasons_he'])->not->toContain(trans('studio.qa.reused_preview', [], 'he'));
});

it('approves, rejects and rolls back by moving pointers, never by deleting', function () {
    startRun()->assertStatus(202);
    $item = StudioRunItem::where('run_id', $this->runId)->where('document_id', $this->a)->where('is_preview', false)->first();
    $original = StudioDocument::find($this->a)->currentVersion;

    $this->postJson(route('studio.runs.items.approve', [$this->workspace, $this->runId, $item->id]))
        ->assertOk()
        ->assertJsonPath('item.status', 'approved')
        ->assertJsonPath('counts.approved', 1);
    expect(StudioDocument::find($this->a)->current_version_id)->toBe($item->result_version_id);

    $this->postJson(route('studio.runs.rollback', [$this->workspace, $this->runId]))
        ->assertOk()
        ->assertJsonPath('run.status', 'rolled_back')
        ->assertJsonPath('restored', 1);

    $document = StudioDocument::find($this->a);
    expect($document->current_version_id)->toBe($original->id)
        ->and($document->currentVersion->sha256)->toBe(hash('sha256', DocumentFixtures::pdf(1)))
        ->and($document->versions()->count())->toBe(2);

    $this->postJson(route('studio.runs.items.approve', [$this->workspace, $this->runId, $item->id]))->assertStatus(409);
});

it('refuses to approve over a change made since the run started', function () {
    startRun()->assertStatus(202);
    $item = StudioRunItem::where('run_id', $this->runId)->where('document_id', $this->a)->where('is_preview', false)->first();
    StudioDocument::find($this->a)->forceFill(['current_version_id' => $item->result_version_id])->save();
    $this->postJson(route('studio.documents.rollback', [$this->workspace, $this->a]), ['version_id' => $item->result_version_id])->assertOk();

    $this->postJson(route('studio.runs.items.approve', [$this->workspace, $this->runId, $item->id]))
        ->assertStatus(409)
        ->assertJsonPath('code', 'document_changed');
});

it('approves every green document at once', function () {
    StudioFakes::llm(function (ScriptedCompleter $call) {
        return StudioFakes::isPlan($call) ? StudioFakes::planAnswer() : StudioFakes::disambiguate($call);
    });
    startRun(['answers' => ['legal_contexts' => 'replace']])->assertStatus(202);

    $response = $this->postJson(route('studio.runs.approve-green', [$this->workspace, $this->runId]))->assertOk();

    expect($response->json('approved'))->toBe(1)
        ->and(StudioDocument::find($this->a)->currentVersion->number)->toBe(2);
});

it('cancels a run and finishes what it already processed', function () {
    $run = StudioRun::find($this->runId);
    $run->forceFill(['status' => StudioRun::STATUS_RUNNING])->save();
    StudioRunItem::create(['run_id' => $run->id, 'document_id' => $this->a, 'status' => 'pending']);

    $this->postJson(route('studio.runs.cancel', [$this->workspace, $this->runId]))
        ->assertOk()
        ->assertJsonPath('run.status', 'cancelled');

    expect(StudioRunItem::where('run_id', $run->id)->value('status'))->toBe('skipped');
});

it('lets a job delivered twice do nothing the second time', function () {
    startRun()->assertStatus(202);
    $count = count($this->applied);
    $item = StudioRunItem::where('run_id', $this->runId)->where('is_preview', false)->first();

    (new \App\Jobs\Studio\ApplyStudioRunItem($item->id))->handle(app(\App\Service\Studio\StudioItemProcessor::class), app(\App\Service\Studio\StudioRunService::class));

    expect(count($this->applied))->toBe($count);
});

it('exports the current versions as a ZIP with a Hebrew report', function () {
    $export = $this->postJson(route('studio.exports.store', $this->workspace), [
        'document_ids' => [$this->a, $this->b],
        'include' => 'original',
    ])->assertStatus(202)->json('export');

    $status = $this->getJson(route('studio.exports.show', [$this->workspace, $export['id']]))->assertOk()->json('export');
    expect($status['status'])->toBe('ready')->and($status['document_count'])->toBe(2)->and($status['url'])->toContain('/studio-files');

    $path = "studio/{$this->workspace->id}/exports/{$export['id']}.zip";
    Storage::assertExists($path);

    $local = tempnam(sys_get_temp_dir(), 'studio-export-test');
    file_put_contents($local, Storage::get($path));
    $zip = new ZipArchive();
    $zip->open($local);
    $csv = (string) $zip->getFromName('report.csv');

    expect($zip->locateName('a.pdf'))->not->toBeFalse()
        ->and($zip->locateName('b.pdf'))->not->toBeFalse()
        ->and(str_starts_with($csv, "\xEF\xBB\xBF"))->toBeTrue()
        ->and($csv)->toContain(trans('studio.export.report.title', [], 'he'))->toContain('a.pdf');
    $zip->close();
    @unlink($local);
});

describe('when a worker dies', function () {
    it('grades a document stuck in processing red and closes the run, from the progress poll', function () {
        startRun()->assertStatus(202);
        $run = StudioRun::find($this->runId);
        $run->forceFill(['status' => StudioRun::STATUS_RUNNING, 'finished_at' => null, 'counts' => ['total' => 2]])->save();
        $stuck = StudioRunItem::where('run_id', $run->id)->where('document_id', $this->a)->where('is_preview', false)->first();
        $stuck->forceFill(['status' => 'processing', 'started_at' => now()->subMinutes(7), 'result_version_id' => null])->save();

        $this->getJson(route('studio.runs.progress', [$this->workspace, $this->runId]))
            ->assertOk()
            ->assertJsonPath('status', 'completed_with_issues')
            ->assertJsonPath('counts.red', 2)
            ->assertJsonPath('counts.done', 2);

        expect($stuck->fresh()->error)->toBe(trans('studio.qa.timed_out', [], 'he'))
            ->and($stuck->fresh()->qa['timed_out'])->toBeTrue()
            ->and($stuck->fresh()->qa['reason_codes'])->toBe(['timeout']);

        $this->getJson(route('studio.runs.items', [$this->workspace, $this->runId, 'grade' => 'red']))
            ->assertOk()
            ->assertJsonFragment(['reason_codes' => ['timeout']]);
    });

    it('leaves a document that is still within its time alone', function () {
        startRun()->assertStatus(202);
        $run = StudioRun::find($this->runId);
        $run->forceFill(['status' => StudioRun::STATUS_RUNNING])->save();
        $item = StudioRunItem::where('run_id', $run->id)->where('document_id', $this->a)->where('is_preview', false)->first();
        $item->forceFill(['status' => 'processing', 'started_at' => now()->subMinutes(2)])->save();

        \Illuminate\Support\Facades\Artisan::call('studio:watchdog');

        expect($item->fresh()->status)->toBe('processing')->and($run->fresh()->status)->toBe('running');
    });

    it('closes a preview whose job never came back', function () {
        $run = StudioRun::find($this->runId);
        $run->forceFill(['status' => StudioRun::STATUS_PREVIEWING, 'preview_status' => 'running'])->save();
        $item = StudioRunItem::create(['run_id' => $run->id, 'document_id' => $this->a, 'is_preview' => true, 'status' => 'processing', 'started_at' => now()->subMinutes(10)]);

        \Illuminate\Support\Facades\Artisan::call('studio:watchdog');

        expect($item->fresh()->status)->toBe('red')
            ->and($run->fresh()->preview_status)->toBe('failed')
            ->and($run->fresh()->status)->toBe('ready');
    });

    it('fails a plan whose compile never reported back', function () {
        $run = StudioRun::find($this->runId);
        $run->forceFill(['status' => 'planning', 'plan_status' => 'compiling'])->saveQuietly();
        StudioRun::query()->whereKey($run->id)->update(['updated_at' => now()->subMinutes(30)]);

        \Illuminate\Support\Facades\Artisan::call('studio:watchdog');

        expect($run->fresh()->plan_status)->toBe('failed')->and($run->fresh()->plan_error)->toBe(trans('studio.run.compile_failed', [], 'he'));
    });
});

it('judges at apply time what the review had not reached when the run was started, keeping and flagging rather than guessing', function () {
    \App\Models\Studio\StudioRunOccurrence::query()->where('run_id', $this->runId)->update(['suggestion' => null, 'needs_review' => false, 'context_class' => null]);
    StudioRun::query()->whereKey($this->runId)->update(['occurrences_status' => 'classifying']);

    startRun()->assertStatus(202);
    $a = StudioRunItem::where('run_id', $this->runId)->where('document_id', $this->a)->where('is_preview', false)->first();
    $decisions = collect($this->applied)->firstWhere('filename', 'a.pdf')['decisions'];

    // The consent sentence is legal text: under "review" it is kept, and the document waits for a person.
    expect($decisions['a3'] ?? null)->toBe('keep')
        ->and($a->grade)->toBe('yellow')
        ->and($a->qa['reason_codes'])->toContain('legal_review');
});

it('keeps and flags at apply time, with no model call, when every slot for one stays busy past the wait', function () {
    \App\Models\Studio\StudioRunOccurrence::query()->where('run_id', $this->runId)->update(['suggestion' => null, 'needs_review' => false, 'context_class' => null]);
    config(['studio.disambiguation.apply_concurrency' => 1, 'studio.disambiguation.apply_wait_seconds' => 1]);
    $held = \Illuminate\Support\Facades\Cache::lock('studio:classify:apply-slot:0', 60);
    $held->get();
    $asked = 0;
    StudioFakes::llm(function (ScriptedCompleter $call) use (&$asked) {
        $asked++;

        return StudioFakes::disambiguate($call);
    });

    startRun()->assertStatus(202);
    $held->release();
    $a = StudioRunItem::where('run_id', $this->runId)->where('document_id', $this->a)->where('is_preview', false)->first();
    $decisions = collect($this->applied)->firstWhere('filename', 'a.pdf')['decisions'];

    expect($asked)->toBe(0)
        ->and($decisions['a3'] ?? null)->toBe('keep')
        ->and($decisions['a4'] ?? null)->toBe('keep')
        ->and($a->grade)->toBe('yellow')
        ->and($a->qa['reason_codes'])->toContain('review_needed');
});

it('gives each engine call only what is left of the job, and asks no model when too little is left', function () {
    \App\Models\Studio\StudioRunOccurrence::query()->where('run_id', $this->runId)->update(['suggestion' => null, 'needs_review' => false, 'context_class' => null]);
    $timeouts = new \ArrayObject();
    app()->instance(\App\Service\Studio\Engine\DocsEngineClient::class, new class ($timeouts) extends \App\Service\Studio\Engine\DocsEngineClient {
        public function __construct(private \ArrayObject $timeouts)
        {
        }

        public function match(\App\Service\Studio\Engine\EngineFile $file, array $plan, array $assets = [], ?int $timeout = null): array
        {
            $this->timeouts[] = ['match', $timeout];
            $answer = parent::match($file, $plan, $assets, $timeout);
            // The engine took 200 seconds to answer.
            test()->travel(200)->seconds();

            return $answer;
        }

        public function apply(\App\Service\Studio\Engine\EngineFile $file, array $plan, array $decisions, array $assets = [], ?int $timeout = null): array
        {
            $this->timeouts[] = ['apply', $timeout];

            return parent::apply($file, $plan, $decisions, $assets, $timeout);
        }
    });
    $asked = 0;
    StudioFakes::llm(function (ScriptedCompleter $call) use (&$asked) {
        $asked++;

        return StudioFakes::disambiguate($call);
    });

    startRun()->assertStatus(202);
    $a = StudioRunItem::where('run_id', $this->runId)->where('document_id', $this->a)->where('is_preview', false)->first();
    $decisions = collect($this->applied)->firstWhere('filename', 'a.pdf')['decisions'];
    $calls = collect($timeouts->getArrayCopy());

    // 290 s of job, 10 kept back: the match may take 270, the apply what is left after it (80).
    expect($calls->where(0, 'match')->pluck(1)->all())->toBe([270, 270])
        ->and($calls->where(0, 'apply')->pluck(1)->every(fn ($seconds) => $seconds >= 79 && $seconds <= 80))->toBeTrue()
        // Too little left to ask and still apply: kept and flagged, no model call.
        ->and($asked)->toBe(0)
        ->and($decisions['a3'] ?? null)->toBe('keep')
        ->and($a->grade)->toBe('yellow')
        ->and($a->qa['reason_codes'])->toContain('review_needed');
});

it('decides a form the engine changes only on a decision, such as the name without its article', function () {
    StudioFakes::engine(['match' => fn (Request $request) => ['engine_version' => '0.5.0', 'matches' => str_starts_with((string) $request['filename'], 'b')
        ? [runMatch('b1', 'name', 'מהמוסד לביטוח לאומי', '', 'נמסר')]
        : [
            runMatch('a1', 'name', 'המוסד לביטוח לאומי', '', 'טופס בקשה'),
            runMatch('a5', 'name', 'מוסד לביטוח לאומי', 'סניף', 'בחיפה', true),
        ]]]);

    startRun()->assertStatus(202);

    expect(collect($this->applied)->firstWhere('filename', 'a.pdf')['decisions'])->toBe(['a5' => 'replace']);
});

it('never suggests replacing a short reference without the article, which is usually another institution', function () {
    StudioFakes::engine(['match' => fn (Request $request) => ['engine_version' => '0.5.0', 'matches' => str_starts_with((string) $request['filename'], 'b')
        ? [runMatch('b1', 'name', 'מהמוסד לביטוח לאומי', '', 'נמסר')]
        : [
            runMatch('a4', 'ambiguous', 'המוסד', 'אם', 'יפקיד את הכסף לחשבון הבנק', true),
            runMatch('a6', 'ambiguous', 'ממוסד', 'אישור', 'הלימודים על לימודיך', true),
            runMatch('a7', 'ambiguous', 'מוסד', 'שם', 'בנקאי', true),
        ]]]);

    startRun()->assertStatus(202);
    $a = StudioRunItem::where('run_id', $this->runId)->where('document_id', $this->a)->where('is_preview', false)->first();

    // The model called all three a brand reference; only the definite form is replaced.
    expect(collect($this->applied)->firstWhere('filename', 'a.pdf')['decisions'])->toBe(['a4' => 'replace', 'a6' => 'keep', 'a7' => 'keep'])
        ->and(collect($a->decisions)->firstWhere('occurrence_id', 'a6'))->toMatchArray(['decision' => 'keep', 'needs_review' => false])
        ->and($a->grade)->toBe('green');
});

it('keeps a document in review while an occurrence in it still waits for a decision', function () {
    StudioFakes::engine(['apply' => fn () => [
        'engine_version' => '0.5.0', 'changed' => true,
        'ops' => [['op_id' => 'op1', 'occurrence_id' => 'b1', 'rule_id' => 'r1', 'type' => 'replace_text', 'page' => 1, 'bbox' => [300, 40, 500, 60], 'before' => 'מהמוסד לביטוח לאומי', 'after' => 'מהביטוח הלאומי', 'method' => 'embedded_font']],
        // Reported, not counted against the grade: the engine leaves it to us.
        'skipped' => [['occurrence_id' => 'b9', 'rule_id' => 'r1', 'reason_code' => 'needs_decision', 'requested' => false, 'reason' => 'needs a decision']],
        'qa' => ['grade' => 'green', 'reason_codes' => [], 'checks' => [], 'reasons_he' => []],
        'previews' => [], 'output_b64' => base64_encode('%PDF-1.7 edited'), 'output_format' => 'pdf',
    ]]);

    startRun()->assertStatus(202);
    $b = StudioRunItem::where('run_id', $this->runId)->where('document_id', $this->b)->where('is_preview', false)->first();

    expect($b->grade)->toBe('yellow')
        ->and($b->qa['reason_codes'])->toBe(['review_needed'])
        ->and($b->qa['reasons_he'])->toContain(trans_choice('studio.qa.pending_decision', 1, ['count' => 1], 'he'));
});

it('shows on the row where a full old name could not be edited as one (engine 0.5.2)', function () {
    StudioFakes::engine(['apply' => fn () => [
        'engine_version' => '0.5.2', 'changed' => true,
        'ops' => [['op_id' => 'op1', 'occurrence_id' => 'b1', 'rule_id' => 'r1', 'type' => 'replace_text', 'page' => 1, 'bbox' => [300, 40, 500, 60], 'before' => 'מהמוסד לביטוח לאומי', 'after' => 'מהביטוח הלאומי', 'method' => 'embedded_font']],
        'skipped' => [['occurrence_id' => 'b2', 'rule_id' => 'r1', 'reason_code' => 'name_unedited', 'requested' => true, 'unedited' => 'glued',
            'reason' => 'full name glued to another word', 'reason_he' => 'השם המלא צמוד למילה אחרת ולא שונה – לבדיקה ידנית']],
        'qa' => ['grade' => 'yellow', 'reason_codes' => ['name_unedited'], 'checks' => [], 'reasons_he' => []],
        'previews' => [], 'output_b64' => base64_encode('%PDF-1.7 edited'), 'output_format' => 'pdf',
    ]]);

    startRun()->assertStatus(202);
    $b = StudioRunItem::where('run_id', $this->runId)->where('document_id', $this->b)->where('is_preview', false)->first();

    expect($b->grade)->toBe('yellow')
        ->and($b->qa['reason_codes'])->toBe(['review_needed'])
        // By the engine's code, as any library is told it.
        ->and($b->qa['reasons_he'])->toContain('הנוסח צמוד לטקסט אחר (למשל לכתובת אתר) ולא הוחלף – לבדיקה ידנית')
        ->and($b->qa['skipped'][0])->toMatchArray(['reason_code' => 'name_unedited', 'unedited' => 'glued']);
});

it('runs only the failed documents again', function () {
    startRun()->assertStatus(202);
    $green = StudioRunItem::where('run_id', $this->runId)->where('document_id', $this->a)->where('is_preview', false)->first();
    $before = count($this->applied);

    $this->postJson(route('studio.runs.retry-failed', [$this->workspace, $this->runId]))
        ->assertStatus(202)
        ->assertJsonPath('run.status', 'completed_with_issues');

    expect(collect(array_slice($this->applied, $before))->pluck('filename')->all())->toBe(['b.pdf'])
        ->and($green->fresh()->status)->toBe($green->status)
        ->and($green->fresh()->result_version_id)->toBe($green->result_version_id);

    $this->postJson(route('studio.runs.retry-failed', [$this->workspace, $this->runId]))->assertStatus(202);

    StudioRunItem::where('run_id', $this->runId)->where('status', 'red')->update(['status' => 'unchanged', 'grade' => null]);
    $this->postJson(route('studio.runs.retry-failed', [$this->workspace, $this->runId]))
        ->assertStatus(409)
        ->assertJsonPath('message', trans('studio.run.nothing_to_retry'));
});

it('splits the yellow documents into one reason bucket each, filters by it, and the buckets add up to yellow', function () {
    startRun()->assertStatus(202);
    $a = StudioRunItem::where('run_id', $this->runId)->where('document_id', $this->a)->where('is_preview', false)->first();
    $b = StudioRunItem::where('run_id', $this->runId)->where('document_id', $this->b)->where('is_preview', false)->first();
    $items = fn (array $query) => $this->getJson(route('studio.runs.items', [$this->workspace, $this->runId] + $query));
    $ids = fn (array $query) => collect($items($query)->assertOk()->json('data'))->pluck('document.id')->all();
    $counts = function () {
        $counts = $this->getJson(route('studio.runs.show', [$this->workspace, $this->runId]))->json('run.counts');
        // Every yellow document is in exactly one bucket.
        expect(array_sum($counts['reasons']))->toBe($counts['yellow']);

        return $counts['reasons'];
    };
    $set = fn (StudioRunItem $item, string $grade, array $codes) => $item->forceFill(['grade' => $grade, 'qa' => ['reason_codes' => $codes] + $item->qa])->save();

    expect($a->qa['reason_codes'])->toContain('legal_review')
        ->and($b->qa['reason_codes'])->toContain('render_mismatch');

    // A legal hold on a yellow; a red's problem stays with its own tab.
    expect($counts())->toBe(['legal_review' => 1, 'technical' => 0, 'review' => 0])
        ->and($ids(['reason' => 'legal_review']))->toBe([$this->a])
        ->and($ids(['reason' => 'technical']))->toBe([]);
    $items(['reason' => 'no_room'])->assertStatus(422);

    // A file problem comes first, whatever else waits; an Arabic line or an unsure reference is review.
    $set($a, 'yellow', ['legal_review', 'no_room']);
    $set($b, 'yellow', ['review_needed', 'faux_bold', 'font_fallback_new_line']);
    expect($counts())->toBe(['legal_review' => 0, 'technical' => 1, 'review' => 1])
        ->and($ids(['reason' => 'technical']))->toBe([$this->a])
        ->and($ids(['reason' => 'review']))->toBe([$this->b])
        ->and($ids(['reason' => 'review', 'grade' => 'red']))->toBe([]);

    // A code nobody has named yet is technical; a yellow with no code at all is still reachable.
    $set($a, 'yellow', ['something_new']);
    $set($b, 'yellow', []);
    expect($counts())->toBe(['legal_review' => 0, 'technical' => 1, 'review' => 1])
        ->and($ids(['reason' => 'review', 'per_page' => 1]))->toBe([$this->b]);
    $this->getJson(route('studio.runs.progress', [$this->workspace, $this->runId]))
        ->assertJsonPath('counts.reasons', ['legal_review' => 0, 'technical' => 1, 'review' => 1]);
});

it('gives a document with nothing to change no grade, unless it kept something for a person', function () {
    $unchanged = ['engine_version' => '0.4.2', 'changed' => false, 'ops' => [], 'skipped' => [],
        'qa' => ['grade' => 'unchanged', 'checks' => [], 'reasons_he' => [], 'reason_codes' => [], 'notes_he' => [], 'note_codes' => []]];
    StudioFakes::engine([
        'apply' => fn () => $unchanged,
        // a.pdf: only the consent sentence, which the legal policy keeps for review; b.pdf: nothing at all.
        'match' => fn (Request $request) => ['engine_version' => '0.4.2', 'matches' => str_starts_with((string) $request['filename'], 'b')
            ? []
            : [runMatch('a3', 'name', 'למוסד לביטוח לאומי', 'אני נותן בזה את הסכמתי', 'לקבל מידע רפואי')]],
    ]);

    startRun()->assertStatus(202);

    $a = StudioRunItem::where('run_id', $this->runId)->where('document_id', $this->a)->where('is_preview', false)->first();
    $b = StudioRunItem::where('run_id', $this->runId)->where('document_id', $this->b)->where('is_preview', false)->first();

    expect([$b->status, $b->grade, $b->qa['reason_codes'], $b->qa['reasons_he']])
        ->toBe(['unchanged', null, [], [trans('studio.qa.no_changes', [], 'he')]])
        ->and([$a->status, $a->grade, $a->qa['reason_codes']])->toBe(['unchanged', 'yellow', ['legal_review']]);
    $this->getJson(route('studio.runs.show', [$this->workspace, $this->runId]))
        ->assertJsonPath('run.counts.reasons', ['legal_review' => 1, 'technical' => 0, 'review' => 0])
        ->assertJsonPath('run.counts.unchanged', 2);
});

describe('when two requests act on one run at once', function () {
    // The page blocks a double click; these are a second tab, a second person, a request sent twice.
    beforeEach(function () {
        StudioFakes::llm(fn (ScriptedCompleter $call) => StudioFakes::isPlan($call) ? StudioFakes::planAnswer() : StudioFakes::disambiguate($call));
    });

    $green = function () {
        startRun(['answers' => ['legal_contexts' => 'replace']])->assertStatus(202);
        $item = StudioRunItem::where('run_id', test()->runId)->where('document_id', test()->a)->where('is_preview', false)->first();
        expect($item->status)->toBe('green');

        return $item;
    };

    it('starts a run once: a start that read the run before the first one began is refused, and runs nothing again', function () {
        $stale = StudioRun::find($this->runId);
        startRun()->assertStatus(202);
        $run = StudioRun::find($this->runId);
        $items = StudioRunItem::where('run_id', $this->runId)->where('is_preview', false)->orderBy('id')->pluck('id')->all();
        $applied = count($this->applied);

        expect(fn () => app(\App\Service\Studio\StudioRunService::class)->start($stale, $this->user, false, false, null, ['legal_contexts' => 'replace']))
            ->toThrow(\Symfony\Component\HttpKernel\Exception\HttpException::class);

        $after = StudioRun::find($this->runId);
        expect(StudioRunItem::where('run_id', $this->runId)->where('is_preview', false)->orderBy('id')->pluck('id')->all())->toBe($items)
            ->and(count($this->applied))->toBe($applied)
            ->and([$after->status, $after->plan_hash, $after->approved_plan_hash])->toBe([$run->status, $run->plan_hash, $run->approved_plan_hash]);
    });

    it('answers a start, or a run of the failed documents again, that arrives while the run is being started that it is already running', function () {
        $lock = \Illuminate\Support\Facades\Cache::lock('studio:start:' . $this->runId, 120);
        expect($lock->get())->toBeTrue();

        startRun()->assertStatus(409)->assertJsonPath('message', trans('studio.run.already_running'));
        expect(StudioRunItem::where('run_id', $this->runId)->where('is_preview', false)->count())->toBe(0);

        $lock->release();
        startRun()->assertStatus(202);
        expect(StudioRunItem::where('run_id', $this->runId)->where('status', 'red')->count())->toBe(1);

        expect($lock->get())->toBeTrue();
        $this->postJson(route('studio.runs.retry-failed', [$this->workspace, $this->runId]))
            ->assertStatus(409)->assertJsonPath('message', trans('studio.run.already_running'));
        $lock->release();
    });

    it('approves nothing of a run undone while the approval was on its way', function () use ($green) {
        $item = $green();

        $this->postJson(route('studio.runs.rollback', [$this->workspace, $this->runId]))->assertOk();

        expect(app(\App\Service\Studio\StudioReview::class)->approve($item, $this->user))->toBe(\App\Service\Studio\StudioReview::NOT_REVIEWABLE)
            ->and(StudioDocument::find($this->a)->current_version_id)->toBe($item->base_version_id)
            ->and($item->fresh()->status)->toBe('rolled_back');
    });

    it('takes the change back when a rejection read the document before an approval went through', function () use ($green) {
        $item = $green();

        $this->postJson(route('studio.runs.items.approve', [$this->workspace, $this->runId, $item->id]))->assertOk();

        expect(app(\App\Service\Studio\StudioReview::class)->reject($item, $this->user))->toBeNull()
            ->and(StudioDocument::find($this->a)->current_version_id)->toBe($item->base_version_id)
            ->and($item->fresh()->status)->toBe('rejected');
    });

    it('undoes a document approved after the undo read the run', function () use ($green) {
        $item = $green();
        $approve = true;
        StudioRunItem::retrieved(function (StudioRunItem $read) use (&$approve, $item) {
            if ($approve && $read->id === $item->id) {
                $approve = false;
                expect(app(\App\Service\Studio\StudioReview::class)->approve(StudioRunItem::find($item->id), null))->toBeNull();
            }
        });

        $this->postJson(route('studio.runs.rollback', [$this->workspace, $this->runId]))
            ->assertOk()
            ->assertJsonPath('restored', 1)
            ->assertJsonPath('conflicts', []);

        expect($approve)->toBeFalse()
            ->and(StudioDocument::find($this->a)->current_version_id)->toBe($item->base_version_id)
            ->and($item->fresh()->status)->toBe('rolled_back');
    });

    it('approves every green document once when asked twice at once, and calls none of them a conflict', function () use ($green) {
        $item = $green();
        $approve = true;
        StudioRunItem::retrieved(function (StudioRunItem $read) use (&$approve, $item) {
            if ($approve && $read->id === $item->id) {
                $approve = false;
                expect(app(\App\Service\Studio\StudioReview::class)->approve(StudioRunItem::find($item->id), null))->toBeNull();
            }
        });

        $this->postJson(route('studio.runs.approve-green', [$this->workspace, $this->runId]))
            ->assertOk()
            ->assertJsonPath('approved', 0)
            ->assertJsonPath('conflicts', []);

        expect($approve)->toBeFalse()
            ->and(StudioDocument::find($this->a)->current_version_id)->toBe($item->result_version_id)
            ->and($item->fresh()->status)->toBe('approved');
    });
});

it('says what is wrong with a request in Hebrew, in a sentence, never by a field\'s name', function () {
    config(['app.locale' => 'he']);
    $error = fn (\Illuminate\Testing\TestResponse $response, string $field) => $response->assertStatus(422)->json('errors')[$field][0] ?? null;

    expect($error($this->postJson(route('studio.runs.store', $this->workspace), ['instruction' => '']), 'instruction'))->toBe('כתבו מה לשנות.')
        ->and($error($this->postJson(route('studio.runs.store', $this->workspace), ['instruction' => 'אב']), 'instruction'))->toBe('הבקשה קצרה מדי. כתבו מה לשנות.')
        ->and($error($this->postJson(route('studio.runs.store', $this->workspace), ['instruction' => str_repeat('א', 2001)]), 'instruction'))->toBe('הבקשה ארוכה מדי. אפשר עד 2000 תווים.')
        ->and($error($this->postJson(route('studio.chat.store', $this->workspace), ['message' => '']), 'message'))->toBe('כתבו שאלה או בקשה.')
        ->and($error($this->postJson(route('studio.chat.store', $this->workspace), ['message' => str_repeat('א', 2001)]), 'message'))->toBe('הבקשה ארוכה מדי. אפשר עד 2000 תווים.')
        ->and($error($this->patchJson(route('studio.runs.plan', [$this->workspace, $this->runId]), ['rules' => [['id' => 'r1', 'replace' => str_repeat('א', 201)]]]), 'rules.0.replace'))->toBe('הנוסח החדש ארוך מדי. אפשר עד 200 תווים.')
        ->and($error($this->postJson(route('studio.exports.list', $this->workspace), ['document_ids' => [$this->a], 'title_he' => str_repeat('א', 301)]), 'title_he'))->toBe('הכותרת ארוכה מדי. אפשר עד 300 תווים.')
        ->and($error($this->postJson(route('studio.checks.store', $this->workspace), ['kind' => 'old_logo', 'label_he' => str_repeat('א', 201)]), 'label_he'))->toBe('שם השאלה ארוך מדי. אפשר עד 200 תווים.');

    // Whatever else a request gets wrong is said with the field's Hebrew name.
    $other = $this->patchJson(route('studio.runs.plan', [$this->workspace, $this->runId]), ['rules' => [['id' => 'r1', 'skip_if_present' => str_repeat('א', 81), 'exceptions' => [str_repeat('א', 201)]]]])->assertStatus(422)->json('errors');
    expect(collect($other)->flatten()->implode(' '))->not->toMatch('/[A-Za-z_]+\.\d|skip_if_present|exceptions|rules/')
        ->and($other['rules.0.skip_if_present'][0])->toContain('הטקסט שבגללו מדלגים על טופס')
        ->and($other['rules.0.exceptions.0'][0])->toContain('חריג');
});

describe('a run undone or cancelled while documents are still in progress', function () {
    it('refuses to undo a cancelled run while a document is still being processed, and undoes it once that is done', function () {
        StudioRun::query()->whereKey($this->runId)->update(['status' => StudioRun::STATUS_CANCELLED]);
        $item = StudioRunItem::create(['run_id' => $this->runId, 'document_id' => $this->a, 'is_preview' => false, 'status' => StudioRunItem::STATUS_PROCESSING]);

        $this->postJson(route('studio.runs.rollback', [$this->workspace, $this->runId]))
            ->assertStatus(409)
            ->assertJsonPath('message', trans('studio.run.rollback_processing'));
        expect(StudioRun::find($this->runId)->status)->toBe(StudioRun::STATUS_CANCELLED);

        $item->forceFill(['status' => StudioRunItem::STATUS_YELLOW])->save();
        $this->postJson(route('studio.runs.rollback', [$this->workspace, $this->runId]))->assertOk()->assertJsonPath('run.status', 'rolled_back');
        expect($item->fresh()->status)->toBe(StudioRunItem::STATUS_ROLLED_BACK);
    });

    it('keeps the red a document was given while its job outlived its time, whatever the job brings back after', function () {
        StudioFakes::llm(fn (ScriptedCompleter $call) => StudioFakes::isPlan($call) ? StudioFakes::planAnswer() : StudioFakes::disambiguate($call));
        StudioFakes::engine(['apply' => function (Request $request) {
            // The watchdog, while the engine was still at it.
            StudioRunItem::query()->where('run_id', $this->runId)->where('is_preview', false)->where('status', StudioRunItem::STATUS_PROCESSING)
                ->update(['status' => StudioRunItem::STATUS_RED, 'grade' => StudioRunItem::GRADE_RED, 'finished_at' => now()]);

            return ['engine_version' => '0.1.0', 'changed' => true, 'ops' => [], 'skipped' => [],
                'qa' => ['grade' => 'green', 'checks' => [], 'reasons_he' => []], 'previews' => [],
                'output_b64' => base64_encode('%PDF-1.7 edited'), 'output_format' => 'pdf'];
        }]);

        startRun(['answers' => ['legal_contexts' => 'replace'], 'auto_approve_green' => true])->assertStatus(202);

        $items = StudioRunItem::where('run_id', $this->runId)->where('is_preview', false)->get();
        expect($items->pluck('status')->unique()->all())->toBe([StudioRunItem::STATUS_RED])
            ->and($items->pluck('result_version_id')->filter()->all())->toBe([])
            ->and(StudioDocument::find($this->a)->current_version_id)->toBe($items->firstWhere('document_id', $this->a)->base_version_id);
    });

    it('approves nothing in a run that was undone, though a document reached review after it', function () {
        StudioFakes::llm(fn (ScriptedCompleter $call) => StudioFakes::isPlan($call) ? StudioFakes::planAnswer() : StudioFakes::disambiguate($call));
        startRun(['answers' => ['legal_contexts' => 'replace']])->assertStatus(202);
        $item = StudioRunItem::where('run_id', $this->runId)->where('document_id', $this->a)->where('is_preview', false)->first();
        expect($item->status)->toBe('green');
        StudioRun::query()->whereKey($this->runId)->update(['status' => StudioRun::STATUS_ROLLED_BACK]);

        $this->postJson(route('studio.runs.items.approve', [$this->workspace, $this->runId, $item->id]))->assertStatus(409)->assertJsonPath('code', 'not_reviewable');
        $this->postJson(route('studio.runs.approve-green', [$this->workspace, $this->runId]))->assertOk()->assertJsonPath('approved', 0);
        expect(StudioDocument::find($this->a)->current_version_id)->toBe($item->base_version_id);
    });
});
