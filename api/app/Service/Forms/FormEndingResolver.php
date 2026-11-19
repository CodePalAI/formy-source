<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;
use Illuminate\Support\Facades\Log;

/**
 * Which ending this particular answer earns.
 *
 * A form used to finish the same way for everyone. The rules this resolver
 * reads let a qualified lead land on a booking link while everybody else gets
 * a plain thank-you, without the author maintaining two forms and hoping the
 * right people find the right one.
 *
 * Rules are read in order and the first match wins, which is the only ordering
 * an author can reason about without holding the whole set in their head: they
 * write the narrow case first and the catch-all last, exactly as they would
 * say it out loud. Nothing matching is not a failure — it is the ordinary
 * case, and it means the form's single configured ending is used untouched.
 */
class FormEndingResolver
{
    public const ACTION_MESSAGE = 'message';

    public const ACTION_REDIRECT = 'redirect';

    /**
     * The winning rule, normalised, or null when the form's default ending
     * stands.
     *
     * @param  array|null  $computedValues  Totals already worked out for this
     *                                      response; resolved from the answers when null.
     * @return array{action: string, submitted_text: ?string, redirect_url: ?string}|null
     */
    public static function resolve(Form $form, array $submissionData, ?array $computedValues = null): ?array
    {
        $rules = $form->ending_rules;

        if (!is_array($rules) || count($rules) === 0) {
            return null;
        }

        foreach ($rules as $rule) {
            if (!is_array($rule)) {
                continue;
            }

            $action = $rule['action'] ?? null;

            if (!in_array($action, [self::ACTION_MESSAGE, self::ACTION_REDIRECT], true)) {
                continue;
            }

            // An ending with nothing in it would replace a working thank-you
            // page with a blank one, which reads to the respondent as a form
            // that failed. Skipped so the default below still runs.
            $text = $action === self::ACTION_MESSAGE ? trim((string) ($rule['submitted_text'] ?? '')) : '';
            $url = $action === self::ACTION_REDIRECT ? trim((string) ($rule['redirect_url'] ?? '')) : '';

            if ($action === self::ACTION_MESSAGE && $text === '') {
                continue;
            }

            if ($action === self::ACTION_REDIRECT && $url === '') {
                continue;
            }

            // A rule whose conditions are missing or half-written is skipped
            // rather than treated as "everyone". The editor writes a condition
            // the moment a field is picked, before any value is typed, so an
            // author mid-edit would otherwise hand every single respondent an
            // ending meant for a handful — silently, and only in production.
            if (!FormLogicConditionChecker::hasCompleteConditions($rule['conditions'] ?? null)) {
                continue;
            }

            try {
                $matched = FormLogicConditionChecker::conditionsMetWithForm(
                    $rule['conditions'] ?? null,
                    $submissionData,
                    $form,
                    $computedValues,
                );
            } catch (\Throwable $e) {
                Log::warning('Ending rule conditions could not be evaluated', [
                    'form_id' => $form->id,
                    'error' => $e->getMessage(),
                ]);

                continue;
            }

            if (!$matched) {
                continue;
            }

            return [
                'action' => $action,
                'submitted_text' => $action === self::ACTION_MESSAGE ? $text : null,
                'redirect_url' => $action === self::ACTION_REDIRECT ? $url : null,
            ];
        }

        return null;
    }
}
