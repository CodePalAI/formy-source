<?php

use App\Service\Templates\TemplateContentFiles;
use App\Service\Templates\UpstreamClaimEdits;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Sentry\ClientBuilder;
use Sentry\Event;
use Sentry\State\Hub;
use Sentry\Transport\Result;
use Sentry\Transport\ResultStatus;
use Sentry\Transport\TransportInterface;
use Tests\Support\TemplateContentFixture;

/*
 * Formy's edits to the English upstream template records the API serves
 * (resources/data/forms/templates/upstream-claim-edits.json). The records in
 * these tests are written for them; none is upstream's text.
 */

beforeEach(function () {
    $this->originalSentryHub = \Sentry\SentrySdk::getCurrentHub();
    $this->claimEditFiles = [];
});

afterEach(function () {
    \Sentry\SentrySdk::setCurrentHub($this->originalSentryHub);
    foreach ($this->claimEditFiles as $path) {
        @unlink($path);
    }
    if (isset($this->templateContent)) {
        $this->templateContent->delete();
    }
});

/** A claim edits file for one test. Uniquely named: Pest shares one process. */
function upstreamClaimEditsFile(object $test, array $data): UpstreamClaimEdits
{
    $path = tempnam(sys_get_temp_dir(), 'formy-claim-edits-');
    file_put_contents($path, json_encode(['schema' => 1, ...$data]));
    $test->claimEditFiles[] = $path;

    return new UpstreamClaimEdits($path);
}

/** A Sentry hub whose transport records events. */
function captureUpstreamClaimEvents(): ArrayObject
{
    $captured = new ArrayObject();

    $transport = new class ($captured) implements TransportInterface {
        public function __construct(private ArrayObject $captured)
        {
        }

        public function send(Event $event): Result
        {
            $this->captured[] = $event;

            return new Result(ResultStatus::success());
        }

        public function close(?int $timeout = null): Result
        {
            return new Result(ResultStatus::success());
        }
    };

    $client = (new ClientBuilder(new \Sentry\Options([
        'dsn' => 'https://public@example.test/1',
    ])))->setTransport($transport)->getClient();

    $hub = new Hub($client);
    \Sentry\SentrySdk::setCurrentHub($hub);
    // An HTTP request resolves the container's `sentry` singleton, whose
    // factory makes its own hub current; hand it this one instead.
    app()->instance('sentry', $hub);

    return $captured;
}

/** @return list<array<string, mixed>> */
function residualClaimFindings(array $findings, string $pattern): array
{
    return array_values(array_filter(
        $findings,
        fn (array $finding) => $finding['kind'] === 'residual' && $finding['pattern'] === $pattern,
    ));
}

it('keeps every edit pointed at a template the API serves from upstream', function () {
    $data = json_decode(file_get_contents(resource_path(UpstreamClaimEdits::PATH)), true, 512, JSON_THROW_ON_ERROR);
    $contentFiles = app(TemplateContentFiles::class);

    $slugs = [];
    foreach ($data['rules'] as $rule) {
        expect($rule['expected'])->not->toBeEmpty();
        foreach ($rule['expected'] as $slug => $count) {
            expect($count)->toBeInt()->toBeGreaterThan(0);
            $slugs[] = $slug;
        }
    }
    foreach ([...$data['edits'], ...$data['structure']] as $entry) {
        $slugs[] = $entry['slug'];
    }
    foreach ($data['residual'] as $residual) {
        array_push($slugs, ...array_keys($residual['allow'] ?? []));
    }

    $notServed = array_values(array_filter(array_unique($slugs), fn (string $slug) => ! $contentFiles->allowsUpstream($slug)));
    expect($notServed)->toBe([]);
    // The patterns compile and the file validates.
    expect((new UpstreamClaimEdits())->audit([]))->toBe([]);
});

