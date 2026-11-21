<?php

use App\Mail\Email\RenderedTemplateMail;
use App\Models\Email\EmailMessage;
use App\Models\Email\EmailTemplate;
use App\Service\Email\EmailPlainTextRenderer;
use App\Service\Email\EmailTemplateRenderer;
use App\Service\Email\EmailTriggerRegistry;
use Illuminate\Support\Facades\Mail;

/**
 * The `text/plain` half of every message.
 *
 * Not decoration. A mailbox provider reads an HTML-only message as a weaker
 * authenticity signal, some corporate gateways deliver only the text part, and
 * a watch face or screen reader often gets handed it regardless of what the
 * client could have rendered. For those recipients a missing text part is a
 * blank email — and a blank email from us about a blocked account is the exact
 * failure this whole workstream exists to stop.
 *
 * Asserted on the rendered output of the real shipped templates rather than on
 * a fixture, because the thing that can break is the layout, and a fixture
 * would not notice it changing.
 */
dataset('shipped templates for text', function () {
    foreach (glob(dirname(__DIR__, 3).'/database/email-templates/*.json') as $path) {
        yield basename($path) => [json_decode(file_get_contents($path), true)];
    }
});

function plainTextOf(array $document): string
{
    $rendered = app(EmailTemplateRenderer::class)->render(
        new EmailTemplate($document),
        EmailTriggerRegistry::sampleDataFor($document['trigger_key']),
    );

    return app(EmailPlainTextRenderer::class)->fromHtml($rendered['html']);
}

it('gives every shipped template a text part with something in it', function (array $document) {
    expect(trim(plainTextOf($document)))->not->toBeEmpty();
})->with('shipped templates for text');

it('never leaks markup into the text part', function (array $document) {
    $text = plainTextOf($document);

    // `<` survives as prose ("עד 5 < 10 שאלות"); an actual tag does not.
    expect($text)->not->toMatch('/<[a-zA-Z\/!]/')
        ->and($text)->not->toContain('&nbsp;')
        ->and($text)->not->toContain('&amp;')
        ->and($text)->not->toContain('style=');
})->with('shipped templates for text');

it('carries every call to action across into the text part', function (array $document) {
    $content = $document['content'][$document['default_locale']];
    $buttons = array_filter(
        $content['blocks'] ?? [],
        fn ($block) => ($block['type'] ?? '') === 'button',
    );

    $text = plainTextOf($document);
    $data = EmailTriggerRegistry::sampleDataFor($document['trigger_key']);

    foreach ($buttons as $button) {
        // Rendered with the same sample data, because a label may branch on
        // it: the welcome reads "my forms" to somebody who already has one.
        $label = app(EmailTemplateRenderer::class)->renderSubject((string) ($button['text'] ?? ''), $data);

        if ($label === '') {
            continue;
        }

        // A button is a link drawn as a box. Losing the box in plain text is
        // fine; losing the address is an email with no way to act on it.
        expect($text)->toContain($label);
    }

    expect(substr_count($text, 'https://'))->toBeGreaterThan(0);
})->with('shipped templates for text');

it('keeps the unsubscribe address reachable in the text part', function (array $document) {
    if ($document['category'] === EmailMessage::CATEGORY_TRANSACTIONAL) {
        expect(true)->toBeTrue();

        return;
    }

    $data = EmailTriggerRegistry::sampleDataFor($document['trigger_key']);

    // The one link that legally has to work, in the half of the message some
    // recipients are the only thing they see.
    expect(plainTextOf($document))->toContain($data['unsubscribe_url']);
})->with('shipped templates for text');

