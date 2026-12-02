<?php

namespace App\Service\Studio;

use App\Models\Studio\StudioTemplate;
use App\Service\Studio\Engine\DocsEngineClient;
use Illuminate\Support\Facades\Log;

/**
 * What a Word template is, read from the engine's analysis and what a
 * person corrected in it: a letterhead to write a form into, or a full form
 * of its own (BTL's «דף עזר לפקיד», October 20: a header, a checklist and a
 * footer table, into whose checklist the form was put); its parts as the
 * person last marked them; where a form's content can go, or nowhere until
 * the person marks it; and what is worth saying about it, in Hebrew, each
 * with its next step. Never a zero-height strip for a region, never an
 * engine warning swallowed.
 */
final class StudioTemplateReading
{
    /** The kinds a person gives a part in the editor; `ignore` leaves it out of every form. */
    public const PERSON_KINDS = ['header', 'footer', 'declaration', 'signatures', 'fixed_text', 'ignore'];

    /** Kinds that stand for the page's frame rather than its body. */
    private const FRAME = ['header', 'footer'];

    /** The kinds the API itself acts on: whether a form brings its own declaration and signatures. */
    private const API_KINDS = ['declaration', 'signatures', 'fixed_text'];

    /** The least height of a region a form's content can go into, as a fraction of the page. */
    public const MIN_REGION = 0.02;

    /** The least free space a suggested region is: room for a few lines. */
    private const MIN_SUGGESTED = 0.05;

    /** A body this full on its first page, with no room this tall in it, is a form of its own. */
    private const FULL_FORM_FILLED = 0.4;

    private const FULL_FORM_GAP = 0.15;

    /** Parts closer than this are one run of lines (a list, a table). */
    private const TOUCHING = 0.012;

    /** Lines this close in height on two pages stand in the same place on each. */
    private const SAME_HEIGHT = 0.01;

    /**
     * Its parts as they are now: each with the kind it has (the person's,
     * else the engine's), the engine's, which of them it is, and whether the
     * engine acts on it yet.
     *
     * @return list<array{id: string, kind: string, engine_kind: string, kind_source: string, applied: bool, roles: list<string>, page: int, box: array{x: float, y: float, w: float, h: float}, block_kind: ?string, letterhead: bool, excerpt: string, group: ?string, group_kind: ?string}>
     */
    public static function parts(StudioTemplate $template): array
    {
        $analysis = (array) ($template->analysis ?? []);
        $marked = (array) ($analysis['person_kinds'] ?? []);
        $acts = self::engineActsOnFrame();
        $moves = self::engineMovesToFrame();
        $roles = self::engineReadsRoles();
        $parts = [];
        foreach ((array) ($analysis['parts'] ?? []) as $part) {
            if (! is_array($part) || ! is_string($part['id'] ?? null) || ! is_array($part['box'] ?? null)) {
                continue;
            }
            $engine = (string) ($part['kind'] ?? 'fixed_text');
            $person = in_array($marked[$part['id']] ?? null, self::PERSON_KINDS, true) ? $marked[$part['id']] : null;
            $kind = $person ?? $engine;
            $parts[] = [
                'id' => $part['id'],
                'kind' => $kind,
                'engine_kind' => $engine,
                'kind_source' => $person === null ? 'engine' : 'person',
                // A block of the body made a header or footer, or left out: the engine's to do. The
                // engine's own declaration or signature block made text, or the other of the two:
                // the engine's too, which it is told as a role (`roles`, from roles_from).
                'applied' => $person === null || ((! self::needsEngine($engine, $kind) || ($kind === 'ignore' ? $acts : $moves))
                    && (! self::ownedByEngine($engine, $kind) || $roles)),
                'page' => (int) ($part['page'] ?? 1),
                'box' => $part['box'],
                // What a person may make it, each of which does something: a body block any kind
                // (the frame and leaving it out are the engine's, from part_kinds_from); the Word
                // file's own header or footer nothing - it stays as it is.
                'roles' => in_array($engine, self::FRAME, true) ? [] : array_values(array_filter(self::PERSON_KINDS, static fn (string $role) => match ($role) {
                    'ignore' => $acts,
                    'header', 'footer' => $moves,
                    default => true,
                })),
                'block_kind' => is_string($part['block_kind'] ?? null) ? $part['block_kind'] : null,
                'letterhead' => ($part['letterhead'] ?? false) === true,
                'excerpt' => is_string($part['excerpt'] ?? null) ? $part['excerpt'] : '',
                // The list or checklist it is one line of, kept whole (0.5.3.6).
                'group' => is_string($part['group'] ?? null) ? $part['group'] : null,
                'group_kind' => is_string($part['group'] ?? null) ? (string) ($part['group_kind'] ?? 'list') : null,
            ];
        }

        return $parts;
    }

