<?php

namespace App\Console\Commands\Formy;

use App\Models\Template;
use App\Service\OpenAi\GptCompleter;
use App\Service\Templates\TemplateContentFiles;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

/**
 * Formy-only command. Imports the upstream OpnForm public template catalog
 * (https://api.opnform.com/templates) and writes Hebrew-translated copies
 * into the local `templates` table so that they appear on /templates and
 * /templates/my-templates with `-he` suffixed slugs.
 *
 * Idempotent: re-runs update existing rows in place. Use --force to retranslate
 * already-imported templates; otherwise existing rows are skipped.
 *
 * A slug the repo owns (client/data/templates/content/<slug>.json with
 * "origin": "formy") is that template wherever the slug appears, so it is
 * never translated or written, whatever --force or --suffix say; the summary
 * counts it as `owned`.
 *
 * Translation is performed via the existing GptCompleter (OpenAI), reusing the
 * project's configured API key.
 */
class TranslateProdTemplatesCommand extends Command
{
    protected $signature = 'formy:translate-prod-templates
        {--limit=0 : Only process the first N templates (0 = all)}
        {--only= : Comma-separated list of source slugs to process}
        {--model=gpt-5.4-mini : OpenAI model used for translation}
        {--dry-run : Translate and print but do not write to the DB}
        {--force : Retranslate templates that already exist locally with the -he suffix}
        {--source-url=https://api.opnform.com/templates : Catalog URL}
        {--suffix=-he : Slug suffix to append to translated copies}
    ';

    protected $description = 'Translate the public OpnForm template catalog into Hebrew and store local copies (Formy).';

    private GptCompleter $completer;

    private string $systemMessage = <<<TXT
You translate form template content from English to Hebrew (he-IL).
Rules:
- Output Hebrew that is natural, concise, and friendly. Match the tone of consumer SaaS form copy.
- Preserve all placeholder tokens exactly: text inside curly braces like {name}, {form_link}, {{value}}, and inside double brackets like [[var]].
- Keep brand names, product names, technologies, URLs, email addresses, and people's names in their original form (e.g. OpnForm, Google, Stripe, Zapier, Notion, GPT, OAuth).
- Preserve HTML tags and attributes verbatim. Translate only the human-readable text inside tags. Never invent or remove tags.
- Preserve markdown structure (#, *, -, links).
- Keep numbers, currency symbols, and units unchanged.
- Do not add quotation marks, do not add commentary, do not wrap output in code fences.
- Always return strict JSON matching the requested schema. No prose outside the JSON.
TXT;

    public function handle(): int
    {
        $apiKey = config('services.openai.api_key');
        if (empty($apiKey)) {
            $this->error('OPENAI_API_KEY (services.openai.api_key) is not configured.');
            return self::FAILURE;
        }

        $url = (string) $this->option('source-url');
        $this->info("Fetching catalog: {$url}");
        $response = Http::timeout(60)->get($url);
        if (! $response->successful()) {
            $this->error("Failed to fetch catalog: HTTP {$response->status()}");
            return self::FAILURE;
        }

        /** @var array<int, array<string, mixed>> $items */
        $items = $response->json();
        if (! is_array($items)) {
            $this->error('Unexpected catalog payload (not an array).');
            return self::FAILURE;
        }

        $only = collect(explode(',', (string) $this->option('only')))
            ->map(fn ($s) => trim($s))
            ->filter()
            ->values()
            ->all();
        if (! empty($only)) {
            $items = array_values(array_filter($items, fn ($t) => in_array($t['slug'] ?? '', $only, true)));
        }

        $limit = (int) $this->option('limit');
        if ($limit > 0) {
            $items = array_slice($items, 0, $limit);
        }

        $suffix = (string) $this->option('suffix');
        $force = (bool) $this->option('force');
        $dryRun = (bool) $this->option('dry-run');

        $this->completer = new GptCompleter((string) $this->option('model'), $apiKey, retries: 3);
        $this->completer->setSystemMessage($this->systemMessage);

        $totalIn = 0;
        $totalOut = 0;
        $imported = 0;
        $skipped = 0;
        $owned = 0;
        $failed = 0;
        $files = app(TemplateContentFiles::class);

        $bar = $this->output->createProgressBar(count($items));
        $bar->start();

        foreach ($items as $template) {
            $bar->advance();
            $sourceSlug = (string) ($template['slug'] ?? '');
            if ($sourceSlug === '') {
                $failed++;
                continue;
            }
            $newSlug = $sourceSlug . $suffix;

            if ($files->isOwned($newSlug)) {
                $owned++;
                continue;
            }

            $existing = Template::where('slug', $newSlug)->first();
            if ($existing && ! $force) {
                $skipped++;
                continue;
            }

            try {
                $translated = $this->translateTemplate($template);
                $totalIn += $this->completer->getInputTokens();
                $totalOut += $this->completer->getOutputTokens();
            } catch (\Throwable $e) {
                Log::error('Template translation failed', [
                    'slug' => $sourceSlug,
                    'error' => $e->getMessage(),
                ]);
                $this->newLine();
                $this->warn("[skip] {$sourceSlug}: {$e->getMessage()}");
                $failed++;
                continue;
            }

            $payload = [
                'creator_id' => null,
                'name' => $translated['name'],
                'slug' => $newSlug,
                'description' => $translated['description'],
                'short_description' => $translated['short_description'] ?? null,
                'image_url' => $template['image_url'] ?? null,
                'structure' => $translated['structure'],
                'questions' => $translated['questions'] ?? [],
                'publicly_listed' => true,
                'industries' => $template['industries'] ?? [],
                'types' => $template['types'] ?? [],
                'related_templates' => [], // related slugs would point to English originals; clear to avoid cross-locale links
            ];

            if ($dryRun) {
                $this->newLine();
                $this->line("[dry] {$sourceSlug} -> {$newSlug}: {$translated['name']}");
                $imported++;
                continue;
            }

            if ($this->storeTranslation($payload) === null) {
                $owned++;
                continue;
            }
            $imported++;
        }

        $bar->finish();
        $this->newLine(2);

        $this->info(sprintf(
            'Done. imported=%d skipped=%d owned=%d failed=%d input_tokens=%d output_tokens=%d',
            $imported,
            $skipped,
            $owned,
            $failed,
            $totalIn,
            $totalOut
        ));

        return $failed === 0 ? self::SUCCESS : self::FAILURE;
    }

    /**
     * Writes the translation, or nothing and null when the repo owns the
     * slug: its row is never written (client/data/templates/README.md).
     */
    protected function storeTranslation(array $payload): ?Template
    {
        if (app(TemplateContentFiles::class)->isOwned($payload['slug'])) {
            return null;
        }
        $template = Template::firstOrNew(['slug' => $payload['slug']]);
        $template->fill($payload);
        $template->content_origin = 'ai_translated';
        $template->save();

        return $template;
    }

    /**
     * Translate one template. Returns array with translated name/description/short_description/structure/questions.
     */
    private function translateTemplate(array $template): array
    {
        $strings = [];

        $register = function (string $value) use (&$strings): string {
            $key = 's' . count($strings);
            $strings[$key] = $value;
            return $key;
        };

        $toTranslate = [];

        // Top-level metadata
        $name = (string) ($template['name'] ?? '');
        $desc = (string) ($template['description'] ?? '');
        $shortDesc = (string) ($template['short_description'] ?? '');

        $nameKey = $name !== '' ? $register($name) : null;
        $descKey = $desc !== '' ? $register($desc) : null;
        $shortKey = $shortDesc !== '' ? $register($shortDesc) : null;

        // FAQ-style questions
        $questions = is_array($template['questions'] ?? null) ? $template['questions'] : [];
        $questionKeys = [];
        foreach ($questions as $idx => $q) {
            $qText = is_string($q['question'] ?? null) ? $q['question'] : '';
            $aHtml = is_string($q['answer'] ?? null) ? $q['answer'] : '';
            $questionKeys[$idx] = [
                'q' => $qText !== '' ? $register($qText) : null,
                'a' => $aHtml !== '' ? $register($aHtml) : null,
            ];
        }

        // Structure scalars + nested fields
        $structure = is_array($template['structure'] ?? null) ? $template['structure'] : [];
        $structureKeys = [
            'title' => null,
            'submit_button_text' => null,
            're_fill_button_text' => null,
            'submitted_text' => null,
        ];
        foreach (array_keys($structureKeys) as $sk) {
            $val = $structure[$sk] ?? null;
            if (is_string($val) && trim($val) !== '') {
                $structureKeys[$sk] = $register($val);
            }
        }

        $properties = is_array($structure['properties'] ?? null) ? $structure['properties'] : [];
        $propertyKeys = [];
        foreach ($properties as $pIdx => $prop) {
            $entry = ['fields' => [], 'options' => []];
            foreach (['name', 'help', 'placeholder', 'content', 'prefill'] as $field) {
                $val = $prop[$field] ?? null;
                if (is_string($val) && trim($val) !== '') {
                    $entry['fields'][$field] = $register($val);
                }
            }
            $opts = is_array($prop['options'] ?? null) ? $prop['options'] : [];
            foreach ($opts as $oIdx => $opt) {
                $optName = $opt['name'] ?? null;
                if (is_string($optName) && trim($optName) !== '') {
                    $entry['options'][$oIdx] = $register($optName);
                }
            }
            $propertyKeys[$pIdx] = $entry;
        }

        if (empty($strings)) {
            // Nothing to translate; return as-is with structure preserved
            return [
                'name' => $name,
                'description' => $desc,
                'short_description' => $shortDesc !== '' ? $shortDesc : null,
                'structure' => $structure,
                'questions' => $questions,
            ];
        }

        $translatedMap = $this->batchTranslate($strings);

        $get = fn (?string $key, string $fallback = '') => $key === null ? $fallback : ($translatedMap[$key] ?? $strings[$key] ?? $fallback);

        // Rebuild structure
        $newStructure = $structure;
        foreach ($structureKeys as $sk => $key) {
            if ($key !== null) {
                $newStructure[$sk] = $get($key, $structure[$sk] ?? '');
            }
        }
        $newProperties = $properties;
        foreach ($propertyKeys as $pIdx => $entry) {
            foreach ($entry['fields'] as $field => $key) {
                $newProperties[$pIdx][$field] = $get($key, $properties[$pIdx][$field] ?? '');
            }
            foreach ($entry['options'] as $oIdx => $key) {
                $newProperties[$pIdx]['options'][$oIdx]['name'] = $get($key, $properties[$pIdx]['options'][$oIdx]['name'] ?? '');
            }
        }
        $newStructure['properties'] = $newProperties;

        // Rebuild questions
        $newQuestions = [];
        foreach ($questions as $idx => $q) {
            $newQuestions[] = [
                'question' => $get($questionKeys[$idx]['q'] ?? null, (string) ($q['question'] ?? '')),
                'answer' => $get($questionKeys[$idx]['a'] ?? null, (string) ($q['answer'] ?? '')),
            ];
        }

        return [
            'name' => $get($nameKey, $name),
            'description' => $get($descKey, $desc),
            'short_description' => $shortKey ? $get($shortKey, $shortDesc) : ($shortDesc !== '' ? $shortDesc : null),
            'structure' => $newStructure,
            'questions' => $newQuestions,
        ];
    }

    /**
     * Translate a flat key=>string map in chunks. Returns key=>translated map.
     */
    private function batchTranslate(array $strings): array
    {
        $result = [];
        $chunkSize = 25; // strings per LLM call
        $chunks = array_chunk($strings, $chunkSize, preserve_keys: true);

        foreach ($chunks as $chunk) {
            $userMessage = "Translate every value in the following JSON object to Hebrew (he-IL). Keep the same keys. Return strict JSON.\n\n" .
                json_encode($chunk, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

            $properties = [];
            foreach (array_keys($chunk) as $k) {
                $properties[$k] = ['type' => 'string'];
            }

            $this->completer
                ->expectsJson()
                ->setJsonSchema([
                    'type' => 'object',
                    'properties' => $properties,
                    'required' => array_keys($chunk),
                    'additionalProperties' => false,
                ])
                ->completeChat([
                    ['role' => 'user', 'content' => $userMessage],
                ], maxTokens: 8192, temperature: 0.2, exceptJson: true);

            $translated = $this->completer->getArray();
            foreach ($chunk as $k => $orig) {
                $val = $translated[$k] ?? null;
                $result[$k] = is_string($val) && trim($val) !== '' ? $val : $orig;
            }
        }

        return $result;
    }
}
