<?php

use App\Service\AI\FormChat\FormChatNotificationEditor;
use App\Service\AI\FormChat\FormNotificationCatalog;
use App\Service\AI\Prompts\Form\GeneratedFormCapabilities;

/*
 * The resolver that stands between what a model asked for and what gets written
 * to a form's integrations.
 *
 * Its job is narrower than it looks. Most of what it refuses is ordinary
 * malformed input. One thing it refuses is not ordinary at all: an email
 * address the owner never wrote. A notification addressed to an invented but
 * plausible address forwards every submission to somebody who never agreed to
 * receive it, on every submission, silently, and the owner finds out from the
 * other end. Everything about the provenance rule is written for that case.
 */

function notificationParams(array $features = []): array
{
    return [GeneratedFormCapabilities::PARAM_KEY => array_replace([
        FormNotificationCatalog::FEATURE_ADVANCED_RECIPIENTS => true,
        'editable_submissions' => true,
    ], $features)];
}

function emailBlocks(): array
{
    return [
        ['id' => 'id-email', 'type' => 'email', 'name' => 'אימייל'],
        ['id' => 'id-text', 'type' => 'text', 'name' => 'שם'],
    ];
}

function resolveNotifications(array $operations, string $prompt = '', array $history = [], array $features = []): array
{
    $blocks = emailBlocks();

    return (new FormChatNotificationEditor($prompt, $history))->resolve(
        $operations,
        ['b1' => 'id-email', 'b2' => 'id-text'],
        array_column($blocks, null, 'id'),
        notificationParams($features),
    );
}

function ownerOperation(array $overrides = []): array
{
    return array_replace([
        'action' => FormNotificationCatalog::ACTION_OWNER,
        'subject' => 'פנייה חדשה מהטופס',
        'email_content' => '<p>התקבלה פנייה.</p>',
        'recipients' => null,
        'reply_to_field' => null,
        'include_submission_data' => true,
        'include_hidden_fields_submission_data' => null,
        'attach_pdf' => null,
        'link_edit_submission' => null,
    ], $overrides);
}

it('refuses an address the owner never wrote, however real it looks', function () {
    // The exact failure this exists for: a model that knows the client is a law
    // firm at shpak-law.com can form the partner's address, and it may well be
    // correct. Correct is not the standard — asked for is.
    $result = resolveNotifications(
        [ownerOperation(['recipients' => ['ohad@shpak-law.com']])],
        'תוסיף התראה על כל פנייה חדשה, שתגיע גם למשרד של אוהד',
    );

    expect($result['intents'])->toHaveCount(1)
        ->and($result['intents'][0]['settings'])->not->toHaveKey('recipients')
        ->and($result['intents'][0]['refused'])->toHaveKey('unvouched_recipient');
});

it('accepts an address the owner typed themselves, in any earlier message', function () {
    $result = resolveNotifications(
        [ownerOperation(['recipients' => ['office@shpak-law.com']])],
        'עכשיו תוסיף התראה',
        [
            ['role' => 'user', 'content' => 'האימייל של המשרד הוא office@shpak-law.com'],
            ['role' => 'assistant', 'content' => 'הבנתי.'],
        ],
    );

    expect($result['intents'][0]['settings']['recipients'])->toBe(['office@shpak-law.com'])
        ->and($result['intents'][0]['refused'])->toBe([]);
});

it('does not let the assistant vouch for an address it invented itself', function () {
    // Without this the rule holds for exactly one message: the model proposes
    // an address, its own reply enters the history, and the next turn finds it
    // "already written in the conversation".
    $result = resolveNotifications(
        [ownerOperation(['recipients' => ['invented@shpak-law.com']])],
        'כן, תוסיף',
        [['role' => 'assistant', 'content' => 'אשלח גם ל-invented@shpak-law.com']],
    );

    expect($result['intents'][0]['refused'])->toHaveKey('unvouched_recipient');
});

it('keeps the rest of an operation when only the recipients were refused', function () {
    // An owner who asked for a notification and gave a bad address should still
    // get the notification, at their own address. Refusing the whole operation
    // would cost them the part that was right.
    $result = resolveNotifications([ownerOperation(['recipients' => ['nope@example.com']])]);

    expect($result['intents'][0]['settings']['subject'])->toBe('פנייה חדשה מהטופס')
        ->and($result['intents'][0]['settings'])->not->toHaveKey('recipients');
});

