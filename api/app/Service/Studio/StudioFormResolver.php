<?php

namespace App\Service\Studio;

use App\Models\Studio\StudioDocument;
use App\Models\Workspace;
use Illuminate\Support\Collection;

/**
 * The forms a person names, found in the library: "972", "בל/972", "טופס
 * 8003", or words of a title.
 *
 * One form often has several documents: the Hebrew PDF, an accessible copy,
 * the Arabic version, a Word file. The answer reads the main one — Hebrew
 * only, not an accessible copy, a PDF, with text — and names the others.
 */
class StudioFormResolver
{
    /**
     * @param  list<string>  $forms  as the person named them
     * @param  list<string>|null  $selected  the documents they selected, used when they named none
     * @return array{documents: list<StudioDocument>, others: array<string, list<StudioDocument>>, missing: list<array{form: string, near: list<StudioDocument>}>, ambiguous: list<array{form: string, candidates: list<StudioDocument>}>, too_many: bool}
     */
    public function resolve(Workspace $workspace, array $forms, ?array $selected): array
    {
        $library = StudioDocument::forWorkspace($workspace)
            ->whereNotNull('current_version_id')
            // In the order they were uploaded (ids are time-ordered), so no
            // choice below rests on the order the database returns rows in.
            ->orderBy('id')
            // Whether each has text, not the text: a library is hundreds of forms.
            ->with(['currentVersion' => fn ($version) => $version
                ->select(['id', 'document_id', 'thumbnail_path', 'created_at'])
                ->selectRaw('(text_excerpt IS NOT NULL AND LENGTH(text_excerpt) > 20) AS has_text')])
            ->get(['id', 'title', 'form_code', 'folder', 'format', 'language', 'original_filename', 'current_version_id', 'paired_document_id']);

        $out = ['documents' => [], 'others' => [], 'missing' => [], 'ambiguous' => [], 'too_many' => false];

        if ($forms === []) {
            $chosen = $library->whereIn('id', (array) $selected)->values();
            if ($chosen->count() > 2) {
                $out['too_many'] = true;
                $out['ambiguous'][] = ['form' => '', 'candidates' => $chosen->take(4)->all()];

                return $out;
            }
            foreach ($chosen as $document) {
                $out['documents'][] = $document;
                $out['others'][$document->id] = $this->siblings($library, $document);
            }

            return $out;
        }

        if (count($forms) > 2) {
            $out['too_many'] = true;
        }

        foreach (array_slice($forms, 0, $out['too_many'] ? 4 : 2) as $form) {
            $family = $this->family($library, $form);

            if ($family->isEmpty()) {
                $out['missing'][] = ['form' => $form, 'near' => $this->near($library, $form)];

                continue;
            }

            // A title that names more than one form is asked about.
            $codes = $family->map(fn (StudioDocument $document) => self::familyKey($document))->unique();
            if ($codes->count() > 1) {
                $out['ambiguous'][] = ['form' => $form, 'candidates' => $codes->map(fn (string $key) => $this->main($family->filter(fn ($document) => self::familyKey($document) === $key)))->take(4)->values()->all()];

                continue;
            }

            $main = $this->main($family);
            if (! in_array($main, $out['documents'], true)) {
                $out['documents'][] = $main;
                $out['others'][$main->id] = $family->reject(fn (StudioDocument $document) => $document->is($main))->values()->all();
            }
        }

        return $out;
    }

    /** What to call a form in a sentence: its code, else its title. */
    public static function label(StudioDocument $document): string
    {
        return $document->form_code !== null && $document->form_code !== ''
            ? trans('studio.chat.form_label', ['code' => $document->form_code], 'he')
            : StudioHebrew::quote((string) $document->title);
    }

