<?php

namespace App\Service\Studio;

use App\Models\Studio\StudioRun;
use App\Service\Studio\Engine\DocsEngineClient;
use App\Service\Studio\Engine\DocsEngineException;
use Illuminate\Support\Facades\Log;

/**
 * How the request's terms appear across the selection — the evidence the
 * plan compiler grounds its plan in.
 *
 * Asked of the engine's `/v1/concordance` with the text each file yielded at
 * inspection (`{id, text}` inputs, up to 1,000 documents), so a whole library
 * is counted without re-sending a single file. When the engine cannot answer,
 * the same counts come from {@see StudioTextAnalyzer} over the same text. The
 * profile records which it was.
 */
class StudioConcordance
{
    private const ENGINE_MAX_INPUTS = 1000;

    public function __construct(
        private DocsEngineClient $engine,
        private StudioTextAnalyzer $analyzer,
    ) {
    }

    /**
     * @param  array<string, string>  $texts  document id => text
     * @param  list<string>  $terms
     * @return array{source: string, documents: int, terms: list<array<string, mixed>>}
     */
    public function profile(StudioRun $run, array $texts, array $terms): array
    {
        $samples = (int) config('studio.plan.samples_per_variant', 3);

        if ($terms !== [] && $this->engine->isConfigured() && count($texts) <= self::ENGINE_MAX_INPUTS) {
            $fromEngine = $this->fromEngine($run, $texts, $terms, $samples);

            if ($fromEngine !== null) {
                return ['source' => 'engine', 'documents' => count($texts), 'terms' => $fromEngine];
            }
        }

        $terms = array_map(static function (array $term) {
            unset($term['document_ids']);
            $term['variants'] = array_map(static function (array $variant) {
                unset($variant['document_ids']);

                return $variant;
            }, $term['variants']);

            return $term;
        }, $this->analyzer->concordance($texts, $terms, $samples));

        return ['source' => 'index', 'documents' => count($texts), 'terms' => $terms];
    }

    /**
     * @param  array<string, string>  $texts
     * @param  list<string>  $terms
     * @return list<array<string, mixed>>|null
     */
    private function fromEngine(StudioRun $run, array $texts, array $terms, int $samples): ?array
    {
        $inputs = [];
        foreach ($texts as $id => $text) {
            if ($text !== '') {
                $inputs[] = ['id' => (string) $id, 'text' => $text];
            }
        }

        if ($inputs === []) {
            return null;
        }

        try {
            $response = $this->engine->concordanceOfTexts($inputs, $terms, $samples);
        } catch (DocsEngineException $exception) {
            Log::info('Studio concordance fell back to the text index', ['run_id' => $run->id, 'error' => $exception->errorCode]);

            return null;
        }

        $normalized = $this->normalize($response);

        return $normalized === [] ? null : $normalized;
    }

    /**
     * The engine's shape — `{terms: [{term, total, docs, variants: [{variant,
     * count, docs, line_breaks, contexts: [{doc_id, before, match, after}]}]}]}`
     * — with the obvious synonyms for each key accepted too.
     *
     * @return list<array<string, mixed>>
     */
    public function normalize(array $response): array
    {
        $terms = [];

        foreach ((array) ($response['terms'] ?? $response['concordance'] ?? []) as $term) {
            if (! is_array($term)) {
                continue;
            }

            $variants = [];
            foreach ((array) ($term['variants'] ?? $term['forms'] ?? []) as $variant) {
                $text = $variant['variant'] ?? $variant['text'] ?? $variant['surface'] ?? null;
                if (! is_string($text) || trim($text) === '') {
                    continue;
                }

                $samples = [];
                foreach ((array) ($variant['contexts'] ?? $variant['snippets'] ?? $variant['samples'] ?? []) as $snippet) {
                    if (is_array($snippet) && isset($snippet['match'])) {
                        $context = trim(($snippet['before'] ?? '') . ' ⟦' . $snippet['match'] . '⟧ ' . ($snippet['after'] ?? ''));
                    } else {
                        $context = is_array($snippet) ? ($snippet['context'] ?? $snippet['text'] ?? null) : $snippet;
                    }
                    if (is_string($context) && $context !== '') {
                        $samples[] = [
                            'document_id' => is_array($snippet) ? (string) ($snippet['doc_id'] ?? $snippet['id'] ?? $snippet['document_id'] ?? '') : '',
                            'context' => StudioTextAnalyzer::canonical($context),
                        ];
                    }
                }

                $variants[] = [
                    'text' => StudioTextAnalyzer::canonical($text),
                    'count' => (int) ($variant['count'] ?? $variant['occurrences'] ?? 0),
                    'documents' => (int) ($variant['docs'] ?? $variant['documents'] ?? count((array) ($variant['document_ids'] ?? []))),
                    'cross_line' => (int) ($variant['line_breaks'] ?? $variant['cross_line'] ?? 0),
                    'samples' => array_slice($samples, 0, 5),
                ];
            }

            if ($variants === []) {
                continue;
            }

            usort($variants, static fn (array $a, array $b) => $b['count'] <=> $a['count']);

            $terms[] = [
                'term' => StudioTextAnalyzer::canonical((string) ($term['term'] ?? $variants[0]['text'])),
                'total' => (int) ($term['total'] ?? array_sum(array_column($variants, 'count'))),
                'documents' => (int) ($term['docs'] ?? $term['documents'] ?? max(array_column($variants, 'documents'))),
                'variants' => $variants,
            ];
        }

        return $terms;
    }
}
