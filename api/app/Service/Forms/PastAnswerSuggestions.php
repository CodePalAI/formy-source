<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSuggestionDismissal;
use App\Service\Privacy\FormPrivacyPolicy;
use Illuminate\Contracts\Cache\LockTimeoutException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;

/**
 * Offers what previous respondents typed as choices for the next one.
 *
 * A choice field that accepts free text collects the same handful of answers
 * over and over — "קורס העשרה" typed by thirty parents in thirty slightly
 * different spellings. The obvious fix is to let a typed answer join the list,
 * and the obvious implementation is to write it into the form's options.
 *
 * That implementation is the problem. `properties` is one JSON column: two
 * submissions landing together would clobber each other, and an author with the
 * editor open PUTs the whole array back and silently wipes every option
 * respondents added. It also means a public, unauthenticated endpoint writes
 * the form's own configuration.
 *
 * So nothing is written. Suggestions are *derived* from submissions already
 * stored, and merged into the option list only in the payload a respondent
 * receives. The form on disk is exactly what its author built — which is what
 * makes this safe to switch on: turning the toggle off restores the original
 * list precisely, because it never left.
 *
 * The one piece of stored state goes the other way, and lives in its own table
 * rather than on the form: an author's refusal of a suggested answer. Keeping
 * it on the field would have rewritten the whole properties array to record it
 * — racing the editor's autosave, which is the very problem this avoids — and
 * left the refused answer readable in the public payload, which is the opposite
 * of removing it. See {@see \App\Models\Forms\FormSuggestionDismissal}.
 */
class PastAnswerSuggestions
{
    /**
     * How many recent submissions are read.
     *
     * Bounded because this runs on a page a respondent is waiting for. A
     * suggestion worth making shows up inside the last few hundred answers; one
     * that does not is exactly the typo nobody should be offered.
     */
    private const SUBMISSION_WINDOW = 500;

    /**
     * A list this long is already unusable, and a public form is an open door:
     * without a ceiling, anyone can type into it until every respondent after
     * them is scrolling through junk.
     */
    private const MAX_SUGGESTIONS = 40;

    /**
     * A suggestion is a choice, not prose. Anything longer is someone using the
     * box to write a sentence, which is a fine answer and a terrible option.
     */
    private const MAX_LENGTH = 60;

    /**
     * How many separate submissions must carry an answer before it is offered
     * to anyone else.
     *
     * This is the privacy control, and the length cap is not one: a name, a
     * phone number and "אבא בבית חולים" all fit comfortably in sixty
     * characters. Offering an answer the moment one person types it publishes
     * that person's words to every visitor afterwards. Requiring several
     * submissions means what surfaces is a category the form is missing rather
     * than somebody's private sentence.
     *
     * Counted per submission, not per occurrence — see the dedupe in
     * `collect()`. It is worth being honest about what this does and does not
     * buy: a form is a public endpoint, so somebody willing to send the
     * submissions can still push a value over the line, or use the threshold to
     * confirm a value they already guessed. What it removes is the accidental
     * case — one person's sentence becoming everybody's option — which is the
     * one that happens without anybody trying.
     *
     * The cost is that a quiet form never suggests anything. That is the right
     * way round: the feature exists to collapse a repeated answer into a
     * choice, and an answer given once is not repeated.
     */
    private const MIN_OCCURRENCES = 3;

    /**
     * How long a validating request waits for a scan already under way.
     */
    private const REBUILD_WAIT_SECONDS = 5;

    /**
     * Answers already worked out for a given form object.
     *
     * A `WeakMap` rather than an array keyed by id: a queue worker and an
     * Octane process both outlive a request, and an id-keyed static would go on
     * answering with the first result it ever computed. Entries here disappear
     * with the form instance that owns them, which is the request boundary.
     *
     * @var \WeakMap<Form, array<string, list<string>>>|null
     */
    private static ?\WeakMap $memo = null;

    private const CACHE_SECONDS = 300;

