<?php

use App\Service\AI\Prompts\Prompt;

/*
|--------------------------------------------------------------------------
| Document Studio (סטודיו מסמכים)
|--------------------------------------------------------------------------
|
| A library of printable PDF/DOC/DOCX forms, bulk changes driven by a free
| Hebrew request, and new forms from an organisation template. Open to the
| workspaces listed in `studio_workspace_access` (`php artisan studio:access`)
| and to Formy staff; see App\Service\Studio\StudioAccess.
|
| The LLM never edits a file. It compiles the request into a plan and decides
| ambiguous occurrences; the docs engine (`services.docs_engine`) applies the
| plan deterministically and grades every output. See
| docs/features/document-studio.mdx.
|
*/

return [

    // Every studio job runs here, served by a dedicated worker
    // (`queue:work --queue=documents --timeout=300 --tries=1`) so a 600-file
    // run never starves the default queue.
    'queue' => env('FORMY_STUDIO_QUEUE', 'documents'),

    // The jobs someone is watching a spinner for: plan, occurrence
    // classification, preview, export. Unset, they share `queue`. Set it and
    // list it first on the worker (`--queue=documents-priority,documents`),
    // and a plan no longer waits behind a whole library's uploads being read
    // or a long run being applied.
    'priority_queue' => env('FORMY_STUDIO_PRIORITY_QUEUE'),

    // Null means `filesystems.default`: the private disk other uploads use.
    'disk' => env('FORMY_STUDIO_DISK'),

    // Dates and times people read (a report's last change, a list's date, a
    // file's name) are Israel's, whatever the server's clock.
    'timezone' => 'Asia/Jerusalem',

    'upload' => [
        'max_files' => 20,
        'max_kilobytes' => 25 * 1024,
    ],

    // Logical-order text kept per version (the engine's `text`, up to 300k
    // characters) for search, counts, the occurrence review and the engine's
    // concordance, which takes stored text instead of the files.
    'text_excerpt_chars' => (int) env('FORMY_STUDIO_TEXT_EXCERPT_CHARS', 300_000),

    'health' => [
        // A version label (or newest year in the text) older than this many
        // years counts as outdated.
        'outdated_after_years' => 3,
    ],

    'plan' => [
        'model' => env('FORMY_STUDIO_PLAN_MODEL', Prompt::AUTHORING_MODEL),
        'reasoning_effort' => env('FORMY_STUDIO_PLAN_EFFORT', 'low'),
        // Reasoning and answer share this budget (see
        // Prompt::LOW_EFFORT_REASONING_TOKENS); a plan answer is 2–5k tokens.
        'max_tokens' => 10_000,
        // `queue` compiles on the documents queue and the client polls; `sync`
        // compiles inside the request.
        'compile_mode' => env('FORMY_STUDIO_COMPILE_MODE', 'queue'),
        // The engine version that writes Arabic (R4 #1b, `ar_proclitics`
        // renames in PDF and Word): from it, a plan's Arabic row is on and
        // changes the forms; before it, the row is locked - it counts them and
        // says they stay as they are. Null: never.
        'arabic_write_from' => env('FORMY_STUDIO_ARABIC_WRITE_FROM', '0.5.3.7'),
        // A change's Hebrew name with no Arabic code knows of (no profile
        // pair, nothing the library confirmed before, none the understanding
        // proposed), in forms that also print Arabic: one call reads the
        // Arabic of the forms that say it and copies how they write it, kept
        // only where they print it (StudioArabicLookup). Switched on and off
        // by `studio:arabic-lookup` (a setting, off until switched on); this
        // is the model it asks.
        'arabic_lookup_model' => env('FORMY_STUDIO_ARABIC_LOOKUP_MODEL', Prompt::INTERNAL_MODEL),
        'max_terms' => 8,
        // A plan that does not validate is sent back with the reasons, up to
        // this many calls in all.
        'attempts' => 3,
        'samples_per_variant' => 3,
        // A logo rule keeps a crop of the old emblem to show next to the new
        // one (a file on the disk). studio:eval turns it off.
        'logo_picture' => true,
        // The engine version whose renames take a consonantal ו that opens a
        // name single or doubled ("הוועדה", "הועדה"). Before it, the spelling
        // the engine would not change is said on the plan and keeps its
        // document for review, never left silently.
        'vav_renames_from' => '0.5.3.2',
    ],

    'disambiguation' => [
        'model' => env('FORMY_STUDIO_DISAMBIGUATION_MODEL', Prompt::INTERNAL_MODEL),
        'batch_size' => 50,
        // Batches one classification job asks about before queueing the next
        // pass: 12 batches at 6 at a time is two rounds of model calls.
        'batches_per_job' => 12,
        'context_words' => 12,
        // Below this the occurrence is kept and its document is graded yellow.
        'min_confidence' => 0.6,
        // A document asks about occurrences the review has not reached when it
        // is applied. At most this many such calls run at once, across every
        // run; a document that waits longer than `apply_wait_seconds` for one
        // keeps those occurrences and flags them for a person.
        'apply_concurrency' => 6,
        'apply_wait_seconds' => 60,
    ],

    // The chat: one model call reads a message and structures it (question,
    // change, clarify, unsupported); everything else is code.
    'engine' => [
        // Engine 0.5.0+ runs replace_text and delete_text. Turned off for an
        // older engine, a replacement goes out as literal renames of the
        // wordings the plan counted, and a deletion is not sent.
        'generic_rules' => (bool) env('FORMY_STUDIO_ENGINE_GENERIC_RULES', true),
    ],

    'chat' => [
        'model' => env('FORMY_STUDIO_CHAT_MODEL', Prompt::AUTHORING_MODEL),
        'reasoning_effort' => env('FORMY_STUDIO_CHAT_EFFORT', 'low'),
        // A ceiling, not a target: the few thousand tokens an answer needs at
        // most, plus room to think. The model reasons even at `low`, its
        // reasoning counts against the same ceiling, and an answer cut off at
        // it is refused, so a ceiling sized for the answer alone fails turns
        // the model was still thinking about.
        'max_tokens' => 4_000 + Prompt::LOW_EFFORT_REASONING_TOKENS,
        // A turn's model calls end within this many seconds of its start; a
        // call gets the ceiling that fits what is left (its job allows 290).
        'budget_seconds' => 240,
        // Ceilings sized to each call. Understanding a request writes about
        // 150 tokens of answer (530 at most in the production eval), but the
        // model's reasoning counts against the same ceiling: 1,500 cut off
        // the demo's own question. The bounded arrays stop a runaway list;
        // time stops the rest (`timeouts`).
        'understand_max_tokens' => (int) env('FORMY_STUDIO_UNDERSTAND_MAX_TOKENS', 6_000),
        'compile_max_tokens' => (int) env('FORMY_STUDIO_COMPILE_MAX_TOKENS', 6_000),
        // Each model call's waits, in seconds, one per attempt: a call the
        // connection stalled on is asked once more, on a fresh connection.
        // Understanding: healthy calls took 4.2 s at the median, 8.6 s at
        // p95 and 13.9 s at most (the post-D2 per-call board, October 15):
        // 18 s, then 15 s, 33 s in all; then its own words are searched. A
        // plan: 45 s in all, then "it took too long". An answer about a
        // form: 40 s in all.
        'timeouts' => [
            'understand' => [(int) env('FORMY_STUDIO_UNDERSTAND_TIMEOUT', 18), (int) env('FORMY_STUDIO_UNDERSTAND_RETRY_TIMEOUT', 15)],
            'compile' => [(int) env('FORMY_STUDIO_COMPILE_TIMEOUT', 30), 15],
            'document' => [(int) env('FORMY_STUDIO_DOCUMENT_TIMEOUT', 25), 15],
            // An understanding the model never answered on any try is asked once more,
            // quietly, before it is answered without the model (not hedged), once it is
            // switched on (`studio:stall-retry`); this is how long that once more waits.
            'understand_retry' => [(int) env('FORMY_STUDIO_STALL_RETRY_SECONDS', 15)],
            // Looking a name's Arabic up is asked once: without it, the change has no Arabic row.
            'arabic_lookup' => [(int) env('FORMY_STUDIO_ARABIC_LOOKUP_TIMEOUT', 15)],
        ],
        // In place of those waits, a call can be hedged: when the model has
        // not answered `after` seconds in, the same request goes out again on
        // a fresh connection, the first answer wins and the other is
        // cancelled, both over by the same `within` seconds. About 8% of
        // understanding calls took over 18 s (October 17-18, production),
        // while a second try answered in 6-14 s: hedged, that wait is about
        // 7.5 + 5 s, and a call nothing answers ends at 25 s rather than 33.
        // At most `hedge_slots` calls are hedged at once, across every worker
        // (a provider slow for everyone is not asked twice by everyone); the
        // others wait as above, within the same bound. A call left out, or
        // FORMY_STUDIO_HEDGE=false (or `studio:hedge --off`), waits as above.
        'hedge_enabled' => (bool) env('FORMY_STUDIO_HEDGE', true),
        'hedge_slots' => (int) env('FORMY_STUDIO_HEDGE_SLOTS', 3),
        'hedge' => [
            'understand' => ['after' => (float) env('FORMY_STUDIO_UNDERSTAND_HEDGE_AFTER', 7.5), 'within' => (int) env('FORMY_STUDIO_UNDERSTAND_HEDGE_WITHIN', 25)],
            // An answer about a form stalled too (F3, October 18: 25 s, then 15 s): asked
            // again 15 s in, both over by the same 40 s it waited before.
            'document' => ['after' => (float) env('FORMY_STUDIO_DOCUMENT_HEDGE_AFTER', 15), 'within' => (int) env('FORMY_STUDIO_DOCUMENT_HEDGE_WITHIN', 40)],
            // A plan is not hedged unless asked: none stalled in production, and a healthy
            // one takes longer, so a hedge sized for understanding would send most twice.
            'compile' => env('FORMY_STUDIO_COMPILE_HEDGE_AFTER') !== null
                ? ['after' => (float) env('FORMY_STUDIO_COMPILE_HEDGE_AFTER'), 'within' => (int) env('FORMY_STUDIO_COMPILE_HEDGE_WITHIN', 40)]
                : null,
        ],
        // Earlier messages the model sees, newest last.
        'history' => 8,
        // A question asked again - the same words, punctuation aside, of the
        // same library and selection, the same day - is understood as it was
        // the first time, so it is answered the same way (R4: 248 forms one
        // time, 532 the next). Minutes; 0 turns it off.
        'understanding_cache' => (bool) env('FORMY_STUDIO_UNDERSTANDING_CACHE', true),
        'understanding_cache_minutes' => (int) env('FORMY_STUDIO_UNDERSTANDING_CACHE_MINUTES', 1440),
        // A phrase's equivalent in the library's other language, once the
        // library confirmed it, is kept for the phrase (R4 #1): asked again
        // in other words, «המוסד לביטוח לאומי» is answered in both languages
        // however the model answered that once. Days; false turns it off.
        'remember_equivalents' => (bool) env('FORMY_STUDIO_REMEMBER_EQUIVALENTS', true),
        'remember_equivalents_days' => 30,
        // Attempts when the model's answer does not validate; then it asks.
        'attempts' => 3,
        // Documents listed with snippets under an answer.
        'documents_shown' => 50,
        // "שאלה על טופס": answers about what a form says, with checked quotes.
        // Off, such a question finds the forms it names, as a question does.
        'document_answers' => (bool) env('FORMY_STUDIO_DOCUMENT_ANSWERS', true),
        // «באיזה לוגו?» answered with the workspace's new logo: null follows
        // `studio:own-logo` (off by default); true or false forces it in-process, for an eval.
        'own_logo' => null,
    ],

    // Library checks a new library starts with. `outdated_version` counts
    // forms whose version date is more than `health.outdated_after_years`
    // years old. Each is a saved query; see StudioChecks.
    'checks' => [
        // No checks of the studio's own: a library has the checks people
        // saved from an answer ("שמירה כבדיקה"), and none until they do.
        'max_per_workspace' => 30,
        'cache_minutes' => 60,
    ],

    'preview' => [
        'samples' => 3,
    ],

    // Before anyone approves a plan: an engine dry run on a sample of the
    // forms in scope, spread over formats and folders, predicts the grades.
    // Needs an engine with /v1/forecast (0.5.0); without it, none is shown.
    // Never holds the plan up: it arrives within `timeout_seconds` of the
    // plan or not at all, one at a time per workspace, the newest first.
    'forecast' => [
        'enabled' => (bool) env('FORMY_STUDIO_FORECAST', true),
        'sample' => 30,
        'batch' => 10,
        // Sent inline (FORMY_DOCS_ENGINE_TRANSPORT unset), a batch also stops
        // at this many bytes of files: each travels base64-encoded in one JSON
        // body that PHP holds several times over. A larger form goes alone.
        // 0 turns the limit off; by URL there is none.
        'batch_bytes' => (int) env('FORMY_STUDIO_FORECAST_BATCH_BYTES', 8 * 1024 * 1024),
        'timeout_seconds' => (int) env('FORMY_STUDIO_FORECAST_TIMEOUT', 90),
        // A forecast cut short by the timeout is still shown, as the smaller
        // sample it is, when at least this many forms were tried.
        'min_sample' => 10,
    ],

    'runs' => [
        'max_documents' => 2000,
        // A document job may run 290 s; one still "processing" after this
        // long lost its worker, and the watchdog grades it red.
        'processing_timeout_minutes' => (int) env('FORMY_STUDIO_PROCESSING_TIMEOUT_MINUTES', 6),
        // A plan compile or a classification that has not finished in this
        // long is reported failed. Generous: a busy documents queue may hold
        // either job back before it starts.
        'plan_timeout_minutes' => 20,
    ],

    'exports' => [
        // One ZIP; a larger library goes out as numbered parts of this size
        // (up to `max_parts` of them) when the client asks for `split`.
        'max_documents' => 2000,
        'max_parts' => 50,
        'link_ttl_minutes' => 6 * 60,
        // The engine version that converts an edited DOCX back to DOC; on an
        // engine before it, a changed DOC goes out as its DOCX, and says so.
        'doc_from' => '0.5.3.2',
    ],

    'templates' => [
        // The engine version that reads an organisation's own Word file as a
        // template; on an engine before it, a Word template is not offered yet.
        'word_from' => '0.5.3.2',
        // The engine drawings a person's template previews and samples may
        // ask for in a minute; an answer from the cache costs none.
        'preview_draws_per_minute' => 60,
        // The engine version that draws a quick template's style (header
        // layout, logo size, accent, font, numbering, section frames, page
        // numbers, the form number line); before it they are kept and not sent.
        'style_from' => '0.5.3.3',
        // The engine version that prints a header or footer taken from a file
        // (`header_image`, `footer_image`) and finds and cuts them out; before
        // it the pictures are kept and the built header and footer print.
        'images_from' => '0.5.3.4',
        // The engine version whose generate, in a Word template, leaves out the
        // blocks a person marked to ignore (`remove_blocks`) and prints those
        // they marked the header or the footer on every page (`header_blocks`,
        // `footer_blocks`); before it those corrections are kept and said not
        // to apply yet. Null: never.
        'part_kinds_from' => env('FORMY_STUDIO_TEMPLATE_PART_KINDS_FROM', '0.5.3.6'),
        // The engine version that moves a body block a person marked the
        // header or the footer into it without drawing it over the frame's own
        // content (a letterhead's floating logo and text boxes: 0.5.3.7 draws
        // the line over them, 0.5.3.8 starts it below them); before it those
        // two kinds are not offered, and a body line is not said to be the
        // frame's. A version above the engine's holds it back.
        'frame_moves_from' => env('FORMY_STUDIO_TEMPLATE_FRAME_MOVES_FROM', '0.5.3.8'),
        // The engine version whose generate applies the role a person gave a
        // Word template's part (`roles`: a declaration, a signature block or
        // fixed text) before it reads its own: its own signature block made
        // text leaves room for the form's. Before it, such a mark of the
        // engine's own declaration or signature block is kept and said not to
        // apply yet, and no role is sent. Null: never.
        'roles_from' => env('FORMY_STUDIO_TEMPLATE_ROLES_FROM', '0.5.3.11'),
        // A file a header or footer is taken from: a PDF, a Word file or a
        // picture, read by its bytes.
        'import' => [
            'max_kilobytes' => 15 * 1024,
        ],
        // The quick builder's choices. Each default prints as the engine did
        // before style_from, so a template that never chose one looks the same.
        'quick' => [
            'header_layouts' => ['classic', 'split', 'centered'],
            'logo_sizes' => ['small', 'medium', 'large'],
            'accents' => ['#374151', '#1d4ed8', '#0f766e', '#15803d', '#b45309', '#9f1239', '#64748b'],
            // An accent the builder offered before, read and sent as the one it became
            // (#94a3b8 was too light to read on white).
            'accent_aliases' => ['#94a3b8' => '#64748b'],
            // The two the engine's image has with Hebrew; another would be drawn in a stand-in.
            'fonts' => ['arial', 'times'],
            'numbering' => ['badge', 'plain'],
            'presets' => ['formal', 'modern', 'minimal'],
            'form_code_prefix_max' => 12,
            'defaults' => [
                'header_layout' => 'classic',
                'logo_size' => 'medium',
                'accent' => null,
                'font' => 'arial',
                'numbering' => 'badge',
                'section_boxes' => true,
                'page_numbers' => false,
                'form_number' => true,
                'receipt_stamp' => false,
                'scan_box' => false,
                'applicant_signature' => true,
                'gender_note' => false,
                'form_code_prefix' => '',
                'preset' => null,
            ],
        ],
    ],

    'downloads' => [
        'link_ttl_minutes' => 15,
    ],

    // "Describe in words": a person's few words as the quick builder's fields.
    'describe' => [
        'model' => env('FORMY_STUDIO_DESCRIBE_MODEL', Prompt::AUTHORING_MODEL),
        'reasoning_effort' => 'low',
        'max_tokens' => 2_000,
        'timeout_seconds' => 30,
    ],

    'generate' => [
        'model' => env('FORMY_STUDIO_GENERATE_MODEL', Prompt::AUTHORING_MODEL),
        'reasoning_effort' => 'low',
        'max_tokens' => 8_000,
        'max_messages' => 40,
        // Each turn's waits, in seconds, one per attempt: a call the
        // connection stalled on is asked once more, on a fresh connection. A
        // new form takes 15-25 s (24.7 s at most, October 15, live): twice
        // that and more; a follow-up 3-6 s.
        'timeouts' => [
            'make' => [(int) env('FORMY_STUDIO_GENERATE_TIMEOUT', 60), 30],
            'edit' => [(int) env('FORMY_STUDIO_GENERATE_EDIT_TIMEOUT', 20), 15],
        ],
        // A turn - the model, then the engine's rendering - answers within
        // this many seconds, under the load balancer's and nginx's 120 s: a
        // retry gets only what is left after room to render, and the
        // rendering only what is left.
        'budget_seconds' => (int) env('FORMY_STUDIO_GENERATE_BUDGET', 100),
        // The engine version that closes a section with its own signer's row
        // (`sections[].signer`); before it, every signer is drawn at the end,
        // as forms were drawn before.
        'section_signers_from' => '0.5.3.2',
    ],
];