it('turns each offer of a Zapier integration into the webhook integration, at any depth', function () {
    $edits = new UpstreamClaimEdits();

    $served = $edits->apply([
        'slug' => 'claims-fixture-template',
        'name' => 'Volunteer shift sign-up',
        'description' => '<p>Answers reach your team through our webhook or Zapier integration.</p>',
        'questions' => [
            ['question' => 'Can I send answers on?', 'answer' => 'Yes, through its webhook and Zapier integration.'],
            ['question' => 'Anything else?', 'answer' => 'Use webhooks or Zapier integration to start the next step.'],
        ],
    ]);
    $nested = $edits->apply([
        'slug' => 'claims-fixture-template',
        'questions' => ['questions' => [['answer' => 'Connect it with webhooks and Zapier integration.']]],
    ]);

    expect($served['description'])->toBe('<p>Answers reach your team through our webhook integration.</p>')
        ->and($served['questions'][0]['answer'])->toBe('Yes, through its webhook integration.')
        ->and($served['questions'][1]['answer'])->toBe('Use webhook integration to start the next step.')
        ->and($served['name'])->toBe('Volunteer shift sign-up')
        ->and($nested['questions']['questions'][0]['answer'])->toBe('Connect it with webhook integration.');
});

it('flags an offer of a Zapier integration in any wording, in the text and in the form', function (string $text) {
    $edits = new UpstreamClaimEdits();

    foreach ([
        ['description' => "<p>{$text}</p>"],
        ['questions' => [['question' => 'How do answers move on?', 'answer' => $text]]],
        ['structure' => ['properties' => [['id' => 'field-1', 'name' => 'Next step', 'help' => $text]]]],
    ] as $columns) {
        $findings = residualClaimFindings($edits->audit([['slug' => 'claims-fixture-template', ...$columns]]), 'zapier-app-offer');

        expect($findings)->toHaveCount(1)
            ->and($findings[0]['found'])->toBeGreaterThan(0)
            ->and(strtolower($findings[0]['excerpts'][0]))->toContain('zapier');
    }
})->with([
    'our integration' => 'Answers reach the team through our Zapier integration.',
    'plural' => 'It comes with Zapier integrations for the next step.',
    'hyphenated' => 'Send each answer on with the Zapier-integration.',
    'lower case' => 'Send each answer on with a zapier integration.',
    'integrates with' => 'The form integrates with Zapier in a few clicks.',
    'integrated directly' => 'Answers can be integrated directly with Zapier.',
    'integration through' => 'Use the integration through Zapier to reach the CRM.',
    'possessive' => "Formy's Zapier app sends each answer on.",
    'curly possessive' => 'OpnForm’s Zapier connector sends each answer on.',
    'native' => 'Its native Zapier support does the rest.',
    'add-on' => 'Install the Zapier add-on to send answers on.',
    'adverb' => 'The form integrates seamlessly with Zapier.',
    'connects to' => 'Connect the form to Zapier in a few clicks.',
    'linked' => 'Answers are linked to Zapier for the next step.',
    'via, alone' => 'Send each answer to thousands of apps via Zapier.',
    'supports' => 'It supports Zapier, so the next step starts on its own.',
    'support after' => 'Zapier support comes built in.',
    'works with' => 'It works with Zapier out of the box.',
    'such as, without webhooks' => 'It offers integration options such as Zapier and Make.',
    'Zapier possessive' => "Use Zapier's integration to send each answer on.",
    'beside webhooks, still its own' => 'It offers webhooks and a native Zapier integration.',
]);

it('passes Zapier named beside webhooks as a way to reach other tools', function (string $text) {
    $edits = new UpstreamClaimEdits();

    $findings = $edits->audit([[
        'slug' => 'claims-fixture-template',
        'description' => "<p>{$text}</p>",
        'questions' => [['question' => 'How do answers move on?', 'answer' => $text]],
    ]]);

    expect($findings)->toBe([]);
})->with([
    'Answers can reach other tools with webhooks and Zapier, so the next step starts on its own.',
    'It connects to other tools as webhooks and Zapier, so the team sees each answer.',
    'Send each answer on through webhook or Zapier, and the record stays in one place.',
    'Send each answer on through webhooks or Zapier.',
    'Answers can move on through webhooks and Zapier, so nobody copies them by hand.',
    'Answers can move on through webhook and Zapier, so nobody copies them by hand.',
    'Answers reach other tools, including webhooks and Zapier. This keeps the list current.',
    'Connect it with webhook and Zapier to reach the CRM.',
    'It works with other tools, as webhook and Zapier, so the next step starts on its own.',
    'Answers move on using webhooks or Zapier.',
    'Answers move on through webhooks or Zapier makes it simple to follow up.',
    'It integrates with webhooks and Zapier, so the next step starts on its own.',
    'Integrate the form with other tools, such as webhooks and Zapier, to start the next step.',
    'Zapier and webhooks send each answer on.',
    'It integrates with Zapier and webhooks, so the next step starts on its own.',
    'It integrates with Zapier, webhooks and Make, so the next step starts on its own.',
    'It provides integrations with various tools such as webhooks and Zapier for seamless integration with other systems.',
]);

