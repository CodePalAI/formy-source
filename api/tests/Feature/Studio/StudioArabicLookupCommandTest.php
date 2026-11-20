<?php

use App\Service\Studio\StudioArabicLookup;
use App\Service\Studio\StudioEquivalents;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\ScriptedCompleter;
use Tests\Helpers\StudioFakes;

/*
 * The Arabic lookup is off until it is switched on, without a deploy, and is
 * tried first against the real model on a library's own names, keeping
 * nothing: `studio:arabic-lookup --try`.
 */
const ARABIC_LOOKUP_DOCUMENTS = [
    'bilingual.pdf' => "משרד הבריאות\nوزارة الصحة",
    'hebrew.pdf' => 'משרד הבריאות, אגף הגבייה.',
    // Another ministry, in Arabic alone: printed, but never beside the Hebrew name.
    'other.pdf' => 'وزارة المالية',
];

beforeEach(function () {
    Storage::fake();
    StudioFakes::configure();
    StudioFakes::engine(['inspect' => fn (Request $request) => StudioFakes::inspect([
        'text' => ARABIC_LOOKUP_DOCUMENTS[(string) $request['filename']],
        'text_excerpt' => ARABIC_LOOKUP_DOCUMENTS[(string) $request['filename']],
    ])]);
    [$this->user, $this->workspace] = StudioFakes::actingMember();
    $pages = 0;
    foreach (array_keys(ARABIC_LOOKUP_DOCUMENTS) as $name) {
        $this->post(route('studio.documents.store', $this->workspace), [
            'files' => [UploadedFile::fake()->createWithContent($name, DocumentFixtures::pdf(++$pages))],
        ], ['Accept' => 'application/json'])->assertSuccessful();
    }
});

it('is off until it is switched on, and says so', function () {
    expect(StudioArabicLookup::switchedOn())->toBeFalse();

    Artisan::call('studio:arabic-lookup', ['--status' => true]);
    expect(Artisan::output())->toContain('switch: off (never switched: off)');

    Artisan::call('studio:arabic-lookup', ['--on' => true]);
    expect(StudioArabicLookup::switchedOn())->toBeTrue()
        ->and(StudioArabicLookup::state())->toMatchArray(['on' => true, 'by' => 'artisan'])
        ->and(Artisan::output())->toContain('looked up in the forms\' own Arabic');

    Artisan::call('studio:arabic-lookup', ['--off' => true]);
    expect(StudioArabicLookup::switchedOn())->toBeFalse()
        ->and(Artisan::call('studio:arabic-lookup', ['--on' => true, '--off' => true]))->toBe(1);
});

it('tries names against the model with the switch as it is, keeping nothing', function () {
    $asked = new ArrayObject();
    StudioFakes::llm(function (ScriptedCompleter $call) use ($asked) {
        $asked->append($call->userText());

        return ['names' => [
            ['id' => 'n1', 'find_ar' => 'وزارة الصحة', 'new_text_ar' => 'وزارة الصحة والرفاه'],
            ['id' => 'n2', 'find_ar' => 'قسم الجباية', 'new_text_ar' => null],
        ]];
    });

    Artisan::call('studio:arabic-lookup', [
        '--try' => $this->workspace->id,
        '--name' => ['משרד הבריאות=>משרד הבריאות והרווחה', 'אגף הגבייה'],
    ]);
    $output = Artisan::output();

    expect($asked)->toHaveCount(1)
        ->and($asked[0])->toContain('hebrew="משרד הבריאות"')->toContain('new_hebrew="משרד הבריאות והרווחה"')->toContain('<passage>وزارة الصحة</passage>')
        // A name no form prints beside Arabic is not asked: none of its Arabic could be checked.
        ->and($asked[0])->not->toContain('אגף הגבייה')
        ->and($output)->toContain('3 forms read, 2 with Arabic; nothing is kept, the switch stays off')
        ->and($output)->toContain('משרד הבריאות → وزارة الصحة: kept, printed beside it in 1 forms · new name proposed: وزارة الصحة والرفاه')
        ->and($output)->toContain('אגף הגבייה: not asked - no form prints it beside Arabic')
        // Nothing kept: the switch, and what the workspace remembers.
        ->and(StudioArabicLookup::switchedOn())->toBeFalse()
        ->and(StudioEquivalents::remembered($this->workspace->id, 'משרד הבריאות', 'find'))->toBe([]);

    Artisan::call('studio:arabic-lookup', ['--try' => $this->workspace->id, '--name' => ['משרד הבריאות'], '--json' => true]);
    $report = json_decode(Artisan::output(), true);
    expect($report['calls'][0])->toHaveKeys(['ms', 'input_tokens', 'output_tokens', 'trace'])
        ->and($report['calls'][0]['trace']['answers'][0])->toMatchArray(['name' => 'משרד הבריאות', 'find_ar' => 'وزارة الصحة', 'kept' => true, 'forms' => 1]);
});

