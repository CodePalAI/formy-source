<?php

use Illuminate\Mail\Markdown;
use Illuminate\Support\Facades\Lang;

/**
 * The shell every outgoing message is rendered into.
 *
 * `themes/default.css` plus the Blade components under `vendor/mail/html` wrap
 * both send paths — the operator-authored templates from the database and the
 * two dozen system mails in `resources/views/mail` — so a mistake in here is a
 * mistake in every email at once. That breadth is why these are asserted on the
 * real rendered output rather than on the files: the things that broke while
 * this shell was being written were all emergent, produced by the Markdown
 * parser and the CSS inliner rather than visible in the source.
 */
function shellHtml(array $overrides = []): string
{
    return (string) app(Markdown::class)->render('mail.user.welcome_verify', array_merge([
        'firstName' => 'הילה',
        'appName' => config('app.name'),
        'verificationUrl' => 'https://formy.co.il/email/verify/1/9f2c8a?expires=1790000000&signature=abc',
        'linkTtlHours' => 24,
        'mailSupport' => ['can_reply' => true, 'email' => 'support@formy.co.il'],
    ], $overrides));
}

it('carries a preheader that says something the subject did not', function () {
    app()->setLocale('he');

    $html = shellHtml();

    // The inliner rewrites the declaration, so match on the property rather
    // than on the string the template happens to be written with.
    expect($html)->toMatch('/<div style="[^"]*display: ?none[^"]*">/');

    $preheader = trim(preg_replace(
        '/[\x{2007}\x{FEFF}\x{034F}\s]+/u',
        ' ',
        html_entity_decode(
            preg_match('/<div style="[^"]*display: ?none[^"]*">(.*?)<\/div>/su', $html, $m) ? $m[1] : '',
            ENT_QUOTES | ENT_HTML5,
            'UTF-8'
        )
    ));

    // The interpolated TTL proves it is the real string and not the key.
    expect($preheader)->toContain('24')
        ->and($preheader)->not->toContain('verification.')
        // Whatever it says, it must not merely repeat the greeting, which is
        // exactly what a client falls back to when no preheader is set.
        ->and($preheader)->not->toContain('היי הילה');
});

it('pads the preheader so the client cannot pull the greeting in after it', function () {
    app()->setLocale('he');

    preg_match('/<div style="[^"]*display: ?none[^"]*">(.*?)<\/div>/su', shellHtml(), $m);

    // Figure space + zero-width no-break space + combining grapheme joiner: the
    // run of invisible characters that occupies the rest of the preview line.
    // The inliner decodes the entities, so count the characters themselves.
    expect(substr_count($m[1], "\u{2007}"))->toBeGreaterThanOrEqual(20);
});

it('never renders the footer as an indented code block', function () {
    app()->setLocale('he');

    // CommonMark reads four leading spaces as a code block. The footer slot is
    // Markdown-parsed, so indenting its markup to match the surrounding Blade
    // wraps the whole thing in <pre> and leaks raw tags into the text part.
    expect(shellHtml())->not->toContain('<pre');
});

it('isolates the copyright so its full stop cannot cross the name', function () {
    app()->setLocale('he');

    $html = shellHtml();

    // In an RTL paragraph the trailing "." is a neutral character and takes the
    // paragraph direction, rendering ".Formy 2026 ©" unless the run is
    // isolated. The full stop sits inside the isolate for the same reason: left
    // outside it, it detaches from the name and drifts across the line.
    expect($html)->toMatch('/<span dir="ltr"[^>]*unicode-bidi: ?isolate[^>]*>©[^<]*'.preg_quote(config('app.name'), '/').'\.<\/span>/u');
});

it('gives the footer legible type rather than the stock near-invisible grey', function () {
    app()->setLocale('he');

    $html = shellHtml();
    $footer = substr($html, strpos($html, 'class="footer"'));

    // #b0adc5 on the page tint measures 2.01:1. These lines carry the sender's
    // legal identity and the way out, so they have to be readable.
    expect($footer)->not->toContain('#b0adc5')
        ->and($footer)->toContain('#68687c');
});