    /**
     * The analysis with a person's corrections: each `{id, kind}`, a kind
     * equal to the engine's taking the correction back.
     *
     * @param  list<array{id: string, kind: string}>  $changes
     * @return array<string, mixed>
     */
    public static function withPartKinds(StudioTemplate $template, array $changes): array
    {
        $analysis = (array) ($template->analysis ?? []);
        $engine = [];
        foreach ((array) ($analysis['parts'] ?? []) as $part) {
            if (is_array($part) && is_string($part['id'] ?? null)) {
                $engine[$part['id']] = (string) ($part['kind'] ?? 'fixed_text');
            }
        }
        $roles = array_column(self::parts($template), 'roles', 'id');

        $marked = (array) ($analysis['person_kinds'] ?? []);
        foreach ($changes as $change) {
            $id = (string) ($change['id'] ?? '');
            if (! isset($engine[$id])) {
                throw \Illuminate\Validation\ValidationException::withMessages(['parts' => trans('studio.template.part_not_found')]);
            }
            // The Word file's own header and footer stay as they are: no kind of a person's changes them.
            if (in_array($engine[$id], self::FRAME, true) && $change['kind'] !== $engine[$id]) {
                throw \Illuminate\Validation\ValidationException::withMessages(['parts' => trans('studio.template.frame_fixed')]);
            }
            if ($change['kind'] === $engine[$id]) {
                unset($marked[$id]);

                continue;
            }
            // Only a kind that does something to this part (its `roles`): a stale tab or a direct
            // call never saves a mark that changes nothing.
            if (! in_array($change['kind'], $roles[$id] ?? [], true)) {
                throw \Illuminate\Validation\ValidationException::withMessages(['parts' => trans('studio.template.kind_not_offered')]);
            }
            $marked[$id] = $change['kind'];
        }
        $analysis['person_kinds'] = $marked;

        return $analysis;
    }

    /** Whether a form in this template brings no declaration of its own: the template has one. */
    public static function hasDeclaration(StudioTemplate $template): bool
    {
        return self::has($template, 'declaration', 'has_declaration');
    }

    /** Whether a form in this template brings no signature block of its own: the template has one. */
    public static function hasSignatures(StudioTemplate $template): bool
    {
        return self::has($template, 'signatures', 'has_signatures');
    }

    /**
     * What the engine is told of a person's corrections, when it acts on
     * them: the blocks to leave out, those to print as the header or the
     * footer of every page, and the role each part a person made a
     * declaration, a signature block or fixed text has (`roles`, applied
     * before the engine reads its own: its own signature block made text
     * leaves room for the form's).
     *
     * @return array<string, array<int|string, string>>
     */
    public static function engineOptions(StudioTemplate $template): array
    {
        if (! $template->isWord()) {
            return [];
        }
        $options = ['remove_blocks' => [], 'header_blocks' => [], 'footer_blocks' => [], 'roles' => []];
        $roles = self::engineReadsRoles();
        foreach (self::parts($template) as $part) {
            if ($part['kind_source'] !== 'person') {
                continue;
            }
            if (in_array($part['kind'], self::API_KINDS, true)) {
                if ($roles) {
                    $options['roles'][$part['id']] = $part['kind'];
                }

                continue;
            }
            if (! self::needsEngine($part['engine_kind'], $part['kind']) || ! $part['applied']) {
                continue;
            }
            match ($part['kind']) {
                'ignore' => $options['remove_blocks'][] = $part['id'],
                'header' => $options['header_blocks'][] = $part['id'],
                'footer' => $options['footer_blocks'][] = $part['id'],
                default => null,
            };
        }

        return array_filter($options);
    }

    /** What a sample is drawn by, of a person's corrections. */
    public static function signature(StudioTemplate $template): string
    {
        $marked = (array) (($template->analysis ?? [])['person_kinds'] ?? []);
        ksort($marked);

        // And what the engine is told of them, which changes with what the engine does.
        return hash('sha256', (string) json_encode([$marked, self::engineOptions($template)]));
    }

