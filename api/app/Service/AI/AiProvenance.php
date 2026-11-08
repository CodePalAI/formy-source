<?php

namespace App\Service\AI;

use App\Models\Forms\AI\AiFormCompletion;
use App\Models\Forms\Form;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Collection;

/**
 * Answer "was this form built with AI, and how sure are we?".
 *
 * `ai_form_completions.form_id` is the recorded answer, but it is only as old
 * as the migration that added it and only as reliable as the browser tab that
 * reported it. A generation whose author reloaded before the first save, or
 * anything generated before 2026-08-29, left no link at all — and an empty
 * panel then reads as "built by hand", which is a different claim from "we
 * have no record".
 *
 * So provenance is graded rather than asserted. Every block the AI produces is
 * given a server-side UUID by `FormBlueprintSanitizer`, and that id travels
 * unchanged into `forms.properties`. An id in common is therefore proof, not a
 * guess: it is the same identifier, not a similar one. Everything weaker than
 * that stays labelled as unproven and is never written to `form_id`.
 *
 * Four grades, in descending confidence. The distinction between the middle two
 * is the whole point: `result` is what the model made, so those ids prove
 * authorship, while `context` is the form as it stood when the request was
 * sent, so those ids prove only that the request was aimed at this form. A
 * request that failed, or a chat turn that changed nothing, leaves the second
 * kind of trace and none of the first — and calling that authorship would be
 * exactly the guess-dressed-as-a-record this class exists to prevent.
 *
 *   - `linked`   The row says so. Recorded at save time.
 *   - `matched`  Unlinked, but the form still carries blocks this completion
 *                produced. Authorship, proven by identifier.
 *   - `targeted` Unlinked, but the form still carries blocks this completion
 *                was shown. Proves the request was made against this form.
 *                Says nothing about what, if anything, it wrote.
 *   - `possible` Unlinked, nothing in common, but the same person ran it inside
 *                this form's lifetime. A lead for an operator, never a
 *                statement about the form.
 */
class AiProvenance
{
    public const GRADE_LINKED = 'linked';
    public const GRADE_MATCHED = 'matched';
    public const GRADE_TARGETED = 'targeted';
    public const GRADE_POSSIBLE = 'possible';

    /**
     * How long before a form's creation an unlinked completion may still be
     * considered a lead for it.
     *
     * Whole-form generation runs before the form exists, and the author may
     * read the result, adjust the prompt, and regenerate several times before
     * saving anything. An hour covers that session without sweeping in the
     * unrelated form they built that morning.
     */
    public const LEAD_WINDOW_HOURS = 1;

    /** Never hold more than this many unlinked rows in memory for one form. */
    public const CANDIDATE_SCAN_LIMIT = 200;

    /**
     * How many of a form's block ids the proof query may search for at once.
     *
     * The search is already narrowed to unlinked rows belonging to the form's
     * own people before any id is compared, so the ids are matched against a
     * small set of rows rather than the table. The cap only stops a form with
     * thousands of blocks from building a statement to match.
     */
    private const PROOF_NEEDLE_LIMIT = 250;

    /**
     * Every block id this completion is known to have produced or been shown.
     *
     * Both halves matter and they mean different things. `result` is what the
     * model made: those ids prove authorship. `context` is the form as it stood
     * when the request was made: those ids prove the request was aimed at this
     * form, which is the only evidence a failed generation leaves behind.
     *
     * @return list<string>
     */
    public static function blockIdsOf(AiFormCompletion $completion): array
    {
        return self::collectIds([
            $completion->getAttribute('result'),
            $completion->getAttribute('context'),
        ]);
    }

    /**
     * The block ids this completion actually produced.
     *
     * The only evidence of authorship there is. Kept separate from `context`
     * because a request carries the form it was sent with, and crediting a
     * model for the fields it was merely shown would turn every failed
     * generation into a claim that it built the form.
     *
     * @return list<string>
     */
    public static function resultBlockIdsOf(AiFormCompletion $completion): array
    {
        return self::collectIds([$completion->getAttribute('result')]);
    }

