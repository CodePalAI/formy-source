<?php

use App\Models\User;
use App\Notifications\VerifyEmail;
use App\Service\Auth\EmailVerificationSender;
use Illuminate\Mail\Markdown;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Str;

/**
 * The registration email is the first thing a Formy user ever receives, and its
 * one job is to earn the verification click. It used to also carry an
 * onboarding pitch — a "what to do next" heading over links to the builder, the
 * template gallery and the dashboard — which was removed on 2026-08-18: a
 * heading plus a bulleted link list is the shape of a marketing email, and Gmail
 * classifies on shape, so it risked putting the one email that must be read into
 * the Promotions tab. It also split the reader across four CTAs when only one
 * unblocks the account.
 *
 * Every other send of the same notification — a dashboard resend, the publish
 * gate, an admin resend — stays the leaner plain transactional email.
 */
function renderVerify(User $user, string $source): array
{
    $notification = new VerifyEmail((string) Str::uuid(), $source, 0);
    $message = $notification->toMail($user);

    return [$message, (string) $message->render()];
}

beforeEach(function () {
    config([
        'app.name' => 'Formy',
        'app.front_url' => 'https://formy.co.il',
        'app.url' => 'https://formy.co.il',
        'formy.support_email' => 'support@formy.co.il',
        'email.sender_identity.contact' => 'support@formy.co.il',
        'mail.from.address' => 'support@formy.co.il',
    ]);
    $this->app->setLocale('he');
    $this->app->setFallbackLocale('he');
});

it('welcomes the user by name on the registration email', function () {
    $user = User::factory()->create([
        'name' => 'תומר גל',
        'email_verified_at' => null,
    ]);

    [$message, $html] = renderVerify($user, EmailVerificationSender::SOURCE_REGISTRATION);

    // A transactional subject, not "Welcome to Formy!". The subject line is one
    // of the strongest promotional signals a filter reads.
    expect($message->subject)->toBe('אימות כתובת המייל ב-Formy');

    // Greets by first name only — never the full name.
    expect($html)->toContain('היי תומר,')
        ->and($html)->not->toContain('תומר גל');

    // Says what verification unlocks. The previous wording ("you can start
    // building right away, verification is only needed to publish") was honest
    // but told the reader they could ignore the one action the email exists for.
    expect($html)->toContain('האימות פותח את פרסום הטפסים ואת קבלת התגובות');

    // States the link lifetime, so a late click reads as an expired link
    // rather than a broken product.
    expect($html)->toContain('הקישור תקף ל-24 שעות');

    expect($html)->toContain('mailto:support@formy.co.il')
        ->and(substr_count($html, 'יש שאלה? אפשר להשיב למייל הזה ונשמח לעזור.'))->toBe(1);
});

it('carries exactly one call to action on the registration email', function () {
    $user = User::factory()->create([
        'name' => 'תומר גל',
        'email_verified_at' => null,
    ]);

    [, $html] = renderVerify($user, EmailVerificationSender::SOURCE_REGISTRATION);

    // The regression guard for the whole change. Anything that reintroduces a
    // navigation link list here also reintroduces the Promotions-tab risk, so
    // pin the absence rather than trusting the copy to stay lean.
    expect($html)->not->toContain('מה כדאי לעשות אחר כך?')
        ->and($html)->not->toContain('https://formy.co.il/forms/create')
        ->and($html)->not->toContain('https://formy.co.il/templates')
        ->and($html)->not->toContain('https://formy.co.il/home')
        // Matched on a tag boundary rather than the bare prefix: `<li` on its
        // own also matches `<link`, so a stylesheet or preload tag added to the
        // layout would read as a list item and fail this for the wrong reason.
        ->and(preg_match_all('/<li[\s>\/]/i', $html))->toBe(0);

    // Every remaining http(s) link must be the verification URL. The mail
    // layout's own brand link (bare app.url, no path) is part of the standard
    // transactional chrome rather than a call to action, so it is excluded by
    // path rather than by hostname — that way a link to https://formy.co.il/
    // anything still trips this.
    preg_match_all('/href="(https?:[^"]+)"/', $html, $matches);
    $links = array_values(array_unique(array_map('html_entity_decode', $matches[1])));
    $ctas = array_values(array_filter(
        $links,
        fn (string $link) => ltrim((string) parse_url($link, PHP_URL_PATH), '/') !== '',
    ));

    expect($ctas)->toHaveCount(1)
        ->and($ctas[0])->toContain('/email/verify/' . $user->id);
});