    /**
     * A letterhead, a full form of its own, or null for a template that is
     * not a Word file read by the engine.
     */
    public static function layout(StudioTemplate $template): ?string
    {
        $page = self::page($template, 1);
        if ($page === null) {
            return null;
        }
        // The engine's reading of the rendered page, where it gives one (0.5.3.6).
        $kind = self::engineReading($template) ? (string) $template->analysis['document_kind'] : null;

        return $kind ?? ($page['filled'] >= self::FULL_FORM_FILLED && $page['largest_gap'] < self::FULL_FORM_GAP ? 'full_form' : 'letterhead');
    }

    /**
     * Where a form's content would go, to show: the free space between the
     * template's parts where the engine would put it (between the header
     * and the footer, never on the footer), when there is room for a few
     * lines there; null for a full form, and wherever there is no such room
     * - the person marks it.
     *
     * @return array{page: int, box: array{x: float, y: float, w: float, h: float}}|null
     */
    public static function suggestedRegion(StudioTemplate $template): ?array
    {
        // A form of its own is never offered a place: the room after it (the blank of its last
        // page) would leave its own lists before the new form. The person marks it.
        if (self::layout($template) !== 'letterhead') {
            return null;
        }
        // The engine's own, from the rendered page (0.5.3.6): as tall as the room there is,
        // never past the footer, and the next page's body (`new_page`) when the first is full.
        if (self::engineReading($template)) {
            $region = $template->analysis['suggested_region'] ?? null;

            return is_array($region) && is_array($region['box'] ?? null) && (float) ($region['box']['h'] ?? 0) >= self::MIN_REGION ? $region : null;
        }
        // Where the engine puts the content when no region is chosen: its place, else its region.
        $analysis = (array) $template->analysis;
        $point = collect((array) ($analysis['insert_points'] ?? []))->first(static fn ($point) => is_array($point)
            && ($point['id'] ?? null) === ($analysis['suggested_insert_at'] ?? false) && is_numeric($point['page'] ?? null) && is_array($point['box'] ?? null));
        $engine = is_array($point) ? $point : (is_array($analysis['suggested_region'] ?? null) ? $analysis['suggested_region'] : null);
        $pageNumber = (int) ($engine['page'] ?? 1);
        $page = self::page($template, $pageNumber);
        if ($page === null) {
            return null;
        }
        $y = $engine === null ? $page['bottom'] : (float) $engine['box']['y'];

        // The free space the engine's place is in; on or under the footer, the last one above it.
        $chosen = null;
        foreach ($page['gaps'] as $gap) {
            if ($y >= $gap['top'] - self::TOUCHING && $y <= $gap['bottom'] + self::TOUCHING) {
                $chosen = $gap;
            }
        }
        if ($chosen === null && $y >= $page['bottom'] - self::TOUCHING && $page['gaps'] !== []) {
            $last = end($page['gaps']);
            $chosen = abs($last['bottom'] - $page['bottom']) < 0.001 ? $last : null;
        }
        if ($chosen === null || $chosen['bottom'] - $chosen['top'] < self::MIN_SUGGESTED) {
            return null;
        }

        return ['page' => $pageNumber, 'box' => [
            'x' => round($page['column'][0], 4),
            'y' => round($chosen['top'] + 0.005, 4),
            'w' => round($page['column'][1] - $page['column'][0], 4),
            'h' => round($chosen['bottom'] - $chosen['top'] - 0.01, 4),
        ]];
    }

