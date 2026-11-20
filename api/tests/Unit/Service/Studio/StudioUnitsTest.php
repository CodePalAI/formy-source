<?php

use App\Service\Studio\Engine\DocsEngineClient;
use App\Service\Studio\Engine\DocsEngineException;
use App\Service\Studio\Engine\EngineFile;
use App\Service\Studio\StudioMorphology;
use App\Service\Studio\StudioTextAnalyzer;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;

uses(Tests\TestCase::class);

describe('Hebrew morphology for the variant table', function () {
    it('inflects the new name after every prefix chain the way the engine does', function (string $prefix, string $expected) {
        expect(StudioMorphology::inflect($prefix, 'הביטוח הלאומי'))->toBe($expected);
    })->with([
        'article' => ['ה', 'הביטוח הלאומי'],
        'to' => ['ל', 'לביטוח הלאומי'],
        'in' => ['ב', 'בביטוח הלאומי'],
        'from the' => ['מה', 'מהביטוח הלאומי'],
        'that the' => ['שה', 'שהביטוח הלאומי'],
        'and to' => ['ול', 'ולביטוח הלאומי'],
        'misspelled to-the' => ['לה', 'לביטוח הלאומי'],
        'bare head' => ['', 'הביטוח הלאומי'],
    ]);

    it('finds the prefix in front of a surface form', function () {
        expect(StudioMorphology::prefixOf('מהמוסד לביטוח לאומי', 'המוסד לביטוח לאומי'))->toBe('מה')
            ->and(StudioMorphology::prefixOf('ולמוסד לביטוח לאומי', 'המוסד לביטוח לאומי'))->toBe('ול')
            ->and(StudioMorphology::prefixOf('לביטוח לאומי', 'ביטוח לאומי'))->toBe('ל');
    });
});

describe('reading form text', function () {
    it('counts the old name by prefix, across a line break, and the short references apart', function () {
        $health = (new StudioTextAnalyzer())->health("המוסד לביטוח לאומי. שהמוסד\nלביטוח לאומי. אם המוסד יפקיד. למוסד ביטוח לאומי. חוק הביטוח הלאומי. פקס. וואטסאפ. בלשון זכר. (04.2019)");

        expect($health['old_name'])->toBe([
            'total' => 3,
            'variants' => ['המוסד' => 1, 'שהמוסד' => 1, 'למוסד' => 1],
            'short_refs' => 1,
        ])
            ->and($health['cross_line_hits'])->toBe(1)
            ->and($health['fax'])->toBe(1)
            ->and($health['whatsapp'])->toBe(1)
            ->and($health['has_gender_note'])->toBeTrue()
            ->and($health['latest_year'])->toBe(2019);
    });

    it('reads the form code and the version stamp', function () {
        $analyzer = new StudioTextAnalyzer();

        expect($analyzer->formCode('טופס בל/972 (04.2026)'))->toBe('972')
            ->and($analyzer->formCode('8003/בל'))->toBe('8003')
            ->and($analyzer->versionLabel('בל/972 (4.2026)'))->toBe('04.2026')
            ->and($analyzer->language('המוסד לביטוח לאומי טופס בקשה לקבלת מענק'))->toBe('he');
    });

    it('lets exceptions and longer names claim their text before shorter patterns', function () {
        $rows = collect((new StudioTextAnalyzer())->concordance(
            ['d' => 'לפי חוק הביטוח הלאומי. פנו למוסד לביטוח לאומי. המוסד ישלם.'],
            ['חוק הביטוח הלאומי', 'המוסד לביטוח לאומי', 'המוסד', 'ביטוח לאומי'],
            keepOrder: true,
        ))->keyBy('term');

        expect($rows['חוק הביטוח הלאומי']['total'])->toBe(1)
            ->and($rows['המוסד לביטוח לאומי']['variants'][0]['text'])->toBe('למוסד לביטוח לאומי')
            ->and($rows['המוסד']['total'])->toBe(1)
            ->and($rows->has('ביטוח לאומי'))->toBeFalse();
    });

    it('finds the sentence a match sits in, across wrapped lines', function () {
        $analyzer = new StudioTextAnalyzer();
        $text = "פסקה אחת. אני נותן בזה את הסכמתי\nלמוסד לביטוח לאומי לקבל מידע. פסקה אחרת.";
        $match = $analyzer->matches($text, 'המוסד לביטוח לאומי')[0];

        expect($analyzer->sentence($text, $match['start'], $match['end']))->toBe('אני נותן בזה את הסכמתי למוסד לביטוח לאומי לקבל מידע');
    });
});

