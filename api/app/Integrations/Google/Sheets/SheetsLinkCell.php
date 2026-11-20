<?php

namespace App\Integrations\Google\Sheets;

/** Only server-prepared projections can become CellData; respondent arrays remain text. */
final readonly class SheetsLinkCell
{
    private function __construct(public string $text, public array $runs)
    {
    }

    public static function fromParts(array $parts): self
    {
        $text = '';
        $runs = [];
        foreach ($parts as $part) {
            $value = SheetValue::asText($part['text'] ?? '');
            if ($value === '') {
                continue;
            }
            if ($text !== '') {
                $runs[] = ['startIndex' => self::length($text), 'format' => new \stdClass()];
                $text .= "\n";
            }
            $uri = $part['uri'] ?? null;
            $format = is_string($uri) && filter_var($uri, FILTER_VALIDATE_URL)
                && in_array(strtolower((string) parse_url($uri, PHP_URL_SCHEME)), ['https', 'http'], true)
                ? ['link' => ['uri' => $uri]] : new \stdClass();
            $runs[] = ['startIndex' => self::length($text), 'format' => $format];
            $text .= $value;
        }

        return new self($text, $runs);
    }

    public static function restore(array $projection): self
    {
        if (!is_string($projection['text'] ?? null) || !is_array($projection['runs'] ?? null)) {
            throw new SheetsPreparationFailed('The saved attachment projection is unreadable.', 'sheets_drive_projection_invalid');
        }
        $runs = array_map(function (array $run): array {
            if (empty($run['format'])) {
                $run['format'] = new \stdClass();
            }

            return $run;
        }, $projection['runs']);

        return new self($projection['text'], $runs);
    }

    public function projection(): array
    {
        return ['text' => $this->text, 'runs' => $this->runs];
    }

    public function cell(): array
    {
        return ['userEnteredValue' => ['stringValue' => $this->text], 'textFormatRuns' => $this->runs];
    }

    private static function length(string $text): int
    {
        return (int) (strlen(mb_convert_encoding($text, 'UTF-16LE', 'UTF-8')) / 2);
    }
}
