<?php

use App\Console\Commands\Formy\TranslateProdTemplatesCommand;
use App\Jobs\Template\GenerateTemplateJob;
use App\Models\Template;
use App\Service\AI\Prompts\Form\GenerateFormPrompt;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Http;
use Symfony\Component\Console\Output\BufferedOutput;
use Tests\Support\TemplateContentFixture;

/*
 * The code that reads or writes `templates` rows outside the API takes an owned
 * slug (client/data/templates/content/<slug>.json with "origin": "formy") as
 * its file, as the API does: it never writes the row or gives the slug to a
 * new template, and it reports and scores the file, not the row's stale copy.
 */

function ownedReaderDefinition(string $slug, array $overrides = []): array
{
    return [
        'slug' => $slug,
        'name' => "טופס {$slug}",
        'short_description' => 'תיאור קצר מהקובץ',
        'description' => '<p>תיאור מהקובץ</p>',
        'types' => ['registration'],
        'industries' => ['education'],
        'related_templates' => [],
        'questions' => [],
        'structure' => [
            'language' => 'he',
            'layout_rtl' => true,
            'properties' => [['id' => 'full_name', 'type' => 'text', 'name' => 'שם מלא']],
        ],
        ...$overrides,
    ];
}

function ownedReaderRow(string $slug, array $attributes = []): Template
{
    return Template::create([
        'slug' => $slug,
        'name' => 'Stale row name',
        'short_description' => 'Stale row copy',
        'description' => 'Stale row copy',
        'structure' => ['properties' => []],
        'questions' => [],
        'industries' => [],
        'types' => [],
        'related_templates' => [],
        'publicly_listed' => true,
        ...$attributes,
    ]);
}

function ownedReaderRows(): array
{
    return Template::orderBy('id')->get()->map(fn (Template $template) => $template->getAttributes())->all();
}

function ownedReaderTranslate(array $catalog, array $options): array
{
    config(['services.openai.api_key' => 'fixture-key']);
    Http::preventStrayRequests();
    Http::fake(['https://upstream.test/templates' => Http::response($catalog)]);
    $output = new BufferedOutput();
    $status = Artisan::call('formy:translate-prod-templates', [
        '--source-url' => 'https://upstream.test/templates',
        ...$options,
    ], $output);

    return [$status, $output->fetch()];
}

function ownedReaderInventory(array $options = []): array
{
    $output = new BufferedOutput();
    expect(Artisan::call('formy:template-editorial-inventory', $options, $output))->toBe(0);

    return collect(explode("\n", trim($output->fetch())))
        ->filter()
        ->map(fn ($line) => json_decode($line, true, 512, JSON_THROW_ON_ERROR))
        ->values()
        ->all();
}

beforeEach(function () {
    $this->content = TemplateContentFixture::bind();
    // The migrations seed the repo's local catalog; each test states its own rows.
    Template::query()->delete();
});

afterEach(function () {
    $this->content->delete();
});

it('never translates or writes an owned slug, even with --force and the suffix that makes it', function () {
    $this->content->owned(ownedReaderDefinition('owned-contact'));
    ownedReaderRow('owned-contact');
    $before = ownedReaderRows();

    // An owned slug is skipped before the translation: a forced run would
    // otherwise call the model, which no fake here answers.
    [$status, $output] = ownedReaderTranslate([['slug' => 'owned-contact', 'name' => 'Contact']], [
        '--suffix' => '',
        '--force' => true,
    ]);

    expect($status)->toBe(0)
        ->and($output)->toContain('imported=0 skipped=0 owned=1 failed=0')
        ->and(ownedReaderRows())->toBe($before);
    Http::assertSentCount(1);
});

it('counts an owned slug apart from an imported row and creates no row for it', function () {
    $this->content->owned(ownedReaderDefinition('owned-he'));
    ownedReaderRow('plain-he');
    $before = ownedReaderRows();

    [$status, $output] = ownedReaderTranslate([['slug' => 'owned'], ['slug' => 'plain']], []);

    expect($status)->toBe(0)
        ->and($output)->toContain('imported=0 skipped=1 owned=1 failed=0')
        ->and(ownedReaderRows())->toBe($before)
        ->and(Template::where('slug', 'owned-he')->exists())->toBeFalse();
});

it('refuses to store a translation over an owned slug, with or without a row', function () {
    $this->content->owned(ownedReaderDefinition('owned-contact'))->owned(ownedReaderDefinition('owned-rowless'));
    ownedReaderRow('owned-contact');
    $before = ownedReaderRows();
    $command = new class () extends TranslateProdTemplatesCommand {
        public function storeFixture(array $payload): ?Template
        {
            return $this->storeTranslation($payload);
        }
    };

    expect($command->storeFixture(['slug' => 'owned-contact', 'name' => 'Translated', 'publicly_listed' => true]))->toBeNull()
        ->and($command->storeFixture(['slug' => 'owned-rowless', 'name' => 'Translated', 'publicly_listed' => true]))->toBeNull()
        ->and(ownedReaderRows())->toBe($before);
});

