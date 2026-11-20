<?php

namespace App\Service\Templates;

use Illuminate\Support\Facades\Log;
use Sentry\Severity;
use Sentry\State\Scope;
use Throwable;
use UnexpectedValueException;

/**
 * Formy's edits to the English upstream template records the API serves
 * (resources/data/forms/templates/upstream-claim-edits.json).
 *
 * A template page shows its record's Hebrew layer, but API readers get the
 * English record, and some records offer what Formy doesn't serve: a Zapier
 * integration of the product's own, Stripe, a payment gateway, or a feature
 * above Free without its plan. apply() edits one record as the API serves it.
 * The catalog is fetched live, so upstream can reword a record at any time and
 * an edit would silently stop matching: after each catalog refresh, audit()
 * reads the served records for a count that differs from the file's and for a
 * reading the edits were meant to remove, and report() sends what it finds to
 * Sentry. The records are served either way.
 */
final class UpstreamClaimEdits
{
    public const PATH = 'data/forms/templates/upstream-claim-edits.json';

    /** The columns whose words the rules and edits change; questions at any depth. */
    private const TEXT_COLUMNS = ['name', 'short_description', 'description', 'questions'];

    /** The residual patterns also read the form itself: field names, help and options. */
    private const RESIDUAL_COLUMNS = [...self::TEXT_COLUMNS, 'structure'];

    /** The most findings one Sentry event or log line carries. */
    private const REPORT_LIMIT = 50;

    private const EXCERPT_RADIUS = 60;

    /** @var array{rules: list<array<string, mixed>>, edits: array<string, array<string, mixed>>, structure: array<string, array<string, mixed>>, residual: list<array<string, mixed>>}|null */
    private ?array $config = null;

    /** Why the file could not be read, so a request reads it once, not once per record. */
    private ?Throwable $unreadable = null;

    public function __construct(private readonly ?string $path = null)
    {
    }

    /**
     * The record as the API serves it.
     *
     * @param  array<string, mixed>  $record
     * @return array<string, mixed>
     */
    public function apply(array $record): array
    {
        try {
            return $this->edit($record)[0];
        } catch (Throwable) {
            // A file the API can't read or apply fails no request: the record goes
            // out as upstream wrote it, and the refresh's audit reports why.
            return $record;
        }
    }

    /**
     * What differs from the file in the records a refresh will serve, before
     * they are edited: a rule, edit or structure change that matches a record
     * a different number of times than the file expects, and a residual
     * pattern that still matches once the edits are applied.
     *
     * @param  iterable<mixed>  $records
     * @return list<array<string, mixed>>
     */
    public function audit(iterable $records): array
    {
        $config = $this->config();
        $findings = [];

        foreach ($records as $record) {
            if (! is_array($record) || ! is_string($record['slug'] ?? null)) {
                continue;
            }
            $slug = $record['slug'];
            [$edited, $counts] = $this->edit($record);

            foreach ($counts as $id => $found) {
                $expected = $this->expected($id, $slug);
                if ($found !== $expected) {
                    $findings[] = ['kind' => 'count', 'slug' => $slug, 'edit' => $id, 'expected' => $expected, 'found' => $found];
                }
            }

            foreach ($config['residual'] as $residual) {
                $excerpts = [];
                $this->eachString($edited, self::RESIDUAL_COLUMNS, function (string $text, string $where) use ($residual, &$excerpts) {
                    foreach ($residual['regexes'] as $regex) {
                        $found = preg_match_all($regex, $text, $matches, PREG_OFFSET_CAPTURE);
                        if ($found === false) {
                            throw new UnexpectedValueException("Upstream claim pattern {$residual['id']} failed: " . preg_last_error_msg());
                        }
                        foreach ($matches[0] as [$match, $offset]) {
                            $excerpts[] = $where . ': ' . $this->excerpt($text, $offset, strlen($match));
                        }
                    }
                });
                $allowed = (int) ($residual['allow'][$slug] ?? 0);
                if (count($excerpts) > $allowed) {
                    $findings[] = [
                        'kind' => 'residual', 'slug' => $slug, 'pattern' => $residual['id'],
                        'allowed' => $allowed, 'found' => count($excerpts), 'excerpts' => array_slice($excerpts, 0, 3),
                    ];
                }
            }
        }

        return $findings;
    }