it('keeps the verification action recoverable on the welcome email', function () {
    $user = User::factory()->create(['email_verified_at' => null]);

    [$message, $html] = renderVerify($user, EmailVerificationSender::SOURCE_REGISTRATION);

    // Callers (and the admin resend flow) read actionUrl rather than parsing
    // HTML, so a custom Blade body must not drop it.
    expect($message->actionUrl)->not->toBeNull()
        ->and($message->actionUrl)->toContain('/email/verify/' . $user->id);

    // The button is the primary path; the raw URL is the fallback for clients
    // that strip it, kept LTR so BiDi cannot mangle the signature.
    expect($html)->toContain('אם יש בעיה בלחיצה על הכפתור')
        ->and($html)->toContain('panel-item ltr-content break-all')
        ->and($html)->toContain('word-break: break-all')
        ->and($html)->not->toContain('having trouble clicking');
});

it('ships a plain-text alternative alongside the HTML', function () {
    $user = User::factory()->create([
        'name' => 'תומר גל',
        'email_verified_at' => null,
    ]);

    $notification = new VerifyEmail((string) Str::uuid(), EmailVerificationSender::SOURCE_REGISTRATION, 0);
    $message = $notification->toMail($user);

    // Laravel renders markdown MailMessages as multipart/alternative via
    // MailChannel::buildMarkdownText(), so no .text.blade.php is needed — but an
    // HTML-only transactional email is a real spam signal, so pin that the text
    // part exists and still carries the link a text-only client must click.
    $text = app(Markdown::class)->renderText($message->markdown, $message->data());

    expect(trim((string) $text))->not->toBeEmpty()
        ->and((string) $text)->toContain('/email/verify/' . $user->id);
});

it('renders the welcome email entirely in Hebrew and RTL', function () {
    $user = User::factory()->create(['email_verified_at' => null]);

    [, $html] = renderVerify($user, EmailVerificationSender::SOURCE_REGISTRATION);

    expect($html)->toContain('lang="he"')
        ->and($html)->toContain('dir="rtl"')
        ->and($html)->toContain('בברכה,')
        ->and($html)->toContain('© ' . date('Y') . ' Formy.')
        ->and($html)->toContain('כל הזכויות שמורות.');

    expect($html)->not->toContain('Welcome to Formy')
        ->and($html)->not->toContain('What to do next')
        ->and($html)->not->toContain('Regards,');
});

it('sends the plain transactional email on every non-registration send', function (string $source) {
    $user = User::factory()->create([
        'name' => 'תומר גל',
        'email_verified_at' => null,
    ]);

    [$message, $html] = renderVerify($user, $source);

    expect($message->subject)->toBe('אימות כתובת המייל ב-Formy');
    // The preview line is unique to the plain send; the headline it sits under
    // repeats the subject, so matching on it would prove nothing.
    expect($html)->toContain('אישור מהיר של הכתובת.')
        ->and($html)->toContain('אפשר גם ללחוץ על הכפתור למטה כדי לאמת את כתובת המייל שלכם.')
        ->and($html)->toContain('אם לא יצרתם חשבון, אין צורך לבצע פעולה כלשהי.')
        // ...and the welcome variant's own lines must not have leaked in.
        ->and($html)->not->toContain('זה הקוד שלכם, 6 ספרות');

    // Every verification email carries the same 6-digit code the app asks for.
    expect($html)->toMatch('/הקוד לאימות המייל שלכם: <strong[^>]*>\d{6}<\/strong>/u');

    // The shared support footer is not welcome/onboarding copy.
    expect($html)->not->toContain('היי תומר,')
        ->and($html)->toContain('mailto:support@formy.co.il');
})->with([
    EmailVerificationSender::SOURCE_WELCOME,
    EmailVerificationSender::SOURCE_DASHBOARD,
    EmailVerificationSender::SOURCE_FORM_CREATION,
    EmailVerificationSender::SOURCE_PUBLISH_GATE,
    EmailVerificationSender::SOURCE_VERIFICATION_PAGE,
    EmailVerificationSender::SOURCE_ADMIN,
    EmailVerificationSender::SOURCE_UNKNOWN,
]);

