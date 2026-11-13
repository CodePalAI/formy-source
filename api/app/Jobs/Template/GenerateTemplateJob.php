<?php

namespace App\Jobs\Template;

use App\Models\Template;
use App\Service\AI\Prompts\Form\GenerateFormPrompt;
use App\Service\AI\Prompts\Prompt;
use App\Service\AI\Prompts\Template\GenerateTemplateMetadataPrompt;
use App\Service\Templates\TemplateContentFiles;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;

class GenerateTemplateJob implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;

    public ?Template $generatedTemplate = null;
    public const MAX_RELATED_TEMPLATES = 8;

    private const FORM_MAX_TOKENS = 12_000;

    private const FORM_REQUEST_TIMEOUT_SECONDS = 90;

    /**
     * The whole reading, retries and write-ons included: the least a reading
     * may have, so none starts after the request's own wait (review R23).
     */
    private const FORM_READING_BUDGET_SECONDS = 120;

    /**
     * Create a new job instance.
     */
    public function __construct(public string $prompt)
    {
    }

    /**
     * Execute the job.
     */
    public function handle(): void
    {
        $formData = $this->formPrompt()->execute();

        // Generate all template metadata using the consolidated prompt
        $metadata = $this->generateMetadata();

        // Extract metadata components
        $formShortDescription = $metadata['short_description'];
        $formDescription = $metadata['detailed_description'];
        $formTitle = $metadata['title'];
        $industry = $metadata['industries'];
        $types = $metadata['types'];
        $formQAs = $metadata['qa_content'];

        // Get Related Templates
        $relatedTemplates = $this->getRelatedTemplates($industry, $types);

        // Get image cover URL
        $imageUrl = $this->getImageCoverUrl($metadata['image_search_query']);

        $template = $this->createFormTemplate(
            $formData,
            $formTitle,
            $formDescription,
            $formShortDescription,
            $formQAs,
            $imageUrl,
            $industry,
            $types,
            $relatedTemplates
        );
        $this->generatedTemplate = $template;

        // Set reverse related Templates
        $this->setReverseRelatedTemplates($template);
    }

    /**
     * The prompt that builds the template's form.
     *
     * An internal tool, and one that runs inside the admin's own HTTP request
     * rather than on a queue worker, so it has the load balancer's two minutes
     * and no more. It keeps the cheaper, faster model the authoring prompts
     * used to share, at that model's default effort (none), with the wait the
     * request was always given. Its reading budget is the least a reading may
     * have, so a cut-off answer is never retried or written on past that wait.
     */
    protected function formPrompt(): GenerateFormPrompt
    {
        $prompt = (new GenerateFormPrompt($this->prompt))
            ->useModel(Prompt::INTERNAL_MODEL)
            ->setReasoningEffort(null)
            ->setMaxTokens(self::FORM_MAX_TOKENS)
            ->setReadingBudget(self::FORM_READING_BUDGET_SECONDS);
        $prompt->getCompleter()->setMinimumRequestTimeout(self::FORM_REQUEST_TIMEOUT_SECONDS);

        return $prompt;
    }

    protected function generateMetadata(): array
    {
        return GenerateTemplateMetadataPrompt::run($this->prompt);
    }

    /**
     * Get an image cover URL for the template using unsplash API
     */
    private function getImageCoverUrl($searchQuery): ?string
    {
        $searchQuery = trim((string) $searchQuery);
        if ($searchQuery === '') {
            return null;
        }

        $accessKey = config('services.unsplash.access_key');
        if (!$accessKey) {
            return null;
        }

        $url = 'https://api.unsplash.com/search/photos?query=' . urlencode($searchQuery) . '&client_id=' . $accessKey;
        $response = Http::get($url)->json();

        if (!is_array($response)) {
            return null;
        }

        $results = $response['results'] ?? null;
        if (!is_array($results) || count($results) === 0) {
            return null;
        }

        $photoIndex = random_int(0, count($results) - 1);
        $photoUrl = $results[$photoIndex]['urls']['regular'] ?? null;

        if (!$photoUrl) {
            return null;
        }

        return Str::of($photoUrl)->replace('w=1080', 'w=600')->toString();
    }

    private function getRelatedTemplates(array $industries, array $types): array
    {
        $files = app(TemplateContentFiles::class);
        $owned = array_flip($files->ownedSlugs());
        /** @var array<string, array{0: array, 1: array}|null> $candidates slug => [industries, types] */
        $candidates = [];
        Template::publiclyListed()->chunk(100, function ($rows) use (&$candidates, $owned) {
            foreach ($rows as $row) {
                // An owned slug keeps its row's place; its file fills it in below.
                $candidates[$row->slug] = isset($owned[$row->slug]) ? null : [$row->industries ?? [], $row->types ?? []];
            }
        });
        // An owned file is the template, whatever its row says: its taxonomy
        // and listing count, and one with no listed row still joins the pool.
        foreach (array_keys($owned) as $slug) {
            $record = $files->ownedRecord($slug);
            if ($record === null || $record['publicly_listed'] !== true) {
                unset($candidates[$slug]);
                continue;
            }
            $candidates[$slug] = [$record['industries'] ?? [], $record['types'] ?? []];
        }

        $templateScore = [];
        foreach ($candidates as $slug => [$otherIndustries, $otherTypes]) {
            $industryOverlap = count(array_intersect($industries, $otherIndustries));
            $typeOverlap = count(array_intersect($types ?? [], $otherTypes));
            $score = $industryOverlap + $typeOverlap;
            if ($score > 1) {
                $templateScore[$slug] = $score;
            }
        }
        arsort($templateScore); // Sort by Score

        return array_slice(array_keys($templateScore), 0, self::MAX_RELATED_TEMPLATES);
    }

    private function createFormTemplate(
        array $formData,
        string $formTitle,
        string $formDescription,
        string $formShortDescription,
        array $formQAs,
        ?string $imageUrl,
        array $industry,
        array $types,
        array $relatedTemplates
    ) {
        $template = new Template([
            'name' => $formTitle,
            'description' => $formDescription,
            'short_description' => $formShortDescription,
            'questions' => $formQAs,
            'structure' => $formData,
            'image_url' => $imageUrl,
            'publicly_listed' => true,
            'industries' => $industry,
            'types' => $types,
            'related_templates' => $relatedTemplates,
        ]);
        $template->content_origin = 'ai_generated';
        // HasSlug makes the name's slug unique among rows; an owned file
        // reserves its slug too, or its file would shadow this template.
        $template->generateSlug();
        $template->slug = $this->unownedSlug($template->slug);
        $template->save();

        return $template;
    }

    private function unownedSlug(string $slug): string
    {
        $files = app(TemplateContentFiles::class);
        $candidate = $slug;
        for ($suffix = 1; $files->isOwned($candidate) || Template::where('slug', $candidate)->exists(); $suffix++) {
            $candidate = "{$slug}-{$suffix}";
        }

        return $candidate;
    }

    private function setReverseRelatedTemplates(Template $newTemplate)
    {
        if (!$newTemplate || count($newTemplate->related_templates) === 0) {
            return;
        }

        $files = app(TemplateContentFiles::class);
        $templates = Template::publiclyListed()->whereIn('slug', $newTemplate->related_templates)->get();
        foreach ($templates as $template) {
            // An owned template's related list is its file's: its row is never written.
            if ($files->isOwned($template->slug)) {
                continue;
            }
            if (count($template->related_templates) < self::MAX_RELATED_TEMPLATES) {
                $template->update(['related_templates' => array_merge($template->related_templates, [$newTemplate->slug])]);
            }
        }
    }
}