    /**
     * One Sentry event per kind of finding, so a refresh that finds both
     * raises two issues at most, and each refresh that still finds them adds
     * an event to the same issue.
     *
     * @param  list<array<string, mixed>>  $findings
     */
    public function report(array $findings): void
    {
        foreach (['residual', 'count'] as $kind) {
            $ofKind = array_values(array_filter($findings, fn (array $finding) => $finding['kind'] === $kind));
            if ($ofKind === []) {
                continue;
            }

            $records = count(array_unique(array_column($ofKind, 'slug')));
            $message = $kind === 'residual'
                ? sprintf('Upstream template records still offer what Formy does not serve after its edits: %d finding(s) in %d record(s).', count($ofKind), $records)
                : sprintf('Upstream template records no longer match Formy\'s claim edits as expected: %d count(s) differ in %d record(s).', count($ofKind), $records);
            $context = ['total' => count($ofKind), 'findings' => array_slice($ofKind, 0, self::REPORT_LIMIT)];

            // A warning stays out of Sentry's log leg, so the capture below is
            // the one Sentry event for this kind in this refresh.
            Log::warning($message, $context);

            try {
                \Sentry\withScope(function (Scope $scope) use ($kind, $message, $context): void {
                    $scope->setFingerprint(['upstream-template-claims', $kind]);
                    $scope->setTag('upstream_template_claims', $kind);
                    $scope->setContext('upstream_template_claims', $context);
                    $scope->setLevel(Severity::error());
                    \Sentry\captureException(new UpstreamClaimsDrifted($message));
                });
            } catch (Throwable) {
                // Reporting must never fail the refresh. Without a DSN the SDK is inert.
            }
        }
    }

    /**
     * @param  array<string, mixed>  $record
     * @return array{0: array<string, mixed>, 1: array<string, int>}
     */
    private function edit(array $record): array
    {
        $config = $this->config();
        $slug = is_string($record['slug'] ?? null) ? $record['slug'] : '';
        $counts = [];

        foreach ($config['rules'] as $rule) {
            $found = 0;
            $record = $this->mapStrings($record, function (string $text) use ($rule, &$found): string {
                $edited = preg_replace($rule['regex'], $rule['replace'], $text, -1, $matches);
                $found += $matches;

                return $edited ?? $text;
            });
            if ($found > 0 || isset($rule['expected'][$slug])) {
                $counts[$rule['id']] = $found;
            }
        }

        foreach ($config['edits'] as $id => $edit) {
            if ($edit['slug'] !== $slug) {
                continue;
            }
            $found = 0;
            $record = $this->mapStrings($record, function (string $text) use ($edit, &$found): string {
                $edited = str_replace($edit['find'], $edit['replace'], $text, $matches);
                $found += $matches;

                return $edited;
            });
            $counts[$id] = $found;
        }

        foreach ($config['structure'] as $id => $change) {
            if ($change['slug'] !== $slug) {
                continue;
            }
            [$record, $counts[$id]] = $this->changeStructure($record, $change);
        }

        return [$record, $counts];
    }

    /** How many times the file expects an edit to match a record. */
    private function expected(string $id, string $slug): int
    {
        $config = $this->config();
        foreach ($config['rules'] as $rule) {
            if ($rule['id'] === $id) {
                return (int) ($rule['expected'][$slug] ?? 0);
            }
        }

        return (int) ($config['edits'][$id]['expected'] ?? 1);
    }

    /**
     * @param  array<string, mixed>  $record
     * @param  array<string, mixed>  $change
     * @return array{0: array<string, mixed>, 1: int}
     */
    private function changeStructure(array $record, array $change): array
    {
        $structure = $record['structure'] ?? null;
        if (! is_array($structure)) {
            return [$record, 0];
        }

        if (! isset($change['property'])) {
            $record['structure'] = array_replace($structure, $change['set']);

            return [$record, 1];
        }

        foreach ((array) ($structure['properties'] ?? []) as $index => $property) {
            if (is_array($property) && ($property['id'] ?? null) === $change['property']) {
                $structure['properties'][$index] = array_replace($property, $change['set']);
                $record['structure'] = $structure;

                return [$record, 1];
            }
        }

        return [$record, 0];
    }

    /**
     * @param  array<string, mixed>  $record
     * @param  callable(string): string  $edit
     * @return array<string, mixed>
     */
    private function mapStrings(array $record, callable $edit): array
    {
        foreach (self::TEXT_COLUMNS as $column) {
            if (is_string($record[$column] ?? null)) {
                $record[$column] = $edit($record[$column]);
            } elseif (is_array($record[$column] ?? null)) {
                array_walk_recursive($record[$column], function (&$value) use ($edit) {
                    if (is_string($value)) {
                        $value = $edit($value);
                    }
                });
            }
        }

        return $record;
    }