    /**
     * The block ids this completion was shown when it ran.
     *
     * Proves the request was aimed at a particular form, which for a failed
     * generation is the only trace left behind.
     *
     * @return list<string>
     */
    public static function contextBlockIdsOf(AiFormCompletion $completion): array
    {
        return self::collectIds([$completion->getAttribute('context')]);
    }

    /**
     * The block ids this form currently carries.
     *
     * @return list<string>
     */
    public static function blockIdsOfForm(Form $form): array
    {
        return self::collectIds([$form->properties]);
    }

    /**
     * Pull every UUID-shaped `id` out of an arbitrarily nested payload.
     *
     * Shape-checked rather than key-path-walked: the blueprint, the chat
     * context, and the saved properties all nest blocks differently and have
     * changed shape more than once. A v4 UUID is specific enough that a false
     * positive would have to be another block id, which is the thing we want.
     *
     * @param  array<int, mixed>  $payloads
     * @return list<string>
     */
    private static function collectIds(array $payloads): array
    {
        $found = [];

        $walk = function ($node) use (&$walk, &$found): void {
            if (is_string($node)) {
                // Only strings that could open a JSON document are parsed. The
                // payloads here also carry prompts and generated question text,
                // and running a JSON parse over every sentence in a form costs
                // more than the ids it would find.
                $trimmed = ltrim($node);
                if ($trimmed === '' || ($trimmed[0] !== '{' && $trimmed[0] !== '[')) {
                    return;
                }

                $decoded = json_decode($node, true);
                if (is_array($decoded)) {
                    $walk($decoded);
                }

                return;
            }

            if (!is_array($node)) {
                return;
            }

            foreach ($node as $key => $value) {
                if ($key === 'id' && is_string($value) && self::looksLikeBlockId($value)) {
                    $found[$value] = true;

                    continue;
                }

                if (is_array($value) || is_string($value)) {
                    $walk($value);
                }
            }
        };

        foreach ($payloads as $payload) {
            $walk($payload);
        }

        return array_keys($found);
    }

    /**
     * Only real UUIDs count.
     *
     * Option ids, integration ids, and legacy numeric block ids all live under
     * the same key and none of them is unique across forms, so matching on them
     * would turn proof back into a guess.
     */
    private static function looksLikeBlockId(string $value): bool
    {
        return (bool) preg_match(
            '/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i',
            $value
        );
    }

    /**
     * Unlinked completions that might belong to this form, already graded.
     *
     * Two passes, because the two grades are found in different ways and only
     * one of them is a guess.
     *
     * Proof is not a matter of timing. A form built in March and extended with
     * AI in September carries the September blocks just as plainly, so the
     * search for shared ids deliberately has no time bound — bounding it was
     * the difference between reporting that form as AI-assisted and reporting
     * it as unproven. Leads keep the window, because proximity is the entire
     * claim being made about them.
     *
     * Both passes are scoped to the form's own people — its creator plus the
     * workspace members who could have opened its editor — because an unlinked
     * row carries a prompt, and a prompt is the author's words. Widening this
     * to "anyone" to catch one more match would put one customer's sentences
     * on another customer's support page.
     *
     * @return Collection<int, AiFormCompletion>
     */
    public static function unlinkedNear(Form $form): Collection
    {
        $actorIds = self::actorIdsFor($form);

        if ($actorIds === []) {
            return collect();
        }

        return self::unlinkedSharingBlocks($form, $actorIds)
            ->concat(self::unlinkedWithinWindow($form))
            ->unique('id')
            ->values();
    }

    /**
     * Unlinked completions that name one of this form's blocks, at any age.
     *
     * @param  list<int>  $actorIds
     * @return Collection<int, AiFormCompletion>
     */
    private static function unlinkedSharingBlocks(Form $form, array $actorIds): Collection
    {
        $needles = array_slice(self::blockIdsOfForm($form), 0, self::PROOF_NEEDLE_LIMIT);

        if ($needles === []) {
            return collect();
        }

        return self::unlinkedFor($actorIds)
            ->where(function ($query) use ($needles) {
                foreach ($needles as $needle) {
                    // Safe to inline as a pattern: every needle has been through
                    // `looksLikeBlockId`, so it is hex and hyphens and cannot
                    // carry a `%` or `_` of its own.
                    $query->orWhereRaw(self::asText('result').' LIKE ?', ['%'.$needle.'%'])
                        ->orWhereRaw(self::asText('context').' LIKE ?', ['%'.$needle.'%']);
                }
            })
            ->get();
    }