it('flags payments in the form, analytics and uploads without their plan, in other words', function (string $id, string $text) {
    $findings = residualClaimFindings((new UpstreamClaimEdits())->audit([[
        'slug' => 'claims-fixture-template',
        'questions' => [['question' => 'What does the form do?', 'answer' => $text]],
    ]]), $id);

    expect($findings)->toHaveCount(1);
})->with([
    'make payments' => ['payment-integration', 'Clients can make payments in a single step.'],
    'collects payments' => ['payment-integration', 'It collects payments in advance.'],
    'payment system' => ['payment-integration', 'A secure payment system keeps each card safe.'],
    'payment option' => ['payment-integration', 'Clients get a convenient, integrated payment option.'],
    'payment handling' => ['payment-integration', 'It ensures secure payment handling.'],
    'analytics' => ['analytics', 'Robust analytics show every trend.'],
    'analytics listed' => ['analytics', 'It includes notifications and analytics.'],
    'uploads' => ['builder-uploads', 'It adds optional file uploads to the form.'],
]);

it('passes a payment question, analytics software and an upload that names its plan', function (string $text) {
    expect((new UpstreamClaimEdits())->audit([[
        'slug' => 'claims-fixture-template',
        'description' => "<p>{$text}</p>",
        'questions' => [['question' => 'What does the form do?', 'answer' => $text]],
    ]]))->toBe([]);
})->with([
    'Choose a payment method: cash, check or bank transfer.',
    'It reduces time spent on manual payments.',
    "The form doesn't collect payment for now: payment is completed outside the form.",
    'Send each answer to your CRM or analytics software.',
    'It features optional file uploads (available from Lite).',
    'עקבו אחרי ההמרה עם <a href="/features/form-analytics">אנליטיקת טפסים</a> (ממסלול בייסיק).',
]);

it('counts each edit against the file, edits what still matches, and reports the rest', function () {
    $edits = upstreamClaimEditsFile($this, [
        'rules' => [['id' => 'old-offer', 'pattern' => '\\bold offer\\b', 'replace' => 'plain words', 'expected' => ['first-template' => 2]]],
        'edits' => [['slug' => 'first-template', 'find' => 'An exact sentence.', 'replace' => 'An edited sentence.', 'expected' => 1]],
        'structure' => [
            ['slug' => 'first-template', 'set' => ['save_for_later' => false]],
            ['slug' => 'first-template', 'property' => 'field-1', 'set' => ['name' => 'Follow-up note']],
        ],
        'residual' => [['id' => 'offer', 'patterns' => ['\\bold offer\\b'], 'allow' => []]],
    ]);
    $matching = [
        'slug' => 'first-template',
        'description' => 'One old offer. An exact sentence.',
        'questions' => [['answer' => 'Another old offer.']],
        'structure' => ['properties' => [['id' => 'field-1', 'name' => 'Card number']]],
    ];
    $reworded = [
        'slug' => 'first-template',
        'description' => 'One old offer. A reworded sentence.',
        'structure' => ['properties' => [['id' => 'field-2', 'name' => 'Card number']]],
    ];

    expect($edits->audit([$matching]))->toBe([]);
    expect($edits->apply($matching))->toMatchArray([
        'description' => 'One plain words. An edited sentence.',
        'questions' => [['answer' => 'Another plain words.']],
        'structure' => ['properties' => [['id' => 'field-1', 'name' => 'Follow-up note']], 'save_for_later' => false],
    ]);

    expect($edits->audit([$reworded]))->toBe([
        ['kind' => 'count', 'slug' => 'first-template', 'edit' => 'old-offer', 'expected' => 2, 'found' => 1],
        ['kind' => 'count', 'slug' => 'first-template', 'edit' => 'edits[0]', 'expected' => 1, 'found' => 0],
        ['kind' => 'count', 'slug' => 'first-template', 'edit' => 'structure[1]', 'expected' => 1, 'found' => 0],
    ]);
    // A record the file doesn't expect the rule in still loses the offer, and is counted.
    expect($edits->audit([['slug' => 'new-template', 'description' => 'An old offer.']]))->toBe([
        ['kind' => 'count', 'slug' => 'new-template', 'edit' => 'old-offer', 'expected' => 0, 'found' => 1],
    ]);
    expect($edits->apply(['slug' => 'new-template', 'description' => 'An old offer.'])['description'])->toBe('An plain words.');
});