describe('the docs engine client', function () {
    beforeEach(function () {
        config([
            'services.docs_engine.url' => 'http://docs-engine.test',
            'services.docs_engine.retries' => 2,
            'services.docs_engine.retry_sleep_ms' => 0,
        ]);
    });

    it('sends the file inline with its name and returns the engine answer', function () {
        Http::fake(['docs-engine.test/v1/inspect' => Http::response(['engine_version' => '0.1.0', 'format' => 'pdf'])]);

        $answer = app(DocsEngineClient::class)->inspect(EngineFile::fromContents('t972.pdf', '%PDF-1.4'));

        expect($answer['format'])->toBe('pdf');
        Http::assertSent(fn ($request) => $request['filename'] === 't972.pdf'
            && $request['input_b64'] === base64_encode('%PDF-1.4')
            && $request['preview'] === true);
    });

    it('retries a busy engine and then succeeds', function () {
        Http::fakeSequence('docs-engine.test/*')
            ->push(['error' => ['code' => 'converter_unavailable']], 503)
            ->push(['engine_version' => '0.1.0', 'format' => 'docx']);

        expect(app(DocsEngineClient::class)->inspect(EngineFile::fromContents('a.docx', 'PK'))['format'])->toBe('docx');
        Http::assertSentCount(2);
    });

    it('does not retry a timeout, which already spent the worker\'s budget', function () {
        Http::fake(['docs-engine.test/*' => Http::response(['error' => ['code' => 'timeout', 'message' => 'too slow', 'message_he' => 'ארך יותר מדי זמן']], 504)]);

        expect(fn () => app(DocsEngineClient::class)->apply(EngineFile::fromContents('a.pdf', '%PDF'), ['rules' => []], []))
            ->toThrow(function (DocsEngineException $exception) {
                expect($exception->errorCode)->toBe('timeout')
                    ->and($exception->status)->toBe(504)
                    ->and($exception->userMessage())->toBe('ארך יותר מדי זמן');
            });
        Http::assertSentCount(1);
    });

    it('reports a missing configuration as such', function () {
        config(['services.docs_engine.url' => null]);

        expect(fn () => app(DocsEngineClient::class)->inspect(EngineFile::fromContents('a.pdf', '%PDF')))
            ->toThrow(fn (DocsEngineException $exception) => expect($exception->errorCode)->toBe('not_configured'));
    });

    it('says in our own voice what the engine words as a service of its own', function () {
        $converter = DocsEngineException::fromResponse('convert', 503, ['error' => ['code' => 'converter_unavailable', 'message_he' => 'שירות ההמרה אינו זמין']]);
        $internal = DocsEngineException::fromResponse('apply', 500, ['error' => ['code' => 'internal_error', 'message_he' => 'שגיאה פנימית בעיבוד המסמך']]);
        $plain = DocsEngineException::fromResponse('inspect', 422, ['error' => ['code' => 'encrypted', 'message_he' => 'הקובץ מוגן בסיסמה']]);

        expect($converter->userMessage())->toBe('לא הצלחנו להמיר את הקובץ כרגע. נסו שוב בעוד כמה דקות.')
            ->and($internal->userMessage())->toBe('משהו השתבש אצלנו בעיבוד הטופס. נסו שוב בעוד כמה דקות.')
            ->and($plain->userMessage())->toBe('הקובץ מוגן בסיסמה')
            ->and(DocsEngineException::unavailable('inspect')->userMessage())->toBe(trans('studio.engine.unavailable', [], 'he'));

        foreach (['studio.engine.unavailable', 'studio.engine.invalid_response', 'studio.engine.not_configured', 'studio.qa.missing_grade', 'studio.run.llm_unavailable', 'studio.chat.unavailable', 'studio.template.analyze_unavailable'] as $key) {
            expect(trans($key, [], 'he'))->not->toMatch('/מנוע|שירות|המערכת|בינה מלאכותית|\bAI\b/u');
        }
    });

    it('tells the engine how long this side will wait, a little less than its own timeout', function () {
        Http::fake(['docs-engine.test/*' => Http::response(['results' => [], 'summary' => []])]);
        $client = app(DocsEngineClient::class);
        $file = EngineFile::fromContents('a.pdf', '%PDF');

        $client->match($file, ['rules' => []]);
        $client->apply($file, ['rules' => []], [], [], 80);
        $client->forecast(['d1' => $file], ['rules' => []], [], [], 3);

        $deadlines = collect(Http::recorded())->mapWithKeys(fn ($pair) => [parse_url($pair[0]->url(), PHP_URL_PATH) => $pair[0]['deadline_seconds']]);
        expect($deadlines->all())->toBe(['/v1/match' => 265, '/v1/apply' => 75, '/v1/forecast' => 1]);
    });

    it('sends the shared token only when one is configured', function () {
        config(['services.docs_engine.token' => 'secret']);
        Http::fake(['docs-engine.test/*' => Http::response(['status' => 'ok'])]);

        app(DocsEngineClient::class)->healthz();

        Http::assertSent(fn ($request) => $request->header('X-Docs-Engine-Token') === ['secret']);
    });

    it('says whether the engine writes Arabic, and that it does not know while the engine does not answer', function () {
        config(['studio.plan.arabic_write_from' => '0.5.3.7', 'studio.exports.doc_from' => '0.5.3.2']);
        $version = null;
        Http::fake(['docs-engine.test/healthz' => function () use (&$version) {
            return $version === null ? Http::failedConnection() : Http::response(['status' => 'ok', 'engine_version' => $version]);
        }]);
        $client = app(DocsEngineClient::class);
        $asked = function (?string $answer) use (&$version, $client): ?bool {
            $version = $answer;
            Cache::forget('studio:docs-engine-version');

            return $client->writesArabic();
        };

        expect($asked('0.5.3.7+abc'))->toBeTrue()
            ->and($asked('0.5.3.6'))->toBeFalse()
            ->and($asked(null))->toBeNull()
            // What else depends on its version reads an unknown one as before: not there.
            ->and($client->convertsToDoc())->toBeFalse();

        // Answering again, it is asked after its failure's half minute, not before.
        $version = '0.5.3.7';
        expect($client->writesArabic())->toBeNull();
        $this->travel(31)->seconds();
        expect($client->writesArabic())->toBeTrue();

        // No version to be: no, without asking.
        config(['studio.plan.arabic_write_from' => null]);
        Cache::forget('studio:docs-engine-version');
        expect($client->writesArabic())->toBeFalse()
            ->and(Cache::has('studio:docs-engine-version'))->toBeFalse();
    });
});

describe('reason codes for the results filters', function () {
    it('maps the engine\'s skips, failed checks and notes to the closed vocabulary', function () {
        $codes = \App\Service\Studio\StudioReasonCodes::fromEngine([
            'qa' => [
                'grade' => 'red',
                'checks' => [
                    ['id' => 'residual', 'ok' => false],
                    ['id' => 'raster', 'ok' => false],
                    ['id' => 'unheard_of', 'ok' => false],
                    ['id' => 'text_mupdf', 'ok' => true],
                ],
                'notes_he' => ['שורה חדשה בגופן חלופי', 'אותיות מודגשות שחסרו בגופן המודגש נכתבו מהגופן הרגיל של המסמך בהדגשה'],
            ],
            'skipped' => [
                ['reason' => 'font ABCDEE+David has no usable character map', 'requested' => true],
                ['reason' => 'no room on the line for the longer text', 'requested' => true],
                ['reason' => 'left-to-right line', 'requested' => true],
                ['reason' => 'text drawn twice only in part', 'requested' => true],
                ['reason' => 'line shared with a failed edit', 'requested' => true],
                ['reason' => 'something new', 'requested' => true],
                ['reason' => 'needs_decision', 'requested' => false],
                ['reason' => 'kept_by_decision', 'requested' => false],
            ],
        ]);

        expect($codes)->toBe([
            'residual', 'render_mismatch', 'engine_error', 'font_glyphs_missing', 'no_room', 'ltr_line',
            'font_fallback_new_line', 'faux_bold',
        ]);
    });

    it('reads Hebrew reasons when that is all the engine sent', function () {
        expect(\App\Service\Studio\StudioReasonCodes::fromEngine(['qa' => [
            'grade' => 'yellow',
            'reasons_he' => ['הגופן המוטמע במסמך חסר אותיות הדרושות לנוסח החדש'],
        ]]))->toBe(['font_glyphs_missing']);
    });

    it('prefers the engine\'s own codes when it sends them', function () {
        expect(\App\Service\Studio\StudioReasonCodes::fromEngine(['qa' => [
            'grade' => 'yellow',
            'reason_codes' => ['no_room', 'no_room'],
            'reasons_he' => ['הגופן המוטמע במסמך חסר אותיות'],
        ]]))->toBe(['no_room']);
    });

    it('maps engine 0.4.1 codes and note codes onto the closed vocabulary', function () {
        expect(\App\Service\Studio\StudioReasonCodes::fromEngine(['qa' => [
            'grade' => 'red',
            'reason_codes' => ['check_raster', 'check_residual', 'check_fonts', 'check_package', 'check_unheard_of', 'font_missing_glyphs', 'insert_no_space', 'styled_text', 'ltr_line', 'chars_not_found', 'something_new'],
            'note_codes' => ['fallback_font_line', 'faux_bold', 'unheard_of'],
        ]]))->toBe(['render_mismatch', 'residual', 'font_glyphs_missing', 'engine_error', 'no_room', 'ltr_line', 'font_fallback_new_line', 'faux_bold']);

        // Green: no reasons, only what the engine noticed.
        expect(\App\Service\Studio\StudioReasonCodes::fromEngine(['qa' => ['grade' => 'green', 'reason_codes' => [], 'note_codes' => ['faux_bold']]]))
            ->toBe(['faux_bold']);
    });

    it('takes a new line with nowhere to go, or put inside a frame, for a person to look at, not a technical problem', function () {
        $codes = fn (array $reasonCodes) => \App\Service\Studio\StudioReasonCodes::fromEngine(['qa' => ['grade' => 'yellow', 'reason_codes' => $reasonCodes]]);

        expect($codes(['insert_no_anchor']))->toBe(['review_needed'])
            ->and($codes(['insert_in_frame']))->toBe(['review_needed'])
            ->and(\App\Service\Studio\StudioReasonCodes::bucket($codes(['insert_in_frame'])))->toBe('review')
            ->and(\App\Service\Studio\StudioReasonCodes::bucket($codes(['insert_no_anchor'])))->toBe('review');
    });

    it('reads a residual left only by a report-only Arabic line as a review, and any other residual as technical', function () {
        $codes = fn (array $reasonCodes) => \App\Service\Studio\StudioReasonCodes::fromEngine(['qa' => ['grade' => 'yellow', 'reason_codes' => $reasonCodes]]);

        expect($codes(['check_residual', 'arabic_review_only']))->toBe(['review_needed'])
            ->and(\App\Service\Studio\StudioReasonCodes::bucket($codes(['check_residual', 'arabic_review_only'])))->toBe('review')
            ->and($codes(['check_residual', 'arabic_review_only', 'no_room']))->toBe(['residual', 'review_needed', 'no_room'])
            ->and($codes(['check_residual']))->toBe(['residual']);
    });

    it('reads engine 0.5.0\'s new checks, and an Arabic line left for a person as a review, not an engine error', function () {
        expect(\App\Service\Studio\StudioReasonCodes::fromEngine(['qa' => [
            'grade' => 'yellow',
            'reason_codes' => ['check_overlap', 'check_visibility', 'arabic_review_only', 'overlaps_other_edit', 'needs_decision', 'no_text_run'],
        ]]))->toBe(['render_mismatch', 'review_needed']);
    });

    it('reads an Arabic word written in the fallback font (0.5.3.7) as worth a look, never a missing glyph', function () {
        $codes = \App\Service\Studio\StudioReasonCodes::fromEngine(['qa' => ['grade' => 'yellow', 'reason_codes' => ['check_arabic_glyphs']]]);

        expect($codes)->toBe(['review_needed'])
            ->and(\App\Service\Studio\StudioReasonCodes::bucket($codes))->toBe('review')
            ->and(\App\Service\Studio\StudioReasonCodes::engineVocabulary()['checks'])->toContain('arabic_glyphs');
    });

    it('reads a word split or an underline moved off its text (0.5.3.6) as the line drawn wrong', function () {
        $codes = \App\Service\Studio\StudioReasonCodes::fromEngine(['qa' => ['grade' => 'yellow', 'reason_codes' => ['check_line_layout']]]);

        expect($codes)->toBe(['render_mismatch'])
            ->and(\App\Service\Studio\StudioReasonCodes::bucket($codes))->toBe('technical');
    });

    it('reads a full name the engine could not edit as one (0.5.2) as a review', function () {
        $codes = \App\Service\Studio\StudioReasonCodes::fromEngine(['qa' => ['grade' => 'yellow', 'reason_codes' => ['name_unedited']]]);

        expect($codes)->toBe(['review_needed'])
            ->and(\App\Service\Studio\StudioReasonCodes::bucket($codes))->toBe('review');
    });
});

