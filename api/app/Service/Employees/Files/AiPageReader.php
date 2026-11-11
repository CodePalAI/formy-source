<?php

namespace App\Service\Employees\Files;

use App\Models\Workspace;
use App\Service\AI\AiFailure;
use App\Service\AI\Usage\AiUsageAttribution;
use App\Service\AI\Usage\AiUsageMeter;
use App\Service\AI\Prompts\Prompt;
use App\Service\OpenAi\GptCompleter;
use App\Service\Plans\PlanPolicy;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * The vision half of smart filing: a model looks at page images and says
 * which document each one is, and what it states (name, ID number, bank,
 * fund), with a confidence.
 *
 * Optional by design. Without an OpenAI key, while the provider is marked
 * down, or when a call fails, `read()` answers null and the pages simply stay
 * where the text rules left them; a hire's upload never waits on it. Nothing
 * a page says is logged: failures log the exception class only.
 *
 * Bound in the container so tests replace it with a fake.
 */
class AiPageReader
{
    public const PURPOSE = 'employee_onboarding.file_page';

    public const CONTRACT_PURPOSE = 'employee_onboarding.contract';

    public const OPERATION = AiUsageAttribution::OPERATION_EMPLOYEE_ONBOARDING;

    private const EXTRACTED = ['full_name', 'id_number', 'bank_name', 'branch', 'account', 'fund_name', 'issue_date'];

    public function available(): bool
    {
        return trim((string) config('services.openai.api_key')) !== '' && ! AiFailure::providerUnavailable();
    }

    /**
     * Reads up to `employees.ai.max_pages_per_call` pages per request.
     *
     * @param  array<int|string, string>  $pages  page id => JPEG bytes
     * @param  array<string, string>  $documents  document key => its name, the choices offered
     * @return array<int|string, array{document_key: string, confidence: float, part: ?string, extracted: array<string, string>}>|null
     *         null when the model could not be asked at all
     */
    public function read(array $pages, array $documents, int $workspaceId): ?array
    {
        if ($pages === [] || ! $this->available()) {
            return null;
        }

        $perCall = max(1, (int) config('employees.ai.max_pages_per_call', 4));
        $results = [];
        $answered = false;

        foreach (array_chunk($pages, $perCall, true) as $batch) {
            try {
                $read = $this->attributed($workspaceId, fn () => $this->readBatch($batch, $documents));
            } catch (Throwable $exception) {
                Log::warning('Employee page reading failed', ['exception' => $exception::class, 'workspace_id' => $workspaceId]);

                continue;
            }

            $answered = true;
            $results += $read;
        }

        return $answered ? $results : null;
    }

    /**
     * @param  array<int|string, string>  $batch
     * @param  array<string, string>  $documents
     * @return array<int|string, array{document_key: string, confidence: float, part: ?string, extracted: array<string, string>}>
     */
    protected function readBatch(array $batch, array $documents): array
    {
        $ids = array_keys($batch);
        $keys = array_values(array_unique([...array_keys($documents), 'other']));

        $choices = collect($documents)->map(fn ($name, $key) => "- {$key}: {$name}")->implode("\n");
        $content = [[
            'type' => 'text',
            'text' => "Each image is one page an Israeli employer received from a new employee. For each page, in order, "
                . "say which document it is, using only these keys (or `other`):\n{$choices}\n"
                . "For an ID card (id_card) say whether the page is the card itself (`front`) or the appendix with the address (`appendix`). "
                . 'Extract only what the page clearly shows: the full name, the 9-digit ID number, the bank name, branch and account, '
                . 'the pension fund name and the issue date (YYYY-MM-DD). Use null for anything not shown. Give a confidence from 0 to 1.',
        ]];
        foreach (array_values($batch) as $index => $jpeg) {
            $content[] = ['type' => 'text', 'text' => 'Page ' . ($index + 1) . ':'];
            $content[] = ['type' => 'image_url', 'image_url' => ['url' => 'data:image/jpeg;base64,' . base64_encode($jpeg), 'detail' => 'auto']];
        }

        $data = $this->complete([
            ['role' => 'system', 'content' => 'You file scanned onboarding documents. Answer in JSON that matches the schema. Never invent values.'],
            ['role' => 'user', 'content' => $content],
        ], $this->schema($keys, count($batch)));

        $out = [];
        foreach (array_values($data['pages'] ?? []) as $index => $page) {
            if (! isset($ids[$index]) || ! is_array($page)) {
                continue;
            }
            $key = (string) ($page['document_key'] ?? 'other');
            $extracted = [];
            foreach (self::EXTRACTED as $field) {
                $value = $page['extracted'][$field] ?? null;
                if (is_string($value) && trim($value) !== '') {
                    $extracted[$field] = mb_substr(trim($value), 0, 120);
                }
            }
            $out[$ids[$index]] = [
                'document_key' => in_array($key, $keys, true) ? $key : 'other',
                'confidence' => max(0.0, min(1.0, (float) ($page['confidence'] ?? 0))),
                'part' => in_array($page['part'] ?? null, ['front', 'appendix'], true) ? $page['part'] : null,
                'extracted' => $extracted,
            ];
        }

        return $out;
    }