it('allows a residual match only as often as the file lets a record keep it', function () {
    $edits = upstreamClaimEditsFile($this, [
        'residual' => [['id' => 'uploads', 'patterns' => ['\\bfile\\s+uploads?\\b'], 'allow' => ['first-template' => 1]]],
    ]);

    expect($edits->audit([['slug' => 'first-template', 'description' => 'An optional file upload field.']]))->toBe([]);
    expect($edits->audit([['slug' => 'first-template', 'description' => 'An optional file upload field, and file uploads for all.']]))
        ->toBe([[
            'kind' => 'residual', 'slug' => 'first-template', 'pattern' => 'uploads', 'allowed' => 1, 'found' => 2,
            'excerpts' => ['description: An optional file upload field, and file uploads for all.', 'description: An optional file upload field, and file uploads for all.'],
        ]]);
    expect($edits->audit([['slug' => 'second-template', 'description' => 'An optional file upload field.']]))
        ->toHaveCount(1);
});

it('refuses a file it cannot read as written, and serves the record as upstream wrote it', function (array $data, string $message) {
    $edits = upstreamClaimEditsFile($this, $data);
    $record = ['slug' => 'first-template', 'description' => 'Answers move on through our webhook or Zapier integration.'];

    expect(fn () => $edits->audit([$record]))->toThrow(UnexpectedValueException::class, $message)
        ->and($edits->apply($record))->toBe($record);
})->with([
    'an edit with no find' => [['edits' => [['slug' => 'first-template', 'find' => '', 'replace' => 'x']]], 'needs a find and a replace'],
    'a structure change that sets nothing' => [['structure' => [['slug' => 'first-template', 'set' => []]]], 'sets nothing'],
    'a structure change that names no property' => [['structure' => [['slug' => 'first-template', 'property' => null, 'set' => ['name' => 'x']]]], 'names no property'],
    'a rule whose replace is not literal' => [['rules' => [['id' => 'backref', 'pattern' => '(price)', 'replace' => '$1 label']]], 'needs a literal replace'],
    'a pattern that does not compile' => [['residual' => [['id' => 'broken', 'patterns' => ['(unclosed']]]], 'Invalid upstream claim pattern'],
    'an edit with no template' => [['edits' => [['find' => 'webhook', 'replace' => 'hook']]], 'names no template'],
    'a structure change with no template' => [['structure' => [['set' => ['save_for_later' => false]]]], 'names no template'],
    'a rule with no id' => [['rules' => [['pattern' => 'webhook', 'replace' => 'hook']]], 'needs an id'],
    'an edit whose template is empty' => [['edits' => [['slug' => '', 'find' => 'webhook', 'replace' => 'hook']]], 'names no template'],
    'a structure change whose template is empty' => [['structure' => [['slug' => '', 'set' => ['save_for_later' => false]]]], 'names no template'],
    'a residual entry with no id' => [['residual' => [['patterns' => ['Zapier']]]], 'needs an id and patterns'],
]);

it('serves the upstream records unedited, and reports once per refresh, when it cannot read the file', function (?string $contents) {
    config([
        'app.self_hosted' => true,
        'opnform.show_official_templates' => true,
    ]);
    app()->setLocale('en');
    Cache::forget('prod_templates');
    Cache::forget('illuminate:cache:flexible:created:prod_templates');
    $this->templateContent = TemplateContentFixture::bind()->overlay('steady-template');
    $path = tempnam(sys_get_temp_dir(), 'formy-claim-edits-');
    $this->claimEditFiles[] = $path;
    if ($contents === null) {
        unlink($path);
    } else {
        file_put_contents($path, $contents);
    }
    app()->instance(UpstreamClaimEdits::class, new UpstreamClaimEdits($path));
    Http::fake([
        'https://api.opnform.com/templates' => Http::response([
            ['slug' => 'steady-template', 'name' => 'Steady', 'description' => 'Answers move on through our webhook or Zapier integration.'],
        ]),
    ]);
    $events = captureUpstreamClaimEvents();

    $this->getJson(route('templates.show', 'steady-template'))
        ->assertSuccessful()
        ->assertJsonPath('description', 'Answers move on through our webhook or Zapier integration.');
    $this->getJson(route('templates.index'))
        ->assertSuccessful()
        ->assertJsonFragment(['slug' => 'steady-template']);

    Http::assertSentCount(1);
    // The refresh's audit reports the file once; the requests report nothing.
    expect($events)->toHaveCount(1);
})->with([
    'a missing file' => [null],
    'a file that is not JSON' => ['{"schema": 1, "rules": ['],
    'a schema it does not know' => ['{"schema": 2}'],
]);