    /**
     * What is worth saying about the template, a sentence each with its
     * next step: what the engine reported (reading it, or drawing a sample
     * or a form in it), and what code sees - a full form, no room for a
     * form, a region on the footer or inside a list, a part that looks like
     * the header's or the footer's, a correction the engine does not act on
     * yet.
     *
     * @param  list<mixed>  $drawn  the engine's warnings from the last sample or form drawn in it
     * @return list<array{code: string, text_he: string, part_id: ?string, action: string, part_ids?: list<string>}>
     */
    public static function warnings(StudioTemplate $template, array $drawn = []): array
    {
        if (! $template->isWord() || ! is_array($template->analysis)) {
            return self::engineWarnings($drawn);
        }
        $analysis = (array) $template->analysis;
        $warnings = [];
        $layout = self::layout($template);
        $region = is_array($template->content_region) ? $template->content_region : null;

        if ($layout === 'full_form' && $region === null) {
            // Naming only the header and the footer the Word file has.
            $warnings[] = ['code' => 'full_form', 'text_he' => trans('studio.template.warnings.' . self::fullFormSentence($template), [], 'he'), 'part_id' => null, 'action' => 'mark_region', 'level' => 'warning'];
        } elseif ($layout === 'letterhead' && $region === null && self::suggestedRegion($template) === null) {
            $warnings[] = self::warning('no_region', null, 'mark_region');
        }
        if ($region !== null) {
            $warnings = [...$warnings, ...self::regionWarnings($template, $region)];
        }
        // Said once, however many parts the person marked.
        $pending = array_values(array_unique(array_column(array_filter(self::parts($template), static fn (array $part) => ! $part['applied']), 'id')));
        if (count($pending) === 1) {
            $warnings[] = self::warning('part_not_applied', $pending[0], 'pick_part');
        } elseif ($pending !== []) {
            $warnings[] = [
                'code' => 'part_not_applied',
                'text_he' => StudioHebrew::trans('studio.template.warnings.parts_not_applied', [], count($pending)),
                'part_id' => null,
                'action' => 'pick_part',
                'level' => 'warning',
                'part_ids' => $pending,
            ];
        }
        $warnings = [...$warnings, ...self::frameWarnings($template)];

        $engine = [...(array) ($analysis['warnings'] ?? []), ...(array) ($analysis['sample_warnings'] ?? []), ...$drawn];
        $warnings = [...$warnings, ...self::engineWarnings($engine, self::parts($template))];

        // One sentence per thing said.
        $seen = [];

        return array_values(array_filter($warnings, static function (array $warning) use (&$seen): bool {
            $key = $warning['code'] . '|' . ($warning['part_id'] ?? '') . '|' . $warning['text_he'];
            if (isset($seen[$key])) {
                return false;
            }
            $seen[$key] = true;

            return true;
        }));
    }

