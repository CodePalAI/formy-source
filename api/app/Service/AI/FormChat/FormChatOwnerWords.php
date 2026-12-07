<?php

namespace App\Service\AI\FormChat;

/**
 * What the owner themselves wrote in this conversation: the message being
 * answered and their earlier messages, never the assistant's replies.
 *
 * The changes the chat can only request — a signing round, a connection —
 * may name an address only when it came from here. A model told "the office
 * is at Shpak" can form `office@shpak.co.il`, and a plausible address is
 * indistinguishable from a real one; one the owner typed cannot be invented.
 * The assistant's own replies are left out because an address it made up
 * once would otherwise vouch for itself on the next turn.
 *
 * Unlike the notification editor's substring check, an address is matched as
 * a whole word: `dana@x.co.il` is not vouched for by `yodana@x.co.il`, nor
 * `office@x.co` by `office@x.co.il`.
 */
final class FormChatOwnerWords
{
    /** Where the owner's words ride inside the generation params. */
    public const PARAM_KEY = 'owner_words';

    private function __construct(private readonly string $text)
    {
    }

    /**
     * @param  array<int, mixed> $history prior turns: ['role' => 'user'|'assistant', 'content' => string]
     */
    public static function fromTurn(string $message, array $history = []): self
    {
        $parts = [$message];
        foreach ($history as $entry) {
            if (is_array($entry) && ($entry['role'] ?? null) === 'user' && is_string($entry['content'] ?? null)) {
                $parts[] = $entry['content'];
            }
        }

        return new self(implode("\n", $parts));
    }

    /** The words stored for the executor, which runs after the prompt. */
    public static function fromParams(array $params): self
    {
        return new self(is_string($params[self::PARAM_KEY] ?? null) ? $params[self::PARAM_KEY] : '');
    }

    public function toParam(): string
    {
        return $this->text;
    }

    /**
     * Whether the owner wrote this email address, as a whole address.
     *
     * Every address in the owner's words is read out whole and compared, so
     * a Hebrew prefix glued on with a hyphen (`ל-office@…`) still counts,
     * while `john-dana@…` does not vouch for `dana@…`.
     */
    public function wroteEmail(string $address): bool
    {
        $address = mb_strtolower(trim($address));
        if ($address === '' || $this->text === '') {
            return false;
        }

        preg_match_all('/[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/', $this->text, $matches);
        foreach ($matches[0] as $written) {
            if (mb_strtolower(ltrim($written, '._%+-')) === $address) {
                return true;
            }
        }

        return false;
    }

    /**
     * Whether the owner wrote this web address, whole.
     *
     * A trailing slash is optional, and the address may be glued to a Hebrew
     * word or a colon before it ("ל-https://…") or to punctuation ending the
     * sentence after it. It may not be the start of a longer address: a token
     * cut off the end, or a query string left behind, is a different address.
     */
    public function wroteUrl(string $url): bool
    {
        $url = rtrim(trim($url), '/');
        if ($url === '' || $this->text === '') {
            return false;
        }

        return preg_match(
            '/(?<![A-Za-z0-9.+])' . preg_quote($url, '/') . '\/?(?=$|[\s"\'<>)\]]|[.,;:!?](?:$|\s))/u',
            $this->text,
        ) === 1;
    }

    /**
     * Whether the owner wrote this password, as typed and as a whole word: a
     * password is set off by spaces, quotes or a colon, and `1234` is not the
     * password `12345` the owner wrote.
     */
    public function wrotePassword(string $value): bool
    {
        if ($value === '' || $this->text === '') {
            return false;
        }
        $edge = '\s"\'\x{05F4}\x{05F3}\x{201C}\x{201D}\x{2018}\x{2019}:';

        return preg_match(
            '/(?<![^' . $edge . '])' . preg_quote($value, '/') . '(?=$|[' . $edge . ']|[.,;!?](?:$|\s))/u',
            $this->text,
        ) === 1;
    }
}
