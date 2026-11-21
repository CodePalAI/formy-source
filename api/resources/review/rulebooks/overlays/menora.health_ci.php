<?php

/*
 * Optional overlay: Menora Mivtachim health & critical illness proposal
 * (form 20-17 / 6400000275). Hints only — the general rulebook and the
 * form's own printed instructions are the mechanism, and `review:eval
 * --generic` must pass without this file. Seeded from the first customer's rulebook (v1 §B).
 */

return [
    'id' => 'menora.health_ci',
    'carrier' => 'menora',
    'title_he' => 'מנורה מבטחים — בריאות ומחלות קשות',
    // Any of these in the text of the first pages selects the overlay.
    'markers' => ['20-17', '6400000275'],
    'hints_he' => [
        'סעיף "בעל הפוליסה" ממולא רק כשהוא שונה מהמועמד הראשי.',
        'טבלת המועמדים: מועמד ראשי, מועמד שני וילדים 1–4 — לכל אחד שם משפחה, שם פרטי, ת"ז, תאריך לידה, מין, קופת חולים (חובה) ושב"ן; נייד רק מגיל 18; כתובת מגורים חובה מעל גיל 18.',
        'טבלת התוכניות מסמנת לכל מועמד את התוכניות שלו. מי שלא סומן בה אינו מבוטח.',
        'בסעיף ויתור הסודיות: שם ות"ז לכל מועמד.',
        'הצהרת הבריאות בנויה מעמודה לכל מועמד; מספרי שאלונים מופיעים בסוגריים ליד תתי-סעיפים.',
        'בסוף הצהרת הבריאות חותמים בעל הפוליסה/המועמד הראשי, המועמד השני וילד שמלאו לו 18.',
        'פוליסות קיימות: שאלה 2א, ואם "כן" — שאלה 2ב (מה ייעשה בפוליסה הקיימת); ביטול דרך החברה מחייב נספח ג\'.',
        'הצהרת הסוכן (סעיף ח\') חתומה על ידי הסוכן.',
        'הוראת החיוב / אשראי: פרטי המשלם כולל נייד, בעל הכרטיס וחתימתו.',
    ],
];
