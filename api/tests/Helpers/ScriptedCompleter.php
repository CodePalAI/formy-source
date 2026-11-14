<?php

namespace Tests\Helpers;

use App\Service\OpenAi\GptCompleter;
use GuzzleHttp\Exception\ConnectException;
use GuzzleHttp\HandlerStack;
use GuzzleHttp\Promise\Create;
use GuzzleHttp\Promise\PromiseInterface;
use GuzzleHttp\Psr7\Response;
use Psr\Http\Message\RequestInterface;

/**
 * A completer that answers from a script instead of the network, and keeps
 * what it was asked so a test can read it back.
 *
 * The script receives the completer after the call is recorded and returns
 * the structured answer, or throws to fail the call.
 *
 * The answer then reaches the code under test the way OpenAI streams one:
 * the real completer reads it from a stream that ends, like every streamed
 * call's since the usage log asks for usage, in a chunk with no choices
 * that carries the usage ({@see OpenAiStream}). It must come back exactly as
 * scripted, so every test that answers a prompt this way also proves that
 * the prompt's path reads such a stream.
 *
 * A script can also make its call end the two ways a long answer fails in
 * production: cut off by its token ceiling part-way through its JSON
 * ({@see cutOffAfter()}), or timed out on the wire with nothing received
 * ({@see timeOut()}).
 */
class ScriptedCompleter extends GptCompleter
{
    public ?array $schema = null;

    public ?string $system = null;

    public ?string $reasoning = null;

    /** @var list<array<string, mixed>> */
    public array $messages = [];

    public ?int $maxTokensAsked = null;

    public int $calls = 0;

    /** @var list<array<string, mixed>> each request as the provider would have received it */
    public array $requests = [];

    /** @var list<string> the stream each call was answered with */
    public array $streams = [];

    private array $answer = [];

    private string $stream = '';

    /** Characters of the answer's JSON written before the token ceiling, when the script asked for a cut. */
    private ?int $cutAt = null;

    private bool $timesOut = false;

    /** @var list<int> the token budget of each call that was cut off */
    public array $cutOffs = [];

    /** @var callable(self): array */
    private $script;

    /**
     * @param  callable(self): array  $script
     */
    public function __construct(callable $script, string $model = 'gpt-5.4')
    {
        $this->script = $script;

        parent::__construct($model, 'test-key', 0);
    }

    public function setJsonSchema(array $schema): self
    {
        $this->schema = $schema;
        parent::setJsonSchema($schema);

        return $this;
    }

    public function setSystemMessage(string $systemMessage): self
    {
        $this->system = $systemMessage;
        parent::setSystemMessage($systemMessage);

        return $this;
    }

    public function setReasoningEffort(?string $effort): self
    {
        $this->reasoning = $effort;
        parent::setReasoningEffort($effort);

        return $this;
    }

    public function completeChat(array $messages, ?int $maxTokens = 4096, ?float $temperature = 0.81, ?bool $exceptJson = null): self
    {
        $this->calls++;
        $this->messages = $messages;
        $this->maxTokensAsked = $maxTokens;
        $this->cutAt = null;
        $this->timesOut = false;
        $this->answer = ($this->script)($this);
        $json = json_encode($this->answer, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);

        if ($this->cutAt !== null) {
            $this->cutOffs[] = (int) $maxTokens;
        }

        $this->streams[] = $this->stream = $this->cutAt === null
            ? OpenAiStream::body($json, $this->model)
            : OpenAiStream::body(mb_substr($json, 0, $this->cutAt), $this->model, 'length');
        $this->useStreaming();
        parent::completeChat($messages, $maxTokens, $temperature, $exceptJson);

        return $this;
    }

    /**
     * End this call's answer at its token ceiling, after the first
     * `$characters` characters of the JSON the script returns.
     */
    public function cutOffAfter(int $characters): void
    {
        $this->cutAt = $characters;
    }

    /**
     * Time this call out on the wire, the way cURL reports it, with nothing
     * received.
     */
    public function timeOut(): void
    {
        $this->timesOut = true;
    }

    public function getArray(): array
    {
        $read = $this->schema !== null
            ? parent::getArray()
            : json_decode($this->getString(), true, flags: JSON_THROW_ON_ERROR);

        if ($read !== $this->answer) {
            throw new \LogicException('The streamed answer did not come back as it was scripted.');
        }

        return $read;
    }

    protected function createHttpHandler(): HandlerStack
    {
        return HandlerStack::create(function (RequestInterface $request): PromiseInterface {
            $this->requests[] = json_decode((string) $request->getBody(), true, flags: JSON_THROW_ON_ERROR);

            if ($this->timesOut) {
                $seconds = $this->requestTimeout();

                return Create::rejectionFor(new ConnectException(
                    "cURL error 28: Operation timed out after {$seconds}000 milliseconds with 0 bytes received",
                    $request,
                    null,
                    ['errno' => 28],
                ));
            }

            return Create::promiseFor(new Response(200, ['Content-Type' => 'text/event-stream'], $this->stream));
        });
    }

    public function model(): string
    {
        return $this->model;
    }

    public function minimumTimeout(): int
    {
        return $this->minimumRequestTimeout;
    }

    /** The text of the user turn, attachments' tags and request included. */
    public function userText(): string
    {
        $content = $this->messages[0]['content'] ?? '';

        if (is_string($content)) {
            return $content;
        }

        return implode("\n", array_map(
            static fn (array $part) => (string) ($part['text'] ?? ''),
            array_filter($content, static fn ($part) => is_array($part) && ($part['type'] ?? '') === 'text'),
        ));
    }

    /** An attribute of the first attachment tag in the user turn, e.g. `transcribe_pages`. */
    public function attachmentAttribute(string $name): ?string
    {
        return preg_match('/<attachment [^>]*\b' . preg_quote($name, '/') . '="([^"]*)"/', $this->userText(), $match)
            ? html_entity_decode($match[1], ENT_QUOTES)
            : null;
    }

    public function isContinuation(): bool
    {
        return $this->schema !== null && ! isset($this->schema['properties']['title']);
    }
}