    /**
     * The contract's terms, read from its text: the contract's title (a short
     * name for the contract type), the role and the hourly rate in shekels.
     * Null when the model could not be asked.
     *
     * @return array{name: ?string, role: ?string, hourly_rate: ?float, confidence: float}|null
     */
    public function readContract(string $text, int $workspaceId): ?array
    {
        $text = trim($text);
        if ($text === '' || ! $this->available()) {
            return null;
        }

        try {
            $data = $this->attributed($workspaceId, fn () => $this->complete([
                ['role' => 'system', 'content' => 'You read Israeli employment contracts. Answer in JSON that matches the schema. Never invent values; use null when the text does not say.'],
                ['role' => 'user', 'content' => "From this contract, give: `name`, a short Hebrew name for this kind of contract (for example its title, at most 60 characters); "
                    . "`role`, the job title in Hebrew; `hourly_rate`, the hourly wage in shekels as a number; and a `confidence` from 0 to 1.\n\n"
                    . mb_substr($text, 0, 8000)],
            ], [
                'type' => 'object',
                'additionalProperties' => false,
                'required' => ['name', 'role', 'hourly_rate', 'confidence'],
                'properties' => [
                    'name' => ['type' => ['string', 'null']],
                    'role' => ['type' => ['string', 'null']],
                    'hourly_rate' => ['type' => ['number', 'null']],
                    'confidence' => ['type' => 'number'],
                ],
            ], self::CONTRACT_PURPOSE));
        } catch (Throwable $exception) {
            Log::warning('Employee contract reading failed', ['exception' => $exception::class, 'workspace_id' => $workspaceId]);

            return null;
        }

        $string = fn ($v, int $max) => is_string($v) && trim($v) !== '' ? mb_substr(trim($v), 0, $max) : null;
        $rate = is_numeric($data['hourly_rate'] ?? null) ? round((float) $data['hourly_rate'], 2) : null;

        return [
            'name' => $string($data['name'] ?? null, 120),
            'role' => $string($data['role'] ?? null, 120),
            'hourly_rate' => $rate !== null && $rate > 0 && $rate < 1000 ? $rate : null,
            'confidence' => max(0.0, min(1.0, (float) ($data['confidence'] ?? 0))),
        ];
    }

    /** The provider call; a seam for tests. */
    protected function complete(array $messages, array $schema, string $purpose = self::PURPOSE): array
    {
        $completer = (new GptCompleter((string) (config('employees.ai.model') ?: Prompt::INTERNAL_MODEL), null, 1))
            ->setPurpose($purpose)
            ->setJsonSchema($schema);
        $completer->completeChat($messages, 1500, null);

        return $completer->getArray();
    }

    private function attributed(int $workspaceId, callable $callback): mixed
    {
        $meter = AiUsageMeter::instance();
        if ($meter === null) {
            return $callback();
        }

        $workspace = Workspace::query()->find($workspaceId);
        $attribution = new AiUsageAttribution(
            operation: self::OPERATION,
            workspaceId: $workspaceId,
            planTier: $workspace !== null ? $this->tier($workspace) : null,
        );

        return $meter->within($attribution, $callback);
    }

    private function tier(Workspace $workspace): ?string
    {
        try {
            return PlanPolicy::tierForWorkspace($workspace);
        } catch (Throwable) {
            return null;
        }
    }

    /** @param list<string> $keys */
    private function schema(array $keys, int $count): array
    {
        $nullableString = ['type' => ['string', 'null']];

        return [
            'type' => 'object',
            'additionalProperties' => false,
            'required' => ['pages'],
            'properties' => [
                'pages' => [
                    'type' => 'array',
                    'description' => "One entry per image, in order ({$count}).",
                    'items' => [
                        'type' => 'object',
                        'additionalProperties' => false,
                        'required' => ['document_key', 'part', 'confidence', 'extracted'],
                        'properties' => [
                            'document_key' => ['type' => 'string', 'enum' => $keys],
                            'part' => ['type' => ['string', 'null'], 'enum' => ['front', 'appendix', null]],
                            'confidence' => ['type' => 'number'],
                            'extracted' => [
                                'type' => 'object',
                                'additionalProperties' => false,
                                'required' => self::EXTRACTED,
                                'properties' => array_fill_keys(self::EXTRACTED, $nullableString),
                            ],
                        ],
                    ],
                ],
            ],
        ];
    }
}