describe('queues', function () {
    it('puts the jobs someone is waiting on ahead of bulk work when a priority queue is set', function () {
        $queues = fn () => [
            'compile' => (new \App\Jobs\Studio\CompileStudioPlan('r'))->queue,
            'classify' => (new \App\Jobs\Studio\ClassifyStudioOccurrences('r'))->queue,
            'forecast' => (new \App\Jobs\Studio\ForecastStudioRun('r', 'h', 't'))->queue,
            'preview' => (new \App\Jobs\Studio\PreviewStudioRun('r'))->queue,
            'export' => (new \App\Jobs\Studio\ExportStudioDocuments(1, 'e', 1, [], 'current', ['pdf']))->queue,
            'inspect' => (new \App\Jobs\Studio\InspectStudioDocument('v'))->queue,
            'apply' => (new \App\Jobs\Studio\ApplyStudioRunItem('i'))->queue,
        ];

        config(['studio.queue' => 'documents', 'studio.priority_queue' => null]);
        expect(array_unique(array_values($queues())))->toBe(['documents']);

        config(['studio.priority_queue' => 'documents-priority']);
        expect($queues())->toBe([
            'compile' => 'documents-priority',
            'classify' => 'documents-priority',
            'forecast' => 'documents-priority',
            'preview' => 'documents-priority',
            'export' => 'documents-priority',
            'inspect' => 'documents',
            'apply' => 'documents',
        ]);
    });
});

describe('queue depth for the dashboard', function () {
    it('logs how many jobs wait on the documents queue, and on the priority queue when there is one, every watchdog minute', function () {
        \Illuminate\Support\Facades\Queue::fake();
        config(['studio.queue' => 'documents', 'studio.priority_queue' => 'documents-priority']);
        foreach (['i1', 'i2', 'i3'] as $id) {
            \App\Jobs\Studio\ApplyStudioRunItem::dispatch($id);
        }
        \App\Jobs\Studio\PreviewStudioRun::dispatch('r1');
        $lines = [];
        \Illuminate\Support\Facades\Log::listen(function ($message) use (&$lines) {
            $lines[] = $message->message;
        });

        $this->artisan('studio:watchdog')->assertSuccessful();

        expect($lines)->toContain('DocumentsQueueDepth 3')
            ->and($lines)->toContain('DocumentsPriorityQueueDepth 1');
    });
});

describe('reason buckets for the results filter', function () {
    it('puts each yellow document in one bucket: a file problem first, then a legal decision, then anything else', function () {
        $bucket = fn (array $codes) => \App\Service\Studio\StudioReasonCodes::bucket($codes);

        expect($bucket(['legal_review']))->toBe('legal_review')
            ->and($bucket(['legal_review', 'no_room']))->toBe('technical')
            ->and($bucket(['something_new']))->toBe('technical')
            ->and($bucket(['review_needed', 'faux_bold', 'font_fallback_new_line']))->toBe('review')
            ->and($bucket([]))->toBe('review');
    });
});

describe('export folder names', function () {
    it('keeps a library folder as uploaded, minus what no file system takes', function () {
        $folder = fn (string $name) => \App\Service\Studio\StudioExporter::safeFolder($name);

        expect($folder('משאבי אנוש (טפסים שנשלחו)'))->toBe('משאבי אנוש (טפסים שנשלחו)')
            ->and($folder('אסירי ציון – הרוגי מלכות/תת־תיקייה'))->toBe('אסירי ציון – הרוגי מלכות/תת־תיקייה')
            ->and($folder('../../etc/./passwd'))->toBe('etc/passwd')
            ->and($folder('a\\b'))->toBe('a/b')
            ->and($folder('bad:name?<x>'))->toBe('bad name x')
            ->and($folder(''))->toBe('');
    });
});

describe('checks from answers', function () {
    it('keeps a check limited to folders, formats or forms as its query, not as the library-wide kind', function () {
        $describe = fn (array $query) => \App\Service\Studio\StudioChecks::describe($query);
        $phrase = ['type' => 'phrase', 'phrase' => 'פקס', 'morphology' => 'he_prefixes'];

        expect($describe(['all' => [$phrase]])['kind'])->toBe('phrase_present')
            ->and($describe(['all' => [['type' => 'old_logo', 'value' => true]]])['kind'])->toBe('old_logo')
            ->and($describe(['all' => [$phrase], 'folders' => ['כללי']])['kind'])->toBe('query')
            ->and($describe(['all' => [['type' => 'old_logo', 'value' => true]], 'formats' => ['pdf']])['kind'])->toBe('query')
            ->and($describe(['all' => [$phrase], 'form_codes' => ['972']]))->toMatchArray(['kind' => 'query', 'params' => ['query' => [
                'all' => [['type' => 'phrase', 'phrase' => 'פקס', 'morphology' => 'he_prefixes', 'whole_word' => true]],
                'any' => [], 'none' => [], 'folders' => [], 'formats' => [], 'form_codes' => ['972'],
            ]]]);
    });
});

