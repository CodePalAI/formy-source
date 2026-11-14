<?php

namespace App\Services\Messaging\Welcome;

use App\Models\Messaging\WhatsappWelcomeRule;
use App\Models\User;
use App\Service\Auth\SignupIntentResolver;
use Illuminate\Support\Collection;

/**
 * Picks the tutorial an account is sent and builds the pieces of its message.
 *
 * The most specific enabled rule wins: the account's exact template, then its
 * intent, then the default every account can fall back to.
 */
final class WelcomeRules
{
    /** What the template body says when the account has no usable first name. */
    public const FALLBACK_NAME = 'לכם';

    public const FIRST_NAME_MAX = 30;

    /** @var Collection<int, WhatsappWelcomeRule>|null */
    private ?Collection $rules = null;

    public function forUser(User $user): ?WhatsappWelcomeRule
    {
        [$intent, $slug] = $this->intentFor($user);

        return $this->match($intent, $slug);
    }

    public function match(string $intent, ?string $templateSlug): ?WhatsappWelcomeRule
    {
        $rules = $this->rules();

        if ($templateSlug !== null) {
            $exact = $rules->first(fn (WhatsappWelcomeRule $rule) => $rule->enabled
                && $rule->template_slug === $templateSlug);
            if ($exact !== null) {
                return $exact;
            }
        }

        return $rules->first(fn (WhatsappWelcomeRule $rule) => $rule->enabled
                && ! $rule->is_default && $rule->intent === $intent && $rule->template_slug === null)
            ?? $this->default();
    }

    public function default(): ?WhatsappWelcomeRule
    {
        return $this->rules()->first(fn (WhatsappWelcomeRule $rule) => $rule->is_default);
    }

    /**
     * What the account came for, as of now.
     *
     * The intent is decided at sign-up, when membership does not exist yet.
     * Someone who has since joined a workspace that was there before them
     * came through a team, whatever their sign-up looked like.
     *
     * @return array{0: string, 1: ?string}
     */
    public function intentFor(User $user): array
    {
        $intent = in_array($user->signup_intent, SignupIntentResolver::INTENTS, true)
            ? $user->signup_intent
            : SignupIntentResolver::GENERAL;

        if ($intent !== SignupIntentResolver::INVITED && $user->exists && $this->joinedExistingWorkspace($user)) {
            $intent = SignupIntentResolver::INVITED;
        }

        return [$intent, $intent === SignupIntentResolver::TEMPLATE ? $user->signup_template_slug : null];
    }

    /** The first word of the account name, or the plural "you" the template reads naturally with. */
    public static function firstName(?string $name): string
    {
        $first = preg_split('/\s+/u', trim((string) $name), 2)[0] ?? '';
        $first = trim($first, " \t\n\r\0\x0B.,;:!?\"'()[]{}<>");

        if ($first === '' || str_contains($first, '@') || preg_match('/\d/u', $first) === 1
            || preg_match('/\p{L}/u', $first) !== 1) {
            return self::FALLBACK_NAME;
        }

        return mb_substr($first, 0, self::FIRST_NAME_MAX);
    }

    /** A rule's https URL as is, or its site path on the public app URL. */
    public static function absoluteUrl(?string $value): ?string
    {
        $value = trim((string) $value);

        if ($value === '') {
            return null;
        }

        if (str_starts_with($value, '/') && ! str_starts_with($value, '//')) {
            return front_url($value);
        }

        return $value;
    }

    /**
     * The suffix the "continue" button appends to https://formy.co.il/.
     *
     * `{template}` takes the account's template; without one, any query
     * parameter that only carried it is dropped rather than sent empty. The
     * campaign tags say which intent the click came from.
     */
    public static function continueSuffix(string $path, ?string $templateSlug, string $intent): string
    {
        $path = ltrim(trim($path), '/');
        [$route, $query] = array_pad(explode('?', $path, 2), 2, '');

        // A path segment that is only the placeholder goes with it when there
        // is no template to put there.
        $route = $templateSlug === null
            ? implode('/', array_filter(explode('/', $route), fn (string $segment) => ! str_contains($segment, '{template}')))
            : str_replace('{template}', rawurlencode($templateSlug), $route);

        $params = [];
        foreach (array_filter(explode('&', $query), 'strlen') as $pair) {
            [$key, $value] = array_pad(explode('=', $pair, 2), 2, '');
            if (str_contains($value, '{template}')) {
                if ($templateSlug === null) {
                    continue;
                }
                $value = str_replace('{template}', rawurlencode($templateSlug), $value);
            }
            $params[] = $key.'='.$value;
        }

        $params[] = 'utm_source=whatsapp';
        $params[] = 'utm_medium=welcome';
        $params[] = 'utm_campaign='.rawurlencode($intent);

        return $route.'?'.implode('&', $params);
    }

    public function flush(): void
    {
        $this->rules = null;
    }

    /** @return Collection<int, WhatsappWelcomeRule> */
    private function rules(): Collection
    {
        return $this->rules ??= WhatsappWelcomeRule::query()->orderBy('id')->get();
    }

    private function joinedExistingWorkspace(User $user): bool
    {
        return $user->workspaces()
            ->where('workspaces.created_at', '<', $user->created_at)
            ->exists();
    }
}
