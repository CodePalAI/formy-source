<?php

namespace App\Services\Messaging;

final class MetaTemplateFactory
{
    /** @param array<string, string> $variables */
    public static function invitation(array $variables, string $locale): ?MetaTemplate
    {
        $name = config('messaging.meta.invitation_template');

        if (! is_string($name) || $name === '' || ! self::matchesLanguage($locale)) {
            return null;
        }

        $parameters = [];
        foreach (['1', '2', '3', '4'] as $key) {
            if (! isset($variables[$key]) || ! is_string($variables[$key]) || trim($variables[$key]) === '') {
                return null;
            }

            $parameters[] = [
                'type' => 'text',
                'text' => preg_replace('/\s+/u', ' ', trim($variables[$key])) ?? '',
            ];
        }

        return new MetaTemplate(
            name: $name,
            languageCode: (string) config('messaging.meta.template_language', 'he'),
            components: [['type' => 'body', 'parameters' => $parameters]],
            purpose: OutboundMessage::PURPOSE_INVITATION,
        );
    }

    public static function authentication(string $code, string $locale): ?MetaTemplate
    {
        $name = config('messaging.meta.authentication_template');

        if (! config('messaging.meta.authentication_enabled', false)
            || ! is_string($name) || $name === ''
            || ! self::matchesLanguage($locale)) {
            return null;
        }

        return new MetaTemplate(
            name: $name,
            languageCode: (string) config('messaging.meta.template_language', 'he'),
            components: [
                ['type' => 'body', 'parameters' => [['type' => 'text', 'text' => $code]]],
                [
                    'type' => 'button',
                    'sub_type' => 'url',
                    'index' => '0',
                    'parameters' => [['type' => 'text', 'text' => $code]],
                ],
            ],
            purpose: OutboundMessage::PURPOSE_AUTHENTICATION,
        );
    }

    private static function matchesLanguage(string $locale): bool
    {
        return $locale === (string) config('messaging.meta.template_language', 'he');
    }

    /**
     * The account welcome: a VIDEO header, "שלום {{1}}" and "שמראה איך {{2}}"
     * in the body, and the dynamic part of the "continue" button's URL.
     *
     * Null when the template is not configured or a value could not travel
     * inside a Meta parameter: Meta rejects line breaks, tabs and runs of
     * spaces there, fetches the video itself (so only https), and appends the
     * suffix to the approved https://formy.co.il/ (so no scheme and no spaces).
     */
    public static function accountWelcome(string $firstName, string $topic, string $videoUrl, string $continueSuffix): ?MetaTemplate
    {
        $name = config('messaging.meta.welcome_template');
        $firstName = trim($firstName);
        $topic = trim($topic);

        if (! is_string($name) || preg_match('/\A[a-z0-9_]{1,512}\z/', $name) !== 1
            || ! self::parameterText($firstName) || ! self::parameterText($topic)
            || ! self::videoLink($videoUrl) || ! self::urlSuffix($continueSuffix)) {
            return null;
        }

        return new MetaTemplate(
            name: $name,
            languageCode: (string) config('messaging.meta.template_language', 'he'),
            components: [
                ['type' => 'header', 'parameters' => [['type' => 'video', 'video' => ['link' => $videoUrl]]]],
                ['type' => 'body', 'parameters' => [
                    ['type' => 'text', 'text' => $firstName],
                    ['type' => 'text', 'text' => $topic],
                ]],
                [
                    'type' => 'button',
                    'sub_type' => 'url',
                    'index' => '0',
                    'parameters' => [['type' => 'text', 'text' => $continueSuffix]],
                ],
            ],
            purpose: OutboundMessage::PURPOSE_ACCOUNT_WELCOME,
        );
    }

    /** Text Meta accepts as a template parameter. */
    public static function parameterText(mixed $text): bool
    {
        return is_string($text) && mb_check_encoding($text, 'UTF-8')
            && preg_match('/\S/u', $text) === 1
            && preg_match('/[\r\n\t]| {4,}/u', $text) !== 1
            && mb_strlen($text) <= 1024;
    }

    public static function videoLink(mixed $url): bool
    {
        return is_string($url) && filter_var($url, FILTER_VALIDATE_URL) !== false
            && strtolower((string) parse_url($url, PHP_URL_SCHEME)) === 'https'
            && parse_url($url, PHP_URL_USER) === null;
    }

    /** The path and query appended to the button's approved base URL. */
    public static function urlSuffix(mixed $suffix): bool
    {
        return is_string($suffix) && $suffix !== '' && strlen($suffix) <= 2000
            && preg_match('#\A[A-Za-z0-9\-._~?][A-Za-z0-9\-._~/?=&%]*\z#', $suffix) === 1
            && ! str_starts_with($suffix, '//');
    }
}