describe('text replacements and the statutory titles', function () {
    $btl = ['חוק הביטוח הלאומי', 'תקנות הביטוח הלאומי', 'דמי ביטוח לאומי', 'דמי הביטוח הלאומי'];

    it('keeps a profile\'s statutory phrases out of a change that names their subject, and only that', function () use ($btl) {
        $for = fn (string $find, string $replace) => \App\Service\Studio\StudioProtectedNames::for([['find' => $find, 'replace' => $replace]], $btl, []);

        expect($for('המוסד לביטוח לאומי', 'הביטוח הלאומי'))->toBe($btl)
            ->and($for('פקס', 'וואטסאפ'))->toBe([])
            ->and($for('מספר לאומי', 'מספר זהות'))->toBe([]);
    });

    it('derives them, with no profile, from the change itself: a law, regulations, an order or a levy of its names the library prints', function () {
        $texts = [
            'a' => 'לפי חוק הביטוח הלאומי [נוסח משולב] ותקנות הביטוח הלאומי. יש לשלם דמי ביטוח לאומי.',
            'b' => 'בהתאם לפקודת העיריות ולחוק עזר. המוסד לביטוח לאומי.',
            'c' => 'עמותת אור ירוק מודה לכם. לפי חוק המים.',
        ];
        $for = fn (string $find, string $replace) => \App\Service\Studio\StudioProtectedNames::for([['find' => $find, 'replace' => $replace]], null, $texts);

        expect($for('המוסד לביטוח לאומי', 'הביטוח הלאומי'))->toEqualCanonicalizing(['חוק הביטוח הלאומי', 'תקנות הביטוח הלאומי', 'דמי ביטוח לאומי'])
            // Another organisation's rename keeps its own statute, and invents none.
            ->and($for('רשות המים', 'רשות המים והביוב'))->toBe(['חוק המים'])
            ->and($for('עמותת אור ירוק', 'אור ירוק'))->toBe([])
            ->and($for('פקס', 'וואטסאפ'))->toBe([]);
    });
});

describe('a text replacement of a definite name', function () {
    it('shows each wording replaced as the engine writes it, inflected after its prefix', function () {
        $plan = \App\Service\Studio\StudioPlan::fromModel(['rules' => [['type' => 'replace_text', 'pairs' => [['find' => 'המחלקה לשיקום', 'replace' => 'האגף לשיקום']], 'morphology' => 'he_definite_np']]]);
        $annotated = app(\App\Service\Studio\StudioPlanAnnotator::class)->annotate(new \App\Models\Studio\StudioRun(), $plan, ['d1' => 'יש לפנות למחלקה לשיקום. המחלקה לשיקום תשיב.']);

        expect(collect($annotated['rules'][0]['pairs'][0]['variants'])->pluck('replacement', 'text')->all())
            ->toEqual(['למחלקה לשיקום' => 'לאגף לשיקום', 'המחלקה לשיקום' => 'האגף לשיקום']);
    });
});

describe('which forms of a name are definite', function () {
    it('reads the prefix chain as the engine does', function (string $prefix, bool $definite) {
        expect(\App\Service\Studio\StudioMorphology::isDefinite($prefix))->toBe($definite);
    })->with([
        'bare' => ['', false],
        'bare mem' => ['מ', false],
        'and, bare' => ['ו', false],
        'that, bare' => ['ש', false],
        'and from, bare' => ['ומ', false],
        'article' => ['ה', true],
        'to the' => ['ל', true],
        'in the' => ['ב', true],
        'from the' => ['מה', true],
        'and the' => ['וה', true],
        'that to the' => ['של', true],
    ]);
});

