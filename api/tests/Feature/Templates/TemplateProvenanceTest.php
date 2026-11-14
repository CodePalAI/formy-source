<?php

use App\Console\Commands\Formy\TranslateProdTemplatesCommand;
use App\Jobs\Template\GenerateTemplateJob;
use App\Models\Template;
use App\Service\AI\Prompts\Form\GenerateFormPrompt;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Http;
use Symfony\Component\Console\Output\BufferedOutput;
use Tests\Support\TemplateContentFixture;

beforeEach(function () {
    // An owned template file would join the generator's related pool and the
    // inventory; these tests state their own, and have none.
    $this->content = TemplateContentFixture::bind();
});

afterEach(function () {
    $this->content->delete();
});

function provenanceTemplate(array $attributes = []): Template
{
    return Template::create(array_merge([
        'name' => 'Catalog fixture',
        'slug' => 'catalog-fixture',
        'description' => '<p>Example content</p>',
        'short_description' => 'Example',
        'image_url' => 'https://example.test/image.jpg',
        'structure' => ['title' => 'Example', 'properties' => []],
        'questions' => [],
        'industries' => ['education'],
        'types' => ['registration'],
        'related_templates' => [],
        'publicly_listed' => true,
    ], $attributes));
}

it('records actual generator provenance without blocking publication or exposing private related templates', function () {
    Http::preventStrayRequests();
    Http::fake(['api.unsplash.com/*' => Http::response(['results' => []])]);
    config(['services.unsplash.access_key' => 'fixture-key']);
    $public = provenanceTemplate();
    $private = provenanceTemplate(['slug' => 'private-fixture', 'publicly_listed' => false]);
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
                'title' => 'Generated fixture',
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
    expect($generated->publicly_listed)->toBeTrue()
        ->and($generated->content_origin)->toBe('ai_generated')
        ->and($generated->related_templates)->toBe([$public->slug])
        ->and($public->fresh()->related_templates)->toContain($generated->slug)
        ->and($private->fresh()->related_templates)->toBe([]);

    $generated->description = '<p>Subsequent edit without a new policy gate</p>';
    $generated->saveQuietly();
    expect($generated->fresh()->publicly_listed)->toBeTrue()
        ->and($generated->fresh()->content_origin)->toBe('ai_generated');
});

it('records AI translation without restricting existing public replacement behavior', function () {
    $existing = provenanceTemplate(['slug' => 'translated-fixture-he']);
    $command = new class () extends TranslateProdTemplatesCommand {
        public function storeFixture(array $payload): ?Template
        {
            return $this->storeTranslation($payload);
        }
    };
    $translated = $command->storeFixture([
        'slug' => $existing->slug,
        'name' => 'Updated translation',
        'description' => '<p>Translated again</p>',
        'publicly_listed' => true,
    ]);
    expect($translated->id)->toBe($existing->id)
        ->and($translated->publicly_listed)->toBeTrue()
        ->and($translated->content_origin)->toBe('ai_translated')
        ->and($translated->description)->toBe('<p>Translated again</p>');
});

it('does not accept caller-supplied provenance or invent legacy authorship', function () {
    $template = provenanceTemplate(['content_origin' => 'human_reviewed']);
    expect($template->fresh()->content_origin)->toBeNull();
    $template->content_origin = 'ai_generated';
    $template->save();
    $template->update(['content_origin' => 'human_reviewed', 'name' => 'Edited by owner']);
    expect($template->fresh()->content_origin)->toBe('ai_generated');
});

it('inventories templates under the standing approval without changing content or claiming fact-checks', function () {
    $public = provenanceTemplate();
    provenanceTemplate(['slug' => 'private-inventory', 'publicly_listed' => false]);
    $before = Template::orderBy('id')->get()->toArray();
    $output = new BufferedOutput();
    expect(Artisan::call('formy:template-editorial-inventory', ['--public-only' => true], $output))->toBe(0);
    $records = collect(explode("\n", trim($output->fetch())))
        ->map(fn ($line) => json_decode($line, true, 512, JSON_THROW_ON_ERROR));
    $record = $records->firstWhere('id', $public->id);
    expect($records->pluck('slug')->all())->not->toContain('private-inventory');
    expect($record)->toMatchArray([
        'id' => $public->id,
        'slug' => $public->slug,
        'publicly_listed' => true,
        'content_origin' => 'unknown',
        'review_status' => 'approved_standing',
        'approved_by' => 'Tomer Gal (CTO)',
        'approval' => 'approved by Tomer Gal (CTO) — standing approval, 2026-10-16',
        'factcheck_recorded' => false,
    ])->not->toHaveKey('structure')->not->toHaveKey('description')->not->toHaveKey('reviewer');
    expect(Template::orderBy('id')->get()->toArray())->toBe($before);
});

it('reports no approval when the standing approval is not configured', function () {
    config(['formy.editorial.standing_approval' => null]);
    $public = provenanceTemplate();
    $output = new BufferedOutput();
    expect(Artisan::call('formy:template-editorial-inventory', ['--public-only' => true], $output))->toBe(0);
    $record = collect(explode("\n", trim($output->fetch())))
        ->map(fn ($line) => json_decode($line, true, 512, JSON_THROW_ON_ERROR))
        ->firstWhere('id', $public->id);
    expect($record)->toMatchArray(['review_status' => 'not_recorded', 'factcheck_recorded' => false])
        ->not->toHaveKey('approved_by')->not->toHaveKey('approval');
});
