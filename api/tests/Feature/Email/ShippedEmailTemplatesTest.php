<?php

use App\Mail\Email\RenderedTemplateMail;
use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailBroadcast;
use App\Models\Email\EmailMessage;
use App\Models\Email\EmailTemplate;
use App\Service\Email\EmailTemplateRenderer;
use App\Service\Email\EmailTemplateValidator;
use App\Service\Email\EmailTriggerRegistry;
use Illuminate\Support\Facades\Mail;

/**
 * The templates shipped in `database/email-templates`.
 *
 * These are the emails that replace the Make.com scenarios, so a mistake in one
 * is a customer-visible mistake in production. Validating them here rather than
 * only at import time means a bad edit fails in CI, on the pull request that
 * made it, instead of during a deploy.
 *
 * Driven by a dataset rather than a loop so a failure names the file that broke
 * instead of stopping at the first one.
 */
function shippedTemplateDir(): string
{
    return dirname(__DIR__, 3).'/database/email-templates';
}

dataset('shipped templates', function () {
    foreach (glob(shippedTemplateDir().'/*.json') as $path) {
        yield basename($path) => [json_decode(file_get_contents($path), true)];
    }
});

it('ships a template for every make.com scenario being retired', function () {
    $keys = collect(glob(shippedTemplateDir().'/*.json'))
        ->map(fn ($path) => json_decode(file_get_contents($path), true)['key']);

    expect($keys)
        ->toContain('lifecycle.user-registered')            // user_registered_webhook_url
        ->toContain('lifecycle.user-no-form-created')       // activation_1h, didnt_create_form
        ->toContain('transactional.user-email-unverified')  // activation_1h, didnt_verify
        ->toContain('lifecycle.user-activated')             // activation_1d
        ->toContain('lifecycle.form-no-responses')          // form_no_responses_2d
        ->toContain('transactional.subscription-past-due')           // past_due, payment_failed
        ->toContain('transactional.subscription-past-due-day-3')     // past_due, day_3
        ->toContain('transactional.subscription-past-due-day-7')     // past_due, day_7
        ->toContain('transactional.subscription-payment-recovered'); // payment_recovered
});

it('is a well-formed document', function (array $document) {
    expect($document)->toHaveKeys(['key', 'name', 'category', 'trigger_key', 'content'])
        ->and($document['category'])->toBeIn(EmailMessage::CATEGORIES)
        ->and($document['is_system'])->toBeTrue()
        ->and($document['content'])->toHaveKey($document['default_locale']);
})->with('shipped templates');

it('validates against its trigger', function (array $document) {
    $errors = app(EmailTemplateValidator::class)->validate(new EmailTemplate($document));

    expect(json_encode($errors, JSON_UNESCAPED_UNICODE))->toBe('[]');
})->with('shipped templates');

it('renders without leaving an unresolved variable', function (array $document) {
    $result = app(EmailTemplateRenderer::class)->render(
        new EmailTemplate($document),
        EmailTriggerRegistry::sampleDataFor($document['trigger_key']),
    );

    // A surviving `{{` means a variable name is wrong in a way the validator
    // cannot see — a filter typo, or a tag the parser never opened.
    expect($result['subject'])->not->toBeEmpty()
        ->and($result['subject'])->not->toContain('{{')
        ->and($result['html'])->not->toContain('{{')
        ->and($result['html'])->toContain('dir="rtl"');
})->with('shipped templates');

it('gives the reader something to click', function (array $document) {
    $blocks = $document['content'][$document['default_locale']]['blocks'];

    $hasLink = collect($blocks)->contains(
        fn ($block) => ($block['type'] ?? '') === 'button' || str_contains($block['text'] ?? '', '<a '),
    );

    expect($hasLink)->toBeTrue();
})->with('shipped templates');