    /** One form's documents: by its code, else by the words of its title. */
    private function family(Collection $library, string $form): Collection
    {
        $code = StudioQuery::formCode($form);
        if ($code !== null) {
            $byCode = $library->filter(fn (StudioDocument $document) => self::codeOf($document) === $code);
            if ($byCode->isNotEmpty()) {
                return $byCode->values();
            }

            // A document whose code was not read: its file name or title carries it.
            return $library->filter(fn (StudioDocument $document) => preg_match('/(?<!\d)' . preg_quote($code, '/') . '(?!\d)/u', $document->original_filename . ' ' . $document->title) === 1)->values();
        }

        $words = self::words($form);
        if ($words === []) {
            return collect();
        }

        return $library->filter(function (StudioDocument $document) use ($words) {
            $title = StudioTextAnalyzer::canonical((string) $document->title);

            return collect($words)->every(fn (string $word) => mb_stripos($title, $word) !== false);
        })->values();
    }

    /**
     * The main document of a form: Hebrew only before bilingual, an
     * accessible or Arabic copy last, a PDF before Word, with text, then the
     * original before its copies: the one uploaded first. Not the newest
     * version: that is kept to the second, so which copy it named turned on
     * how fast the copies were uploaded, and an edit to one copy made it the
     * form's main document.
     */
    private function main(Collection $family): StudioDocument
    {
        return $family->sortBy(fn (StudioDocument $document) => [
            match ($document->language) {
                'he' => 0,
                'mixed' => 1,
                default => 2,
            },
            preg_match('/נגיש|ערבית|arab/iu', (string) $document->folder) === 1 ? 1 : 0,
            match ($document->format) {
                'pdf' => 0,
                'docx' => 1,
                default => 2,
            },
            $document->currentVersion?->has_text ? 0 : 1,
            // Time-ordered: the first uploaded first.
            (string) $document->id,
        ])->first();
    }

    /** @return list<StudioDocument> the other documents of the same form */
    private function siblings(Collection $library, StudioDocument $document): array
    {
        $code = self::codeOf($document);
        if ($code === null) {
            return [];
        }

        return $library->filter(fn (StudioDocument $other) => ! $other->is($document) && self::codeOf($other) === $code)->values()->all();
    }

    /**
     * Forms a person may have meant: codes a digit or two away, else titles
     * sharing a word.
     *
     * @return list<StudioDocument>
     */
    private function near(Collection $library, string $form): array
    {
        $code = StudioQuery::formCode($form);
        $mains = $library->groupBy(fn (StudioDocument $document) => self::familyKey($document))->map(fn (Collection $family) => $this->main($family));

        if ($code !== null) {
            return $mains->filter(fn (StudioDocument $document) => self::codeOf($document) !== null && levenshtein((string) self::codeOf($document), $code) <= 2)
                ->sortBy(fn (StudioDocument $document) => [levenshtein((string) self::codeOf($document), $code), (string) $document->form_code])
                ->take(3)->values()->all();
        }

        $words = self::words($form);

        return $mains->map(fn (StudioDocument $document) => [$document, collect($words)->filter(fn (string $word) => mb_stripos((string) $document->title, $word) !== false)->count()])
            ->filter(fn (array $pair) => $pair[1] > 0)
            ->sortByDesc(fn (array $pair) => $pair[1])
            ->take(3)->map(fn (array $pair) => $pair[0])->values()->all();
    }

    private static function codeOf(StudioDocument $document): ?string
    {
        return $document->form_code === null ? null : StudioQuery::formCode((string) $document->form_code);
    }

    private static function familyKey(StudioDocument $document): string
    {
        return self::codeOf($document) ?? 'doc:' . $document->id;
    }

    /** @return list<string> the words of a title as typed, without "טופס" and quotes */
    private static function words(string $form): array
    {
        $form = (string) preg_replace('/["\'״׳“”„]|^\s*טופס\s+/u', '', StudioTextAnalyzer::canonical($form));

        return array_values(array_filter(explode(' ', $form), static fn (string $word) => mb_strlen($word) >= 2));
    }
}