describe('the eval\'s findings (production library, October 15)', function () {
    it('counts each printed wording once, so a form that prints only the long one does not use two', function () {
        $variants = \App\Service\Studio\StudioDsl::variants(app(StudioTextAnalyzer::class), ['מספר זהות', 'תעודת זהות', 'מספר תעודת זהות'], [
            'a' => 'מספר תעודת זהות: ____',
            'b' => 'מספר זהות: ____ צרפו צילום תעודת זהות',
        ]);

        expect(collect($variants['variants'])->mapWithKeys(fn (array $row) => [$row['phrase'] => $row['document_ids']])->all())
            ->toBe(['מספר זהות' => ['b'], 'תעודת זהות' => ['b'], 'מספר תעודת זהות' => ['a']])
            ->and($variants['docs_with_2plus'])->toBe(['count' => 1, 'document_ids' => ['b']]);
    });

    it('reads a bilingual form as mixed, counting the Arabic a PDF prints as presentation forms', function () {
        $analyzer = app(StudioTextAnalyzer::class);
        $hebrew = 'טופס בקשה לתשלום דמי אבטלה למבוטח';

        expect($analyzer->language($hebrew . ' ' . str_repeat('ﻃﻠﺐ ﺩﻓﻊ ', 6)))->toBe('mixed')
            ->and($analyzer->language($hebrew . ' ' . str_repeat('طلب دفع ', 6)))->toBe('mixed')
            ->and($analyzer->language($hebrew))->toBe('he')
            ->and(\App\Models\Studio\StudioDocument::languagesFor('ar'))->toBe(['ar', 'mixed'])
            ->and(\App\Models\Studio\StudioDocument::languagesFor('he'))->toBe(['he']);
    });

    it('matches a folder the way the person says it, and asks when it could be more than one', function () {
        $resolve = fn (array $folders, array $catalogue) => (new ReflectionMethod(\App\Service\Studio\StudioChat::class, 'resolveFolders'))->invoke(null, $folders, $catalogue);
        $catalogue = ['BTL-demo-library/אבטלה', 'BTL-demo-library/דמי לידה', 'BTL-demo-library/דמי אבטלה לעצמאים', 'BTL-demo-library/נכות'];

        expect($resolve(['אבטלה'], $catalogue))->toBe(['BTL-demo-library/אבטלה'])
            ->and($resolve(['לידה'], $catalogue))->toBe(['BTL-demo-library/דמי לידה'])
            ->and($resolve(['BTL-demo-library/נכות'], $catalogue))->toBe(['BTL-demo-library/נכות'])
            ->and(fn () => $resolve(['דמי'], $catalogue))->toThrow(InvalidArgumentException::class, 'could be any of')
            ->and(fn () => $resolve(['פרישה'], $catalogue))->toThrow(InvalidArgumentException::class, 'there is no folder');
    });

    it('knows a question of which logo, to a request to replace the logo that gives none of its own (D5, DEMO5)', function () {
        $asks = fn (string $request, string $question = 'באיזה לוגו להחליף את הלוגו הקיים?', string $intent = 'clarify') => \App\Service\Studio\StudioOwnLogo::asksWhichLogo(
            ['intent' => $intent, 'clarify' => $intent === 'clarify' ? ['question_he' => $question, 'options' => []] : null],
            $request,
        );

        foreach ([
            'החליפו את הלוגו', 'שנו את המוסד לביטוח לאומי להביטוח הלאומי והחליפו את הלוגו', 'שנו את "המוסד לביטוח לאומי" ל"הביטוח הלאומי" והחליפו את הלוגו',
            'תחליפו בהם את הלוגו', 'החליפו את הלוגו הישן בלוגו החדש', 'עברו ללוגו החדש', 'צריך להחליף לוגואים', 'עדכנו גם את הלוגו',
            'החליפו בכל הטפסים את הלוגו', 'החליפו את הלוגו שלנו', 'אני רוצה שתחליפו את הלוגו',
        ] as $request) {
            expect($asks($request))->toBeTrue($request);
        }
        // Taking it out, adding one, a verb of replacing on something else; another's logo, one to attach,
        // send or upload, a file: never the workspace's own to put in.
        foreach ([
            'תורידו את הלוגו', 'הסירו את הלוגו מכל הטפסים', 'הוסיפו לוגו', 'שנו את המוסד לביטוח לאומי להביטוח הלאומי ותורידו את הלוגו',
            'אילו טפסים עדיין עם הלוגו הישן?', 'החליפו את הלוגו של משרד הבריאות', 'החליפו את לוגו משרד הבריאות', 'החליפו את הלוגו בלוגו של משרד הבריאות',
            'החליפו את הלוגו לזה שאצרף', 'החליפו את הלוגו במה שאשלח', 'החליפו את הלוגו בתמונה ששלחתי', 'החליפו את הלוגו בקובץ שנשלח אליכם',
            'החליפו את הלוגו ב-emblem.png', 'החליפו את הלוגוטיפ', 'שני הלוגואים',
        ] as $request) {
            expect($asks($request))->toBeFalse($request);
        }
        // Asked which logo, in those words; never another question, nor none.
        expect($asks('החליפו את הלוגו', 'לאיזה לוגו לעבור?'))->toBeTrue()
            ->and($asks('החליפו את הלוגו', 'איזה קובץ לוגו לצרף?'))->toBeTrue()
            ->and($asks('החליפו את הלוגו', 'מה לעשות עם הלוגו?'))->toBeFalse()
            ->and($asks('שנו את המוסד לביטוח לאומי והחליפו את הלוגו', 'לאיזה שם לשנות את המוסד לביטוח לאומי?'))->toBeFalse()
            ->and($asks('החליפו את הלוגו', intent: 'change'))->toBeFalse();
    });

    it('says replace_logo\'s line one way while studio:own-logo is off, byte for byte as before, and the other while on', function () {
        $off = \App\Service\AI\Prompts\Studio\StudioUnderstandPrompt::systemMessage();
        $on = \App\Service\AI\Prompts\Studio\StudioUnderstandPrompt::systemMessage(true);

        expect($off)->toBe(\App\Service\AI\Prompts\Studio\StudioUnderstandPrompt::SYSTEM_MESSAGE)
            ->and(substr_count($off, \App\Service\Studio\StudioOwnLogo::LINE_OFF))->toBe(1)
            ->and($on)->toBe(str_replace(\App\Service\Studio\StudioOwnLogo::LINE_OFF, \App\Service\Studio\StudioOwnLogo::LINE_ON, $off))
            ->and($on)->toContain('a request to replace the logo that names no other logo is this op')->not->toContain(\App\Service\Studio\StudioOwnLogo::LINE_OFF);
    });

    it('lets a deletion leave a list to the rule that fixes it, without calling the two an overlap', function () {
        $plan = fn (array $exceptions) => ['rules' => [
            ['id' => 'r1', 'type' => 'replace_text', 'enabled' => true, 'pairs' => [['find' => 'מחיקות, בכתב ברור,', 'replace' => 'מחיקות,', 'counts' => ['occurrences' => 3]]], 'exceptions' => []],
            ['id' => 'r2', 'type' => 'delete_text', 'enabled' => true, 'find' => 'בכתב ברור', 'counts' => ['occurrences' => 6], 'exceptions' => $exceptions],
        ]];
        $overlaps = fn (array $exceptions) => collect(\App\Service\Studio\StudioPlanValidator::problems($plan($exceptions)))->where('kind', 'overlap')->count();

        expect($overlaps(['מחיקות, בכתב ברור,']))->toBe(0)
            ->and($overlaps([]))->toBe(1);
    });

    it('offers as close only a word that holds the phrase or is a letter from it, never any short word', function () {
        $close = fn (array $texts, string $phrase) => array_column(app(\App\Service\Studio\StudioCandidates::class)->build($texts, [['phrase' => $phrase]])[0]['near_misses'], 'text');

        // THEIR17: bytes made "שם", "פרטי" and "שני" four edits from "פקס";
        // on 404, letters made "פרס" (a prize) one. A word of three letters
        // is offered only what holds it.
        expect($close(['a' => 'שם פרטי ושם משפחה. שם שני. של בן הזוג, יש להגיש.'], 'פקס'))->toBe([])
            ->and($close(['a' => 'פרס ראשון. פסק דין.'], 'פקס'))->toBe([])
            ->and($close(['a' => 'שלחו בפקסימיליה או בדואר.', 'b' => '"פאקס": 02-6709000'], 'פקס'))->toBe(['בפקסימיליה'])
            // From four letters, the same word spelt with or without a vowel letter, never another word.
            ->and($close(['a' => 'שלחו בפקס. דואר רגיל.'], 'פאקס'))->toBe(['פקס'])
            ->and($close(['a' => 'דואר רגיל. דל.'], 'דואל'))->toBe([])
            ->and($close(['a' => 'מספר הטלפון 04-8812346.'], '04-8812345'))->toBe(['04-8812346'])
            ->and($close(['a' => 'כתובת דואל: ____'], 'דוא"ל'))->toBe(['דואל']);
    });

    it('orders by the printed version date, and keeps a sort or a count per folder only when asked for', function () {
        $normalize = fn (array $extra) => \App\Service\Studio\StudioDsl::normalize(['all' => [['phrase' => 'פקס']]] + $extra);

        expect(array_map([\App\Service\Studio\StudioVersionOrder::class, 'key'], ['04.2019', '4/2019', '2019', 'גרסה 12.2015', '13.2019', 'abc', null]))
            ->toBe([201904, 201904, 201900, 201512, 201900, null, null])
            ->and($normalize([]))->not->toHaveKeys(['sort', 'group_by'])
            ->and($normalize(['sort' => null, 'group_by' => null]))->not->toHaveKeys(['sort', 'group_by'])
            ->and($normalize(['sort' => ['order' => 'oldest', 'limit' => null]])['sort'])->toBe(['order' => 'oldest', 'limit' => 5])
            ->and($normalize(['sort' => ['order' => 'newest', 'limit' => 40]])['sort'])->toBe(['order' => 'newest', 'limit' => 10])
            ->and($normalize(['group_by' => 'folder'])['group_by'])->toBe('folder')
            ->and(fn () => $normalize(['sort' => ['order' => 'biggest', 'limit' => 1]]))->toThrow(InvalidArgumentException::class, 'sort.order');

        // Every format is no limit, and goes unsaid (THEIR05 read "מסוג PDF, DOCX, DOC").
        $folder = \App\Service\Studio\StudioDsl::normalize(['filters' => ['folders' => ['כללי'], 'doc_type' => ['pdf', 'docx', 'doc']]]);
        expect(\App\Service\Studio\StudioQuerySentence::answer($folder, 2, 4))->toBe('2 מתוך 4 טפסים בתיקייה "כללי".')
            ->and(\App\Service\Studio\StudioQuerySentence::answer(['filters' => ['doc_type' => ['pdf']]] + $folder, 2, 4))->toBe('2 מתוך 4 טפסים מסוג PDF.');
    });
});

