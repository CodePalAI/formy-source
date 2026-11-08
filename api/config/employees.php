<?php

/*
|--------------------------------------------------------------------------
| Employee onboarding (קליטת עובדים)
|--------------------------------------------------------------------------
|
| A private pilot behind the `employee_onboarding` account flag. Everything
| here tunes the product; nothing here opens it. See
| docs/features/employee-onboarding.mdx.
|
*/

return [

    // Private disk for every hire's files (originals, page images, generated
    // PDFs). Falls back to the default disk, which is private in production.
    'disk' => env('FORMY_EMPLOYEES_DISK'),

    // Signed links to a file or page image are short-lived.
    'link_ttl_minutes' => (int) env('FORMY_EMPLOYEES_LINK_TTL_MINUTES', 10),

    'portal' => [
        // How long a hire's personal link stays valid, unless the workspace
        // settings say otherwise.
        'link_ttl_days' => (int) env('FORMY_EMPLOYEES_PORTAL_TTL_DAYS', 30),
        // Requests per minute for one link (and for one IP across links).
        'rate_per_minute' => (int) env('FORMY_EMPLOYEES_PORTAL_RATE', 120),
        // Failed token lookups per minute for one IP before it is refused.
        'misses_per_minute' => 10,
    ],

    'uploads' => [
        'max_file_mb' => 25,
        'max_pages' => 40,
        'mimes' => ['pdf', 'jpg', 'jpeg', 'png', 'heic', 'heif', 'webp', 'doc', 'docx'],
        // Longest side of a stored page image, and of its thumbnail.
        'page_max_px' => 2000,
        'thumb_max_px' => 480,
    ],

    'ai' => [
        // Smart filing reads page images with a vision model when an OpenAI
        // key is configured; otherwise it falls back to text rules and HR
        // files pages by hand. It never blocks a submission.
        'model' => env('FORMY_EMPLOYEES_AI_MODEL') ?: \App\Service\AI\Prompts\Prompt::INTERNAL_MODEL,
        'min_confidence' => 0.55,
        'max_pages_per_call' => 4,
    ],

    'attention' => [
        // A case with no hire activity for this many days counts as stalled.
        'stall_days' => 5,
        // Pension deadline: flag it this many days before the 28th.
        'pension_warn_days' => 5,
    ],

    'pension' => [
        // Day of the month the pension form is due.
        'due_day' => 28,

        // Comprehensive new pension funds (קרנות פנסיה חדשות מקיפות) as the
        // Capital Market, Insurance and Savings Authority publishes them in
        // Pensia-Net: data.gov.il dataset `pensia-net`, resource
        // 6d47d6b5-cb08-488b-b333-f1e717b1e1bd, classification
        // "קרנות חדשות", report period 2026-09 (read 2026-10-29). A hire can
        // always type a fund that is not listed.
        'funds' => [
            ['key' => 'infinity', 'name' => 'אינפיניטי פנסיה מקיפה', 'manager' => 'אינפיניטי השתלמות, גמל ופנסיה בע"מ'],
            ['key' => 'altshuler', 'name' => 'אלטשולר שחם פנסיה מקיפה', 'manager' => 'אלטשולר שחם גמל ופנסיה בע"מ'],
            ['key' => 'phoenix', 'name' => 'הפניקס פנסיה מקיפה', 'manager' => 'הפניקס פנסיה וגמל בע"מ'],
            ['key' => 'harel', 'name' => 'הראל פנסיה', 'manager' => 'הראל פנסיה וגמל בע"מ'],
            ['key' => 'clal', 'name' => 'כלל פנסיה', 'manager' => 'כלל פנסיה וגמל בע"מ'],
            ['key' => 'migdal', 'name' => 'מגדל מקפת אישית', 'manager' => 'מגדל מקפת קרנות פנסיה וקופות גמל בע"מ'],
            ['key' => 'mor', 'name' => 'מור פנסיה מקיפה', 'manager' => 'מור גמל ופנסיה בע"מ'],
            ['key' => 'meitav', 'name' => 'מיטב פנסיה מקיפה', 'manager' => 'מיטב גמל ופנסיה בע"מ'],
            ['key' => 'menora', 'name' => 'מנורה מבטחים פנסיה', 'manager' => 'מנורה מבטחים פנסיה וגמל בע"מ'],
        ],
    ],
];