it('keeps the card measurable in Outlook, which reads the width attribute', function () {
    $html = shellHtml();

    // Outlook's Word engine ignores the stylesheet's width and uses the HTML
    // attribute, so the two disagreeing means the padding was designed against
    // a measure that client never uses.
    expect($html)->toContain('class="inner-body" align="center" width="600"')
        ->and($html)->toMatch('/class="inner-body"[^>]*width: ?600px/');
});

it('keeps the card edge when no appearance override is configured', function () {
    $html = shellHtml();

    preg_match('/<table class="inner-body"[^>]*style="([^"]*)"/', $html, $m);

    // The appearance system used to strip these unconditionally, which meant
    // the card had no border in Outlook and no shadow anywhere.
    expect($m[1])->toContain('border: 1px solid #dbe5f1')
        ->and($m[1])->toContain('box-shadow')
        ->and($m[1])->not->toContain('box-shadow: none');
});

it('drops the slab border the stock theme drew down one edge of a panel', function () {
    app()->setLocale('he');

    // A 4px rule competes with the content it is meant to contain, and the RTL
    // override mirrored it by hand, so the two could drift apart.
    expect(shellHtml())->not->toContain('2d3748');
});

it('sizes the button as a tap target out of borders Outlook honours', function () {
    $html = shellHtml();

    preg_match('/<a[^>]*class="button button-primary"[^>]*style="([^"]*)"/', $html, $m);
    $style = $m[1] ?? '';

    preg_match('/border-top: ?(\d+)px/', $style, $t);
    preg_match('/border-bottom: ?(\d+)px/', $style, $b);
    preg_match('/line-height: ?(\d+)px/', $style, $l);

    // Outlook ignores padding on an anchor, so the height is border + line box.
    // Derived here rather than read back from the stylesheet.
    $height = (int) $t[1] + (int) $b[1] + (int) $l[1];

    expect($height)->toBeGreaterThanOrEqual(44);
});

it('brands the message as Formy rather than the upstream product', function () {
    // Asserted against the source literal, not against config('app.name'):
    // phpunit.xml sets APP_NAME, so the resolved value never exercises the
    // fallback — and the fallback is the whole point. An environment that never
    // set APP_NAME used to send mail wearing a different product's name, which
    // covered every dev box and CI run, because .env.example seeded it too.
    $source = file_get_contents(base_path('config/app.php'));

    expect($source)->toMatch("/'name' => env\('APP_NAME', 'Formy'\)/")
        ->and($source)->not->toContain("env('APP_NAME', 'OpnForm')");

    $example = file_get_contents(base_path('.env.example'));
    expect($example)->toContain('APP_NAME="Formy"');
});

it('gives every message a recipient actually receives a preheader', function () {
    // The line the inbox prints beside the subject. With none set, clients fall
    // back to the first text in the body — which for most of these is a
    // greeting, so the list view showed "Hi Hila," where the one useful
    // sentence about the message should have been.
    //
    // Asserted structurally rather than on rendered output because each of
    // these needs a different set of bound variables; the failure this guards
    // against is a new template shipping without a preheader at all.
    $customerFacing = [
        'billing/signature-quota-warning',
        'bulk-send/fill-invitation',
        'signing/invitation',
        'signing/outcome',
        'user/email-verification-code',
        'user/invitation',
        'user/pro_grant_ended',
        'user/pro_grant_expiring_soon',
        'user/pro_grant_offer',
        'user/plan_trial_started',
        'user/welcome_verify',
    ];

    $missing = [];

    foreach ($customerFacing as $template) {
        $path = resource_path("views/mail/{$template}.blade.php");

        expect(file_exists($path))->toBeTrue("{$template} has moved or been renamed");

        if (! str_contains(file_get_contents($path), "'preheader' =>")) {
            $missing[] = $template;
        }
    }

    expect($missing)->toBe([]);
});