describe('checking an answer about a form', function () {
    it('keeps a list as it was written, and drops only the line with a number no quote holds', function () {
        $check = app(\App\Service\Studio\StudioDocumentQuestion::class)->check(
            ['answer_he' => "יש לצרף:\n- צילום תעודת זהות [1]\n- אישור מהבנק תוך 30 יום [2]\n- טופס 2130 [3]", 'quotes' => [
                ['form' => 'd1', 'text' => 'צילום תעודת זהות'],
                ['form' => 'd1', 'text' => 'אישור מהבנק'],
                ['form' => 'd1', 'text' => 'טופס 2130'],
            ]],
            [['id' => 'd1', 'label' => 'טופס 972', 'title' => 'בקשה', 'truncated' => false, 'text' => 'יש לצרף צילום תעודת זהות, אישור מהבנק וטופס 2130.']],
            'מה צריך לצרף לטופס 972?',
            [new \App\Models\Studio\StudioDocument(['form_code' => '972', 'title' => 'בקשה'])],
        );

        // "30" is not "2130": the bank line goes; the others stay as written.
        expect($check['answer'])->toBe("יש לצרף:\n- צילום תעודת זהות [1]\n- טופס 2130 [3]")
            ->and($check['quotes'])->toHaveCount(3)
            ->and($check['dropped_sentences'])->toBe(1);
    });

    it('finds a quote however the form spaced, dashed or broke it', function () {
        $form = [['id' => 'd1', 'label' => 'טופס 972', 'title' => 'בקשה', 'truncated' => false, 'text' => "את הבקשה יש להגיש\nתוך 90 יום. לשאלות: 02 - 670 9000"]];
        $check = app(\App\Service\Studio\StudioDocumentQuestion::class)->check(
            ['answer_he' => 'יש להגיש תוך 90 יום [1]; לשאלות 02-6709000 [2].', 'quotes' => [
                ['form' => 'd1', 'text' => 'יש להגיש תוך 90 יום'],
                ['form' => 'd1', 'text' => 'לשאלות: 02 - 670 9000'],
                ['form' => 'd1', 'text' => 'יש להגיש תוך 60 יום'],
            ]],
            $form, 'מתי מגישים?', [new \App\Models\Studio\StudioDocument(['form_code' => '972', 'title' => 'בקשה'])],
        );

        expect(app(\App\Service\Studio\StudioDocumentQuestion::class)->check(['answer_he' => 'כך [1, 2].', 'quotes' => $check['quotes'] === [] ? [] : [['form' => 'd1', 'text' => 'יש להגיש תוך 90 יום'], ['form' => 'd1', 'text' => 'יש להגיש תוך 60 יום']]], $form, 'מתי?', [])['answer'])->toBe('כך [1].')
            ->and(array_column($check['quotes'], 'text'))->toBe(['יש להגיש תוך 90 יום', 'לשאלות: 02 - 670 9000'])
            ->and($check['dropped'])->toBe(1)
            ->and($check['answer'])->toBe('יש להגיש תוך 90 יום [1]; לשאלות 02-6709000 [2].');
    });
});

describe('the wordings of a known field', function () {
    it('compares the same wordings, in the same order, whichever of them the model named', function () {
        $id = \App\Service\Studio\StudioWordings::FAMILIES['id_number'];

        expect(\App\Service\Studio\StudioWordings::family(['מספר זהות', 'ת.ז.', 'תעודת זהות']))->toBe($id)
            ->and(\App\Service\Studio\StudioWordings::family(['מס׳ זהות', 'מספר זהות', 'מספר תעודת זהות', 'ת.ז', 'מס\' תעודת זהות', 'מספר הזהות']))->toBe($id)
            ->and(\App\Service\Studio\StudioWordings::family(['וואטסאפ', 'WhatsApp']))->toBe(\App\Service\Studio\StudioWordings::FAMILIES['whatsapp'])
            ->and(\App\Service\Studio\StudioWordings::family(['כתובת מגורים', 'מען']))->toBe(\App\Service\Studio\StudioWordings::FAMILIES['address'])
            ->and(\App\Service\Studio\StudioWordings::family(['מספר חשבון', 'מס\' חשבון']))->toBeNull();
    });
});

describe('what the plan\'s model is shown of a phrase', function () {
    it('shows the first of each wording, most used first, whatever order the forms were read in (C11)', function () {
        $texts = [
            '01a0-a' => 'פרטי חשבון: שם הבנק ____ שם הסניף ____ מספר הסניף ____',
            '01a0-b' => 'יש להגיש את הטופס בסניף הקרוב. לתיאום פגישה אישית בסניף התקשרו.',
            '01a0-c' => 'פנו אל סניף המוסד הקרוב. סניף המוסד ישלח אישור. הסניף יחזור אליכם.',
            '01a0-d' => 'את הטופס יש לשלוח לסניף, בדואר או בפקס.',
        ];
        $table = fn (array $texts) => app(\App\Service\Studio\StudioCandidates::class)->build($texts, [['phrase' => 'סניף', 'morphology' => 'he_prefixes']]);
        $reversed = array_reverse($texts, true);
        $row = $table($texts)[0];

        expect(\App\Service\Studio\StudioCandidates::describe($table($reversed)))->toBe(\App\Service\Studio\StudioCandidates::describe($table($texts)))
            // Most used first; a tie by the wording.
            ->and(array_column($row['variants'], 'text'))->toBe(['הסניף', 'בסניף', 'סניף', 'לסניף'])
            // The first of each, by the form's id: a bank's branch and the
            // organisation's both shown, not three of whichever came first.
            ->and(array_column($row['contexts'], 'text'))->toBe([
                'פרטי חשבון: שם הבנק ____ שם ⟦הסניף⟧ ____ מספר הסניף ____',
                'יש להגיש את הטופס ⟦בסניף⟧ הקרוב. לתיאום פגישה אישית בסניף התקשרו.',
                // 40 letters on either side.
                'פנו אל ⟦סניף⟧ המוסד הקרוב. סניף המוסד ישלח אישור. הסני',
            ])
            // Each wording with its own forms.
            ->and($row['variants'][1]['document_ids'])->toBe(['01a0-b']);
    });
});

describe('a query\'s conditions', function () {
    it('says a phrase once per side, with the broader reading and digit layouts if either had them', function () {
        $phrase = fn (string $text, string $morphology, bool $digits = false) => ['phrase' => $text, 'morphology' => $morphology, 'digits_flexible' => $digits];
        $dsl = \App\Service\Studio\StudioDsl::normalize([
            'all' => [
                $phrase('ביטוח לאומי', 'none'), $phrase('ביטוח לאומי', 'he_prefixes'),
                ['not' => $phrase('הביטוח הלאומי', 'he_definite_np')], ['not' => $phrase('הביטוח הלאומי', 'none')],
                // The same phrase on the other side is another condition.
                ['not' => $phrase('ביטוח לאומי', 'none')],
                $phrase('02-6709000', 'none'), $phrase('02-6709000', 'none', true),
            ],
            'any' => [$phrase('פקס', 'he_prefixes'), $phrase('פקס', 'none'), $phrase('WhatsApp', 'none'), $phrase('whatsapp', 'none')],
        ]);

        expect($dsl['all'])->toBe([
            $phrase('ביטוח לאומי', 'he_prefixes'),
            ['not' => $phrase('הביטוח הלאומי', 'he_definite_np')],
            ['not' => $phrase('ביטוח לאומי', 'none')],
            $phrase('02-6709000', 'none', true),
        ])->and($dsl['any'])->toBe([$phrase('פקס', 'he_prefixes'), $phrase('WhatsApp', 'none')]);
    });

    it('reads a phrase with a "not" inside it as both, unless it repeats the phrase', function () {
        $phrase = fn (string $text, string $morphology) => ['phrase' => $text, 'morphology' => $morphology, 'digits_flexible' => false];

        expect(\App\Service\Studio\StudioDsl::normalize(['all' => [$phrase('ביטוח לאומי', 'he_prefixes') + ['not' => $phrase('הביטוח הלאומי', 'he_definite_np')]]])['all'])
            ->toBe([$phrase('ביטוח לאומי', 'he_prefixes'), ['not' => $phrase('הביטוח הלאומי', 'he_definite_np')]])
            ->and(\App\Service\Studio\StudioDsl::normalize(['all' => [$phrase('וואטסאפ', 'he_prefixes') + ['not' => $phrase('וואטסאפ', 'he_prefixes')]]])['all'])
            ->toBe([['not' => $phrase('וואטסאפ', 'he_prefixes')]])
            ->and(\App\Service\Studio\StudioDsl::normalize(['all' => [['phrase' => null, 'morphology' => null, 'digits_flexible' => null, 'not' => $phrase('וואטסאפ', 'he_prefixes')]]])['all'])
            ->toBe([['not' => $phrase('וואטסאפ', 'he_prefixes')]]);
    });
});

