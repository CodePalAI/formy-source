<?php

namespace App\Service\Payments\Providers\Cardcom;

/** One answer from Cardcom: the HTTP status and the decoded JSON body. */
final class CardcomResponse
{
    public function __construct(
        public readonly int $status,
        public readonly ?array $body,
    ) {
    }

    public function code(): ?int
    {
        $code = $this->body['ResponseCode'] ?? null;

        return is_numeric($code) ? (int) $code : null;
    }

    public function description(): ?string
    {
        $description = $this->body['Description'] ?? null;

        return is_string($description) ? $description : null;
    }

    /**
     * Cardcom said the API name is wrong or not on the terminal: only the
     * codes seen to mean exactly that, whatever the HTTP status.
     */
    public function isCredentialFailure(): bool
    {
        return CardcomResponseCodes::isInvalidCredentials($this->code());
    }

    /**
     * No answer worth acting on yet: a server error, or a refusal with a code
     * Cardcom has not documented. 605 came back once, with HTTP 401, for the
     * public test terminal's working credentials, and the same request
     * succeeded minutes later. Such a refusal is "try again", never "wrong
     * credentials", so a passing hiccup cannot switch a working connection
     * off and stop its forms.
     */
    public function isTransient(): bool
    {
        return $this->status >= 500 || in_array($this->status, [401, 403, 408, 429], true);
    }
}