// A password-recovery-shaped email offering to unsubscribe invites people to
// opt out of their own account.
it('keeps unsubscribe copy out of transactional mail', function (array $document) {
    $body = $document['category'] === EmailMessage::CATEGORY_TRANSACTIONAL
        ? json_encode($document['content'], JSON_UNESCAPED_UNICODE)
        : '';

    expect($body)->not->toContain('unsubscribe_url');
})->with('shipped templates');

// The footers are the only place an author writes markup by hand, and they are
// the reason `a` is allowed in the inline purify profile at all.
it('renders a footer unsubscribe link as a real link', function () {
    $document = json_decode(
        file_get_contents(shippedTemplateDir().'/lifecycle.user-registered.json'),
        true,
    );

    $html = app(EmailTemplateRenderer::class)->render(
        new EmailTemplate($document),
        EmailTriggerRegistry::sampleDataFor('user.registered'),
    )['html'];

    expect($html)->toContain('href="https://formy.co.il/email/unsubscribe?email=reader%40example.com&amp;signature=abc123"')
        ->toContain('להסיר את הכתובת מהרשימה');
});

/**
 * The no-form ladder leads with the AI builder, so its links have to land in
 * it: `/forms/create?base=ai` opens the composer directly, and `prompt` seeds
 * the box. `/ai-form-builder` is the marketing page, which is where rung 3 used
 * to send people who already had an account.
 */
it('sends the no-form ladder\'s AI rungs into the builder, with the idea already written', function () {
    $links = function (string $key): Illuminate\Support\Collection {
        $document = json_decode(file_get_contents(shippedTemplateDir()."/{$key}.json"), true);
        $html = app(EmailTemplateRenderer::class)->render(
            new EmailTemplate($document),
            EmailTriggerRegistry::sampleDataFor($document['trigger_key']),
        )['html'];

        preg_match_all('/href="(https:\/\/formy\.co\.il\/forms\/create[^"]*)"/', $html, $matches);

        return collect($matches[1])->map(function (string $href) {
            parse_str((string) parse_url(html_entity_decode($href), PHP_URL_QUERY), $query);

            return $query;
        });
    };

    $first = $links('lifecycle.user-no-form-created');
    $prompts = $first->pluck('prompt')->filter()->values();

    expect($first)->toHaveCount(4)
        ->and($first->every(fn (array $query) => ($query['base'] ?? null) === 'ai'))->toBeTrue()
        ->and($prompts)->toHaveCount(3);

    // Decoded once, by the browser, into a sentence — not left as `%D7…`.
    foreach ($prompts as $prompt) {
        expect($prompt)->toStartWith('טופס ')->not->toContain('%');
    }

    expect($links('lifecycle.no-form-nudge-3')->all())->toBe([['base' => 'ai']]);
});

