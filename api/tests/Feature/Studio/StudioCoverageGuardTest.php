<?php

use App\Models\Studio\StudioChatMessage;
use App\Service\Studio\StudioCoverage;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\ScriptedCompleter;
use Tests\Helpers\StudioFakes;

/*
 * The coverage guard end to end (the long-request finding, October 23): a
 * reading that keeps one condition of six is answered with what it left out,
 * and is read again next time, never kept for the day. Off - the default -
 * the answer is as it was, to the byte.
 */
const COVERAGE_DOCUMENTS = [
    'a.pdf' => ['folder' => 'אבטלה', 'text' => 'ניתן לשלוח את הטופס בפקס או בדואר רשום.'],
    'b.pdf' => ['folder' => 'אבטלה', 'text' => 'ניתן לשלוח את הטופס בפקס או בוואטסאפ.'],
    'c.pdf' => ['folder' => 'נכות כללית', 'text' => 'ניתן לשלוח את הטופס בפקס, וגם דרך האתר האישי.'],
    'd.pdf' => ['folder' => 'כללי', 'text' => 'ניתן לשלוח את הטופס בפקס.'],
];

const COVERAGE_REQUEST = 'אילו טפסים של דמי אבטלה, דמי לידה, נכות כללית מציעים פקס או דואר רשום, בלי וואטסאפ ובלי האתר האישי?';

beforeEach(function () {
    Storage::fake();
    StudioFakes::configure();
    StudioFakes::engine(['inspect' => fn (Request $request) => StudioFakes::inspect([
        'text' => COVERAGE_DOCUMENTS[(string) $request['filename']]['text'],
        'text_excerpt' => COVERAGE_DOCUMENTS[(string) $request['filename']]['text'],
    ])]);
    [$this->user, $this->workspace] = StudioFakes::actingMember();
    $pages = 0;
    foreach (COVERAGE_DOCUMENTS as $name => $document) {
        $this->post(route('studio.documents.store', $this->workspace), [
            'files' => [UploadedFile::fake()->createWithContent($name, DocumentFixtures::pdf(++$pages))],
            'paths' => [$document['folder'] . '/' . $name],
        ], ['Accept' => 'application/json'])->assertSuccessful();
    }

    config(['studio.chat.understanding_cache' => true]);
    // The model keeps one condition of six, every time it is asked.
    $this->dropped = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [StudioFakes::phrase('בפקס')]])]);
    $this->calls = StudioFakes::llm(fn (ScriptedCompleter $call) => StudioFakes::isUnderstand($call) ? $this->dropped : throw new RuntimeException('no other model call'));
    $this->ask = function (string $message = COVERAGE_REQUEST): array {
        \Illuminate\Support\Facades\Queue::fake();
        $response = $this->postJson(route('studio.chat.store', $this->workspace), ['message' => $message])->assertStatus(202);
        app(\App\Service\Studio\StudioChat::class)->process($response->json('turn.id'));

        return ['turn' => $this->getJson(route('studio.chat.turns.show', [$this->workspace, $response->json('turn.id')]))->assertOk()->json('turn'),
            'trace' => StudioChatMessage::find($response->json('turn.id'))->trace];
    };
});

