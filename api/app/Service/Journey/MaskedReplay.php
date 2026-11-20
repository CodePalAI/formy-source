<?php

namespace App\Service\Journey;

/**
 * Hostile DOM is reduced to inert structure. Browser masking is not a trust boundary.
 * Each upload is an independent rrweb snapshot chain, never a partial continuation.
 */
class MaskedReplay
{
    private int $nodes = 0;

    public function sanitize(array $events, string $path): array
    {
        $this->nodes = 0;
        $snapshot = false;
        $previous = 0;
        $clean = [];
        foreach ($events as $event) {
            abort_unless($event['timestamp'] >= $previous, 422);
            $previous = $event['timestamp'];
            $data = $event['data'];
            $cleanData = match ($event['type']) {
                4 => ['href' => $path, 'width' => $this->number($data['width'] ?? null), 'height' => $this->number($data['height'] ?? null)],
                2 => ['node' => $this->node($data['node'] ?? null), 'initialOffset' => [
                    'top' => $this->number($data['initialOffset']['top'] ?? 0),
                    'left' => $this->number($data['initialOffset']['left'] ?? 0),
                ]],
                3 => $snapshot ? $this->incremental($data) : abort(422),
                default => abort(422),
            };
            $snapshot = $snapshot || $event['type'] === 2;
            $clean[] = ['type' => $event['type'], 'timestamp' => $event['timestamp'], 'data' => $cleanData];
        }
        abort_unless($snapshot, 422);

        return $clean;
    }

    private function node(mixed $node, int $depth = 0): array
    {
        abort_unless(is_array($node) && $depth <= 40 && ++$this->nodes <= 5000, 422);
        $id = $this->number($node['id'] ?? null, -1);
        $type = $node['type'] ?? null;
        abort_unless(is_int($type) && in_array($type, [0, 1, 2, 3, 4, 5], true), 422);
        if ($type === 1) {
            return ['type' => 1, 'id' => $id, 'name' => 'html', 'publicId' => '', 'systemId' => ''];
        }
        if ($type >= 3) {
            return ['type' => $type === 3 ? 3 : 5, 'id' => $id, 'textContent' => $type === 3 ? '***' : ''];
        }
        $children = $node['childNodes'] ?? [];
        abort_unless(is_array($children) && array_is_list($children), 422);
        $clean = ['type' => $type, 'id' => $id, 'childNodes' => []];
        if ($type === 2) {
            $tag = strtolower((string) ($node['tagName'] ?? 'div'));
            $safe = ['html', 'head', 'body', 'main', 'header', 'footer', 'nav', 'section', 'article', 'aside', 'div', 'span', 'p', 'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'button', 'label', 'br', 'hr', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'strong', 'em', 'small'];
            $clean['tagName'] = in_array($tag, $safe, true) ? $tag : 'div';
            $clean['attributes'] = new \stdClass();
            // Block contents of active/media/input/resource-bearing subtrees entirely.
            if (!in_array($tag, $safe, true)) {
                return $clean;
            }
        }
        $clean['childNodes'] = array_map(fn ($child) => $this->node($child, $depth + 1), $children);

        return $clean;
    }

    private function incremental(array $data): array
    {
        $source = $data['source'] ?? null;
        abort_unless(is_int($source), 422);
        $clean = ['source' => $source];
        switch ($source) {
            case 0:
                foreach (['texts', 'attributes', 'removes', 'adds'] as $key) {
                    abort_unless(is_array($data[$key] ?? null) && array_is_list($data[$key]) && count($data[$key]) <= 1000, 422);
                }
                $clean['texts'] = array_map(fn ($item) => ['id' => $this->number($item['id'] ?? null, -1), 'value' => '***'], $data['texts']);
                // No attribute mutations: styles, URLs, IDs and data-* can carry answers.
                $clean['attributes'] = [];
                $clean['removes'] = array_map(fn ($item) => [
                    'parentId' => $this->number($item['parentId'] ?? null, -1),
                    'id' => $this->number($item['id'] ?? null, -1),
                ], $data['removes']);
                $clean['adds'] = array_map(fn ($item) => [
                    'parentId' => $this->number($item['parentId'] ?? null, -1),
                    'nextId' => isset($item['nextId']) ? $this->number($item['nextId'], -1) : null,
                    'node' => $this->node($item['node'] ?? null),
                ], $data['adds']);
                break;
            case 2:
                $clean += [
                    'type' => $this->number($data['type'] ?? null, 0, 9),
                    'id' => $this->number($data['id'] ?? null, -1),
                    'x' => $this->number($data['x'] ?? 0), 'y' => $this->number($data['y'] ?? 0),
                ];
                break;
            case 3:
                $clean += ['id' => $this->number($data['id'] ?? null, -1), 'x' => $this->number($data['x'] ?? null, -10000000), 'y' => $this->number($data['y'] ?? null, -10000000)];
                break;
            case 4:
                $clean += ['width' => $this->number($data['width'] ?? null), 'height' => $this->number($data['height'] ?? null)];
                break;
            default:
                abort(422);
        }

        return $clean;
    }

    private function number(mixed $value, int $min = 0, int $max = 10000000): int
    {
        abort_unless((is_int($value) || is_float($value)) && is_finite((float) $value) && $value >= $min && $value <= $max, 422);

        return (int) $value;
    }
}
