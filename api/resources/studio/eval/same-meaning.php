<?php

/*
 * R4 #5, same meaning, same answer: one question asked the ways people ask
 * it - quoted or not, with gershayim or straight quotes, its question mark
 * inside the quotes or after them, "עדיין" or "עוד" - must be read as one,
 * and never as "…and not its new name", which nobody asked for (the demo,
 * October 21: 248 forms one time, 532 the next). Every SAME case reports the
 * same count. The NOT cases say "not" themselves, and must still negate.
 * SAME13-16 are SAME10's shape ("show me the forms that still say X"),
 * which the board once read as the forms that do not.
 *
 *   php artisan studio:eval 404 --suite=same-meaning --repeat=3
 *
 * Counts as EX3's in golden.php (workspace 404's library).
 */

$oldName = ['phrases' => [['contains' => 'המוסד לביטוח לאומי']], 'not' => false, 'count' => [430, 545]];
$three = ['phrases' => [['פקס', 'בפקס'], ['וואטסאפ', 'ווטסאפ', 'WhatsApp']], 'not' => true, 'filters' => ['folders' => ['אבטלה']], 'covered' => true];

return [
    ['id' => 'SAME1', 'note' => 'the demo, unquoted', 'message' => 'באילו טפסים עדיין כתוב המוסד לביטוח לאומי?', 'expect' => ['kind' => ['question'], 'question' => $oldName]],
    ['id' => 'SAME2', 'note' => 'the demo, its question mark inside the quotes', 'message' => 'באילו טפסים עדיין כתוב "המוסד לביטוח לאומי?"', 'expect' => ['kind' => ['question'], 'question' => $oldName]],
    ['id' => 'SAME3', 'message' => 'באילו טפסים עדיין כתוב "המוסד לביטוח לאומי"?', 'expect' => ['kind' => ['question'], 'question' => $oldName]],
    ['id' => 'SAME4', 'note' => 'gershayim as quotes, no question mark', 'message' => 'באילו טפסים עדיין כתוב ״המוסד לביטוח לאומי״', 'expect' => ['kind' => ['question'], 'question' => $oldName]],
    ['id' => 'SAME5', 'message' => 'אילו טפסים עדיין כתוב בהם המוסד לביטוח לאומי', 'expect' => ['kind' => ['question'], 'question' => $oldName]],
    ['id' => 'SAME6', 'message' => 'אילו טפסים עוד מזכירים את המוסד לביטוח לאומי?', 'expect' => ['kind' => ['question'], 'question' => $oldName]],
    ['id' => 'SAME7', 'message' => 'באילו טפסים מופיע עדיין השם המוסד לביטוח לאומי?', 'expect' => ['kind' => ['question'], 'question' => $oldName]],
    ['id' => 'SAME8', 'message' => 'כמה טפסים עדיין כתוב בהם “המוסד לביטוח לאומי”?', 'expect' => ['kind' => ['question'], 'question' => $oldName]],
    ['id' => 'SAME9', 'message' => 'איפה עדיין כתוב המוסד לביטוח לאומי?', 'expect' => ['kind' => ['question'], 'question' => $oldName]],
    ['id' => 'SAME10', 'message' => 'תראה לי את הטפסים שעדיין כתוב בהם המוסד לביטוח לאומי', 'expect' => ['kind' => ['question'], 'question' => $oldName]],
    ['id' => 'SAME11', 'message' => "טפסים שעדיין מופיע בהם 'המוסד לביטוח לאומי'", 'expect' => ['kind' => ['question'], 'question' => $oldName]],
    ['id' => 'SAME12', 'note' => 'after another question in the same conversation', 'before' => ['אילו טפסים עדיין מציעים לשלוח בפקס?'], 'message' => 'באילו טפסים עדיין כתוב המוסד לביטוח לאומי?', 'expect' => ['kind' => ['question'], 'question' => $oldName]],
    // SAME10's shape, "show me the forms that still say X": read once on the board
    // (October 21) as the 32 forms that do not say it.
    ['id' => 'SAME13', 'note' => 'SAME10, "show me all"', 'message' => 'הראה לי את כל הטפסים שעדיין כתוב בהם המוסד לביטוח לאומי', 'expect' => ['kind' => ['question'], 'question' => $oldName]],
    ['id' => 'SAME14', 'note' => 'SAME10, "display"', 'message' => 'תציג לי טפסים שעדיין רשום בהם המוסד לביטוח לאומי', 'expect' => ['kind' => ['question'], 'question' => $oldName]],
    ['id' => 'SAME15', 'note' => 'SAME10, "I want to see"', 'message' => 'אני רוצה לראות את הטפסים שעדיין מופיע בהם המוסד לביטוח לאומי', 'expect' => ['kind' => ['question'], 'question' => $oldName]],
    ['id' => 'SAME16', 'note' => 'SAME10, a list', 'message' => 'רשימה של הטפסים שעדיין כתוב בהם "המוסד לביטוח לאומי"', 'expect' => ['kind' => ['question'], 'question' => $oldName]],

    // "Not" said by the person: still "does not mention".
    ['id' => 'NOT1', 'message' => 'באילו טפסים עדיין כתוב המוסד לביטוח לאומי ולא הביטוח הלאומי?', 'expect' => [
        'kind' => ['question'],
        'question' => ['phrases' => [['contains' => 'המוסד לביטוח לאומי'], ['contains' => 'הביטוח הלאומי']], 'not' => true],
    ]],
    ['id' => 'NOT2', 'message' => 'אילו טפסים מזכירים "המוסד לביטוח לאומי" בלי "הביטוח הלאומי"?', 'expect' => [
        'kind' => ['question'],
        'question' => ['phrases' => [['contains' => 'המוסד לביטוח לאומי'], ['contains' => 'הביטוח הלאומי']], 'not' => true],
    ]],
    ['id' => 'NOT3', 'message' => 'אילו טפסים לא מזכירים את הביטוח הלאומי?', 'expect' => [
        'kind' => ['question'],
        'question' => ['phrases' => [['contains' => 'הביטוח הלאומי']], 'not' => true],
    ]],
    ['id' => 'NOT4', 'message' => 'כמה טפסים מזכירים פקס ולא מזכירים וואטסאפ?', 'expect' => [
        'kind' => ['question'],
        'question' => ['phrases' => [['פקס', 'בפקס'], ['וואטסאפ', 'ווטסאפ', 'WhatsApp']], 'not' => true, 'count' => [130, 175]],
    ]],

    // Three conditions, said four ways (the long-request finding, October 23): a folder, what the
    // forms mention and what they do not, each read every time. The count to pin, once measured on 404.
    ['id' => 'MANY1', 'message' => 'אילו טפסים בתיקיית אבטלה מזכירים פקס ולא מזכירים וואטסאפ?', 'expect' => ['kind' => ['question'], 'question' => $three]],
    ['id' => 'MANY2', 'message' => 'בתיקיית אבטלה: אילו טפסים מזכירים פקס בלי וואטסאפ?', 'expect' => ['kind' => ['question'], 'question' => $three]],
    ['id' => 'MANY3', 'message' => 'טפסי אבטלה שמזכירים פקס אבל לא וואטסאפ', 'expect' => ['kind' => ['question'], 'question' => $three]],
    ['id' => 'MANY4', 'message' => 'כמה מטפסי האבטלה מזכירים פקס ואינם מזכירים וואטסאפ?', 'expect' => ['kind' => ['question'], 'question' => $three]],
];