    /**
     * The engine's warnings in Hebrew, each with its next step: those it
     * says reading a template ("static_page_count: …") and drawing in one
     * ("form_code_not_placed: …", "signatures_in_template: …"); one it does
     * not explain is said plainly, and logged.
     *
     * @param  list<mixed>  $warnings
     * @param  list<array<string, mixed>>  $parts
     * @return list<array{code: string, text_he: string, part_id: ?string, action: string}>
     */
    public static function engineWarnings(array $warnings, array $parts = []): array
    {
        $known = array_flip(array_column($parts, 'id'));
        // The part a warning names ("b9", "b7:before"), when the template has it.
        $part = static function (string $detail, bool $last = false) use ($known): ?string {
            preg_match_all('/[\w.-]+/u', $detail, $found);
            $ids = array_values(array_filter($found[0], static fn (string $id) => isset($known[$id])));

            return $ids === [] ? null : ($last ? end($ids) : $ids[0]);
        };

        $out = [];
        foreach ($warnings as $warning) {
            if (! is_string($warning) || trim($warning) === '') {
                continue;
            }
            [$code, $detail] = array_pad(array_map('trim', explode(':', $warning, 2)), 2, '');
            $out[] = match ($code) {
                'static_page_count' => [
                    'code' => $code,
                    'text_he' => StudioHebrew::trans('studio.template.notes.static_page_count', ['text' => \Illuminate\Support\Str::limit($detail, 60, '…')]),
                    'part_id' => null,
                    'action' => 'none',
                    'level' => 'warning',
                ],
                // The form's number is not added to a template's own header: said quietly, nothing to do.
                'form_code_not_placed' => ['level' => 'info'] + self::warning($code, null, 'none'),
                // Said by an engine candidate on every template, and taken out (0.5.3.6): never said.
                'form_code_no_place' => null,
                // Where the sections were drawn could not be read (0.5.3.15): the form is whole, only the
                // preview's frames are missing - never said, and logged, as the engine asks of what it has
                // never seen.
                'sections_unavailable' => self::unsaid($code, $detail),
                // Where the form's own parts were drawn in a Word template could not be read
                // (0.5.3.16): the same - the form is whole, only the sample's frames are missing.
                'parts_unavailable' => self::unsaid($code, $detail),
                // The template's own header reaches over its body with boxes or pictures that do not
                // wrap; a form's body is put below them (0.5.3.8). Said quietly: nothing to do.
                'header_overlaps_body' => ['level' => 'info'] + self::warning($code, null, 'none'),
                // A form drawn with its body put so: the same, said once. On page 1, a part of the
                // template moved below the header's boxes because what was above it was left out -
                // the empty lines that cleared them, or any other part ("page 1 (b4 starts 1.7 cm
                // lower, the blocks above it left out)", 0.5.3.10): said of that part.
                // On page 1 with no part named, the form itself starts below them ("page 1 (the form
                // starts 1.3 cm lower)"): said of page 1, never as the pages after it.
                'body_moved_below_header' => match (true) {
                    preg_match('/^page\s+1\b.*?\b(b\d+)\s+starts\b/u', $detail, $moved) === 1 => [
                        'level' => 'info', 'code' => $code, 'text_he' => trans('studio.template.warnings.body_moved_below_header_page_1', [], 'he'),
                        'part_id' => isset($known[$moved[1]]) ? $moved[1] : null, 'action' => 'none',
                    ],
                    preg_match('/^page\s+1\b/u', $detail) === 1 => [
                        'level' => 'info', 'code' => $code, 'text_he' => trans('studio.template.warnings.body_moved_below_header_form_page_1', [], 'he'),
                        'part_id' => null, 'action' => 'none',
                    ],
                    default => ['level' => 'info'] + self::warning($code, null, 'none'),
                },
                'signatures_in_template' => self::warning($code, collect($parts)->firstWhere('kind', 'signatures')['id'] ?? null, 'pick_part'),
                'declaration_in_template' => self::warning($code, collect($parts)->firstWhere('kind', 'declaration')['id'] ?? null, 'pick_part'),
                'missing_glyphs', 'glyphs_missing' => self::glyphs($detail),
                // Drawing in it: the content put after a list, not inside it ("b7:before -> b9:before").
                'insert_moved' => self::warning($code, $part($detail, true), 'mark_region'),
                // A part the person marked that the file no longer has.
                'block_unknown' => self::warning($code, $part($detail), 'pick_part'),
                // A part that ends a section of the file, or a frame the file does not have: left where it is.
                'block_kept' => [
                    'code' => $code,
                    'text_he' => trans('studio.template.warnings.' . match (true) {
                        str_contains($detail, 'section') => 'block_kept_section',
                        str_contains($detail, 'no header') => 'block_kept_no_header',
                        str_contains($detail, 'no footer') => 'block_kept_no_footer',
                        default => 'block_kept',
                    }, [], 'he'),
                    'part_id' => $part($detail),
                    'action' => 'none',
                    'level' => 'warning',
                ],
                default => self::unexplained($warning),
            };
        }

        // One sentence per thing said: a template's two headers, a form put below the header the
        // template already says reaches over its body, and a page count typed on every page, once.
        $seen = [];
        $overlap = in_array('header_overlaps_body', array_column(array_filter($out), 'code'), true);
        $belowHeader = trans('studio.template.warnings.body_moved_below_header', [], 'he');
        // The form below the header's boxes on page 1, beside the line about the pages after it: said once, as that line.
        $formPageOne = trans('studio.template.warnings.body_moved_below_header_form_page_1', [], 'he');
        $afterFirst = $overlap || in_array($belowHeader, array_column(array_filter($out), 'text_he'), true);

        return array_values(array_filter($out, static function (?array $warning) use (&$seen, $overlap, $belowHeader, $formPageOne, $afterFirst): bool {
            if ($warning === null || ($overlap && $warning['code'] === 'body_moved_below_header' && $warning['text_he'] === $belowHeader)
                || ($afterFirst && $warning['text_he'] === $formPageOne)) {
                return false;
            }
            $key = $warning['code'] === 'static_page_count' ? 'static_page_count' : $warning['code'] . '|' . ($warning['part_id'] ?? '') . '|' . $warning['text_he'];
            if (isset($seen[$key])) {
                return false;
            }
            $seen[$key] = true;

            return true;
        }));
    }

    /**
     * Symbols a font of the template has no letters for. The engine draws a
     * symbol font's characters (Wingdings, Webdings) as real ones, and says
     * how many have no equivalent and are left out (0.5.3.6); those are worth
     * saying, the rest are drawn.
     *
     * @return array{code: string, text_he: string, part_id: null, action: string}|null
     */
    private static function glyphs(string $detail): ?array
    {
        if (preg_match('/(\d+)\s+with no equivalent/u', $detail, $left) === 1) {
            return [
                'code' => 'missing_glyphs',
                'text_he' => StudioHebrew::trans('studio.template.warnings.symbols_left_out', [], (int) $left[1]),
                'part_id' => null,
                'action' => 'none',
                'level' => 'warning',
            ];
        }

        return preg_match('/\b(?:wingdings|webdings)\b/iu', $detail) === 1 ? null : self::warning('missing_glyphs', null, 'none');
    }

