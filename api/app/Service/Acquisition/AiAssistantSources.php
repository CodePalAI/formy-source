<?php

namespace App\Service\Acquisition;

/**
 * The one list of AI assistants that Formy recognises as an acquisition source.
 *
 * The capture-time classifier ({@see AcquisitionAttributionService}) and the
 * read-time channel every report uses ({@see AcquisitionChannel}) both read it.
 * `client/lib/ai-assistant-sources.js` mirrors it once, and
 * `client/test/unit/ai-assistant-sources-wiring.test.ts` fails when the two
 * drift apart.
 *
 * Every entry has evidence. Hosts come from Matomo's maintained referrer list
 * (matomo-org/searchengine-and-social-list, `AIAssistants.yml`, last changed
 * 2026-10-31, when it added Doubao, Kimi and Yuanbao), which is compiled
 * from real referrers, and every host Formy has itself recorded is on it:
 * `chatgpt.com` (first-touch source and referrer), `gemini.google.com` and `www.perplexity.ai` (referrers, 2026-10-10). Its one
 * path-based entry, `x.com/i/grok`, is left out because a stored referrer is a
 * host only, and `x.com` is social. App packages are the Google Play ids of the
 * assistants' Android apps, checked 2026-10-10. Add an entry only with the same
 * kind of evidence.
 *
 * Deliberately absent, so their traffic keeps its search label: `bing.com`
 * (Copilot inside Bing search is indistinguishable from a search click by
 * host), Google's own AI Overviews and AI Mode (they arrive from google.com,
 * and Google Analytics counts them as organic search too), and assistants that
 * strip the referrer, which arrive as direct.
 */
final class AiAssistantSources
{
    /**
     * Matched on domain-label boundaries: the host itself or any subdomain of
     * it, never a substring. `chatgpt.com.example` and `notchatgpt.com` are
     * not assistants.
     */
    public const HOSTS = [
        'chatgpt.com', 'chat.openai.com', 'labs.openai.com',
        'perplexity.ai',
        'gemini.google.com', 'bard.google.com', 'notebooklm.google.com',
        'copilot.microsoft.com',
        'claude.ai',
        'chat.deepseek.com',
        'grok.com',
        'meta.ai',
        'chat.mistral.ai',
        'chat.qwen.ai',
        'chatglm.cn',
        'yiyan.baidu.com', 'ai.baidu.com',
        'you.com',
        'duck.ai',
        'iask.ai',
        'app.jasper.ai',
        'app.writesonic.com',
        'chatplus.com', 'chat-gpt.org',
        'doubao.com',
        'kimi.com', 'kimi.moonshot.cn',
        'yuanbao.tencent.com',
    ];

    /**
     * Bare `utm_source` labels that name an assistant rather than a host, for
     * links someone tagged by hand. Exact match only.
     */
    public const SOURCE_ALIASES = [
        'chatgpt', 'openai', 'perplexity', 'gemini', 'copilot', 'claude', 'grok', 'deepseek',
    ];

    /**
     * Android apps open links in a browser tab that reports an
     * `android-app://<package>` referrer, the same mechanism that yields the
     * Google app's `com.google.android.googlequicksearchbox`.
     */
    public const APP_PACKAGES = [
        'com.openai.chatgpt',
        'ai.perplexity.app.android',
        'com.anthropic.claude',
        'com.google.android.apps.bard',
        'com.deepseek.chat',
        'ai.x.grok',
        'ai.mistral.chat',
        'com.facebook.stella',
    ];

    /**
     * Mediums that declare an assistant outright. `ai-assistant` is the medium
     * Google Analytics assigns to the AI Assistant channel.
     */
    public const MEDIUMS = ['ai-assistant', 'ai_assistant'];

    /** A `utm_source` value: an alias, an assistant host, or a subdomain of one. */
    public static function isSource(?string $source): bool
    {
        $source = self::token($source);

        return $source !== null && (in_array($source, self::SOURCE_ALIASES, true) || self::isHost($source));
    }

    /** A stored referrer domain: an assistant host, a subdomain of one, or an app package. */
    public static function isReferrer(?string $domain): bool
    {
        $domain = self::token($domain);

        return $domain !== null && (in_array($domain, self::APP_PACKAGES, true) || self::isHost($domain));
    }

    public static function isMedium(?string $medium): bool
    {
        $medium = self::token($medium);

        return $medium !== null && in_array($medium, self::MEDIUMS, true);
    }

    /**
     * Every label a report may show as a source without withholding it: the
     * aliases, the hosts and the app packages.
     *
     * @return list<string>
     */
    public static function publicSources(): array
    {
        return [...self::SOURCE_ALIASES, ...self::HOSTS, ...self::APP_PACKAGES];
    }

    private static function isHost(string $value): bool
    {
        foreach (self::HOSTS as $host) {
            if ($value === $host || str_ends_with($value, '.' . $host)) {
                return true;
            }
        }

        return false;
    }

    private static function token(?string $value): ?string
    {
        $value = $value === null ? '' : strtolower(trim($value));

        return $value === '' ? null : $value;
    }
}