it('relates a generated template by the owned files and leaves owned rows and slugs alone', function () {
    Http::preventStrayRequests();
    Http::fake(['api.unsplash.com/*' => Http::response(['results' => []])]);
    config(['services.unsplash.access_key' => 'fixture-key']);
    $this->content
        ->owned(ownedReaderDefinition('owned-listed'))
        ->owned(ownedReaderDefinition('owned-with-row'))
        ->owned(ownedReaderDefinition('owned-unlisted', ['publicly_listed' => false]))
        ->owned(ownedReaderDefinition('owned-retaxed', ['industries' => ['healthcare'], 'types' => ['feedback']]));
    $plain = ownedReaderRow('plain-row', ['industries' => ['education'], 'types' => ['registration']]);
    // The rows' stale taxonomy and listing say the opposite of their files.
    ownedReaderRow('owned-with-row', ['related_templates' => ['plain-row']]);
    ownedReaderRow('owned-unlisted', ['industries' => ['education'], 'types' => ['registration']]);
    ownedReaderRow('owned-retaxed', ['industries' => ['education'], 'types' => ['registration']]);
    // A row already holds the first suffix the owned slug would get.
    ownedReaderRow('owned-listed-1', ['publicly_listed' => false]);
    $ownedRowsBefore = collect(ownedReaderRows())->filter(fn ($row) => str_starts_with($row['slug'], 'owned-'))->values()->all();
    $formPrompt = Mockery::mock(GenerateFormPrompt::class);
    $formPrompt->shouldReceive('execute')->once()->andReturn(['title' => 'Generated', 'properties' => []]);

    $job = new class ($formPrompt) extends GenerateTemplateJob {
        public function __construct(private GenerateFormPrompt $fixturePrompt)
        {
            parent::__construct('Fixture request');
        }

        protected function formPrompt(): GenerateFormPrompt
        {
            return $this->fixturePrompt;
        }

        protected function generateMetadata(): array
        {
            return [
                'title' => 'Owned Listed',
                'short_description' => 'Example',
                'detailed_description' => '<p>Example only</p>',
                'industries' => ['education'],
                'types' => ['registration'],
                'qa_content' => [],
                'image_search_query' => 'desk',
            ];
        }
    };
    $job->handle();
    $generated = $job->generatedTemplate->fresh();

    // Rows in id order, an owned row in its row's place, then an owned file
    // with no listed row; an unlisted or retaxed file drops out.
    expect($generated->related_templates)->toBe(['plain-row', 'owned-with-row', 'owned-listed'])
        ->and($generated->slug)->toBe('owned-listed-2')
        ->and($plain->fresh()->related_templates)->toBe(['owned-listed-2'])
        ->and(collect(ownedReaderRows())->filter(fn ($row) => str_starts_with($row['slug'], 'owned-') && $row['slug'] !== 'owned-listed-2')->values()->all())
        ->toBe($ownedRowsBefore);
});

it('inventories an owned template once, from its file', function () {
    $this->content
        ->owned(ownedReaderDefinition('owned-listed'), 'local_only', '2026-10-16', 1)
        ->owned(ownedReaderDefinition('owned-with-row'), 'formy_db', '2026-10-15', 2)
        ->owned(ownedReaderDefinition('owned-unlisted', ['publicly_listed' => false]), order: 3);
    $plain = ownedReaderRow('plain-row');
    $withRow = ownedReaderRow('owned-with-row', ['publicly_listed' => false]);
    $unlisted = ownedReaderRow('owned-unlisted');
    $before = ownedReaderRows();

    $records = ownedReaderInventory();

    expect(array_column($records, 'slug'))->toBe(['plain-row', 'owned-listed', 'owned-with-row', 'owned-unlisted'])
        ->and($records[0])->toBe([
            'id' => $plain->id,
            'slug' => 'plain-row',
            'publicly_listed' => true,
            'content_origin' => 'unknown',
            'replaced' => null,
            'revamped_at' => null,
            'review_status' => 'approved_standing',
            'approved_by' => 'Tomer Gal (CTO)',
            'approval' => 'approved by Tomer Gal (CTO) — standing approval, 2026-10-16',
            'factcheck_recorded' => false,
            'updated_at' => $plain->fresh()->updated_at->toISOString(),
        ])
        ->and($records[1])->toBe([
            'id' => null,
            'slug' => 'owned-listed',
            'publicly_listed' => true,
            'content_origin' => 'formy',
            'replaced' => 'local_only',
            'revamped_at' => '2026-10-16',
            'review_status' => 'approved_standing',
            'approved_by' => 'Tomer Gal (CTO)',
            'approval' => 'approved by Tomer Gal (CTO) — standing approval, 2026-10-16',
            'factcheck_recorded' => false,
            'updated_at' => null,
        ])
        ->and($records[2])->toMatchArray([
            'id' => $withRow->id,
            'publicly_listed' => true,
            'content_origin' => 'formy',
            'replaced' => 'formy_db',
            'revamped_at' => '2026-10-15',
        ])
        ->and($records[3])->toMatchArray(['id' => $unlisted->id, 'publicly_listed' => false]);

    // Listing is the file's: a listed row of an unlisted file drops out, an
    // unlisted row of a listed file stays.
    expect(array_column(ownedReaderInventory(['--public-only' => true]), 'slug'))
        ->toBe(['plain-row', 'owned-listed', 'owned-with-row'])
        ->and(ownedReaderRows())->toBe($before);
});
