<?php

return [

    'verified' => 'כתובת המייל שלכם אומתה!',
    'invalid' => 'קישור האימות אינו תקין.',
    'already_verified' => 'כתובת המייל כבר מאומתת.',
    'user' => 'לא נמצא משתמש עם כתובת המייל הזו.',
    'sent' => 'שלחנו לכם קישור אימות במייל!',
    // Carries the product name for the same reason the welcome subject does:
    // this is the re-send, reaching someone who asked a second time and is
    // scanning a full inbox for it.
    'email_subject' => 'אימות כתובת המייל ב-:app',
    'email_intro' => 'לחצו על הכפתור למטה כדי לאמת את כתובת המייל שלכם.',
    'email_action' => 'אימות כתובת המייל',
    'email_expires' => 'הקישור תקף ל-:hours שעות. אם פג תוקפו, אפשר לבקש קישור חדש מהחשבון.',
    'email_outro' => 'אם לא יצרתם חשבון, אין צורך לבצע פעולה כלשהי.',

    /*
     * Welcome variant. Sent only on the very first email, straight after
     * registration (EmailVerificationSender::SOURCE_REGISTRATION). It greets by
     * name and explains what verification unlocks; it deliberately carries no
     * onboarding link list.
     *
     * 2026-08-18: it used to also pitch "what to do next" with links to the
     * builder, the template gallery and the dashboard. Five links, a heading and
     * a bulleted link list is the shape of a marketing email, and Gmail
     * classifies heavily on shape — on a young, low-volume sending domain that
     * is enough to land the one email that must be read in the Promotions tab.
     * It also split the reader's attention across four CTAs when only one of
     * them unblocks the account. Orientation now happens on /welcome, which the
     * user is already looking at when this email arrives.
     */
    'welcome_subject' => 'אימות כתובת המייל ב-:app',
    'welcome_greeting' => 'היי :name,',
    'welcome_intro' => 'תודה שנרשמתם ל-:app.',
    'welcome_action_intro' => 'נשאר רק לוודא שכתובת המייל הזו באמת שלכם:',
    'welcome_action' => 'אימות כתובת המייל',
    'welcome_soft_gate' => 'האימות פותח את פרסום הטפסים ואת קבלת התגובות, אז כדאי לאשר עכשיו כדי שהכול יהיה מוכן.',
    'welcome_outro' => 'אם לא נרשמתם ל-:app, אפשר להתעלם מהמייל הזה והחשבון לא יופעל.',

    /*
     * The headline gives the message a scannable anchor; until now it opened
     * straight into a greeting and a reader skimming on a phone had nothing to
     * land on. The preheader is the line the inbox prints after the subject —
     * without one, clients pull in whatever text comes first, which here was
     * the greeting, and "Hi Hila," tells a reader nothing the subject had not.
     */
    'welcome_headline' => 'נותר צעד אחד להפעלת החשבון',
    'welcome_preheader' => 'אישור הכתובת פותח פרסום טפסים וקבלת תגובות. תקף ל-:hours שעות.',
    'email_headline' => 'אימות כתובת המייל',
    'email_preheader' => 'אישור מהיר של הכתובת. הקישור תקף ל-:hours שעות.',

    /*
     * Verify-by-code, used by the publish gate. Each failure gets its own line
     * because they need different actions from the user: wait, retype, or ask
     * for a new code.
     */
    'code' => [
        'cooldown' => 'כבר שלחנו קוד. אפשר לבקש קוד חדש בעוד :seconds שניות.',
        'expired' => 'הקוד פג תוקף. בקשו קוד חדש.',
        'invalid' => 'הקוד שגוי. בדקו את המייל ונסו שוב.',
        'too_many_attempts' => 'יותר מדי ניסיונות שגויים. בקשו קוד חדש.',
    ],

];
