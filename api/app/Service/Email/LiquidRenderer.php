<?php

namespace App\Service\Email;

use Illuminate\Support\Facades\Log;
use Keepsuit\Liquid\Environment;
use Keepsuit\Liquid\EnvironmentFactory;
use Keepsuit\Liquid\Exceptions\LiquidException;
use Keepsuit\Liquid\Render\ResourceLimits;

/**
 * The one place admin-authored template strings are interpolated.
 *
 * Liquid rather than Blade, and this is the single most important decision in
 * the template system: Blade compiles to PHP, so a Blade template an admin can
 * edit is an admin-editable PHP file. Liquid has no host-language escape — it
 * cannot call functions, cannot reach object methods, and cannot include files
 * we did not hand it. Verified by test rather than assumed.
 *
 * Two modes, because rendering and validating want opposite things:
 *
 * - **Strict** (`validate`) throws on an unknown variable or filter. Used when
 *   an admin activates a template, so "you referenced `{{ form.slug }}` but
 *   this trigger has no form" is caught by a human at edit time.
 * - **Lenient** (`render`) resolves the unknown to an empty string. Used when
 *   actually sending, because at 03:00, with the recipient's inbox waiting, an
 *   email that says "שלום" instead of "שלום תומר" is a far better failure than
 *   an exception that sends nothing at all.
 */
class LiquidRenderer
{
    private ?Environment $strict = null;

    private ?Environment $lenient = null;

    /**
     * Interpolate for delivery. Never throws.
     */
    public function render(string $template, array $data): string
    {
        if (! str_contains($template, '{{') && ! str_contains($template, '{%')) {
            return $template;
        }

        try {
            $parsed = $this->lenient()->parseString($template);

            return $parsed->render($this->lenient()->newRenderContext(staticData: $this->normalize($data)));
        } catch (\Throwable $e) {
            // A template that will not parse is a bug in something an admin
            // saved, not a reason to drop the message. Logged at warning: it
            // needs fixing, but it is not an outage.
            Log::warning('Liquid render failed; falling back to empty output.', [
                'error' => $e->getMessage(),
            ]);

            return '';
        }
    }

    /**
     * Parse and render strictly, collecting problems instead of raising them.
     *
     * @return array<int, string> Human-readable errors; empty means valid.
     */
    public function validate(string $template, array $data): array
    {
        if ($template === '') {
            return [];
        }

        try {
            $parsed = $this->strict()->parseString($template);
            $parsed->render($this->strict()->newRenderContext(staticData: $this->normalize($data)));

            return [];
        } catch (LiquidException $e) {
            return [$e->getMessage()];
        } catch (\Throwable $e) {
            return [$e->getMessage()];
        }
    }

    /**
     * Every dotted variable path a template references.
     *
     * Read off the source with a regex rather than by walking the parsed AST:
     * the aim is to tell an author *which* variable is wrong, and the parse
     * tree's node shapes are internal to the library and not part of its
     * public API. A regex over `{{ ... }}` is stable across upgrades and the
     * cost of a false positive here is a warning, not a failure.
     */
    public function referencedVariables(string $template): array
    {
        preg_match_all('/\{\{-?\s*([a-zA-Z_][a-zA-Z0-9_.]*)/', $template, $output);
        preg_match_all('/\{%-?\s*(?:if|unless|elsif|for\s+\w+\s+in)\s+([a-zA-Z_][a-zA-Z0-9_.]*)/', $template, $tags);

        $found = array_merge($output[1] ?? [], $tags[1] ?? []);

        // Loop variables and Liquid's own literals are not template variables.
        $reserved = ['true', 'false', 'nil', 'null', 'empty', 'blank', 'forloop', 'tablerowloop'];

        return array_values(array_unique(array_filter(
            $found,
            fn ($path) => ! in_array(strtok($path, '.'), $reserved, true),
        )));
    }

    private function strict(): Environment
    {
        return $this->strict ??= EnvironmentFactory::new()
            ->setStrictVariables(true)
            ->setStrictFilters(true)
            ->setRethrowErrors(true)
            ->setResourceLimits($this->limits())
            ->build();
    }

    private function lenient(): Environment
    {
        return $this->lenient ??= EnvironmentFactory::new()
            ->setStrictVariables(false)
            ->setStrictFilters(false)
            ->setResourceLimits($this->limits())
            ->build();
    }

    /**
     * Caps on what a single template may do.
     *
     * An email template has no legitimate reason to loop tens of thousands of
     * times; without limits `{% for %}` over a large collection inside another
     * loop is an accidental denial of service on a queue worker.
     */
    private function limits(): ResourceLimits
    {
        return new ResourceLimits(
            renderLengthLimit: 512 * 1024,
            renderScoreLimit: 100_000,
            assignScoreLimit: 10_000,
        );
    }

    /**
     * Liquid resolves plain arrays and scalars. Anything richer — a model, a
     * Carbon instance — is flattened here rather than exposed, so a template
     * can never reach a live object graph and, through it, the database.
     */
    private function normalize(array $data): array
    {
        $normalized = [];

        foreach ($data as $key => $value) {
            $normalized[$key] = $this->normalizeValue($value);
        }

        return $normalized;
    }

    private function normalizeValue(mixed $value): mixed
    {
        if ($value instanceof \DateTimeInterface) {
            return $value->format('Y-m-d');
        }

        if ($value instanceof \Illuminate\Contracts\Support\Arrayable) {
            $value = $value->toArray();
        }

        if (is_array($value)) {
            return array_map(fn ($item) => $this->normalizeValue($item), $value);
        }

        if (is_scalar($value) || $value === null) {
            return $value;
        }

        return $value instanceof \Stringable || method_exists($value, '__toString')
            ? (string) $value
            : null;
    }
}