it('serves the edited records and reports drift to Sentry once per catalog refresh', function () {
    config([
        'app.self_hosted' => true,
        'opnform.show_official_templates' => true,
    ]);
    app()->setLocale('en');
    Cache::forget('prod_templates');
    Cache::forget('illuminate:cache:flexible:created:prod_templates');
    $this->templateContent = TemplateContentFixture::bind()->overlay('steady-template', 'drifted-template');
    app()->instance(UpstreamClaimEdits::class, upstreamClaimEditsFile($this, [
        'rules' => [[
            'id' => 'zapier-app-offer',
            'pattern' => '\\bwebhooks? (?:or|and) Zapier integration\\b',
            'replace' => 'webhook integration',
            'expected' => ['steady-template' => 1, 'drifted-template' => 1],
        ]],
        'residual' => [['id' => 'zapier-app-offer', 'patterns' => ['\\bZapier[\\s-]+integrations?\\b'], 'allow' => []]],
    ]));
    Http::fake([
        'https://api.opnform.com/templates' => Http::response([
            ['slug' => 'steady-template', 'name' => 'Steady', 'description' => 'Answers move on through our webhook or Zapier integration.'],
            ['slug' => 'drifted-template', 'name' => 'Drifted', 'description' => 'Answers move on through our Zapier integration.'],
            // No content file: never served, so never read.
            ['slug' => 'unserved-template', 'name' => 'Unserved', 'description' => 'Our Zapier integration.'],
        ]),
    ]);
    $events = captureUpstreamClaimEvents();

    $this->getJson(route('templates.show', 'steady-template'))
        ->assertSuccessful()
        ->assertJsonPath('description', 'Answers move on through our webhook integration.');

    expect($events)->toHaveCount(2);
    $byKind = collect(iterator_to_array($events))->keyBy(fn (Event $event) => $event->getFingerprint()[1]);
    expect($byKind->keys()->sort()->values()->all())->toBe(['count', 'residual']);
    foreach ($byKind as $kind => $event) {
        expect($event->getFingerprint())->toBe(['upstream-template-claims', $kind])
            ->and($event->getTags())->toMatchArray(['upstream_template_claims' => $kind])
            ->and($event->getExceptions()[0]->getType())->toBe(\App\Service\Templates\UpstreamClaimsDrifted::class);
        $context = $event->getContexts()['upstream_template_claims'];
        expect($context['total'])->toBe(1)
            ->and(array_column($context['findings'], 'slug'))->toBe(['drifted-template']);
    }
    expect($byKind['count']->getContexts()['upstream_template_claims']['findings'][0])
        ->toMatchArray(['edit' => 'zapier-app-offer', 'expected' => 1, 'found' => 0]);
    expect($byKind['residual']->getContexts()['upstream_template_claims']['findings'][0]['excerpts'])
        ->toBe(['description: Answers move on through our Zapier integration.']);

    // Still served, from the cache: no new fetch and no new event.
    $this->getJson(route('templates.show', 'drifted-template'))
        ->assertSuccessful()
        ->assertJsonPath('description', 'Answers move on through our Zapier integration.');
    $this->getJson(route('templates.index'))->assertSuccessful();
    Http::assertSentCount(1);
    expect($events)->toHaveCount(2);
});