    /**
     * A region the person chose that a form would spoil the template in: on
     * the footer, or inside a list or table of the template's own.
     *
     * @param  array<string, mixed>  $region
     * @return list<array{code: string, text_he: string, part_id: ?string, action: string}>
     */
    private static function regionWarnings(StudioTemplate $template, array $region): array
    {
        $page = self::page($template, (int) ($region['page'] ?? 1));
        if ($page === null || ! is_array($region['box'] ?? null)) {
            return [];
        }
        $warnings = [];
        $top = (float) $region['box']['y'];
        $bottom = $top + (float) $region['box']['h'];
        if ($top < $page['top'] - self::TOUCHING && $page['has_header']) {
            $warnings[] = self::warning('region_on_header', null, 'mark_region');
        }
        if ($bottom > $page['bottom'] + self::TOUCHING && $page['has_footer']) {
            $warnings[] = self::warning('region_on_footer', null, 'mark_region');
        }

        // Between two lines of one run of the body (a checklist, a table): the form would split it.
        // The engine's groups say which runs are one list (0.5.3.6); before them, lines that touch.
        $grouped = self::engineReading($template);
        $body = $page['body_parts'];
        foreach ($body as $index => $part) {
            $next = $body[$index + 1] ?? null;
            if ($next === null) {
                break;
            }
            $end = $part['box']['y'] + $part['box']['h'];
            $inRun = $grouped
                ? $part['group'] !== null && $part['group'] === $next['group']
                : $next['box']['y'] - $end < self::TOUCHING && $index > 0
                    && $part['box']['y'] - ($body[$index - 1]['box']['y'] + $body[$index - 1]['box']['h']) < self::TOUCHING;
            if ($inRun && $top >= $end - self::TOUCHING && $top <= $next['box']['y'] + self::TOUCHING) {
                $warnings[] = self::warning('region_in_list', $next['id'], 'mark_region');
                break;
            }
        }

        return $warnings;
    }

    /**
     * A line of the body that is the frame's: one the template repeats at
     * the same height on two pages or more and that opens or closes the
     * body of its page (a header or a footer typed into the body), named in
     * the sentence, on its first page. Where a line merely sits under the
     * header or above the footer it is the form's own - in BTL's clerk sheet
     * the checklist's last item, first on page 2, and a letterhead's title;
     * and so is a row repeated mid-page («שם משפחה שם פרטי מספר זהות» for
     * each of two people): never the frame's, which would print it on every
     * page of every form.
     *
     * @return list<array{code: string, text_he: string, part_id: ?string, action: string, level: string}>
     */
    private static function frameWarnings(StudioTemplate $template): array
    {
        // Said only where the person can do what it says: mark the line the header or the footer.
        if (! self::engineMovesToFrame()) {
            return [];
        }
        $parts = self::parts($template);
        $firstOfPage = [];
        $lastOfPage = [];
        foreach ($parts as $part) {
            if (in_array($part['engine_kind'], [...self::FRAME, 'placeholder', 'empty'], true)) {
                continue;
            }
            if (! isset($firstOfPage[$part['page']]) || $part['box']['y'] < $firstOfPage[$part['page']]['box']['y']) {
                $firstOfPage[$part['page']] = $part;
            }
            if (! isset($lastOfPage[$part['page']]) || $part['box']['y'] > $lastOfPage[$part['page']]['box']['y']) {
                $lastOfPage[$part['page']] = $part;
            }
        }

        $lines = [];
        foreach ($parts as $part) {
            $text = mb_strtolower(StudioTextAnalyzer::canonical($part['excerpt']));
            if ($part['kind_source'] === 'person' || in_array($part['engine_kind'], [...self::FRAME, 'title', 'placeholder', 'empty'], true)
                || preg_match_all('/\p{L}/u', $text) < 2) {
                continue;
            }
            $lines[$text][] = $part;
        }

        $warnings = [];
        foreach ($lines as $same) {
            usort($same, static fn (array $a, array $b) => [$a['page'], $a['box']['y']] <=> [$b['page'], $b['box']['y']]);
            $first = $same[0];
            $pages = [];
            foreach ($same as $part) {
                if (abs((float) $part['box']['y'] - (float) $first['box']['y']) <= self::SAME_HEIGHT) {
                    $pages[$part['page']] = true;
                }
            }
            $opens = ($firstOfPage[$first['page']]['id'] ?? null) === $first['id'];
            $closes = ($lastOfPage[$first['page']]['id'] ?? null) === $first['id'];
            if (count($pages) < 2 || (! $opens && ! $closes) || ($first['page'] > 1 && $opens)) {
                continue;
            }
            $code = match (true) {
                $opens && $closes => (float) $first['box']['y'] + (float) $first['box']['h'] / 2 < 0.5 ? 'header_outside' : 'footer_inside_body',
                $opens => 'header_outside',
                default => 'footer_inside_body',
            };
            $warnings[] = [
                'code' => $code,
                'text_he' => StudioHebrew::trans('studio.template.warnings.' . $code, ['text' => \Illuminate\Support\Str::limit($first['excerpt'], 40, '…', preserveWords: true)]),
                'part_id' => $first['id'],
                'action' => 'pick_part',
                'level' => 'warning',
            ];
        }

        return $warnings;
    }