    /**
     * Suggestions per field id, for every field that asked for them.
     *
     * @return array<string, list<string>>
     */
    /**
     * @param bool $mustBeComplete when the answer decides whether a submission
     *                             is valid rather than what to offer. Offering
     *                             nothing for a moment is harmless; validating
     *                             against nothing rejects the very options the
     *                             form just handed the respondent, and does it
     *                             only sometimes, which reads as a flaky form.
     */
    public static function for(Form $form, bool $mustBeComplete = false): array
    {
        // Past-answer suggestions work by showing one respondent what previous
        // respondents typed. That is a disclosure between strangers, and on a
        // protected questionnaire it is the wrong default no matter how useful
        // the autocomplete is. Refused at the entry point so both callers —
        // the public form payload and submission validation — are covered.
        if (FormPrivacyPolicy::isProtected($form)) {
            return [];
        }

        $fields = self::participatingFields($form);

        if ($fields === []) {
            return [];
        }

        // Validating one submission asks this once per choice field, and the
        // early return above is form-scoped — so a form with one suggesting
        // field makes every other select pay too. Without memoising, a slow
        // path is multiplied by the number of fields on the form.
        self::$memo ??= new \WeakMap();

        if (isset(self::$memo[$form])) {
            return self::$memo[$form];
        }

        // Grouped by field, because that is how a refusal is recorded and how
        // it is undone. Read as one flat set, dismissing an answer on one
        // question silently withdrew it from every other question that happened
        // to collect the same word — and left it unrecoverable there, since
        // that field's restore only deletes rows bearing its own id.
        $dismissed = self::dismissals($form);

        $key = self::cacheKey($form, $fields, $dismissed);
        $cached = Cache::get($key);

        if ($cached !== null) {
            return self::$memo[$form] = $cached;
        }

        $lock = Cache::lock($key . '-rebuild', 10);

        // Whoever holds the lock is running this exact scan. Offering nothing
        // for the moment it takes is better than every request in a burst
        // hydrating five hundred submissions at once.
        if (!$lock->get()) {
            if (!$mustBeComplete) {
                return [];
            }

            // Wait for the scan already in progress rather than answering with
            // a list we know to be short.
            try {
                $lock->block(self::REBUILD_WAIT_SECONDS);
            } catch (LockTimeoutException) {
                // The holder may have finished while we waited.
                $cached = Cache::get($key);

                if ($cached !== null) {
                    return self::$memo[$form] = $cached;
                }

                // Still nobody done. Compute without the cache: slower, and
                // correct, which is the only trade available here. Written back
                // anyway — the key already carries `updated_at` and the
                // dismissals, so it cannot describe a different form.
                $suggestions = self::collect($form, $fields, $dismissed);
                Cache::put($key, $suggestions, self::CACHE_SECONDS);

                return self::$memo[$form] = $suggestions;
            }

            $cached = Cache::get($key);

            if ($cached !== null) {
                $lock->release();

                return self::$memo[$form] = $cached;
            }
        }

        try {
            $suggestions = self::collect($form, $fields, $dismissed);
            Cache::put($key, $suggestions, self::CACHE_SECONDS);

            return self::$memo[$form] = $suggestions;
        } finally {
            $lock->release();
        }
    }

    /**
     * The author's refusals, grouped by the field they were made on.
     *
     * Tolerates the table not being there. Production migrates from inside each
     * booting API task and a task that loses the lock carries on serving, so
     * for a moment after a release there are workers running this code against
     * a schema that has not caught up. Refusing to answer would take the whole
     * public form down; answering "nothing has been refused yet" is wrong for
     * exactly as long as that lasts, and wrong in the direction that keeps
     * forms loading.
     *
     * @return array<string, array<string, string>>
     */
    private static function dismissals(Form $form): array
    {
        try {
            return FormSuggestionDismissal::where('form_id', $form->id)
                ->get(['field_id', 'value_hash'])
                ->groupBy('field_id')
                ->map(fn ($rows) => $rows->pluck('value_hash', 'value_hash')->all())
                ->all();
        } catch (\Throwable $e) {
            Log::warning('Could not read suggestion dismissals', [
                'form_id' => $form->id,
                'error' => $e->getMessage(),
            ]);

            return [];
        }
    }

