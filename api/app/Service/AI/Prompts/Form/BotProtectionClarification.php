<?php

namespace App\Service\AI\Prompts\Form;

/**
 * Bot protection is never switched on behind the author's back.
 *
 * The generator used to be told to set `use_captcha: true` "for public forms
 * that attract spam (contact, lead, support)", which is most of what anyone
 * generates. The result was a CAPTCHA on forms nobody asked to protect: a
 * hurdle in front of every honest respondent, chosen by a model, discovered by
 * the owner only if they happened to open the Security tab.
 *
 * A bot check is a trade — fewer junk submissions, a slower form for everyone
 * else — and only the owner knows which side of it they want. So:
 *
 *   - asked for it in words → it stays on, and nothing is asked;
 *   - the model turned it on by itself → it goes off, and the owner is asked
 *     once, before the form opens, with "no protection" pre-selected;
 *   - the model left it off → nothing happens at all.
 *
 * The question is written here rather than by the model. It is the same
 * question every time, its Hebrew has to be right for a business owner who has
 * never heard the word CAPTCHA, and there is no reason to pay for tokens or
 * risk a bad translation to re-derive a constant.
 *
 * That also lets it carry a key the model's schema does not have. The
 * chat-edit pass that applies clarification answers can only add, update, move
 * and delete blocks — it cannot change a form setting — so an instruction like
 * "turn on bot protection" would come back as a limitation, not a change.
 * `form_settings` is applied by the client directly instead, and because this
 * question is appended after {@see FormClarifications::sanitize()}, the extra
 * key costs the response schema nothing.
 */
final class BotProtectionClarification
{
    /**
     * Words that count as asking for it.
     *
     * Deliberately narrow. A false positive here is the exact failure this
     * class exists to remove, whereas a false negative merely means the owner
     * is asked a question they can answer in one click.
     */
    private const REQUEST_PATTERNS = [
        // Hebrew: captcha (several transliterations), bots, robots, spam.
        // `זבל` only in "דואר זבל" — on its own it is household rubbish, and
        // "טופס פינוי זבל" is an ordinary municipal form, not a request.
        '/קפצ\'?ה|קאפצ\'?ה|רובוט|בוטים|בוט\b|ספאם|דואר\s*זבל|הודעות\s+זבל/u',
        // Hebrew: "human verification" / "prove you're not a robot" phrasings.
        '/אימות\s+אנושי|אימות\s+אדם|הגנה\s+מפני\s+בוטים/u',
        // English, for prompts written in English or code-switched.
        '/\b(captcha|recaptcha|hcaptcha|spam|bots?|robots?|turnstile)\b/i',
    ];

    /**
     * Decide what the finished blueprint should say about bot protection.
     *
     * @param  array<string, mixed>  $formData  the sanitized blueprint
     * @param  list<array<string, mixed>>  $clarifications  questions that survived sanitising
     * @param  string  $authorPrompt  what the owner actually typed
     * @return array{0: array<string, mixed>, 1: list<array<string, mixed>>} the blueprint and the question list
     */
    public static function apply(array $formData, array $clarifications, string $authorPrompt): array
    {
        if (! ($formData['use_captcha'] ?? false)) {
            return [$formData, $clarifications];
        }

        if (self::wasRequested($authorPrompt)) {
            return [$formData, $clarifications];
        }

        // Off is the answer the owner gets if they close the review screen, skip
        // it, or never sees it because the question list is already full. That
        // is the right default: an unwanted CAPTCHA costs real submissions,
        // while its absence costs some spam the owner can still turn protection
        // on for, from the palette, in one click.
        $formData['use_captcha'] = false;

        if (count($clarifications) >= FormClarifications::MAX_QUESTIONS) {
            return [$formData, $clarifications];
        }

        // Last, after the questions about the form itself. This is the least
        // consequential decision on the screen and the one an owner is most
        // likely to leave as it is.
        $clarifications[] = self::question();

        return [$formData, $clarifications];
    }

    /**
     * @return array<string, mixed>
     */
    public static function question(): array
    {
        return [
            'header' => 'הגנה מספאם',
            'question' => 'להוסיף אימות קצר שמוודא שממלאים אמיתיים ולא תוכנות אוטומטיות ממלאים את הטופס?',
            'kind' => FormClarifications::KIND_CHOICE,
            'multi_select' => false,
            'media_query' => null,
            'media_query_en' => null,
            'options' => [
                [
                    'label' => 'בלי אימות',
                    'description' => 'הטופס נשאר הכי קצר ומהיר למילוי. אפשר להוסיף אימות בכל שלב מאוחר יותר.',
                    'recommended' => true,
                    'instruction' => null,
                    'undo_instruction' => null,
                ],
                [
                    'label' => 'להוסיף אימות',
                    'description' => 'לפני השליחה תתווסף בדיקה קצרה. חוסמת פניות ספאם, ומוסיפה שלב לכל מי שממלא.',
                    'recommended' => false,
                    // Not an instruction for the editing model: it cannot change
                    // form settings. The client applies this patch itself.
                    'instruction' => null,
                    'undo_instruction' => null,
                    'form_settings' => ['use_captcha' => true],
                ],
            ],
        ];
    }

    private static function wasRequested(string $authorPrompt): bool
    {
        if (trim($authorPrompt) === '') {
            return false;
        }

        foreach (self::REQUEST_PATTERNS as $pattern) {
            if (preg_match($pattern, $authorPrompt) === 1) {
                return true;
            }
        }

        return false;
    }
}