it('says what the reading left out, and reads the request again next time', function () {
    StudioCoverage::switchTo(true, 'test');

    // "בלי וואטסאפ" the reading's repair puts back on its own; the rest only the guard says.
    ['turn' => $turn, 'trace' => $trace] = ($this->ask)();
    $line = 'לא נכלל בחיפוש: תיקיית "אבטלה", "דמי לידה", תיקיית "נכות כללית", "דואר רשום", בלי "האתר האישי".';
    expect($turn['result']['kind'])->toBe('question')
        ->and($turn['result']['not_searched_he'])->toBe($line)
        ->and($turn['result']['answer_he'])->toEndWith('ואינם מזכירים "וואטסאפ". ' . $line)
        ->and($turn['result']['not_searched'])->toBe([
            ['kind' => 'folder', 'text' => 'אבטלה'], ['kind' => 'listed', 'text' => 'דמי לידה'], ['kind' => 'folder', 'text' => 'נכות כללית'],
            ['kind' => 'term', 'text' => 'דואר רשום'], ['kind' => 'without', 'text' => 'האתר האישי'],
        ])
        ->and($trace['coverage']['not_searched'])->toBe($turn['result']['not_searched']);

    // A reading nothing repairs, that left out a folder and a way of sending: said, and never kept.
    $asked = 'אילו טפסים בתיקיית אבטלה מציעים פקס או דואר רשום?';
    $calls = count($this->calls);
    ['turn' => $turn, 'trace' => $trace] = ($this->ask)($asked);
    ($this->ask)($asked);
    expect($turn['result']['not_searched_he'])->toBe('לא נכלל בחיפוש: תיקיית "אבטלה", "דואר רשום".')
        ->and($trace)->not->toHaveKey('repaired')
        ->and($this->calls)->toHaveCount($calls + 2);

    // A reading that searches what the request names says nothing more, and is kept.
    $this->dropped = StudioFakes::understood('question', ['query' => StudioFakes::dsl(
        ['any' => [StudioFakes::phrase('בפקס'), StudioFakes::phrase('בדואר רשום')]],
        ['folders' => ['אבטלה']],
    )]);
    ['turn' => $turn] = ($this->ask)($asked);
    ($this->ask)($asked);
    expect($turn['result'])->not->toHaveKey('not_searched')
        ->and($turn['result']['count'])->toBe(2)
        ->and($this->calls)->toHaveCount($calls + 3);
});

it('changes nothing while it is off', function () {
    // The answers below are compared to the byte, signed thumbnail links included, whose expiry is read off the
    // clock: a second ticking over between two answers is not a change.
    $this->freezeTime();
    $asked = 'אילו טפסים בתיקיית אבטלה מציעים פקס או דואר רשום?';
    ['turn' => $off, 'trace' => $trace] = ($this->ask)($asked);

    expect($off['result'])->not->toHaveKey('not_searched')->not->toHaveKey('not_searched_he')
        ->and($off['result']['answer_he'])->not->toContain('לא נכלל')
        ->and($trace)->not->toHaveKey('coverage');

    // Kept as before: the second time the model is not asked.
    ['turn' => $kept] = ($this->ask)($asked);
    expect($this->calls)->toHaveCount(1);

    // On, the reading kept while it was off is answered with what it left out; less the line, the same answer, to the byte.
    StudioCoverage::switchTo(true, 'test');
    ['turn' => $on] = ($this->ask)($asked);
    $line = 'לא נכלל בחיפוש: תיקיית "אבטלה", "דואר רשום".';
    $plain = static fn (array $result) => array_diff_key($result, ['id' => true, 'created_at' => true]);
    $less = $on['result'];
    unset($less['not_searched'], $less['not_searched_he']);
    $less['answer_he'] = mb_substr($less['answer_he'], 0, -mb_strlen(' ' . $line));
    $less['text_he'] = mb_substr($less['text_he'], 0, -mb_strlen(' ' . $line));
    expect($this->calls)->toHaveCount(1)
        ->and($on['result']['answer_he'])->toBe($kept['result']['answer_he'] . ' ' . $line)
        ->and($plain($less))->toBe($plain($kept['result']));
});

it('is switched, and tried, by studio:coverage-guard', function () {
    $this->artisan('studio:coverage-guard --status')->expectsOutputToContain('switch: off (never switched: off)')->assertSuccessful();
    $this->artisan('studio:coverage-guard --on')->expectsOutputToContain('switch: on (since ')->assertSuccessful();
    expect(StudioCoverage::on())->toBeTrue();

    $this->artisan('studio:coverage-guard', ['--try' => COVERAGE_REQUEST, '--workspace' => (string) $this->workspace->id])
        ->expectsOutputToContain('folder: אבטלה')
        ->expectsOutputToContain('listed: דמי לידה')
        ->expectsOutputToContain('without: האתר האישי')
        ->assertSuccessful();

    $this->artisan('studio:coverage-guard --off')->expectsOutputToContain('switch: off (since ')->assertSuccessful();
    $this->artisan('studio:coverage-guard --on --off')->assertFailed();
});