it('keeps a refresh quiet when every served record matches the file', function () {
    config([
        'app.self_hosted' => true,
        'opnform.show_official_templates' => true,
    ]);
    app()->setLocale('en');
    Cache::forget('prod_templates');
    Cache::forget('illuminate:cache:flexible:created:prod_templates');
    $this->templateContent = TemplateContentFixture::bind()->overlay('steady-template');
    app()->instance(UpstreamClaimEdits::class, upstreamClaimEditsFile($this, [
        'rules' => [[
            'id' => 'zapier-app-offer',
            'pattern' => '\\bwebhooks? (?:or|and) Zapier integration\\b',
            'replace' => 'webhook integration',
            'expected' => ['steady-template' => 1],
        ]],
        'residual' => [['id' => 'zapier-app-offer', 'patterns' => ['\\bZapier[\\s-]+integrations?\\b'], 'allow' => []]],
    ]));
    Http::fake([
        'https://api.opnform.com/templates' => Http::response([
            ['slug' => 'steady-template', 'name' => 'Steady', 'description' => 'Answers move on through webhooks or Zapier integration, or through webhooks and Zapier.'],
        ]),
    ]);
    $events = captureUpstreamClaimEvents();

    $this->getJson(route('templates.index'))
        ->assertSuccessful()
        ->assertJsonFragment(['slug' => 'steady-template']);
    $this->getJson(route('templates.show', 'steady-template'))
        ->assertSuccessful()
        ->assertJsonPath('description', 'Answers move on through webhook integration, or through webhooks and Zapier.');

    expect($events)->toHaveCount(0);
});

it('reads each record for the audit as the API serves it, without OpnForm\'s links', function () {
    config([
        'app.self_hosted' => true,
        'opnform.show_official_templates' => true,
    ]);
    app()->setLocale('en');
    Cache::forget('prod_templates');
    Cache::forget('illuminate:cache:flexible:created:prod_templates');
    $this->templateContent = TemplateContentFixture::bind()->overlay('steady-template');
    app()->instance(UpstreamClaimEdits::class, upstreamClaimEditsFile($this, [
        'residual' => [['id' => 'zapier-app-offer', 'patterns' => ['\\bZapier[\\s-]+integrations?\\b'], 'allow' => []]],
    ]));
    Http::fake([
        'https://api.opnform.com/templates' => Http::response([[
            'slug' => 'steady-template',
            'name' => 'Steady',
            'structure' => [
                'redirect_url' => 'https://opnform.com/integrations/zapier-integration',
                'properties' => [['id' => 'f1', 'name' => 'Your Zapier integration']],
            ],
        ]]),
    ]);
    $events = captureUpstreamClaimEvents();

    $this->getJson(route('templates.show', 'steady-template'))
        ->assertSuccessful()
        ->assertJsonPath('structure.redirect_url', null);

    // The served form keeps one reading; the URL the API never serves is not another.
    expect($events)->toHaveCount(1);
    $finding = $events[0]->getContexts()['upstream_template_claims']['findings'][0];
    expect($finding)->toMatchArray(['slug' => 'steady-template', 'pattern' => 'zapier-app-offer', 'allowed' => 0, 'found' => 1])
        ->and($finding['excerpts'])->toBe(['structure: Your Zapier integration']);
});

it('audits the refreshes that run after a response: a stale catalog\'s and the first after a boot', function () {
    config([
        'app.self_hosted' => true,
        'opnform.show_official_templates' => true,
    ]);
    app()->setLocale('en');
    Cache::forget('prod_templates');
    Cache::forget('illuminate:cache:flexible:created:prod_templates');
    $this->templateContent = TemplateContentFixture::bind()->overlay('drifted-template');
    app()->instance(UpstreamClaimEdits::class, upstreamClaimEditsFile($this, [
        'residual' => [['id' => 'zapier-app-offer', 'patterns' => ['\\bZapier[\\s-]+integrations?\\b'], 'allow' => []]],
    ]));
    Http::fake([
        'https://api.opnform.com/templates' => Http::response([
            ['slug' => 'drifted-template', 'name' => 'Drifted', 'description' => 'Answers move on through our Zapier integration.'],
        ]),
    ]);
    $events = captureUpstreamClaimEvents();

    $this->getJson(route('templates.index'))->assertSuccessful();
    expect($events)->toHaveCount(1);

    // Stale: served at once, refreshed and audited after the response, once.
    $this->travel(3601)->seconds();
    $this->getJson(route('templates.index'))->assertSuccessful();
    $this->getJson(route('templates.index'))->assertSuccessful();
    Http::assertSentCount(2);
    expect($events)->toHaveCount(2);

    // A boot's optimize:clear: answered from the last good catalog, refreshed and audited after the response, once.
    Cache::flush();
    $this->getJson(route('templates.index'))->assertSuccessful();
    // Only the cold-start refresh sets this key; the inline path would leave it unset.
    expect(Cache::has('prod_templates:cold_start_refresh'))->toBeTrue();
    $this->getJson(route('templates.index'))->assertSuccessful();
    Http::assertSentCount(3);
    expect($events)->toHaveCount(3);
});