/*
 * The API review (October 23): an answer was kept wherever any form printed
 * it, so a common word, or another name the model swapped in, passed. It is
 * kept only where a form prints it beside the Hebrew name.
 */
it('keeps an Arabic name only where a form prints it beside the Hebrew name, never a swapped one printed elsewhere', function () {
    StudioFakes::llm(fn (ScriptedCompleter $call) => ['names' => [['id' => 'n1', 'find_ar' => 'وزارة المالية', 'new_text_ar' => null]]]);

    Artisan::call('studio:arabic-lookup', ['--try' => $this->workspace->id, '--name' => ['משרד הבריאות']]);

    expect(Artisan::output())->toContain('משרד הבריאות → وزارة المالية: dropped - no form prints it beside the Hebrew name');

    // Through a plan too: no Arabic row from it.
    StudioArabicLookup::switchTo(true, 'test');
    $looked = app(StudioArabicLookup::class)->lookUp(
        $this->workspace->id,
        [['find' => 'משרד הבריאות', 'replace' => '', 'morphology' => 'he_definite_np']],
        ['b' => ARABIC_LOOKUP_DOCUMENTS['bilingual.pdf'], 'o' => ARABIC_LOOKUP_DOCUMENTS['other.pdf']],
        [],
        fn () => ['names' => [['id' => 'n1', 'find_ar' => 'وزارة المالية', 'new_text_ar' => null]]]
    );
    expect($looked['equivalents'])->toBe([])
        ->and($looked['trace']['dropped'])->toBe(['وزارة المالية']);
});

it('asks for a workspace and a name', function () {
    expect(Artisan::call('studio:arabic-lookup', ['--try' => 999999, '--name' => ['משרד הבריאות']]))->toBe(1)
        ->and(Artisan::call('studio:arabic-lookup', ['--try' => $this->workspace->id]))->toBe(1);
});

/*
 * `studio:arabic-lookup --try=404` (October 24): «מינהל הגמלאות» was answered
 * «مؤسسة التأمين الوطني» - the institute's Arabic, printed with it in every
 * header «המוסד לביטוח לאומי מינהל הגמלאות» - and kept, beside it in 76 forms.
 * The lookup must never propose another name's Arabic: "not found" is always
 * acceptable. The institute itself still gets its own. With the code review's
 * inputs (October 24): a change's narrowed scope, the claimed Arabic itself,
 * the reverse mistake, a new name's Arabic, two spellings of one name, and
 * the query's own equivalents.
 */