describe('founder check-in', function () {
    beforeEach(function () {
        $this->founderTemplate = new EmailTemplate(json_decode(
            file_get_contents(shippedTemplateDir().'/lifecycle.founder-check-in.json'),
            true,
            flags: JSON_THROW_ON_ERROR,
        ));
    });

    it('keeps the personal note optional and independent of an automated event', function () {
        expect($this->founderTemplate->category)->toBe(EmailMessage::CATEGORY_LIFECYCLE)
            ->and($this->founderTemplate->trigger_key)->toBeNull()
            ->and($this->founderTemplate->advertising_label_enabled)->toBeTrue()
            ->and(collect($this->founderTemplate->blocksFor())->pluck('type')->unique()->values()->all())
            ->toBe(['paragraph', 'divider']);
    });

    it('renders the reply invitation and opt-out links without account data', function () {
        config()->set('email.advertising_label.categories', [EmailMessage::CATEGORY_MARKETING]);

        $rendered = app(EmailTemplateRenderer::class)->render(
            $this->founderTemplate,
            EmailTriggerRegistry::sampleDataFor(null),
        );

        expect($rendered['subject'])->toBe('איך הולך לך עם Formy?')
            ->and($rendered['html'])->toContain('dir="rtl"', 'היי,', 'אפשר פשוט להשיב למייל הזה')
            ->toContain('href="https://formy.co.il/email/unsubscribe?email=reader%40example.com&amp;signature=abc123"')
            ->toContain('href="https://formy.co.il/email/preferences?email=reader%40example.com&amp;signature=abc123"')
            ->not->toContain('{{', '{%');
    });

    it('uses the confirmed founder identity for both sending and replies', function () {
        config()->set('mail.from', ['address' => 'support@example.test', 'name' => 'Formy']);
        config()->set('email.sender_identity.contact', 'support@example.test');

        $rendered = app(EmailTemplateRenderer::class)->render(
            $this->founderTemplate,
            EmailTriggerRegistry::sampleDataFor(null),
        );
        $envelope = (new RenderedTemplateMail(
            $this->founderTemplate,
            $rendered['subject'],
            $rendered['html'],
        ))->envelope();

        expect($envelope->from->address)->toBe('tomer@formy.co.il')
            ->and($envelope->from->name)->toBe('תומר מ-Formy')
            ->and($envelope->replyTo)->toHaveCount(1)
            ->and($envelope->replyTo[0]->address)->toBe('tomer@formy.co.il');
    });

    it('never labels lifecycle mail as advertising, even when configured to', function () {
        config()->set('email.advertising_label.text', 'פרסומת');
        config()->set('email.advertising_label.categories', [EmailMessage::CATEGORY_LIFECYCLE]);

        $rendered = app(EmailTemplateRenderer::class)->render(
            $this->founderTemplate,
            EmailTriggerRegistry::sampleDataFor(null),
        );

        expect($rendered['subject'])->toBe('איך הולך לך עם Formy?');
    });

    it('imports only an unsent draft without creating a campaign or automation', function () {
        Mail::fake();
        $options = [
            '--path' => 'database/email-templates/lifecycle.founder-check-in.json',
            '--missing-only' => true,
        ];

        $this->artisan('email:templates:import', $options + ['--dry-run' => true])->assertSuccessful();
        expect(EmailTemplate::count())->toBe(0);

        $this->artisan('email:templates:import', $options)->assertSuccessful();
        $template = EmailTemplate::where('key', $this->founderTemplate->key)->sole();

        expect($template->status)->toBe(EmailTemplate::STATUS_DRAFT)
            ->and($template->validation_errors)->toBeNull()
            ->and($template->trigger_key)->toBeNull()
            ->and(EmailTemplate::count())->toBe(1)
            ->and(EmailMessage::count())->toBe(0)
            ->and(EmailBroadcast::count())->toBe(0)
            ->and(EmailAutomation::count())->toBe(0)
            ->and(EmailAutomationRun::count())->toBe(0);
        Mail::assertNothingSent();
        Mail::assertNothingQueued();
    });

    it('preserves administrator changes and deletions on a missing-only reimport', function (bool $deleted) {
        Mail::fake();
        $options = [
            '--path' => 'database/email-templates/lifecycle.founder-check-in.json',
            '--missing-only' => true,
        ];
        $this->artisan('email:templates:import', $options)->assertSuccessful();
        $template = EmailTemplate::where('key', $this->founderTemplate->key)->sole();
        $content = $template->content;
        $content['he']['subject'] = 'A reviewed subject';
        $template->update([
            'content' => $content,
            'from_name' => 'Reviewed sender',
            'reply_to' => 'founder@example.test',
            'status' => EmailTemplate::STATUS_ARCHIVED,
        ]);

        if ($deleted) {
            $template->delete();
        }

        $original = $template->refresh()->getRawOriginal();
        $this->artisan('email:templates:import', $options)->assertSuccessful();

        expect(EmailTemplate::withTrashed()->where('key', $template->key)->sole()->getRawOriginal())
            ->toBe($original);
        Mail::assertNothingSent();
        Mail::assertNothingQueued();
    })->with([
        'edited template' => false,
        'deleted template' => true,
    ]);
});

