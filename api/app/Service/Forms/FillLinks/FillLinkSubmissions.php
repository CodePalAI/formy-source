<?php

namespace App\Service\Forms\FillLinks;

use App\Models\Forms\FillLink;
use App\Models\Forms\Form;
use Illuminate\Support\Facades\DB;

/**
 * Where a personal fill link meets the public form's submission path.
 *
 * The link's known (`hide`) and locked (`lock`) answers belong to the sender,
 * so they are written over whatever the browser sent before validation runs:
 * a respondent cannot change a locked price by editing the request. Fields
 * the respondent may answer or correct pass through untouched.
 *
 * A link answers once: completing it records the submission and spends it.
 */
final class FillLinkSubmissions
{
    public const REQUEST_KEY = 'fill_link_token';

    /**
     * Answers the server enforces for this request, keyed by field id, or []
     * when the request carries no live link for this form.
     *
     * @return array<string, mixed>
     */
    public static function enforcedAnswers(Form $form, mixed $token): array
    {
        $link = FillLinkService::make()->findByToken(is_string($token) ? $token : null);

        if ($link === null || (int) $link->form_id !== (int) $form->id || ! $link->isOpenable()) {
            return [];
        }

        $fields = collect((array) $form->properties)->filter(fn ($field) => is_array($field) && isset($field['id']))
            ->keyBy(fn ($field) => (string) $field['id']);
        $prefill = is_array($link->prefill) ? $link->prefill : [];
        $answers = [];

        foreach ($link->modes() as $fieldId => $mode) {
            if (! in_array($mode, [FillLink::MODE_HIDE, FillLink::MODE_LOCK], true)) {
                continue;
            }

            $field = $fields->get((string) $fieldId);
            $params = $prefill[$fieldId]['params'] ?? null;

            if ($field === null || ! is_array($params) || $params === []) {
                continue;
            }

            $answers[(string) $fieldId] = self::submissionValue($field, $params);
        }

        return $answers;
    }

    /**
     * Whether this response's signed document is outside the plan check: a
     * free test before the Fireberry trial, or a link whose document was
     * reserved when it was sent (`entitled_at_send`). Links created without a
     * reservation (the external API) meet the ordinary check at completion.
     */
    public static function quotaExempt(Form $form, mixed $token): bool
    {
        $link = FillLinkService::make()->findByToken(is_string($token) ? $token : null);

        return $link !== null
            && (int) $link->form_id === (int) $form->id
            && $link->isOpenable()
            && ($link->is_test || $link->entitled_at_send);
    }

    /**
     * quotaExempt(), asked again under the link's row lock inside the
     * response's transaction: of two answers to one link, only the one that
     * completes it is exempt. The other was admitted at the door as exempt,
     * and meets the ordinary signed quota there instead.
     */
    public static function quotaExemptLocked(Form $form, mixed $token): bool
    {
        $link = FillLinkService::make()->findByToken(is_string($token) ? $token : null);

        if ($link === null || (int) $link->form_id !== (int) $form->id) {
            return false;
        }

        /** @var FillLink|null $locked */
        $locked = FillLink::query()->whereKey($link->id)->lockForUpdate()->first();

        return $locked !== null && $locked->isOpenable() && ($locked->is_test || $locked->entitled_at_send);
    }

    /**
     * Mark the link answered, inside the submission's transaction. Silent on
     * every failure, like bulk invites: a response that carries a stale or
     * foreign token is still a legitimate response to a public form.
     */
    public static function attribute(Form $form, ?string $token, int $submissionId): ?FillLink
    {
        $link = FillLinkService::make()->findByToken($token);

        if ($link === null || (int) $link->form_id !== (int) $form->id) {
            return null;
        }

        /** @var FillLink|null $locked */
        $locked = FillLink::query()->whereKey($link->id)->lockForUpdate()->first();

        if ($locked === null || ! $locked->isOpenable()) {
            return null;
        }

        $locked->forceFill([
            'status' => FillLink::STATUS_COMPLETED,
            'completed_at' => now(),
            'submission_id' => $submissionId,
            'first_opened_at' => $locked->first_opened_at ?? now(),
        ])->save();

        // After the response commits, and never able to fail it: whatever
        // listens runs before the submission announces itself.
        DB::afterCommit(static function () use ($locked, $submissionId): void {
            try {
                event(new FillLinkCompleted($locked->id, $submissionId));
            } catch (\Throwable $exception) {
                report($exception);
            }
        });

        return $locked;
    }

    /**
     * The value a submission holds for a field, from the URL-shaped params
     * {@see \App\Service\Forms\PrefillLinkValue} produced for it.
     *
     * @param list<array{0:string,1:string}> $params
     */
    public static function submissionValue(array $field, array $params): mixed
    {
        $values = array_map(fn ($pair) => (string) ($pair[1] ?? ''), $params);
        $first = $values[0] ?? '';

        return match ($field['type'] ?? null) {
            'checkbox' => filter_var($first, FILTER_VALIDATE_BOOLEAN),
            'multi_select' => array_values($values),
            'number', 'rating', 'scale', 'slider' => is_numeric($first) ? $first + 0 : $first,
            default => $first,
        };
    }
}