describe('another name\'s Arabic', function () {
    beforeEach(function () {
        // The header both names share, in both languages, and forms with the institute alone.
        $this->header = "המוסד לביטוח לאומי\nמינהל הגמלאות\nمؤسسة التأمين الوطني\nإدارة المخصصات\nבקשה לקצבה";
        $this->alone = "המוסד לביטוח לאומי\nمؤسسة التأمين الوطني\nהצהרה";
        $this->pairs = [
            ['find' => 'המוסד לביטוח לאומי', 'replace' => 'הביטוח הלאומי', 'morphology' => 'he_definite_np'],
            ['find' => 'מינהל הגמלאות', 'replace' => '', 'morphology' => 'he_prefixes'],
        ];
        // As the model answered on 404: the institute's Arabic for both.
        $this->answers = [
            ['id' => 'n1', 'find_ar' => 'مؤسسة التأمين الوطني', 'new_text_ar' => 'التأمين الوطني'],
            ['id' => 'n2', 'find_ar' => 'مؤسسة التأمين الوطني', 'new_text_ar' => null],
        ];
        $this->lookUp = fn (array $texts, array $known = []) => app(StudioArabicLookup::class)->lookUp($this->workspace->id, $this->pairs, $texts, $known, fn () => ['names' => $this->answers]);
        $this->kept = fn (array $looked) => array_map(fn (array $equivalent) => $equivalent['role'] . ': ' . $equivalent['of'] . ' → ' . $equivalent['phrase'], $looked['equivalents']);
        $this->refused = fn (array $looked) => collect($looked['trace']['answers'])->mapWithKeys(fn (array $answer) => [$answer['name'] => $answer['refused'] ?? null])->all();
        $this->noProfile = fn () => app(\App\Service\Studio\StudioProfile::class)->put($this->workspace, ['equivalents' => null]);
        $this->library = ['h1' => $this->header, 'h2' => $this->header, 'a1' => $this->alone, 'a2' => $this->alone, 'a3' => $this->alone];
        $this->upload = function (array $texts): array {
            $ids = [];
            foreach ($texts as $file => $text) {
                StudioFakes::engine(['inspect' => fn () => StudioFakes::inspect(['text' => $text, 'text_excerpt' => $text])]);
                $ids[$file] = $this->post(route('studio.documents.store', $this->workspace), [
                    'files' => [UploadedFile::fake()->createWithContent($file, DocumentFixtures::pdf(10 + count($ids) + crc32($file) % 40))],
                ], ['Accept' => 'application/json'])->assertSuccessful()->json('accepted.0.document.id');
            }

            return $ids;
        };
    });

    it('refuses an Arabic its forms also print without the Hebrew name, and keeps the institute\'s own', function () {
        $looked = ($this->lookUp)($this->library);

        expect(($this->kept)($looked))->toBe([
            'find: המוסד לביטוח לאומי → مؤسسة التأمين الوطني',
            'new_text: הביטוח הלאומי → التأمين الوطني',
        ])
            ->and(($this->refused)($looked))->toBe([
                'המוסד לביטוח לאומי' => null,
                'מינהל הגמלאות' => ['reason' => 'printed_apart', 'forms' => 3],
            ])
            ->and($looked['trace']['answers'][0]['library'])->toBe(['together' => 5, 'apart' => 0, 'alone' => 0])
            ->and($looked['trace']['dropped'])->toBe(['مؤسسة التأمين الوطني']);
    });

    it('counts over the workspace\'s whole library, never only a change\'s narrowed scope', function () {
        $ids = ($this->upload)(['h1.pdf' => $this->header, 'h2.pdf' => $this->header, 'a1.pdf' => $this->alone, 'a2.pdf' => $this->alone, 'a3.pdf' => $this->alone]);
        $this->pairs = [['find' => 'מינהל הגמלאות', 'replace' => '', 'morphology' => 'he_prefixes']];
        $this->answers = [['id' => 'n1', 'find_ar' => 'مؤسسة التأمين الوطني', 'new_text_ar' => null]];

        // The change asked of the forms that print «מינהל הגמלאות»: in scope, every Arabic form prints both.
        $looked = ($this->lookUp)([$ids['h1.pdf'] => $this->header, $ids['h2.pdf'] => $this->header]);

        expect($looked['equivalents'])->toBe([])
            ->and(($this->refused)($looked))->toBe(['מינהל הגמלאות' => ['reason' => 'printed_apart', 'forms' => 3]]);
    });

    it('refuses the Arabic the profile gives another name, where the forms alone cannot tell them apart', function () {
        StudioFakes::btlProfile($this->workspace);

        // Every form prints both names: only the profile knows the Arabic is the institute's.
        $looked = ($this->lookUp)(['h1' => $this->header, 'h2' => $this->header]);

        expect(($this->kept)($looked))->toBe([
            'find: המוסד לביטוח לאומי → مؤسسة التأمين الوطني',
            'new_text: הביטוח הלאומי → التأمين الوطني',
        ])
            ->and(($this->refused)($looked))->toBe([
                'המוסד לביטוח לאומי' => null,
                'מינהל הגמלאות' => ['reason' => 'claimed', 'name' => 'המוסד לביטוח לאומי'],
            ]);

        // The request's own equivalents claim the same way, with no profile at all.
        ($this->noProfile)();
        $looked = ($this->lookUp)(['h1' => $this->header, 'h2' => $this->header], [
            ['of' => 'המוסד לביטוח לאומי', 'language' => 'ar', 'phrase' => 'مؤسسة التأمين الوطني', 'role' => 'find'],
        ]);
        expect(($this->refused)($looked))->toBe(['מינהל הגמלאות' => ['reason' => 'claimed', 'name' => 'המוסד לביטוח לאומי']])
            // The institute was not asked: the request already gives it.
            ->and(($this->kept)($looked))->toBe([]);

        // A new name's proposed Arabic claims nothing.
        $looked = ($this->lookUp)(['h1' => $this->header, 'h2' => $this->header], [
            ['of' => 'הביטוח הלאומי', 'language' => 'ar', 'phrase' => 'مؤسسة التأمين الوطني', 'role' => 'new_text'],
        ]);
        expect(($this->refused)($looked)['מינהל הגמלאות'])->toBe(['reason' => 'shared', 'name' => 'המוסד לביטוח לאומי']);
    });

    it('refuses an answer that is exactly another name\'s Arabic, whatever the Hebrew name holds', function () {
        StudioFakes::btlProfile($this->workspace);

        // The institute answered with «הביטוח הלאומי»'s Arabic: the Hebrew name holds that name, the answer says no more.
        $this->pairs = [['find' => 'המוסד לביטוח לאומי', 'replace' => '', 'morphology' => 'he_definite_np']];
        $this->answers = [['id' => 'n1', 'find_ar' => 'التأمين الوطني', 'new_text_ar' => null]];
        $looked = ($this->lookUp)($this->library);
        expect($looked['equivalents'])->toBe([])
            ->and(($this->refused)($looked))->toBe(['המוסד לביטוח לאומי' => ['reason' => 'claimed', 'name' => 'הביטוח הלאומי']]);

        // A longer name that holds the institute's, answered with the institute's Arabic alone.
        $this->pairs = [['find' => 'מינהל הגמלאות של המוסד לביטוח לאומי', 'replace' => '', 'morphology' => 'he_prefixes']];
        $this->answers = [['id' => 'n1', 'find_ar' => 'مؤسسة التأمين الوطني', 'new_text_ar' => null]];
        $looked = ($this->lookUp)(['f' => "מינהל הגמלאות של המוסד לביטוח לאומי\nإدارة المخصصات في مؤسسة التأمين الوطني"]);
        expect(($this->refused)($looked))->toBe(['מינהל הגמלאות של המוסד לביטוח לאומי' => ['reason' => 'claimed', 'name' => 'המוסד לביטוח לאומי']]);

        // The same name, answered with more than the institute's Arabic: its own.
        $this->answers = [['id' => 'n1', 'find_ar' => 'إدارة المخصصات في مؤسسة التأمين الوطني', 'new_text_ar' => null]];
        $looked = ($this->lookUp)(['f' => "מינהל הגמלאות של המוסד לביטוח לאומי\nإدارة المخصصات في مؤسسة التأمين الوطني"]);
        expect(($this->kept)($looked))->toBe(['find: מינהל הגמלאות של המוסד לביטוח לאומי → إدارة المخصصات في مؤسسة التأمين الوطني']);
    });

    it('refuses the reverse mistake: a name given the Arabic of one that only stands beside it', function () {
        ($this->noProfile)();
        $this->pairs = [['find' => 'המוסד לביטוח לאומי', 'replace' => '', 'morphology' => 'he_definite_np']];
        $this->answers = [['id' => 'n1', 'find_ar' => 'إدارة المخصصات', 'new_text_ar' => null]];

        $looked = ($this->lookUp)($this->library);

        expect($looked['equivalents'])->toBe([])
            ->and(($this->refused)($looked))->toBe(['המוסד לביטוח לאומי' => ['reason' => 'printed_alone', 'forms' => 3]]);
    });

    it('never proposes another name\'s Arabic for the new name', function () {
        StudioFakes::btlProfile($this->workspace);
        $this->pairs = [['find' => 'מינהל הגמלאות', 'replace' => 'מינהל הקצבאות', 'morphology' => 'he_prefixes']];
        $this->answers = [['id' => 'n1', 'find_ar' => 'إدارة المخصصات', 'new_text_ar' => 'مؤسسة التأمين الوطني']];

        $looked = ($this->lookUp)(['h1' => $this->header, 'h2' => $this->header]);

        expect(($this->kept)($looked))->toBe(['find: מינהל הגמלאות → إدارة المخصصات'])
            ->and($looked['trace']['answers'][0]['new_text_refused'])->toBe(['reason' => 'claimed', 'name' => 'המוסד לביטוח לאומי']);
    });

    it('refuses an Arabic two names asked together share, where nothing tells whose it is, and never two spellings of one name', function () {
        ($this->noProfile)();
        $looked = ($this->lookUp)(['h1' => $this->header, 'h2' => $this->header]);

        expect($looked['equivalents'])->toBe([])
            ->and(($this->refused)($looked))->toBe([
                'המוסד לביטוח לאומי' => ['reason' => 'shared', 'name' => 'מינהל הגמלאות'],
                'מינהל הגמלאות' => ['reason' => 'shared', 'name' => 'המוסד לביטוח לאומי'],
            ]);

        // «מינהל» and «מנהל»: one name, its one Arabic.
        $this->pairs = [
            ['find' => 'מינהל הגמלאות', 'replace' => '', 'morphology' => 'he_prefixes'],
            ['find' => 'מנהל הגמלאות', 'replace' => '', 'morphology' => 'he_prefixes'],
        ];
        $this->answers = [
            ['id' => 'n1', 'find_ar' => 'إدارة المخصصات', 'new_text_ar' => null],
            ['id' => 'n2', 'find_ar' => 'إدارة المخصصات', 'new_text_ar' => null],
        ];
        $looked = ($this->lookUp)(['h1' => $this->header, 'h2' => $this->header, 'v' => "מנהל הגמלאות\nإدارة المخصصات"]);
        expect(($this->kept)($looked))->toBe(['find: מינהל הגמלאות → إدارة المخصصات', 'find: מנהל הגמלאות → إدارة المخصصات']);
    });

    it('reads ة and ه as one in its guards', function () {
        StudioFakes::btlProfile($this->workspace);
        $this->pairs = [['find' => 'מינהל הגמלאות', 'replace' => '', 'morphology' => 'he_prefixes']];
        // The institute's Arabic written with ه: still the institute's.
        $this->answers = [['id' => 'n1', 'find_ar' => 'مؤسسه التأمين الوطني', 'new_text_ar' => null]];
        $header = str_replace('مؤسسة', 'مؤسسه', $this->header);

        $looked = ($this->lookUp)(['h1' => $header, 'h2' => $header]);

        expect(($this->refused)($looked))->toBe(['מינהל הגמלאות' => ['reason' => 'claimed', 'name' => 'המוסד לביטוח לאומי']]);
    });

    it('takes a name without its article for the same name: the Arabic the profile gives it is its own', function () {
        StudioFakes::btlProfile($this->workspace);
        // «ביטוח לאומי» is «הביטוח הלאומי», its letters in front aside.
        $this->pairs = [['find' => 'ביטוח לאומי', 'replace' => '', 'morphology' => 'he_prefixes']];
        $this->answers = [['id' => 'n1', 'find_ar' => 'التأمين الوطني', 'new_text_ar' => null]];

        $looked = ($this->lookUp)(['f' => "דמי ביטוח לאומי\nرسوم التأمين الوطني", 'g' => "ביטוח לאומי לכל תושב\nالتأمين الوطني لكل مقيم"]);

        expect(($this->kept)($looked))->toBe(['find: ביטוח לאומי → التأمين الوطني'])
            ->and(($this->refused)($looked))->toBe(['ביטוח לאומי' => null]);
    });

    it('counts a Hebrew form whose only Arabic is its letterhead, as many of the forms on 404 are', function () {
        ($this->noProfile)();
        // The review's repro (October 24): the fixture's forms with a Hebrew body, their Arabic under a tenth of their
        // letters - Hebrew forms, never bilingual.
        $body = "\n" . str_repeat('יש למלא את כל הפרטים בטופס זה. ', 20);
        $this->pairs = [['find' => 'מינהל הגמלאות', 'replace' => '', 'morphology' => 'he_prefixes']];
        $this->answers = [['id' => 'n1', 'find_ar' => 'مؤسسة التأمين الوطني', 'new_text_ar' => null]];

        $looked = ($this->lookUp)(['h1' => $this->header . $body, 'h2' => $this->header . $body, 'a1' => $this->alone . $body, 'a2' => $this->alone . $body, 'a3' => $this->alone . $body]);

        expect($looked['equivalents'])->toBe([])
            ->and(($this->refused)($looked))->toBe(['מינהל הגמלאות' => ['reason' => 'printed_apart', 'forms' => 3]])
            ->and($looked['trace']['answers'][0]['library'])->toBe(['together' => 2, 'apart' => 3, 'alone' => 0]);
    });

    it('takes a name and itself without its yod for one name, never without its vav', function () {
        $profile = app(\App\Service\Studio\StudioProfile::class);
        $lookup = app(StudioArabicLookup::class);
        $profile->put($this->workspace, ['equivalents' => [['he' => 'רשות המסים', 'ar' => 'سلطة الضرائب']]]);

        // «רשת» is not «רשות»: the authority's Arabic is not another name's own.
        expect($lookup->claimedInProfile($this->workspace->id, 'רשת המסים', 'سلطة الضرائب'))->toBe(['reason' => 'claimed', 'name' => 'רשות המסים'])
            ->and($lookup->claimedInProfile($this->workspace->id, 'רשות המסים', 'سلطة الضرائب'))->toBeNull();
    });

    it('takes two spellings of a name for one name: the Arabic the profile gives it is its own', function () {
        StudioFakes::btlProfile($this->workspace);
        // «הבטוח הלאומי», as a form may write it without its yod, is «הביטוח הלאומי».
        $this->pairs = [['find' => 'הבטוח הלאומי', 'replace' => '', 'morphology' => 'he_definite_np']];
        $this->answers = [['id' => 'n1', 'find_ar' => 'التأمين الوطني', 'new_text_ar' => null]];

        $looked = ($this->lookUp)(['f' => "פנו אל הבטוח הלאומי בכל שאלה\nراجعوا التأمين الوطني في كل سؤال"]);

        expect(($this->kept)($looked))->toBe(['find: הבטוח הלאומי → التأمين الوطني']);
    });

    it('counts forms with Hebrew text: a form\'s code under an Arabic form is none, and no Hebrew name left out', function () {
        ($this->noProfile)();
        $this->pairs = [['find' => 'מענק לידה', 'replace' => '', 'morphology' => 'he_prefixes']];
        $this->answers = [['id' => 'n1', 'find_ar' => 'منحة الولادة', 'new_text_ar' => null]];
        $both = "מענק לידה - הסבר על הזכאות למענק\nمنحة الولادة - شرح عن الاستحقاق للمنحة";
        // Arabic forms, each with the form's Hebrew code under it: no Hebrew text.
        $coded = 'طلب منحة الولادة للأم العاملة. בל/360';

        $looked = ($this->lookUp)(['b' => $both, 'c1' => $coded, 'c2' => $coded, 'c3' => $coded]);

        expect(($this->kept)($looked))->toBe(['find: מענק לידה → منحة الولادة'])
            ->and($looked['trace']['answers'][0]['library'])->toBe(['together' => 1, 'apart' => 0, 'alone' => 0]);
    });

    it('gives a query\'s own Arabic to the lookup as known: a phrase added beside it never takes it', function () {
        ($this->noProfile)();
        ($this->upload)(['h1.pdf' => $this->header, 'h2.pdf' => $this->header]);
        StudioArabicLookup::switchTo(true, 'test');
        StudioFakes::llm(fn (ScriptedCompleter $call) => ['names' => [['id' => 'n1', 'find_ar' => 'مؤسسة التأمين الوطني', 'new_text_ar' => null]]]);
        $query = StudioFakes::dsl(['all' => [
            StudioFakes::phrase('המוסד לביטוח לאומי', 'he_definite_np') + ['equivalents' => [['language' => 'ar', 'phrase' => 'مؤسسة التأمين الوطني']]],
            StudioFakes::phrase('מינהל הגמלאות'),
        ]]);

        $answer = $this->postJson(route('studio.query', $this->workspace), ['query' => $query, 'arabic_for' => ['מינהל הגמלאות']])->assertOk()->json();

        expect($answer['query']['all'][1])->not->toHaveKey('equivalents')
            ->and($answer['query']['all'][0]['equivalents'][0]['phrase'])->toBe('مؤسسة التأمين الوطني');
    });

    it('says why a name was refused when it is tried', function () {
        ($this->upload)(['h1.pdf' => $this->header, 'h2.pdf' => $this->header, 'a1.pdf' => $this->alone, 'a2.pdf' => $this->alone, 'a3.pdf' => $this->alone]);
        StudioFakes::llm(fn (ScriptedCompleter $call) => ['names' => $this->answers]);

        Artisan::call('studio:arabic-lookup', ['--try' => $this->workspace->id, '--name' => ['המוסד לביטוח לאומי=>הביטוח הלאומי', 'מינהל הגמלאות']]);
        $output = Artisan::output();

        expect($output)->toContain('המוסד לביטוח לאומי → مؤسسة التأمين الوطني: kept, printed beside it in 5 forms · new name proposed: التأمين الوطني (the library: 5 together, the Arabic without the name in 0, the name without it in 0)')
            ->toContain('מינהל הגמלאות → مؤسسة التأمين الوطني: dropped - also printed in 3 forms with Hebrew text that do not print the Hebrew name');

        StudioFakes::btlProfile($this->workspace);
        $this->answers = [['id' => 'n1', 'find_ar' => 'مؤسسة التأمين الوطني', 'new_text_ar' => null]];
        Artisan::call('studio:arabic-lookup', ['--try' => $this->workspace->id, '--name' => ['מינהל הגמלאות']]);
        expect(Artisan::output())->toContain('מינהל הגמלאות → مؤسسة التأمين الوطني: dropped - it holds the Arabic of «המוסד לביטוח לאומי»');

        $this->answers = [['id' => 'n1', 'find_ar' => 'إدارة المخصصات', 'new_text_ar' => null]];
        ($this->noProfile)();
        Artisan::call('studio:arabic-lookup', ['--try' => $this->workspace->id, '--name' => ['המוסד לביטוח לאומי']]);
        expect(Artisan::output())->toContain('המוסד לביטוח לאומי → إدارة المخصصات: dropped - the Hebrew name is printed without it in 3 forms with Arabic');
    });

    it('keeps a name printed everywhere beside its Arabic, though some forms print the name without it (404, October 24)', function () {
        // B's --try on 404 after the release: the institute beside its own Arabic in 112 forms and
        // without it in 22 was dropped as printed alone - beyond a tenth, within a quarter.
        $apart = fn (int $together, int $apart, int $alone) => (new ReflectionMethod(StudioArabicLookup::class, 'apart'))->invoke(null, ['together' => $together, 'apart' => $apart, 'alone' => $alone]);

        expect($apart(112, 0, 22))->toBeNull()
            ->and($apart(112, 0, 28))->toBeNull()
            ->and($apart(112, 0, 29))->toBe(['reason' => 'printed_alone', 'forms' => 29])
            // «מינהל הגמלאות» answered with the institute's: its Arabic printed apart, a tenth.
            ->and($apart(76, 36, 18))->toBe(['reason' => 'printed_apart', 'forms' => 36])
            ->and($apart(112, 12, 0))->toBe(['reason' => 'printed_apart', 'forms' => 12])
            // The institute answered with its administration's Arabic: printed alone, past a quarter.
            ->and($apart(94, 0, 40))->toBe(['reason' => 'printed_alone', 'forms' => 40])
            // «משרד הביטחון» and its own: kept; and a slip of the text, on a few forms.
            ->and($apart(24, 1, 2))->toBeNull()
            ->and($apart(2, 0, 3))->toBe(['reason' => 'printed_alone', 'forms' => 3]);

        // Through a lookup: twelve forms print the institute beside its Arabic, three with other Arabic print it alone.
        ($this->noProfile)();
        $this->pairs = [['find' => 'המוסד לביטוח לאומי', 'replace' => '', 'morphology' => 'he_definite_np']];
        $this->answers = [['id' => 'n1', 'find_ar' => 'مؤسسة التأمين الوطني', 'new_text_ar' => null]];
        $texts = [];
        foreach (range(1, 12) as $form) {
            $texts["t{$form}"] = $this->alone;
        }
        foreach (range(1, 3) as $form) {
            $texts["o{$form}"] = "המוסד לביטוח לאומי\nבקשה לקצבת זקנה\nطلب مخصصات الشيخوخة";
        }
        $looked = ($this->lookUp)($texts);

        expect(($this->kept)($looked))->toBe(['find: המוסד לביטוח לאומי → مؤسسة التأمين الوطني'])
            ->and($looked['trace']['answers'][0]['library'])->toBe(['together' => 12, 'apart' => 0, 'alone' => 3]);
    });

    /*
     * The trade-off, pinned (the review of 5ed214f7d): where two names are printed
     * together on nearly every form - an administration under its institute's
     * header - an Arabic printed with both is as much one's as the other's, and
     * the counts are the same whichever it is. Within a quarter they keep it, so
     * the institute keeps its own; the administration given the institute's is
     * refused only by the profile (`claimed`) or by being asked with the
     * institute (`shared`). Hence the lookup is switched on only where each
     * studio workspace's profile gives its letterhead names' Arabic.
     */
    it('leaves it to the profile, or to the other name asked with it, to tell two names printed together apart', function () {
        $apart = fn (int $together, int $apart, int $alone) => (new ReflectionMethod(StudioArabicLookup::class, 'apart'))->invoke(null, ['together' => $together, 'apart' => $apart, 'alone' => $alone]);
        // A library of the administration's own forms: the institute's Arabic beside it in 76, without it in up to 7, the administration without it in 18.
        foreach (range(0, 7) as $without) {
            expect($apart(76, $without, 18))->toBeNull("76, {$without}, 18");
        }
        // A tenth would have refused it there: the counts decide only past a quarter.
        expect($apart(76, 0, 20))->toBe(['reason' => 'printed_alone', 'forms' => 20]);

        // The same shape through a lookup: the header on every form, a fifth of them with the administration's Arabic line alone.
        $only = "המוסד לביטוח לאומי\nמינהל הגמלאות\nإدارة المخصصات\nבקשה לקצבה";
        $texts = [];
        foreach (range(1, 16) as $form) {
            $texts["h{$form}"] = $this->header;
        }
        foreach (range(1, 4) as $form) {
            $texts["m{$form}"] = $only;
        }
        $this->pairs = [['find' => 'מינהל הגמלאות', 'replace' => '', 'morphology' => 'he_prefixes']];
        $this->answers = [['id' => 'n1', 'find_ar' => 'مؤسسة التأمين الوطني', 'new_text_ar' => null]];

        // No profile: the counts cannot tell, and it is kept - the case a profile is needed for.
        ($this->noProfile)();
        $looked = ($this->lookUp)($texts);
        expect(($this->kept)($looked))->toBe(['find: מינהל הגמלאות → مؤسسة التأمين الوطني'])
            ->and($looked['trace']['answers'][0]['library'])->toBe(['together' => 16, 'apart' => 0, 'alone' => 4]);

        // Asked with the institute, which gets the same answer: neither is told it is theirs.
        $this->pairs = [
            ['find' => 'המוסד לביטוח לאומי', 'replace' => '', 'morphology' => 'he_definite_np'],
            ['find' => 'מינהל הגמלאות', 'replace' => '', 'morphology' => 'he_prefixes'],
        ];
        $this->answers = [
            ['id' => 'n1', 'find_ar' => 'مؤسسة التأمين الوطني', 'new_text_ar' => null],
            ['id' => 'n2', 'find_ar' => 'مؤسسة التأمين الوطني', 'new_text_ar' => null],
        ];
        $looked = ($this->lookUp)($texts);
        expect(($this->kept)($looked))->toBe([])
            ->and(($this->refused)($looked))->toBe([
                'המוסד לביטוח לאומי' => ['reason' => 'shared', 'name' => 'מינהל הגמלאות'],
                'מינהל הגמלאות' => ['reason' => 'shared', 'name' => 'המוסד לביטוח לאומי'],
            ]);

        // With the profile giving the institute's Arabic: the administration is never given it.
        StudioFakes::btlProfile($this->workspace);
        $this->pairs = [['find' => 'מינהל הגמלאות', 'replace' => '', 'morphology' => 'he_prefixes']];
        $this->answers = [['id' => 'n1', 'find_ar' => 'مؤسسة التأمين الوطني', 'new_text_ar' => null]];
        $looked = ($this->lookUp)($texts);
        expect(($this->kept)($looked))->toBe([])
            ->and(($this->refused)($looked))->toBe(['מינהל הגמלאות' => ['reason' => 'claimed', 'name' => 'המוסד לביטוח לאומי']]);
    });

    it('keeps a name in standard Arabic letters, never the presentation forms a PDF stores it in (404, October 24)', function () {
        // «משרד הביטחון → وزارة اﻟﺪﻓﺎع», copied off the forms' text: ﻟ ﺪ ﻓ ﺎ are presentation forms.
        $stored = "وزارة ا\u{FEDF}\u{FEAA}\u{FED3}\u{FE8E}ع";
        ($this->noProfile)();
        $this->pairs = [['find' => 'משרד הביטחון', 'replace' => 'משרד הביטחון והמילואים', 'morphology' => 'he_definite_np']];
        $this->answers = [['id' => 'n1', 'find_ar' => $stored, 'new_text_ar' => "وزارة ا\u{FEDF}\u{FEAA}\u{FED3}\u{FE8E}ع والاحتياط"]];
        $form = "משרד הביטחון\n{$stored}\nבקשה להחזר הוצאות";

        $looked = ($this->lookUp)(['d1' => $form, 'd2' => $form, 'd3' => $form]);

        expect(($this->kept)($looked))->toBe(['find: משרד הביטחון → وزارة الدفاع', 'new_text: משרד הביטחון והמילואים → وزارة الدفاع والاحتياط'])
            ->and($looked['trace']['answers'][0])->toMatchArray(['find_ar' => 'وزارة الدفاع', 'new_text_ar' => 'وزارة الدفاع والاحتياط', 'kept' => true, 'forms' => 3])
            // Everything kept and said of it in standard letters; only the model's raw answer is as it wrote it.
            ->and(json_encode([$looked['equivalents'], $looked['trace']['kept'], $looked['trace']['answers']], JSON_UNESCAPED_UNICODE))->not->toMatch('/[\x{FB50}-\x{FDFF}\x{FE70}-\x{FEFC}]/u')
            ->and($looked['trace']['raw_response'])->toContain($stored)
            ->and(\App\Service\Studio\StudioArabic::standard("ﻣﺆﺳﺴﺔ التأمين الوطني"))->toBe('مؤسسة التأمين الوطني');

        // Its spelling as it is: only the presentation forms change, never a mark or a hamza. A shadda
        // before its fatha, and a hamza written apart from its alef, are what normalizing the whole
        // text would change (reordered; joined into «أ»).
        $marks = "س\u{0651}\u{064E}ة ا\u{0654}";
        expect(\Normalizer::normalize($marks, \Normalizer::FORM_KC))->not->toBe($marks)
            ->and(\App\Service\Studio\StudioArabic::standard("ﻣﺆﺳﺴﺔ {$marks}"))->toBe("مؤسسة {$marks}");
    });
});