/**
 * The tests above render with the registry's *sample* data, which by
 * construction supplies every declared variable. That is exactly how the
 * dunning emails shipped quoting "סכום: " with nothing after it: the sample
 * had an amount, the real context never did. These render the context the
 * production dispatch actually builds.
 */
it('quotes the real failed amount in a past-due email', function (string $key) {
    $document = json_decode(file_get_contents(shippedTemplateDir()."/{$key}.json"), true);

    $subscription = new App\Models\Billing\Subscription([
        'type' => 'default',
        'paddle_id' => 'sub_1',
        'status' => 'past_due',
    ]);

    // Shaped exactly like a Paddle transaction webhook body.
    $payload = ['stage' => 'payment_failed'] + App\Service\Billing\PaddleTransactionContext::fromTransaction([
        'id' => 'txn_1',
        'currency_code' => 'ILS',
        'details' => ['totals' => ['grand_total' => '4990']],
        'payments' => [['status' => 'error', 'error_code' => 'declined']],
    ]);

    $context = array_replace_recursive(
        app(App\Service\Email\EmailContextBuilder::class)->forSubscription($subscription),
        $payload,
    );

    $result = app(EmailTemplateRenderer::class)->render(new EmailTemplate($document), $context);

    expect($result['html'])->toContain('₪49.90')
        // The failure mode this test exists for: a label with nothing after it.
        ->and($result['html'])->not->toContain('סכום: <')
        ->and($result['html'])->not->toContain('{{');
})->with([
    'transactional.subscription-past-due',
    'transactional.subscription-past-due-day-3',
    'transactional.subscription-past-due-day-7',
]);

it('drops the amount line entirely when Paddle could not be reached', function () {
    $document = json_decode(
        file_get_contents(shippedTemplateDir().'/transactional.subscription-past-due.json'),
        true,
    );

    // `resolvePaymentContext` returns [] when the transaction lookup fails, so
    // the email must still read as a sentence rather than a dangling label.
    $context = app(App\Service\Email\EmailContextBuilder::class)->forSubscription(
        new App\Models\Billing\Subscription(['type' => 'default', 'paddle_id' => 'sub_1', 'status' => 'past_due']),
    );

    $result = app(EmailTemplateRenderer::class)->render(new EmailTemplate($document), $context);

    expect($result['html'])->not->toContain('סכום')
        ->and($result['html'])->toContain('תוכנית:')
        ->and($result['html'])->not->toContain('{{');
});

it('writes a subscription date the Israeli way round', function () {
    $subscription = new App\Models\Billing\Subscription([
        'type' => 'default',
        'paddle_id' => 'sub_1',
        'status' => 'active',
    ]);
    $subscription->ends_at = Carbon\Carbon::parse('2026-03-01');

    $context = app(App\Service\Email\EmailContextBuilder::class)->forSubscription($subscription);

    // 01/03/2026, not 2026-03-01 and emphatically not 03/01/2026.
    expect($context['subscription']['valid_until'])->toBe('01/03/2026');
});

/**
 * Recipient gender is unknown, so copy that inflects for it mis-addresses
 * roughly half the list. Hebrew has plenty of ways to avoid the choice —
 * impersonal forms ("צריך לאמת"), epicene past-tense spellings ("נרשמת"), and
 * addressing the account rather than the person ("להסיר את הכתובת").
 *
 * Only predicates *about the reader* are listed. Impersonal "צריך" and the
 * accusative particle "את" are deliberately absent: both are correct and both
 * would make this a test nobody can keep green.
 */
it('does not guess the reader\'s gender', function (array $document) {
    $gendered = [
        'מעוניין', 'מעוניינת',
        'יכול ', 'יכולה ',
        'מוזמן ', 'מוזמנת ',
        'בטוח ', 'בטוחה ',
        'רשום ', 'רשומה ',
        'תוכל ', 'תוכלי ',
        'עצמך',
    ];

    $copy = json_encode($document['content'], JSON_UNESCAPED_UNICODE);

    foreach ($gendered as $word) {
        expect($copy)->not->toContain($word);
    }
})->with('shipped templates');

