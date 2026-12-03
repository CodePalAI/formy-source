<?php

namespace App\Service\Review;

/**
 * The rules a proposal is checked against: the general rulebook, plus — when
 * enabled and when one matches the identified form — an overlay of hints.
 *
 * Overlays never add a rule or a page map the engine depends on; they only
 * add sentences to what the model reads. Turning them off (config
 * `review.overlays`, or `review:eval --generic`) must leave the checker
 * meeting the same bar.
 */
class ReviewRulebook
{
    /** @var array<string, array<string, mixed>>|null */
    private ?array $rules = null;

    /** @var list<array<string, mixed>>|null */
    private ?array $overlays = null;

    public function __construct(private ?string $path = null)
    {
    }

    private function base(): string
    {
        return $this->path ?? resource_path('review/rulebooks');
    }

    /** @return array<string, array<string, mixed>> rule id => rule */
    public function rules(): array
    {
        if ($this->rules === null) {
            $data = require $this->base() . '/general.php';
            $this->rules = [];
            foreach ((array) ($data['rules'] ?? []) as $rule) {
                $this->rules[(string) $rule['id']] = $rule;
            }
        }

        return $this->rules;
    }

    /** @return array<string, mixed>|null */
    public function rule(?string $id): ?array
    {
        return $id === null ? null : ($this->rules()[$id] ?? null);
    }

    public function has(?string $id): bool
    {
        return $id !== null && isset($this->rules()[$id]);
    }

    /** @return list<array<string, mixed>> */
    public function overlays(): array
    {
        if ($this->overlays === null) {
            $this->overlays = [];
            foreach (glob($this->base() . '/overlays/*.php') ?: [] as $file) {
                $overlay = require $file;
                if (is_array($overlay) && isset($overlay['id'])) {
                    $this->overlays[] = $overlay;
                }
            }
            usort($this->overlays, static fn (array $a, array $b) => strcmp((string) $a['id'], (string) $b['id']));
        }

        return $this->overlays;
    }

    /**
     * The overlay for this form, when overlays are on: the carrier must
     * match and one of its markers must appear in the text of the first
     * pages. Null otherwise — the general rulebook alone ("generic mode").
     *
     * @return array<string, mixed>|null
     */
    public function overlayFor(?string $carrierKey, string $text, ?bool $enabled = null): ?array
    {
        if (! ($enabled ?? (bool) config('review.overlays', true)) || $carrierKey === null || $text === '') {
            return null;
        }
        foreach ($this->overlays() as $overlay) {
            if (($overlay['carrier'] ?? null) !== $carrierKey) {
                continue;
            }
            foreach ((array) ($overlay['markers'] ?? []) as $marker) {
                if ($marker !== '' && mb_stripos($text, (string) $marker) !== false) {
                    return $overlay;
                }
            }
        }

        return null;
    }

    /**
     * The rules as the model reads them: one line each, id first, in the
     * English of `prompt_en` (the Hebrew `check_he` is what staff read).
     */
    public function promptList(): string
    {
        $lines = [];
        foreach ($this->rules() as $id => $rule) {
            $lines[] = sprintf('- %s [%s, %s]: %s', $id, $rule['severity'], $rule['category'], $rule['prompt_en'] ?? $rule['check_he']);
        }

        return implode("\n", $lines);
    }

    /** @return list<string> */
    public function ids(): array
    {
        return array_keys($this->rules());
    }
}
