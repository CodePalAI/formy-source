<?php

namespace App\Service\Studio;

use App\Enums\SettingsKey;
use App\Models\Setting;
use Throwable;

/**
 * «החליפו את הלוגו», asked back «באיזה לוגו?» while the workspace has its
 * new logo: the studio's to answer (D5 and DEMO5, read so by gpt-6-sol on the
 * demo profile's emblem). On, call 1's line on replace_logo says code has the
 * organisation's new logo, and such a question is asked once more, told so
 * ({@see StudioChat}). Off (the default), the chat reads and asks exactly as
 * before, its system message byte for byte. Switched by `studio:own-logo
 * --on|--off` without a deploy; `studio.chat.own_logo` forces it in-process,
 * for an eval.
 */
final class StudioOwnLogo
{
    /** call 1's line on replace_logo, as it is off. */
    public const LINE_OFF = '- replace_logo: put the new logo in place of the old one.';

    /** …and on: a request to replace the logo that names no other is this op. */
    public const LINE_ON = '- replace_logo: put the organisation\'s new logo in place of the old one. Code has that logo, or tells the person how to add it: a request to replace the logo that names no other logo is this op, never a question of which logo.';

    /** Call 1 asked again over a question of which logo. */
    public const FEEDBACK = 'You asked which logo. The studio has this organisation\'s new logo, and replace_logo puts it in: a request to replace the logo that gives no other logo is a change, with op replace_logo beside the request\'s other ops, never a question.';

    /** «באיזה לוגו…?», «איזה לוגו…?», «לאיזה לוגו…?»: which logo, asked. */
    private const WHICH = '/(?<![\p{L}\p{M}])[בלמ]?איזה\s+(?:\S+\s+)?לוגו/u';

    /** The words a verb and its logo may have between them («החליפו בבקשה גם את הלוגו»). */
    private const BETWEEN = '(?:(?:את|גם|בבקשה|רק|כבר|עכשיו|בהם|בכולם|בטפסים|בכל|הטפסים|האלה|האלו|לי|לנו)\s+){0,4}';

    /**
     * A verb of replacing whose object is the logo: «החליפו את הלוגו»,
     * «ולהחליף לוגו», «תעדכנו גם את הלוגו», «שינוי הלוגו», «עברו ללוגו החדש».
     * Never one to take it out («תורידו», «הסירו») or to add one («הוסיפו»):
     * a verb of replacing elsewhere in the request is not the logo's.
     */
    private const REPLACE = '/(?<![\p{L}\p{M}])[וש]{0,2}(?:'
        . '(?:החליפ\p{L}*|החלף|תחליפ\p{L}*|תחליף|להחליף|נחליף|מחליפ\p{L}*|מחליף|החלפ\p{L}*'
        . '|עדכנ\p{L}*|עדכן|תעדכנ\p{L}*|תעדכן|לעדכן|נעדכן|מעדכנ\p{L}*|מעדכן|עדכון'
        . '|שנו|תשנו|תשני|תשנה|לשנות|נשנה|משנים|שינוי|שנה(?=\s+את\s))\s+' . self::BETWEEN . '[הבל]{0,2}לוגו'
        . '|(?:עברו|תעברו|לעבור|נעבור|מעבר)\s+' . self::BETWEEN . 'ללוגו'
        . ')(?:אים)?(?![\p{L}\p{M}])/u';

    /** «לוגו», with the prefixes a Hebrew word takes; «לוגואים» too. */
    private const LOGO = '/(?<![\p{L}\p{M}])[ובכלמשה]{0,3}לוגו(?:אים)?(?![\p{L}\p{M}])/u';

    /** «בלוגו החדש», «ללוגו חדש»: the new logo, which is the workspace's own. */
    private const NEW = '/(?<![\p{L}\p{M}])[ובכלמשה]{0,3}לוגו\s+ה?חדש(?![\p{L}\p{M}])/u';

    /**
     * A logo named as someone's: «הלוגו של משרד הבריאות», «לוגו המוסד»,
     * «לוגו משרד הבריאות». «הלוגו הישן», «הלוגו החדש», «הלוגו שלנו» are not.
     */
    private const OWNED = '/לוגו(?:אים)?\s+(?:של(?![\p{L}\p{M}])'
        . '|ה(?!(?:חדש|חדשים|ישן|ישנים|קיים|קיימים|נוכחי|מעודכן|רשמי)(?![\p{L}\p{M}]))\p{L}'
        . '|(?:משרד|מדינת|עיריית|רשות|חברת|עמותת|קופת|בנק|מינהל|מנהל|אגף|לשכת|שירות|ארגון)(?![\p{L}\p{M}]))/u';

    /** A logo the person gives: one to attach, send or upload, a file, a picture. */
    private const GIVEN = '/אצרף|מצור[פף]|צירפ|אשלח|שלחתי|נשלח|אעלה|העליתי|קוב[צץ]|קבצ|תמונ|\.(?:png|jpe?g|svg|gif|webp)(?!\p{L})/u';

    public static function on(): bool
    {
        $forced = config('studio.chat.own_logo');
        if (is_bool($forced)) {
            return $forced;
        }

        try {
            return (Setting::get(SettingsKey::STUDIO_OWN_LOGO)['on'] ?? false) === true;
        } catch (Throwable) {
            return false;
        }
    }

    /** Switches it on or off, saying who and when. */
    public static function switchTo(bool $on, ?string $by = null): void
    {
        Setting::set(SettingsKey::STUDIO_OWN_LOGO, ['on' => $on, 'by' => $by, 'at' => now()->toIso8601String()]);
    }

    /** @return array{on: bool, by: ?string, at: ?string} */
    public static function state(): array
    {
        $state = (array) (Setting::get(SettingsKey::STUDIO_OWN_LOGO) ?? []);

        return ['on' => ($state['on'] ?? false) === true, 'by' => $state['by'] ?? null, 'at' => $state['at'] ?? null];
    }

    /**
     * A question of which logo, to a request to replace the logo that gives
     * none of its own: a verb of replacing on the logo, «לוגו» once besides
     * «הלוגו החדש», no logo named as someone's, nothing to attach, send or
     * upload.
     *
     * @param  array<string, mixed>  $understood  call 1's reading
     */
    public static function asksWhichLogo(array $understood, string $request): bool
    {
        if (($understood['intent'] ?? null) !== 'clarify' || preg_match(self::WHICH, (string) ($understood['clarify']['question_he'] ?? '')) !== 1) {
            return false;
        }

        return self::replacesLogo($request);
    }

    /** A request to replace the logo that gives none of its own (see {@see asksWhichLogo()}). */
    public static function replacesLogo(string $request): bool
    {
        $logos = (int) preg_match_all(self::LOGO, $request);

        return $logos > 0
            && preg_match(self::REPLACE, $request) === 1
            && $logos - (int) preg_match_all(self::NEW, $request) <= 1
            && preg_match(self::OWNED, $request) !== 1
            && preg_match(self::GIVEN, $request) !== 1;
    }
}