/**
 * תיקון 40 לחוק התקשורת: a commercial message must carry the word "פרסומת"
 * where the reader can see it, and must identify the advertiser by name and
 * address. The opt-out half of that law was already satisfied by the
 * unsubscribe link; these cover the rest.
 */
it('labels a marketing subject as advertising', function () {
    config()->set('email.advertising_label.text', 'פרסומת');
    config()->set('email.advertising_label.categories', [EmailMessage::CATEGORY_MARKETING]);

    $template = new EmailTemplate([
        'key' => 'marketing.promo',
        'category' => EmailMessage::CATEGORY_MARKETING,
        'body_format' => 'blocks',
        'default_locale' => 'he',
        'content' => ['he' => ['subject' => 'מבצע השקה', 'blocks' => [['type' => 'paragraph', 'text' => 'שלום']]]],
    ]);

    $result = app(EmailTemplateRenderer::class)->render($template, []);

    expect($result['subject'])->toBe('פרסומת: מבצע השקה');
});

it('does not label a transactional subject as advertising', function () {
    config()->set('email.advertising_label.categories', [EmailMessage::CATEGORY_MARKETING]);

    // A password reset is not an advert, and labelling it as one would be both
    // wrong and a good way to get a real reset ignored.
    $template = new EmailTemplate([
        'key' => 'transactional.reset',
        'category' => EmailMessage::CATEGORY_TRANSACTIONAL,
        'body_format' => 'blocks',
        'default_locale' => 'he',
        'content' => ['he' => ['subject' => 'איפוס סיסמה', 'blocks' => [['type' => 'paragraph', 'text' => 'שלום']]]],
    ]);

    expect(app(EmailTemplateRenderer::class)->render($template, [])['subject'])->toBe('איפוס סיסמה');
});

it('does not stack the advertising label when a template is re-rendered', function () {
    config()->set('email.advertising_label.categories', [EmailMessage::CATEGORY_MARKETING]);

    $renderer = app(EmailTemplateRenderer::class);

    expect($renderer->labelSubject('פרסומת: מבצע', EmailMessage::CATEGORY_MARKETING))
        ->toBe('פרסומת: מבצע');
});

it('prints the advertiser identity in the footer when one is configured', function () {
    config()->set('email.sender_identity', [
        'name' => 'פורמי בע״מ',
        'address' => 'רחוב הרצל 1, תל אביב',
        'contact' => 'support@formy.co.il',
    ]);

    $template = new EmailTemplate([
        'key' => 'marketing.promo',
        'category' => EmailMessage::CATEGORY_MARKETING,
        'body_format' => 'blocks',
        'default_locale' => 'he',
        'content' => ['he' => ['subject' => 'מבצע', 'blocks' => [['type' => 'paragraph', 'text' => 'שלום']]]],
    ]);

    $html = app(EmailTemplateRenderer::class)->render($template, [])['html'];

    expect($html)->toContain('פורמי בע״מ')
        ->and($html)->toContain('רחוב הרצל 1, תל אביב')
        ->and($html)->toContain('support@formy.co.il');
});

it('omits the identity block rather than printing an empty one', function () {
    config()->set('email.sender_identity', ['name' => null, 'address' => null, 'contact' => null]);

    $template = new EmailTemplate([
        'key' => 'marketing.promo',
        'category' => EmailMessage::CATEGORY_MARKETING,
        'body_format' => 'blocks',
        'default_locale' => 'he',
        'content' => ['he' => ['subject' => 'מבצע', 'blocks' => [['type' => 'paragraph', 'text' => 'שלום']]]],
    ]);

    $html = app(EmailTemplateRenderer::class)->render($template, [])['html'];

    // The separator that would have joined name and address must not survive
    // on its own.
    expect($html)->not->toContain(' · ');
});
