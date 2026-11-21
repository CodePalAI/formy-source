<?php

namespace Tests\Feature\Employees\Docs;

use App\Service\Employees\Files\AiPageReader;

/** Answers page and contract readings as the test says, without a model. */
final class FakeAiPageReader extends AiPageReader
{
    public int $calls = 0;

    /**
     * @param  list<array{document_key: string, confidence: float, part?: ?string, extracted?: array<string, string>}>  $answers  in page order
     */
    public function __construct(private array $answers = [], private ?array $contract = null, private bool $up = true)
    {
    }

    public function available(): bool
    {
        return $this->up;
    }

    public function read(array $pages, array $documents, int $workspaceId): ?array
    {
        $this->calls++;
        if (! $this->up) {
            return null;
        }

        $out = [];
        foreach (array_keys($pages) as $index => $id) {
            if (! isset($this->answers[$index])) {
                continue;
            }
            $answer = $this->answers[$index];
            $out[$id] = [
                'document_key' => $answer['document_key'],
                'confidence' => (float) $answer['confidence'],
                'part' => $answer['part'] ?? null,
                'extracted' => $answer['extracted'] ?? [],
            ];
        }

        return $out;
    }

    public function readContract(string $text, int $workspaceId): ?array
    {
        $this->calls++;

        return $this->up ? $this->contract : null;
    }
}
