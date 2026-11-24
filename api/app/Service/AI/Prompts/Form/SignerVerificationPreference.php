<?php

namespace App\Service\AI\Prompts\Form;

/**
 * Permission comes from the author's request, not a generated signature field,
 * legal template, attachment or the model's opinion of a document's importance.
 */
final class SignerVerificationPreference
{
    public const SETTING = 'require_signer_identity_verification';

    public static function authorRequest(string $request, ?string $generatedPrompt): string
    {
        if ($generatedPrompt === null) {
            return $request;
        }
        // Only a separate instruction outside an intact transcription can
        // authorize a gate. Edited/unknown imported text cannot prove intent.
        if (trim($generatedPrompt) === '' || ! str_contains($request, $generatedPrompt)) {
            return '';
        }

        return str_replace($generatedPrompt, '', $request);
    }

    public static function requested(string $prompt): ?bool
    {
        $target = '(?:\bOTP\b|\bone[- ]time\s+(?:email\s+)?code\b|\bemail\s+(?:verification|code)\b'
            . '|\bverify\s+(?:the\s+)?(?:signer[\'’]?s?\s+)?(?:email|mailbox)\b'
            . '|קוד\s+(?:חד[־ -]?פעמי|(?:ל|ב)?(?:מייל|אימייל|דוא["״]?ל))'
            . '|אימות\s+(?:אימייל|מייל|דוא["״]?ל|(?:גישה\s+ל)?תיבת\s+(?:המייל|הדואר)))';
        $off = '(?:\b(?:disable|remove|without|no|off|skip)\b|\b(?:do\s+not|don[\'’]t)\s+(?:enable|require|add)\b'
            . '|ללא|בלי|לבטל|בטל[וי]?|כבה|כבו|לכבות|להסיר|הסר[וי]?|אל\s+(?:תדרוש|תפעיל|תוסיף)|לא\s+(?:צריך|לדרוש|להפעיל))';
        $on = '(?:\b(?:enable|require|add|with|on|use)\b|להפעיל|הפעל[וי]?|תפעיל[וי]?|לדרוש|דרוש|תדרוש|הוסף|הוסיפו|להוסיף|תוסיף|תוסיפו|עם)';
        $copy = '/\b(?:fields?|inputs?|headings?|labels?|titles?|placeholders?|text|checkbox(?:es)?|descriptions?|captions?|paragraphs?|wording|copy|buttons?|named|saying)\b'
            . '|שדה|שדות|כותרת|כותרות|תווית|תוויות|טקסט|תיאור|תיבת\s*סימון|תיבות\s*סימון|כפתור|מלל|ניסוח|מציין\s*מיקום/iu';
        // Quoted copy can contain sentence separators and apparent commands.
        // Remove it before splitting, so it cannot become a standalone request.
        $prompt = preg_replace('/"[^"]*"|“[^”]*”|«[^»]*»|(?<!\p{L})\'[^\']*\'(?!\p{L})/u', '', $prompt) ?? '';

        $preference = null;
        foreach (preg_split('/[.!?;,\n]/u', $prompt) ?: [] as $clause) {
            if (preg_match('/'.$target.'/iu', $clause) !== 1) {
                continue;
            }
            // Asking about an option or describing copy is not permission to
            // turn on a gate. Ambiguous edits stay with the owner's saved choice.
            if (preg_match($copy, $clause) === 1
                || preg_match('/^\s*(?:(?:does|did|is|are|was|were|has|have|should|shall)\b|do\s+(?!not\b)|(?:can|could|would|will|may|might)\s+(?!you\b))/iu', $clause) === 1
                || preg_match('/\b(?:tell|show)\s+me\s+(?:if|whether)\b|\b(?:check|confirm)\s+(?:if|whether)\b/iu', $clause) === 1
                || preg_match('/\b(?:explain(?:ing)?|describe|what|how|why|whether|documentation)\b|הסבר|להסביר|מהו|כיצד|האם|למה/iu', $clause) === 1
                || preg_match('/(?:\b(?:do\s+not|don[\'’]t)\s+(?:disable|remove|change)|\bno\s+changes?\b|אל\s+(?:תכבה|תבטל|תשנה)|בלי\s+לשנות).{0,70}'.$target
                    .'|'.$target.'.{0,35}(?:\bunchanged\b|ללא\s+שינוי)/iu', $clause) === 1) {
                continue;
            }
            if (preg_match('/'.$off.'.{0,70}'.$target.'|'.$target.'.{0,30}'.$off.'/iu', $clause) === 1) {
                return false;
            }
            if (preg_match('/'.$on.'.{0,70}'.$target.'|'.$target.'.{0,30}'.$on.'/iu', $clause) === 1) {
                $preference = true;
            }
        }

        return $preference;
    }
}