    /**
     * @param  array<string, mixed>  $record
     * @param  list<string>  $columns
     * @param  callable(string, string): void  $read
     */
    private function eachString(array $record, array $columns, callable $read): void
    {
        foreach ($columns as $column) {
            if (is_string($record[$column] ?? null)) {
                $read($record[$column], $column);
            } elseif (is_array($record[$column] ?? null)) {
                array_walk_recursive($record[$column], function ($value) use ($read, $column) {
                    if (is_string($value)) {
                        $read($value, $column);
                    }
                });
            }
        }
    }

    private function excerpt(string $text, int $offset, int $length): string
    {
        $start = max(0, $offset - self::EXCERPT_RADIUS);
        $excerpt = substr($text, $start, $length + 2 * self::EXCERPT_RADIUS);

        return trim((string) preg_replace('/\s+/u', ' ', strip_tags(mb_scrub($excerpt, 'UTF-8'))));
    }

    /** @return array{rules: list<array<string, mixed>>, edits: array<string, array<string, mixed>>, structure: array<string, array<string, mixed>>, residual: list<array<string, mixed>>} */
    private function config(): array
    {
        if ($this->config !== null) {
            return $this->config;
        }
        if ($this->unreadable !== null) {
            throw $this->unreadable;
        }

        try {
            return $this->config = $this->read();
        } catch (Throwable $error) {
            throw $this->unreadable = $error;
        }
    }

    /** @return array{rules: list<array<string, mixed>>, edits: array<string, array<string, mixed>>, structure: array<string, array<string, mixed>>, residual: list<array<string, mixed>>} */
    private function read(): array
    {
        $path = $this->path ?? resource_path(self::PATH);
        $raw = is_file($path) ? file_get_contents($path) : false;
        if ($raw === false) {
            throw new UnexpectedValueException("Missing upstream claim edits file: {$path}");
        }
        $data = json_decode($raw, true, 512, JSON_THROW_ON_ERROR);
        if (($data['schema'] ?? null) !== 1) {
            throw new UnexpectedValueException('Unsupported upstream claim edits schema.');
        }

        $rules = [];
        foreach ((array) ($data['rules'] ?? []) as $rule) {
            if (! is_string($rule['id'] ?? null) || $rule['id'] === '') {
                throw new UnexpectedValueException('Upstream claim rule needs an id.');
            }
            if (! is_string($rule['replace'] ?? null) || strpbrk($rule['replace'], '$\\') !== false) {
                throw new UnexpectedValueException('Upstream claim rule ' . ($rule['id'] ?? '?') . ' needs a literal replace.');
            }
            $rules[] = [...$rule, 'regex' => self::compile($rule['pattern'], 'u')];
        }
        $edits = [];
        foreach (array_values((array) ($data['edits'] ?? [])) as $index => $edit) {
            if (! is_string($edit['slug'] ?? null) || $edit['slug'] === '') {
                throw new UnexpectedValueException("Upstream claim edit {$index} names no template.");
            }
            if (! is_string($edit['find'] ?? null) || $edit['find'] === '' || ! is_string($edit['replace'] ?? null)) {
                throw new UnexpectedValueException("Upstream claim edit {$index} needs a find and a replace.");
            }
            $edits["edits[{$index}]"] = $edit;
        }
        $structure = [];
        foreach (array_values((array) ($data['structure'] ?? [])) as $index => $change) {
            if (! is_string($change['slug'] ?? null) || $change['slug'] === '') {
                throw new UnexpectedValueException("Upstream structure change {$index} names no template.");
            }
            if (! is_array($change['set'] ?? null) || $change['set'] === []) {
                throw new UnexpectedValueException("Upstream structure change {$index} sets nothing.");
            }
            if (array_key_exists('property', $change) && (! is_string($change['property']) || $change['property'] === '')) {
                throw new UnexpectedValueException("Upstream structure change {$index} names no property.");
            }
            $structure["structure[{$index}]"] = $change;
        }
        $residual = [];
        foreach (array_values((array) ($data['residual'] ?? [])) as $index => $entry) {
            if (! is_string($entry['id'] ?? null) || $entry['id'] === '' || ! is_array($entry['patterns'] ?? null)) {
                throw new UnexpectedValueException("Upstream residual entry {$index} needs an id and patterns.");
            }
            $residual[] = [...$entry, 'regexes' => array_map(fn (string $pattern) => self::compile($pattern, 'iu'), $entry['patterns'])];
        }

        return ['rules' => $rules, 'edits' => $edits, 'structure' => $structure, 'residual' => $residual];
    }

    private static function compile(string $pattern, string $flags): string
    {
        $regex = '~' . str_replace('~', '\\~', $pattern) . '~' . $flags;
        if (@preg_match($regex, '') === false) {
            throw new UnexpectedValueException("Invalid upstream claim pattern: {$pattern}");
        }

        return $regex;
    }
}