it('puts a 6-digit code in the welcome email as the main way to verify', function () {
    $user = User::factory()->create(['email_verified_at' => null]);

    [$message, $html] = renderVerify($user, EmailVerificationSender::SOURCE_REGISTRATION);

    expect($message->subject)->toBe('אימות כתובת המייל ב-Formy');
    expect($html)->toContain('הקוד לאימות המייל שלכם')
        ->and($html)->toContain('זה הקוד שלכם, 6 ספרות')
        ->and($html)->toMatch('/\b\d{6}\b/');
});

it('states the link lifetime on the plain transactional email too', function () {
    $user = User::factory()->create(['email_verified_at' => null]);

    [, $html] = renderVerify($user, EmailVerificationSender::SOURCE_DASHBOARD);

    expect($html)->toContain('הקישור תקף ל-24 שעות');
});

it('greets gracefully when the account has no usable name', function (string $name) {
    $user = User::factory()->create([
        'name' => $name,
        'email_verified_at' => null,
    ]);

    [, $html] = renderVerify($user, EmailVerificationSender::SOURCE_REGISTRATION);

    // Never renders a dangling ":name" placeholder or a stray double space.
    expect($html)->not->toContain(':name')
        ->and($html)->toContain('היי');
})->with([' ', '   תומר   ', 'Tomer']);

it('keeps the Hebrew and English verification bundles in sync', function () {
    // fallbackLocale is 'he', so a key present only in he.php would render
    // Hebrew to an English reader instead of failing loudly.
    $he = require base_path('resources/lang/he/verification.php');
    $en = require base_path('resources/lang/en/verification.php');

    // Flattened, because the bundle now nests (`code.invalid`, …). Comparing
    // only the top level would let a whole missing sub-key through, and
    // casting a nested array to string to test for emptiness is an error.
    $flatten = function (array $bundle, string $prefix = '') use (&$flatten): array {
        $flat = [];
        foreach ($bundle as $key => $value) {
            $path = $prefix === '' ? (string) $key : "{$prefix}.{$key}";
            if (is_array($value)) {
                $flat += $flatten($value, $path);
                continue;
            }
            $flat[$path] = $value;
        }

        return $flat;
    };

    $flatHe = $flatten($he);
    $flatEn = $flatten($en);

    expect(array_keys($flatEn))->toEqual(array_keys($flatHe));
    expect(array_filter($flatEn, fn ($v) => trim((string) $v) === ''))->toBeEmpty();
    expect(array_filter($flatHe, fn ($v) => trim((string) $v) === ''))->toBeEmpty();
});

/**
 * The wizard's reminder names its own surface so a creation-time nudge can be
 * told apart from a dashboard one in delivery logs. The endpoint validates
 * `source` against an allowlist, so a value the client sends but the API has
 * not been taught about fails the whole request — the person presses "send
 * again" and nothing arrives.
 */
it('accepts the source the form-creation reminder actually sends', function () {
    Notification::fake();

    $user = User::factory()->create(['email_verified_at' => null]);

    $this->postJson('/email/resend', [
        'email' => $user->email,
        'source' => EmailVerificationSender::SOURCE_FORM_CREATION,
    ])->assertSuccessful();

    Notification::assertSentTo(
        $user,
        VerifyEmail::class,
        fn (VerifyEmail $mail) => $mail->source === EmailVerificationSender::SOURCE_FORM_CREATION,
    );
});

it('rejects a source the sender does not recognise', function () {
    Notification::fake();

    $user = User::factory()->create(['email_verified_at' => null]);

    $this->postJson('/email/resend', [
        'email' => $user->email,
        'source' => 'wizard',
    ])->assertStatus(422);

    Notification::assertNothingSent();
});