it('resolves every preheader to real copy rather than to its key', function () {
    app()->setLocale('he');

    // A mistyped key renders the key itself, which is invisible in the message
    // body and shows up only in the inbox list, where nobody is looking.
    $keys = [
        'messages.mail.signing_invitation.preheader_sign',
        'messages.mail.signing_invitation.preheader_approve',
        'messages.mail.signing_invitation.preheader_copy',
        'messages.mail.signing_outcome.preheader_completed',
        'messages.mail.signing_outcome.preheader_completed_attach',
        'messages.mail.signing_outcome.preheader_completed_link',
        'messages.mail.signing_outcome.preheader_declined',
        'messages.mail.bulk_fill_invitation.preheader',
        'messages.mail.signature_quota.preheader_warning',
        'messages.mail.signature_quota.preheader_exhausted',
        'messages.mail.user_invitation.preheader',
        'messages.mail.plan_grant_offer.preheader',
        'messages.mail.plan_grant_expiring_soon.preheader',
        'messages.mail.plan_grant_ended.preheader',
        'messages.mail.plan_trial_started.preheader',
        'messages.mail.plan_trial_expiring_soon.preheader',
        'messages.mail.plan_trial_ended.preheader',
        'messages.mail.email_verification_code.preheader',
        'verification.welcome_preheader',
        'verification.email_preheader',
        'passwords.reset_email_preheader',
    ];

    // Fallback is disabled deliberately. With it on, a key missing from the
    // Hebrew bundle resolves to the English string rather than to the key, so
    // the assertion passes while a Hebrew-first product quietly sends an
    // English preview line — which is the actual failure worth catching here.
    foreach ($keys as $key) {
        foreach (['he', 'en'] as $locale) {
            expect(Lang::get($key, [], $locale, false))
                ->not->toBe($key, "{$key} has no {$locale} copy");
        }
    }
});

/*
 * The fluent notifications render through `notifications::email` rather than
 * through a template under `resources/views/mail`, so they reach the layout by
 * a different route and miss anything wired only into the templates. Both
 * verification and password reset went out with no preview line for exactly
 * that reason. These assert the rendered output, because the copy existing in
 * the language bundle is what made the gap invisible in the first place.
 */
function fluentHtml(\Illuminate\Notifications\Messages\MailMessage $message): string
{
    return (string) app(Markdown::class)->render('notifications::email', $message->data());
}

it('gives the password reset email its preview line', function () {
    app()->setLocale('he');

    $user = \App\Models\User::factory()->create();
    $html = fluentHtml((new \App\Notifications\ResetPassword('tok'))->toMail($user));

    $expire = config('auth.passwords.'.config('auth.defaults.passwords').'.expire');

    expect($html)->toContain(trans('passwords.reset_email_preheader', ['count' => $expire]))
        // The headline takes the h1 that the bare greeting used to hold.
        ->and($html)->toContain(trans('passwords.reset_email_headline'));
});

it('gives the re-sent verification email its preview line', function () {
    app()->setLocale('he');

    $user = \App\Models\User::factory()->create();
    $notification = new \App\Notifications\VerifyEmail();
    $html = fluentHtml($notification->toMail($user));

    // Read rather than restated, so the assertion cannot drift away from the
    // TTL the link is actually issued with.
    $hours = (new ReflectionClass(\App\Notifications\VerifyEmail::class))
        ->getConstant('LINK_TTL_HOURS');

    expect($html)->toContain(trans('verification.email_preheader', ['hours' => $hours]))
        ->and($html)->toContain(trans('verification.email_headline'));
});

it('hides the preview line from the message body', function () {
    app()->setLocale('he');

    $user = \App\Models\User::factory()->create();
    $html = fluentHtml((new \App\Notifications\ResetPassword('tok'))->toMail($user));

    $expire = config('auth.passwords.'.config('auth.defaults.passwords').'.expire');
    $preheader = trans('passwords.reset_email_preheader', ['count' => $expire]);

    // The inliner reformats and re-spaces inline styles, so the div is located
    // by its copy and then checked for the hiding rule around it.
    $offset = strpos($html, $preheader);
    $open = strrpos(substr($html, 0, $offset), '<div');

    expect($open)->not->toBeFalse()
        ->and(preg_replace('/\s+/', '', substr($html, $open, $offset - $open)))
        ->toContain('display:none');
});

it('names the product in the subjects most worth trusting', function () {
    // Both of these are routinely imitated by phishing. A reader should be able
    // to tell which account a reset or a verification concerns without opening
    // the message.
    foreach (['he', 'en'] as $locale) {
        foreach (['passwords.reset_email_subject', 'verification.email_subject', 'verification.welcome_subject'] as $key) {
            expect(Lang::get($key, [], $locale, false))
                ->toContain(':app');
        }
    }
});