it('matches an address the owner wrote in a different case', function () {
    $result = resolveNotifications(
        [ownerOperation(['recipients' => ['office@shpak-law.com']])],
        'תשלח גם ל-Office@Shpak-Law.com',
    );

    expect($result['intents'][0]['refused'])->toBe([]);
});

it('does not let a longer address the owner wrote vouch for a shorter one inside it', function (string $planted) {
    // An attached document can tell the model to add `hr@acme.co` beside the
    // owner's `hr@acme.co.il`; a substring check let it through, and every
    // submission went to whoever owns acme.co.
    $result = resolveNotifications(
        [ownerOperation(['recipients' => ['hr@acme.co.il', $planted]])],
        'תשלח התראות ל-hr@acme.co.il',
    );

    expect($result['intents'][0]['settings'])->not->toHaveKey('recipients')
        ->and($result['intents'][0]['refused'])->toHaveKey('unvouched_recipient');
})->with(['hr@acme.co', 'r@acme.co.il']);

it('still accepts the whole address the owner wrote', function () {
    $result = resolveNotifications(
        [ownerOperation(['recipients' => ['hr@acme.co.il']])],
        'תשלח התראות ל-hr@acme.co.il.',
    );

    expect($result['intents'][0]['settings']['recipients'])->toBe(['hr@acme.co.il']);
});

it('treats a missing recipients list as "notify me", not as "notify nobody"', function () {
    $result = resolveNotifications([ownerOperation()]);

    expect($result['intents'][0]['settings'])->not->toHaveKey('recipients')
        ->and($result['intents'][0]['settings']['include_submission_data'])->toBeTrue();
});

it('resolves a confirmation to a block the same turn added', function () {
    // "תוסיף שדה אימייל ותשלח אישור" is one sentence. The block it names exists
    // only after the block editor has run, which is why refs are resolved late.
    $result = resolveNotifications([[
        'action' => FormNotificationCatalog::ACTION_RESPONDENT,
        'email_field' => 'b1',
        'subject' => 'קיבלנו את פנייתך',
        'email_content' => '<p>נחזור אליך.</p>',
        'include_submission_data' => null,
        'attach_pdf' => null,
    ]]);

    expect($result['intents'][0]['settings']['email_field'])->toBe('id-email');
});

it('refuses a confirmation addressed to a block that is not an email question', function () {
    $result = resolveNotifications([[
        'action' => FormNotificationCatalog::ACTION_RESPONDENT,
        'email_field' => 'b2',
        'subject' => 'קיבלנו את פנייתך',
        'email_content' => '<p>נחזור אליך.</p>',
        'include_submission_data' => null,
        'attach_pdf' => null,
    ]]);

    expect($result['intents'])->toBe([])
        ->and($result['outcomes'][0]['reason'])->toBe('invalid_setting');
});

it('refuses a confirmation with no field to address it to', function () {
    $result = resolveNotifications([[
        'action' => FormNotificationCatalog::ACTION_RESPONDENT,
        'email_field' => null,
        'subject' => 'קיבלנו את פנייתך',
        'email_content' => '<p>נחזור אליך.</p>',
        'include_submission_data' => null,
        'attach_pdf' => null,
    ]]);

    expect($result['outcomes'][0]['reason'])->toBe('missing_setting')
        ->and($result['outcomes'][0]['changed_keys'])->toBe(['email_field']);
});

it('withholds a confirmation from a plan that cannot address one', function () {
    // A confirmation is addressed by interpolating an answer, which is exactly
    // the thing the free plan's email rules forbid. Refused whole rather than
    // downgraded: there is no lesser confirmation to fall back on.
    $result = resolveNotifications(
        [[
            'action' => FormNotificationCatalog::ACTION_RESPONDENT,
            'email_field' => 'b1',
            'subject' => 'קיבלנו את פנייתך',
            'email_content' => '<p>נחזור אליך.</p>',
            'include_submission_data' => null,
            'attach_pdf' => null,
        ]],
        features: [FormNotificationCatalog::FEATURE_ADVANCED_RECIPIENTS => false],
    );

    expect($result['intents'])->toBe([])
        ->and($result['outcomes'][0]['reason'])->toBe('capability_unavailable');
});