    /**
     * Merge the suggestions into the options the respondent is offered.
     *
     * Returns properties for the response only. Persisting these would be the
     * very thing this class exists not to do.
     *
     * @return list<array<string, mixed>>
     */
    public static function mergeInto(Form $form): array
    {
        $suggestions = self::for($form);
        $properties = $form->properties ?? [];

        if ($suggestions === []) {
            return $properties;
        }

        return collect($properties)->map(function ($property) use ($suggestions) {
            $found = $suggestions[$property['id'] ?? ''] ?? [];

            if ($found === []) {
                return $property;
            }

            $type = $property['type'];

            $property[$type]['options'] = array_merge(
                $property[$type]['options'] ?? [],
                array_map(fn (string $name) => [
                    // Id and name are the answer itself, the same shape a value
                    // typed into the box already stores. Nothing downstream can
                    // tell a suggestion from an option the author wrote, which
                    // is the point: it is just an answer.
                    'id' => $name,
                    'name' => $name,
                    'from_past_answers' => true,
                ], $found)
            );

            return $property;
        })->all();
    }

    /**
     * Fields that opted in, keyed by id.
     *
     * Suggesting is only meaningful where a respondent can type in the first
     * place, so a field that accepts neither an "other" box nor created options
     * has nothing to suggest and is skipped rather than quietly enabled.
     *
     * @return array<string, array<string, mixed>>
     */
    /**
     * The fields this form is set up to collect suggestions on, as saved.
     *
     * @return array<string, array<string, mixed>>
     */
    public static function participating(Form $form): array
    {
        return self::participatingFields($form);
    }

    private static function participatingFields(Form $form): array
    {
        $fields = [];

        foreach ($form->properties ?? [] as $property) {
            if (!in_array($property['type'] ?? null, ['select', 'multi_select'], true)) {
                continue;
            }

            if (!($property['suggest_past_answers'] ?? false)) {
                continue;
            }

            if (!self::takesTypedAnswer($property)) {
                continue;
            }

            // A field whose options are conditional is segmented on purpose —
            // a town offered only in the north. A derived answer carries no
            // conditions, so suggesting one here would hand every respondent an
            // answer the author had deliberately withheld from them, and the
            // submission would then be rejected by the very allowlist those
            // conditions build. Author-written options win.
            if (self::hasConditionalOptions($property)) {
                continue;
            }

            $fields[$property['id']] = $property;
        }

        return $fields;
    }

    /**
     * Whether a respondent can actually type an answer into this field as it is
     * rendered — which is not the same as the flags being set.
     *
     * The editor keeps `allow_other` stored while a list shows images only,
     * because the row is suppressed at render time and destroying the setting
     * would lose it for good. Reading the flag alone therefore injected derived
     * options into a picture grid, where they render as blank tiles with no
     * label and no image anyone can supply.
     *
     * @param array<string, mixed> $property
     */
    private static function takesTypedAnswer(array $property): bool
    {
        return SelectFieldInput::unlistedAnswerLimit($property) !== 0;
    }

    private static function hasConditionalOptions(array $property): bool
    {
        foreach ($property[$property['type']]['options'] ?? [] as $option) {
            if (FormLogicConditionChecker::hasCompleteConditions($option['conditions'] ?? null)) {
                return true;
            }
        }

        return false;
    }

