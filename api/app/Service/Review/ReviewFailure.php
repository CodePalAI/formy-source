<?php

namespace App\Service\Review;

use RuntimeException;
use Throwable;

/**
 * A review that could not produce an answer, with a stable code and a Hebrew
 * sentence a person can act on. Never shown as a result: the document is
 * marked failed, and the screen says what failed and offers a retry.
 */
class ReviewFailure extends RuntimeException
{
    public const MESSAGES = [
        'not_pdf' => 'אפשר לבדוק רק קובצי PDF.',
        'encrypted' => 'הקובץ מוגן בסיסמה. יש לשמור אותו מחדש בלי סיסמה ולהעלות שוב.',
        'corrupt' => 'לא הצלחנו לקרוא את הקובץ — ייתכן שהוא פגום.',
        'too_many_pages' => 'ניתן לבדוק כרגע עד 12 עמודים.',
        'too_large' => 'הקובץ גדול מדי לבדיקה.',
        'engine_unavailable' => 'שירות הקריאה של המסמכים אינו זמין כרגע. נסו שוב בעוד כמה דקות.',
        'engine_busy' => 'שירות הקריאה של המסמכים עמוס כרגע. נסו שוב בעוד דקה.',
        'engine_limit' => 'הקובץ חורג ממגבלות הבדיקה. נסו לשמור אותו מחדש כ־PDF ולהעלות שוב.',
        'ai_unavailable' => 'שירות הבינה המלאכותית אינו זמין כרגע. הבדיקה לא בוצעה.',
        'ai_busy' => 'שירות הבינה המלאכותית עמוס כרגע. נסו שוב בעוד דקה.',
        'not_read' => 'לא הצלחנו לקרוא את עמודי ההצעה. נסו שוב.',
        'timeout' => 'הבדיקה ארכה זמן רב מדי ונעצרה. נסו שוב.',
        'failed' => 'הבדיקה נכשלה. נסו שוב.',
    ];

    public function __construct(public readonly string $errorCode, ?string $messageHe = null, ?Throwable $previous = null)
    {
        parent::__construct($messageHe ?? (self::MESSAGES[$errorCode] ?? self::MESSAGES['failed']), 0, $previous);
    }

    public function messageHe(): string
    {
        return $this->getMessage();
    }

    /** Worth trying again later: the input was not at fault. */
    public function isTransient(): bool
    {
        return in_array($this->errorCode, ['engine_unavailable', 'engine_busy', 'ai_busy', 'timeout', 'failed', 'not_read'], true);
    }
}