    /**
     * Unlinked completions run by this form's author during its lifetime.
     *
     * The author alone, not the workspace. A lead rests on nothing but timing,
     * and timing is not enough to justify reprinting a colleague's prompt —
     * which may be about an entirely different customer's form — on this
     * record. The proof pass is safe to widen to the whole workspace precisely
     * because it rests on identity rather than coincidence.
     *
     * @return Collection<int, AiFormCompletion>
     */
    private static function unlinkedWithinWindow(Form $form): Collection
    {
        if ($form->creator_id === null) {
            return collect();
        }

        $from = $form->created_at?->copy()->subHours(self::LEAD_WINDOW_HOURS);
        $until = $form->updated_at?->copy()->addHours(self::LEAD_WINDOW_HOURS)
            ?? $form->created_at?->copy()->addHours(self::LEAD_WINDOW_HOURS);

        return self::unlinkedFor([(int) $form->creator_id])
            ->when($from !== null, fn ($query) => $query->where('created_at', '>=', $from))
            ->when($until !== null, fn ($query) => $query->where('created_at', '<=', $until))
            ->get();
    }

    /**
     * The shared shape of both candidate passes.
     *
     * @param  list<int>  $actorIds
     */
    private static function unlinkedFor(array $actorIds): Builder
    {
        return AiFormCompletion::query()
            ->whereNull('form_id')
            ->whereIn('user_id', $actorIds)
            ->with('user:id,name,email')
            ->latest('created_at')
            ->latest('id')
            ->limit(self::CANDIDATE_SCAN_LIMIT);
    }

    /**
     * A JSON column read as text, spelled the way the active driver spells it.
     *
     * Postgres will not apply `LIKE` to a `json` column, and MySQL has no
     * `TEXT` cast target. The installation may be either.
     */
    private static function asText(string $column): string
    {
        $driver = AiFormCompletion::query()->getConnection()->getDriverName();

        return sprintf(
            'CAST(%s AS %s)',
            $column,
            in_array($driver, ['mysql', 'mariadb'], true) ? 'CHAR' : 'TEXT'
        );
    }

    /**
     * Grade one unlinked completion against a form's current block ids.
     *
     * Authorship is checked first and separately. Only when the form carries
     * nothing this completion produced does the weaker question get asked —
     * was it at least aimed here?
     *
     * A completion that produced or was shown blocks, none of which this form
     * carries, is not a lead for this form at all: it demonstrably belongs to a
     * different one. Saying so is both more accurate and the thing that keeps a
     * colleague's unrelated prompt off this record.
     *
     * @param  list<string>  $formBlockIds
     * @return array{grade: string, shared_block_ids: int}
     */
    public static function gradeUnlinked(AiFormCompletion $completion, array $formBlockIds): array
    {
        $authored = count(array_intersect(self::resultBlockIdsOf($completion), $formBlockIds));

        if ($authored > 0) {
            return ['grade' => self::GRADE_MATCHED, 'shared_block_ids' => $authored];
        }

        $shown = count(array_intersect(self::contextBlockIdsOf($completion), $formBlockIds));

        if ($shown > 0) {
            return ['grade' => self::GRADE_TARGETED, 'shared_block_ids' => $shown];
        }

        return ['grade' => self::GRADE_POSSIBLE, 'shared_block_ids' => 0];
    }

    /**
     * Whoever could plausibly have run AI against this form.
     *
     * @return list<int>
     */
    private static function actorIdsFor(Form $form): array
    {
        $ids = [];

        if ($form->creator_id !== null) {
            $ids[] = (int) $form->creator_id;
        }

        if ($form->workspace !== null) {
            foreach ($form->workspace->users()->pluck('users.id') as $id) {
                $ids[] = (int) $id;
            }
        }

        return array_values(array_unique($ids));
    }
}