describe('an answer as one sentence', function () {
    /** The pieces as the client writes them: phrases in «», a piece with `attach` against the next. */
    function readAloud(array $tokens): string
    {
        $text = '';
        foreach ($tokens as $token) {
            $text .= ($token['kind'] === 'phrase' ? '"' . $token['text'] . '"' : $token['text']) . (($token['attach'] ?? false) ? '' : ' ');
        }

        return trim($text);
    }

    it('reads a count, its filters and its phrases in order, each phrase pointing at its condition', function () {
        $p = fn (string $phrase) => ['phrase' => $phrase, 'morphology' => 'he_prefixes'];
        $tokens = fn (array $dsl, int $count) => \App\Service\Studio\StudioQuerySentence::tokens(\App\Service\Studio\StudioDsl::normalize($dsl), $count);

        $tomer = $tokens(['all' => [$p('ביטוח לאומי'), ['not' => $p('הביטוח הלאומי')]]], 251);
        expect(readAloud($tomer))->toBe('251 טפסים מזכירים "ביטוח לאומי" ולא "הביטוח הלאומי"')
            ->and(array_values(array_filter($tomer, fn (array $token) => $token['kind'] === 'phrase')))->toBe([
                ['kind' => 'phrase', 'index' => 0, 'text' => 'ביטוח לאומי', 'condition' => 'all'],
                ['kind' => 'phrase', 'index' => 1, 'text' => 'הביטוח הלאומי', 'condition' => 'not'],
            ]);

        expect(readAloud($tokens(['all' => [$p('פקס'), ['not' => $p('וואטסאפ')]]], 1)))->toBe('טופס אחד מזכיר "פקס" ולא "וואטסאפ"')
            ->and(readAloud($tokens(['all' => [$p('פקס')]], 0)))->toBe('אין טפסים שמזכירים "פקס"')
            ->and(readAloud($tokens(['all' => [['not' => $p('וואטסאפ')]]], 12)))->toBe('12 טפסים לא מזכירים "וואטסאפ"')
            ->and(readAloud($tokens(['all' => [['not' => $p('וואטסאפ')]]], 0)))->toBe('אין טפסים שלא מזכירים "וואטסאפ"')
            ->and(readAloud($tokens(['all' => [$p('חתימה'), $p('חותמת')]], 7)))->toBe('7 טפסים מזכירים "חתימה" ו"חותמת"')
            ->and(readAloud($tokens(['any' => [$p('בפקס'), $p('בפקסימיליה')], 'filters' => ['folders' => ['אבטלה']]], 5)))
            ->toBe('5 טפסים בתיקייה "אבטלה" מזכירים "בפקס" או "בפקסימיליה"')
            ->and(readAloud($tokens(['all' => [$p('פקס')], 'any' => [$p('דואר'), $p('מייל')]], 3)))->toBe('3 טפסים מזכירים "פקס" ומזכירים "דואר" או "מייל"')
            ->and(readAloud($tokens(['filters' => ['has_old_logo' => true]], 447)))->toBe('447 טפסים עם הלוגו הישן');
    });

    it('leaves an answer said another way to its own sentence', function () {
        $tokens = fn (array $dsl) => \App\Service\Studio\StudioQuerySentence::tokens(\App\Service\Studio\StudioDsl::normalize($dsl), 4);

        expect($tokens(['variants_of' => ['מספר זהות', 'ת.ז.']]))->toBe([])
            ->and($tokens(['sort' => ['order' => 'oldest', 'limit' => 1]]))->toBe([])
            ->and($tokens(['group_by' => 'folder']))->toBe([])
            ->and($tokens(['filters' => ['doc_type' => \App\Models\Studio\StudioDocument::FORMATS]]))->toBe([])
            ->and($tokens(['all' => [['phrase' => 'פקס']], 'filters' => ['form_codes' => ['972']]]))->toBe([]);
    });
});

describe('lists an item is taken out of', function () {
    it('reads each list without the item and its own joining words, first, middle or last, so no word is left twice', function (string $line, string $list, string $without, string $result) {
        $analyzer = app(\App\Service\Studio\StudioTextAnalyzer::class);
        $rows = app(\App\Service\Studio\StudioCandidates::class)->build(['d1' => $line, 'd2' => $line], [['phrase' => 'בפקס', 'morphology' => 'he_prefixes']]);
        $read = collect($rows[0]['lists'])->firstWhere('text', $list);

        expect($read)->not->toBeNull()
            ->and($read['without'])->toBe($without)
            ->and(preg_replace($analyzer->phraseRegex($list, 'none'), $without, $line, 1))->toBe($result)
            ->and(preg_match('/(?<![\p{L}])(\p{L}+)\s+\1(?![\p{L}])/u', $result))->toBe(0);
    })->with([
        'form 2655, "או" before each item' => ['יש לשלוח באי-מייל, או בדואר, או בפקס, או במסירה ידנית.', 'או בפקס, או', 'או', 'יש לשלוח באי-מייל, או בדואר, או במסירה ידנית.'],
        '"או" before each item, the first' => ['שלחו או בפקס, או בדואר.', 'או בפקס, או', 'או', 'שלחו או בדואר.'],
        '"או" before each item, no comma before it' => ['לשלוח בדואר או בפקס, או להניח בתיבת השירות', 'או בפקס, או', 'או', 'לשלוח בדואר או להניח בתיבת השירות'],
        '", או" before the last' => ['ניתן לשלוח בדואר, או בפקס.', 'בדואר, או בפקס', 'בדואר', 'ניתן לשלוח בדואר.'],
        'the first, before ", או"' => ['ניתן לשלוח בפקס, או בדואר רשום.', 'בפקס, או בדואר', 'בדואר', 'ניתן לשלוח בדואר רשום.'],
        'commas, "או" before the last (DEMO3)' => ['את הטופס יש לשלוח בדואר, בפקס או בתיבת השירות', 'בדואר, בפקס או', 'בדואר או', 'את הטופס יש לשלוח בדואר או בתיבת השירות'],
        'commas, the middle' => ['שלחו בדואר, בפקס, או בדואר רשום.', 'בדואר, בפקס,', 'בדואר,', 'שלחו בדואר, או בדואר רשום.'],
        '"או", the last' => ['אפשר בדואר או בפקס בלבד', 'בדואר או בפקס', 'בדואר', 'אפשר בדואר בלבד'],
        '"או", the first' => ['אפשר בפקס או בדואר בלבד', 'בפקס או בדואר', 'בדואר', 'אפשר בדואר בלבד'],
    ]);

    it('reads no list where an item is joined by "ו", which the item\'s own prefix takes with it', function () {
        $rows = app(\App\Service\Studio\StudioCandidates::class)->build([
            'd1' => 'יש לשלוח בדואר, בפקס ובמסירה ידנית.', 'd2' => 'יש לשלוח בדואר ובפקס.',
        ], [['phrase' => 'בפקס', 'morphology' => 'he_prefixes']]);

        expect($rows[0]['lists'])->toBe([]);
    });
});