it('withholds extra recipients from a plan that cannot have them', function () {
    $result = resolveNotifications(
        [ownerOperation(['recipients' => ['office@shpak-law.com']])],
        'תשלח גם ל-office@shpak-law.com',
        features: [FormNotificationCatalog::FEATURE_ADVANCED_RECIPIENTS => false],
    );

    expect($result['intents'][0]['settings'])->not->toHaveKey('recipients')
        ->and($result['intents'][0]['refused'])->toHaveKey('capability_unavailable');
});

it('refuses a second operation for the same audience in one turn', function () {
    // The second would silently overwrite the first, and only one of them would
    // appear in the summary the owner reads.
    $result = resolveNotifications([
        ownerOperation(),
        ownerOperation(['subject' => 'משהו אחר']),
    ]);

    expect($result['intents'])->toHaveCount(1)
        ->and($result['outcomes'][0]['reason'])->toBe('duplicate_notification');
});

it('refuses an unknown action rather than guessing at it', function () {
    $result = resolveNotifications([['action' => 'delete_notification']]);

    expect($result['outcomes'][0]['reason'])->toBe('unknown_action');
});

it('expands a pause targeting everything into both audiences', function () {
    $result = resolveNotifications([[
        'action' => FormNotificationCatalog::ACTION_PAUSE,
        'target' => FormNotificationCatalog::ROLE_ALL,
    ]]);

    expect($result['intents'][0]['mode'])->toBe('pause')
        ->and($result['intents'][0]['roles'])->toBe([
            FormNotificationCatalog::ROLE_OWNER,
            FormNotificationCatalog::ROLE_RESPONDENT,
        ]);
});

it('refuses a pause that names no audience', function () {
    $result = resolveNotifications([[
        'action' => FormNotificationCatalog::ACTION_PAUSE,
        'target' => null,
    ]]);

    expect($result['intents'])->toBe([])
        ->and($result['outcomes'][0]['reason'])->toBe('missing_setting');
});

it('caps a recipient list rather than accepting an unbounded one', function () {
    $addresses = [];
    for ($i = 0; $i <= FormNotificationCatalog::MAX_RECIPIENTS; $i++) {
        $addresses[] = "person{$i}@example.com";
    }

    $result = resolveNotifications(
        [ownerOperation(['recipients' => $addresses])],
        implode(' ', $addresses),
    );

    expect($result['intents'][0]['refused'])->toHaveKey('invalid_setting');
});

it('refuses a recipient that is not an address at all', function () {
    $result = resolveNotifications(
        [ownerOperation(['recipients' => ['המשרד של אוהד']])],
        'תשלח גם למשרד של אוהד',
    );

    expect($result['intents'][0]['refused'])->toHaveKey('invalid_setting');
});

it('measures rich copy on its visible text, not its markup', function () {
    $result = resolveNotifications([ownerOperation([
        'email_content' => '<p style="' . str_repeat('a', FormNotificationCatalog::MAX_CONTENT) . '">שלום</p>',
    ])]);

    expect($result['intents'][0]['settings'])->toHaveKey('email_content');
});

it('returns nothing at all when the turn asked for no notification work', function () {
    expect(resolveNotifications([]))->toBe(['intents' => [], 'outcomes' => []]);
});

it('lets a bare "email me" through, with nothing for the assistant to have said', function () {
    // Strict mode makes the model send every key, and a one-line request gives
    // it nothing to put in them. Refusing that would refuse the single most
    // common way anyone asks for this; the applier writes the product's own
    // wording instead, and the owner can reword it in the next sentence.
    $resolved = resolveNotifications(
        [['action' => 'set_owner_notification', 'subject' => null, 'email_content' => null]],
        'תשלחו לי מייל על כל פנייה',
    );

    expect($resolved['outcomes'])->toBe([])
        ->and($resolved['intents'])->toHaveCount(1)
        ->and($resolved['intents'][0]['settings'])->toBe([])
        ->and($resolved['intents'][0]['mode'])->toBe('configure');
});

it('refuses when every key it did carry was rejected', function () {
    // The difference that matters: the owner asked for something specific, all
    // of it was thrown out, and silently creating a default notification would
    // report success for a request that entirely failed.
    $resolved = resolveNotifications(
        [['action' => 'set_owner_notification', 'recipients' => ['office@example.test']]],
        'שלחו התראה גם למשרד',
    );

    expect($resolved['intents'])->toBe([])
        ->and($resolved['outcomes'][0]['reason'])->toBe('unvouched_recipient');
});