it('does not print the hidden preheader', function () {
    $template = new EmailTemplate([
        'key' => 'lifecycle.x',
        'category' => EmailMessage::CATEGORY_LIFECYCLE,
        'body_format' => 'blocks',
        'default_locale' => 'he',
        'content' => ['he' => [
            'subject' => 'נושא',
            'preheader' => 'שורת תצוגה מוקדמת',
            'blocks' => [['type' => 'paragraph', 'text' => 'גוף ההודעה']],
        ]],
    ]);

    $html = app(EmailTemplateRenderer::class)->render($template, [])['html'];
    $text = app(EmailPlainTextRenderer::class)->fromHtml($html);

    // It is padded with thirty invisible characters so clients stop pulling
    // body copy into the inbox preview. Printed, it would open the message
    // with its own subject line and a wall of nothing.
    expect($html)->toContain('שורת תצוגה מוקדמת')
        ->and($text)->not->toContain('שורת תצוגה מוקדמת')
        ->and($text)->toContain('גוף ההודעה')
        ->and($text)->toStartWith(mb_substr($text, 0, 1));
});

it('keeps a sentence whole and puts its links underneath', function () {
    $html = '<p>אפשר <a href="https://formy.co.il/a">להסיר</a> או <a href="https://formy.co.il/b">לעדכן</a>.</p>';

    // The failure this prevents: breaking the line at the link leaves the rest
    // of the sentence — here a lone full stop — stranded below a URL.
    expect(app(EmailPlainTextRenderer::class)->fromHtml($html))->toBe(
        "אפשר להסיר או לעדכן.\nhttps://formy.co.il/a\nhttps://formy.co.il/b"
    );
});

it('does not open a message with the masthead link', function (array $document) {
    $lines = array_slice(array_values(array_filter(
        explode("\n", plainTextOf($document)),
        fn (string $line) => trim($line) !== '',
    )), 0, 3);

    // The logo links home. It is chrome, and printed it would open every email
    // we send with a URL instead of with what the email is about.
    foreach ($lines as $line) {
        expect($line)->not->toStartWith('http');
    }
})->with('shipped templates for text');

it('keeps a list together', function () {
    $html = '<ul><li>ראשון</li><li>שני</li></ul>';

    expect(app(EmailPlainTextRenderer::class)->fromHtml($html))->toBe("• ראשון\n• שני");
});

it('does not print an address twice when it is its own label', function () {
    $html = '<p><a href="mailto:support@formy.co.il">support@formy.co.il</a></p>';

    expect(app(EmailPlainTextRenderer::class)->fromHtml($html))->toBe('support@formy.co.il');
});

it('says nothing for an image with no alt text', function () {
    $html = '<p><img src="https://formy.co.il/spacer.png" alt=""><img src="https://formy.co.il/x.png" alt="תרשים"></p>';

    expect(app(EmailPlainTextRenderer::class)->fromHtml($html))->toBe('תרשים');
});

it('survives html it cannot parse', function () {
    expect(app(EmailPlainTextRenderer::class)->fromHtml('<p>שלום<div>עולם'))->toContain('שלום')
        ->and(app(EmailPlainTextRenderer::class)->fromHtml(''))->toBe('')
        ->and(app(EmailPlainTextRenderer::class)->fromHtml('   '))->toBe('');
});

it('actually attaches the text part to the message that goes out', function () {
    config()->set('mail.default', 'array');

    $document = json_decode(
        file_get_contents(dirname(__DIR__, 3).'/database/email-templates/transactional.user-email-unverified.json'),
        true,
    );
    $template = new EmailTemplate($document);
    $rendered = app(EmailTemplateRenderer::class)->render(
        $template,
        EmailTriggerRegistry::sampleDataFor($document['trigger_key']),
    );

    Mail::mailer('array')->to('hila@example.com')->send(
        new RenderedTemplateMail($template, $rendered['subject'], $rendered['html']),
    );

    $sent = Mail::mailer('array')->getSymfonyTransport()->messages()->sole()->getOriginalMessage();

    // The whole point: a real multipart/alternative, not an HTML-only message
    // with a text renderer sitting unused behind it.
    expect($sent->getTextBody())->not->toBeEmpty()
        ->and($sent->getTextBody())->toContain('נותר רק לאמת את הכתובת')
        ->and($sent->getTextBody())->not->toContain('<td')
        ->and($sent->getHtmlBody())->toContain('<html');
});