    /**
     * One page as code reads it: where its body starts and ends (under the
     * header, above the footer), its body parts top to bottom, the free
     * space between them, how full it is, and its column.
     *
     * @return array{top: float, bottom: float, has_header: bool, has_footer: bool, body_parts: list<array<string, mixed>>, gaps: list<array{top: float, bottom: float}>, filled: float, largest_gap: float, column: array{0: float, 1: float}}|null
     */
    private static function page(StudioTemplate $template, int $number): ?array
    {
        $analysis = is_array($template->analysis) ? $template->analysis : [];
        if (! $template->isWord() || ($analysis['mode'] ?? null) !== 'analyzed') {
            return null;
        }
        $parts = array_values(array_filter(self::parts($template), static fn (array $part) => $part['page'] === $number));
        $pages = array_column((array) ($analysis['pages'] ?? []), 'page');
        if ($parts === [] && ! in_array($number, $pages, true)) {
            return null;
        }

        $headers = array_filter($parts, static fn (array $part) => $part['kind'] === 'header');
        $footers = array_filter($parts, static fn (array $part) => $part['kind'] === 'footer');
        $top = $headers === [] ? 0.06 : max(array_map(static fn (array $part) => $part['box']['y'] + $part['box']['h'], $headers));
        $bottom = $footers === [] ? 0.94 : min(array_map(static fn (array $part) => $part['box']['y'], $footers));
        // A marker for the content and an empty line are where content may go, not content.
        $body = array_values(array_filter($parts, static fn (array $part) => ! in_array($part['kind'], [...self::FRAME, 'ignore', 'placeholder', 'empty'], true)));
        usort($body, static fn (array $a, array $b) => $a['box']['y'] <=> $b['box']['y']);

        // The body's lines as runs, each clipped to the body.
        $gaps = [];
        $cursor = $top;
        $filled = 0.0;
        foreach ($body as $part) {
            $start = max($top, (float) $part['box']['y']);
            $end = min($bottom, (float) $part['box']['y'] + (float) $part['box']['h']);
            if ($end <= $cursor) {
                continue;
            }
            if ($start > $cursor) {
                $gaps[] = ['top' => $cursor, 'bottom' => $start];
            }
            $filled += $end - max($start, $cursor);
            $cursor = $end;
        }
        if ($bottom > $cursor) {
            $gaps[] = ['top' => $cursor, 'bottom' => $bottom];
        }
        $height = max(0.01, $bottom - $top);
        $column = $parts === []
            ? [0.1, 0.9]
            : [min(array_map(static fn (array $part) => (float) $part['box']['x'], $parts)), max(array_map(static fn (array $part) => (float) $part['box']['x'] + (float) $part['box']['w'], $parts))];

        return [
            'top' => $top,
            'bottom' => $bottom,
            'has_header' => $headers !== [],
            'has_footer' => $footers !== [],
            'body_parts' => $body,
            'gaps' => $gaps,
            'filled' => $filled / $height,
            'largest_gap' => $gaps === [] ? 0.0 : max(array_map(static fn (array $gap) => $gap['bottom'] - $gap['top'], $gaps)),
            'column' => $column,
        ];
    }

    private static function has(StudioTemplate $template, string $kind, string $flag): bool
    {
        $parts = self::parts($template);
        $touched = collect($parts)->contains(static fn (array $part) => $part['kind_source'] === 'person' && ($part['kind'] === $kind || $part['engine_kind'] === $kind));

        return $touched
            ? collect($parts)->contains(static fn (array $part) => $part['kind'] === $kind)
            : (bool) (($template->analysis ?? [])[$flag] ?? false);
    }