    /**
     * @param  array<string, array<string, mixed>> $fields
     * @return array<string, list<string>>
     */
    private static function collect(Form $form, array $fields, array $dismissed): array
    {
        $counts = [];

        // One pass over the window rather than one per field. `data` is a
        // single JSON column holding every answer — including a signature's
        // inline image — so this is the expensive part of the whole feature,
        // and it is why the result is cached and rebuilt under a lock rather
        // than run per request. Reading one field out of it in SQL would be
        // cheaper still, and is the next thing to do if a large form feels it.
        $rows = FormSubmission::where('form_id', $form->id)
            ->where('status', FormSubmission::STATUS_COMPLETED)
            ->latest('id')
            ->limit(self::SUBMISSION_WINDOW)
            ->pluck('data');

        foreach ($rows as $data) {
            $answers = is_string($data) ? json_decode($data, true) : $data;

            if (!is_array($answers)) {
                continue;
            }

            foreach (array_keys($fields) as $fieldId) {
                // One submission counts once for a value, however many times it
                // contains it. Counting occurrences let a single request carry
                // `["G","G","G"]` — which a field allowing option creation
                // accepts by design — and reach the threshold on its own,
                // publishing text of the sender's choosing to every later
                // respondent and into the author's editor.
                $seen = [];

                foreach (self::answerValues($answers[$fieldId] ?? null) as $value) {
                    $key = mb_strtolower($value);

                    if (isset($seen[$key])) {
                        continue;
                    }

                    $seen[$key] = true;
                    $counts[$fieldId][$value] = ($counts[$fieldId][$value] ?? 0) + 1;
                }
            }
        }

        $suggestions = [];

        foreach ($fields as $fieldId => $field) {
            $suggestions[$fieldId] = self::rank(
                $counts[$fieldId] ?? [],
                $field,
                $dismissed[$fieldId] ?? []
            );
        }

        return array_filter($suggestions);
    }

    /**
     * @return list<string>
     */
    private static function answerValues(mixed $answer): array
    {
        $values = is_array($answer) ? $answer : [$answer];

        return collect($values)
            ->filter(fn ($value) => is_string($value))
            ->map(fn (string $value) => trim($value))
            ->filter(fn (string $value) => $value !== '' && mb_strlen($value) <= self::MAX_LENGTH)
            ->values()
            ->all();
    }

    /**
     * The answers worth offering, most-given first.
     *
     * @param  array<string, int>          $counts
     * @param  array<string, mixed>        $field
     * @return list<string>
     */
    private static function rank(array $counts, array $field, array $dismissed): array
    {
        $type = $field['type'];

        // Case-insensitively, so "כן" and "כֵּן " do not both get offered.
        $excluded = collect($field[$type]['options'] ?? [])
            ->pluck('name')
            ->filter(fn ($name) => is_string($name))
            ->map(fn (string $name) => mb_strtolower(trim($name)))
            ->flip();

        $seen = [];

        return collect($counts)
            ->filter(fn (int $count) => $count >= self::MIN_OCCURRENCES)
            ->sortDesc()
            ->keys()
            // A PHP array key coerces a canonical numeric string to an int, and
            // a year or a class number is a perfectly ordinary answer. Left as
            // an int it reaches the author's editor as a JSON number, which
            // then fails the string rule on the way back — so the one answer
            // they cannot dismiss is the one they most often want to.
            ->map(fn ($value) => (string) $value)
            ->reject(function (string $value) use ($excluded, $dismissed, &$seen) {
                $key = mb_strtolower($value);

                if ($excluded->has($key) || isset($seen[$key])) {
                    return true;
                }

                if (isset($dismissed[FormSuggestionDismissal::hash($value)])) {
                    return true;
                }

                $seen[$key] = true;

                return false;
            })
            ->take(self::MAX_SUGGESTIONS)
            ->values()
            ->all();
    }

    /**
     * Invalidated by what the author controls — the form itself, and their
     * refusals. A submission arriving or being deleted does *not* invalidate
     * it: the list only moves at the TTL, which is the trade for not paying the
     * scan on every page view. A deleted answer can therefore still be offered
     * for a few minutes, which is why the window is short.
     *
     * @param  array<string, array<string, mixed>> $fields
     */
    private static function cacheKey(Form $form, array $fields, array $dismissed): string
    {
        return 'form-past-answer-suggestions-' . md5(json_encode([
            'form' => $form->id,
            'updated' => (string) $form->updated_at,
            'fields' => $fields,
            'dismissed' => $dismissed,
        ]));
    }
}