describe('the engine\'s Hebrew', function () {
    it('tells any library what the engine said for one organisation\'s renaming, by code first, then by its words', function () {
        $qa = \App\Service\Studio\StudioEngineText::qa([
            'reasons_he' => ['השם הישן נחתך בסוף השורה ולא הוחלף – לבדיקה ידנית', 'שינוי מחוץ לאזור העריכה'],
            'notes_he' => ['גופן חלופי'],
            'checks' => [['id' => 'residual', 'ok' => true, 'label_he' => 'לא נותרו מופעים של השם הישן או הלוגו הישן']],
            'skipped' => [
                ['reason_code' => 'logo_not_located', 'reason_he' => 'לא ניתן לאתר את הלוגו הישן'],
                ['reason_code' => 'name_unedited', 'unedited' => 'variant', 'reason_he' => 'כל ניסוח שהמנוע יבחר'],
            ],
        ]);

        expect($qa['reasons_he'])->toBe(['הנוסח נחתך בסוף השורה ולא הוחלף – לבדיקה ידנית', 'שינוי מחוץ לאזור העריכה'])
            ->and($qa['notes_he'])->toBe(['גופן חלופי'])
            ->and($qa['checks'][0])->toMatchArray(['id' => 'residual', 'ok' => true, 'label_he' => 'בדקנו שכל השינויים בוצעו ולא נשאר מה לשנות'])
            ->and(array_column($qa['skipped'], 'reason_he'))->toBe(['לא הצלחנו לאתר את הלוגו בעמוד', 'הנוסח כתוב בצורה שאינה במתווה ולא הוחלף – לבדיקה ידנית'])
            ->and(json_encode($qa, JSON_UNESCAPED_UNICODE))->not->toContain('הישן');
    });

    it('says every sentence of the engine\'s inventory that assumes one organisation, or a typesetter, in any library\'s words', function () {
        $qa = \App\Service\Studio\StudioEngineText::qa([
            'reasons_he' => [
                'שם בערבית – מסומן לבדיקה ידנית ואינו משתנה אוטומטית',
                'צורה ארוכה של השם שאינה מופיעה בתוכנית – לבדיקה',
                "השם מופיע בלי ה' הידיעה – יש להכריע לפי ההקשר",
                'לא נמצאו בקובץ קוד טופס או כותרת תחתונה שלידם אפשר להוסיף את השורה החדשה',
            ],
            'notes_he' => [
                'אותיות מודגשות שחסרו בגופן המודגש נכתבו מהגופן הרגיל של המסמך בהדגשה',
                'ספרות שחסרו בגופן המסמך נכתבו בגופן Liberation Sans, הזהה ל-Arial במידותיו',
            ],
        ]);

        expect($qa['reasons_he'])->toBe([
            'נוסח בערבית – מסומן לבדיקה ידנית ואינו משתנה אוטומטית',
            'צורה ארוכה יותר של הנוסח, שאינה במתווה – לבדיקה',
            "הנוסח מופיע בלי ה' הידיעה – יש להכריע לפי ההקשר",
            'לא נמצאה בקובץ כותרת תחתונה שלידה אפשר להוסיף את השורה החדשה',
        ])
            ->and($qa['notes_he'])->toBe(['אותיות מודגשות נכתבו בגופן הרגיל של הטופס עם הדגשה', 'ספרות שחסרו בגופן הטופס נכתבו בגופן תואם באותן מידות']);
    });

    it('shows a logo change as one line, never the engine\'s names for the pictures', function () {
        $change = \App\Service\Studio\StudioEngineText::class;

        expect($change::change(['type' => 'replace_logo', 'before' => 'old_emblem', 'after' => 'btl-emblem']))->toBe(['before' => null, 'after' => 'הלוגו הוחלף'])
            ->and($change::change(['before' => 'old_emblem_glyph', 'after' => 'word/media/formy-asset-btl-emblem-1.png']))->toBe(['before' => null, 'after' => 'הלוגו הוחלף'])
            ->and($change::change(['type' => 'rename_entity', 'before' => 'המוסד לביטוח לאומי', 'after' => 'הביטוח הלאומי']))->toBe(['before' => 'המוסד לביטוח לאומי', 'after' => 'הביטוח הלאומי']);
    });

    it('says where a new line went in a Word file, and "every page" only when it is on every page', function () {
        $text = \App\Service\Studio\StudioEngineText::class;

        expect($text::placement(['type' => 'insert_line', 'placement' => 'footer_every_page']))->toBe('השורה נוספה בתחתית כל עמוד.')
            ->and($text::placement(['placement' => 'before_form_code']))->toBe('השורה נוספה מעל מספר הטופס.')
            ->and($text::placement(['placement' => 'footer_some_pages', 'not_on' => ['first']]))->toBe('השורה נוספה בתחתית כל העמודים, חוץ מהעמוד הראשון.')
            ->and($text::placement(['placement' => 'footer_some_pages', 'not_on' => ['even']]))->toBe('השורה נוספה בתחתית כל העמודים, חוץ מהעמודים הזוגיים.')
            ->and($text::placement(['placement' => 'footer_some_pages', 'not_on' => ['first', 'even']]))->toBe('השורה נוספה בתחתית כל העמודים, חוץ מהעמוד הראשון והעמודים הזוגיים.')
            // A kind of page it cannot name, or none at all: never "every page".
            ->and($text::placement(['placement' => 'footer_some_pages', 'not_on' => ['default']]))->toBe('השורה נוספה בתחתית חלק מהעמודים בלבד.')
            ->and($text::placement(['placement' => 'footer_some_pages']))->toBe('השורה נוספה בתחתית חלק מהעמודים בלבד.')
            ->and($text::placement(['type' => 'replace_text', 'before' => 'פקס', 'after' => 'פקסימיליה']))->toBeNull();
    });
});

describe('what a plan says it cannot change', function () {
    it('keeps what a removal leaves in the Arabic, which grades the forms, however much else it says', function () {
        $said = array_map(static fn (int $n) => ['text_he' => 'דבר ' . $n, 'reason_he' => 'סיבה ' . $n, 'alternative_he' => null], range(1, 8));
        $left = ['text_he' => '"فاكس" בערבית', 'reason_he' => 'ב-2 טפסים', 'alternative_he' => null, 'document_ids' => ['d1', 'd2'],
            'arabic_left' => ['items' => ['בפקס', '', 7], 'phrases' => ['فاكس', 'الفاكس', 'פקס']]];

        $plan = \App\Service\Studio\StudioPlan::fromModel(['rules' => [], 'unsupported' => [...$said, $left]]);

        expect(array_column($plan['unsupported'], 'text_he'))->toBe(['דבר 1', 'דבר 2', 'דבר 3', 'דבר 4', 'דבר 5', 'דבר 6', '"فاكس" בערבית'])
            // Only Hebrew items and Arabic phrases are kept for the grade.
            ->and($plan['unsupported'][6]['arabic_left'])->toBe(['items' => ['בפקס'], 'phrases' => ['فاكس', 'الفاكس']])
            ->and($plan['unsupported'][6]['document_ids'])->toBe(['d1', 'd2'])
            ->and($plan['unsupported'][0])->not->toHaveKey('arabic_left');
    });
});