    /** A full form's sentence: what it keeps of the Word file's own header and footer, only those it has. */
    private static function fullFormSentence(StudioTemplate $template): string
    {
        [$header, $footer] = self::frameBands($template);

        return match (true) {
            $header && $footer => 'full_form',
            $header => 'full_form_header',
            $footer => 'full_form_footer',
            default => 'full_form_no_frame',
        };
    }

    /**
     * Why a full form is not drawn in yet, and what to do: mark the place, or
     * choose the whole body, named as the editor names it for the header and
     * footer the Word file has («כל הגוף שבין הכותרות», «…שמתחת לכותרת
     * העליונה», «…שמעל הכותרת התחתונה», «כל העמוד»), and under a logo with
     * its organisation's details at the top of the body (`parts[].letterhead`),
     * footer or not: «כל הגוף שמתחת ללוגו ופרטי הארגון».
     */
    public static function regionNeeded(StudioTemplate $template): string
    {
        [$header, $footer] = self::frameBands($template);
        $letterhead = collect(self::parts($template))->contains(static fn (array $part) => $part['letterhead']);

        return trans('studio.template.' . match (true) {
            $letterhead => 'region_needed_below_letterhead',
            $header && $footer => 'region_needed',
            $header => 'region_needed_below_header',
            $footer => 'region_needed_above_footer',
            default => 'region_needed_page',
        });
    }

    /** @return array{0: bool, 1: bool} whether the Word file has its own header, and its own footer */
    private static function frameBands(StudioTemplate $template): array
    {
        $frame = array_column(self::parts($template), 'engine_kind');

        return [in_array('header', $frame, true), in_array('footer', $frame, true)];
    }

    /** Whether the engine read the rendered template itself (0.5.3.6): its kind, its region, its lists. */
    private static function engineReading(StudioTemplate $template): bool
    {
        return in_array(($template->analysis ?? [])['document_kind'] ?? null, StudioTemplateAnalyzer::DOCUMENT_KINDS, true);
    }

    /** Whether the engine prints a body block marked the header or the footer on every page, over nothing of the frame's own. */
    private static function engineMovesToFrame(): bool
    {
        $from = config('studio.templates.frame_moves_from');

        return is_string($from) && $from !== '' && app(DocsEngineClient::class)->movesBlocksToFrame();
    }

    /** Whether giving a part this kind is the engine's to do: a body block made the frame, or left out. */
    private static function needsEngine(string $engine, string $kind): bool
    {
        return $kind === 'ignore' || (in_array($kind, self::FRAME, true) && ! in_array($engine, self::FRAME, true));
    }

    /** The engine's own declaration or signature block, made text or the other of the two: a role only the engine can apply. */
    private static function ownedByEngine(string $engine, string $kind): bool
    {
        return in_array($engine, ['declaration', 'signatures'], true) && $kind !== $engine && in_array($kind, self::API_KINDS, true);
    }

    /** Whether the engine applies the roles a person gave a Word template's parts before reading its own. */
    public static function engineReadsRoles(): bool
    {
        $from = config('studio.templates.roles_from');

        return is_string($from) && $from !== '' && app(DocsEngineClient::class)->readsTemplateRoles();
    }

    /** Whether the engine leaves out, or prints as the header or footer, the blocks a person marked so. */
    public static function engineActsOnFrame(): bool
    {
        $from = config('studio.templates.part_kinds_from');

        return is_string($from) && $from !== '' && app(DocsEngineClient::class)->actsOnTemplateParts();
    }

    /** @return array{code: string, text_he: string, part_id: ?string, action: string, level: string} */
    private static function warning(string $code, ?string $partId, string $action): array
    {
        return ['code' => $code, 'text_he' => trans('studio.template.warnings.' . $code, [], 'he'), 'part_id' => $partId, 'action' => $action, 'level' => 'warning'];
    }

    /** @return array{code: string, text_he: string, part_id: null, action: string} */
    private static function unexplained(string $warning): array
    {
        Log::info('Studio template warning not explained', ['warning' => \Illuminate\Support\Str::limit($warning, 200)]);

        return ['code' => 'engine', 'text_he' => trans('studio.template.warnings.engine', [], 'he'), 'part_id' => null, 'action' => 'none', 'level' => 'warning'];
    }

    /** A warning the person is never told, logged for us: nothing in the form is missing for it. */
    private static function unsaid(string $code, string $detail): null
    {
        Log::warning('Studio engine warning not said', ['code' => $code, 'detail' => \Illuminate\Support\Str::limit($detail, 200, '')]);

        return null;
    }
}
