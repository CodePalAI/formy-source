<?php

namespace App\Service\OpenAi;

use App\Models\AI\AiUsageEvent;
use App\Service\AI\AiFailure;
use App\Service\AI\Usage\AiUsageAttempt;
use App\Service\AI\Usage\AiUsageMeter;
use App\Service\OpenAi\Utils\JsonFixer;
use GuzzleHttp\Client as HttpClient;
use GuzzleHttp\Exception\ConnectException;
use GuzzleHttp\HandlerStack;
use GuzzleHttp\Middleware;
use GuzzleHttp\Psr7\Utils;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use OpenAI\Client;
use OpenAI\Exceptions\ErrorException;
use OpenAI\Exceptions\RateLimitException;
use OpenAI\Exceptions\ServerException;
use OpenAI\Exceptions\TransporterException;
use OpenAI\Responses\Chat\CreateResponse;
use OpenAI\Responses\Chat\CreateResponseUsage;
use Psr\Http\Client\NetworkExceptionInterface;
use Psr\Http\Message\RequestInterface;
use Psr\Http\Message\ResponseInterface;

/**
 * Handles a GPT completion prompt with or without insert tag.
 * Also parses output.
 */
class GptCompleter
{
    /**
     * Backoff between retried OpenAI attempts, in milliseconds.
     *
     * Small on purpose: these run inside a request or a queue job that already
     * has an HTTP timeout, so the budget is for riding out a momentary refusal,
     * not for waiting out an outage.
     */
    private const RETRY_BACKOFF_BASE_MS = 250;

    private const RETRY_BACKOFF_CAP_MS = 2000;

    /**
     * Attempts, in all, for a request the provider refused with 429.
     */
    private const RATE_LIMIT_ATTEMPTS = 4;

    private const RATE_LIMIT_BACKOFF_BASE_MS = 2000;

    /**
     * The longest one rate-limit pause may last, whatever the provider hints.
     *
     * Past this the job's own deadline is the better judge of whether to wait.
     */
    private const RATE_LIMIT_BACKOFF_CAP_MS = 20_000;

    protected Client $openAi;

    protected mixed $result = null;

    protected ?string $finishReason = null;

    protected array $completionInput;

    protected ?string $systemMessage;

    protected bool $expectsJson = false;

    protected int $inputTokens = 0;
    protected int $outputTokens = 0;

    /**
     * The part of `outputTokens` spent reasoning, when the provider said.
     * Null rather than 0 when it did not, so a log never claims the model
     * did not think.
     */
    protected ?int $reasoningTokens = null;

    /** Of the input, how much was read from the provider's prompt cache (billed at the cached rate). */
    protected int $cachedInputTokens = 0;

    /**
     * What the call is for, for the usage record: the prompt class that made
     * it, or a caller's own label (`provider_probe`, `studio`). Never anything
     * the call is about.
     */
    protected ?string $purpose = null;

    /**
     * What the provider reported with the latest attempt's response, read off
     * the wire before anything else can reject the answer.
     *
     * @var array<string, mixed>|null
     */
    private ?array $wireUsage = null;

    /** The size of the request being sent, measured once per request. */
    private int $payloadBytes = 0;

    protected bool $useStreaming = false;

    /**
     * How hard a reasoning model is asked to think before it answers.
     *
     * Left null means "whatever the provider defaults to", which is what every
     * call did until a turn that had to rewrite a large form started coming
     * back with one operation in it. The default is not a bad value; being
     * unable to see or change it is the problem, because the same setting also
     * decides how much of `max_completion_tokens` is spent before a single
     * visible character is produced.
     */
    protected ?string $reasoningEffort = null;

    /**
     * How long one attempt may take on the wire, in seconds.
     *
     * Sized for a text completion: a request measured in kilobytes and a reply
     * the model starts producing within a few seconds.
     */
    public const DEFAULT_REQUEST_TIMEOUT = 90;

    /**
     * The same, for a call carrying files.
     *
     * A request with ten attachments is up to 40MB of source, which reaches the
     * provider as ~53MB of base64 that has to be uploaded before the model
     * begins, and then read - ten `detail: high` page images, each of which is
     * its own vision pass - before the first token of a form blueprint. At the
     * default this call could not finish no matter how long the job and the
     * browser were prepared to wait: the socket was closing at 90. Both of
     * those wait far longer than this (see `GenerateAiForm::$timeout` and
     * `AI_GENERATION_MAX_ATTEMPTS` in the client), so this is the bound that
     * decides when one attempt has failed.
     */
    public const ATTACHMENT_REQUEST_TIMEOUT = 240;

    /**
     * Above this, a request is carrying files rather than a description.
     *
     * The longest prompt this application sends is a few tens of kilobytes of
     * instructions plus a form structure; the smallest useful attachment is a
     * photograph. There is no payload near 1MB that is not one of the two.
     */
    private const LARGE_PAYLOAD_BYTES = 1_048_576;

    /**
     * How fast an answer is assumed to arrive, for sizing the wait on it.
     *
     * A model that reasons writes its thinking before its first visible token,
     * at the same rate, and both count against `max_completion_tokens`. So the
     * completion budget, not the payload, predicts how long a text call runs:
     * a whole form from GPT-6.1 Sol is a few thousand tokens of JSON behind a
     * few thousand of reasoning, which no longer fits in the 90 seconds sized
     * for a reply that starts within a few seconds.
     *
     * Pessimistic on purpose. Sol is measured at about 64 tokens a second; a
     * ceiling set too tight fails work that would have finished, while one
     * set loose only delays reporting a call that hung.
     */
    private const ANSWER_TOKENS_PER_SECOND = 50;

    /**
     * Allowance for queueing and the time before a long answer starts.
     */
    private const ANSWER_BASE_SECONDS = 30;

    /**
     * The most the completion budget alone can claim.
     *
     * The jobs that make these calls have to fit one of them, a retry of it,
     * and the logic pass after them inside their own timeouts.
     */
    public const ANSWER_MAX_TIMEOUT = 300;

    /**
     * The processing tier every request asks for: Standard.
     *
     * Left unset, a request takes whatever tier the OpenAI project is set to,
     * and a project switched to Fast bills every call at twice the Standard
     * rate without a line changing here. Stated, so what a generation costs is
     * decided in this repository.
     */
    private const SERVICE_TIER = 'default';

    /**
     * A tier this caller chose over the Standard one (null: Standard).
     *
     * Only a feature whose own config names a tier sets it — the proposal
     * review runs the one call on its critical path Fast, and prices it so
     * (config/review.php) — so the cost of everything else is still decided
     * by `SERVICE_TIER` above.
     */
    protected ?string $serviceTier = null;

    protected int $requestTimeout = self::DEFAULT_REQUEST_TIMEOUT;

    /**
     * A floor under the payload-sized timeout, for a caller that knows the
     * answer will be long.
     *
     * Bytes on the wire predict how long a request takes to upload, not how
     * long its answer takes to write. Two pages cut from a long PDF are a small
     * request whose reply is thousands of tokens of transcribed questions - the
     * default text timeout would close the socket while the model was still
     * writing them.
     */
    protected int $minimumRequestTimeout = 0;

    /**
     * A ceiling over the wire timeout, for a caller whose answer is worth
     * having only within a few seconds and that has something else to say
     * when it is not (0: none). It wins over every floor above.
     */
    protected int $maximumRequestTimeout = 0;

    /**
     * Never share a connection: a request sent again because the first one
     * has not answered goes out on a connection of its own.
     */
    protected bool $freshConnection = false;

    /**
     * Resolved once at construction. `connect()` runs again whenever the
     * timeout changes, and it must rebuild the client with the same key the
     * caller handed in rather than silently falling back to the configured one.
     */
    protected ?string $apiKey = null;

    public function __construct(protected string $model, ?string $apiKey = null, protected int $retries = 2)
    {
        $this->apiKey = $apiKey ?? config('services.openai.api_key');
        $this->connect();
    }

    /** Wait at most this many seconds for an answer; see `$maximumRequestTimeout`. */
    public function capRequestTimeout(int $seconds): self
    {
        $this->maximumRequestTimeout = max(0, $seconds);

        return $this;
    }

    /** Send on a connection of its own, never one already open; see `$freshConnection`. */
    public function useFreshConnection(): self
    {
        if (! $this->freshConnection) {
            $this->freshConnection = true;
            $this->connect();
        }

        return $this;
    }

    public function usesFreshConnection(): bool
    {
        return $this->freshConnection;
    }

    /**
     * Size the wire timeout to what is actually about to be sent.
     *
     * Derived from the payload rather than set by the caller, because the
     * caller does not reliably know: an attachment reaches this class as base64
     * inside a message part, and a prompt that carries one is built before it
     * is handed the file. Measuring here also means the ceiling tracks the
     * thing that makes the call slow - bytes on the wire - instead of a flag
     * about which prompt asked.
     *
     * The answer it may write is measured too, unless the caller set a floor of
     * its own: a caller that sizes the wait itself - a document part, with
     * whatever is left of a reading budget - knows its deadline better than a
     * token count does.
     *
     * Rebuilds the client, because Guzzle takes its timeouts at construction.
     */
    private function useTimeoutFor(array $payload): void
    {
        $this->payloadBytes = self::payloadBytes($payload);
        $seconds = max(
            $this->payloadBytes > self::LARGE_PAYLOAD_BYTES
                ? self::ATTACHMENT_REQUEST_TIMEOUT
                : self::DEFAULT_REQUEST_TIMEOUT,
            $this->minimumRequestTimeout > 0
                ? $this->minimumRequestTimeout
                : self::answerTimeout($payload['max_completion_tokens'] ?? $payload['max_tokens'] ?? null),
        );
        if ($this->maximumRequestTimeout > 0) {
            $seconds = min($seconds, $this->maximumRequestTimeout);
        }

        if ($seconds === $this->requestTimeout) {
            return;
        }

        $this->requestTimeout = $seconds;
        $this->connect();
    }

    /**
     * How long writing a completion budget of this size may take.
     */
    public static function answerTimeout(mixed $maxTokens): int
    {
        if (! is_int($maxTokens) || $maxTokens <= 0) {
            return 0;
        }

        return min(self::ANSWER_MAX_TIMEOUT, self::answerSeconds($maxTokens));
    }

    /**
     * The wait a budget of this many tokens needs at the assumed pace,
     * uncapped, for a caller that sets its own ceiling.
     */
    public static function answerSeconds(int $maxTokens): int
    {
        return self::ANSWER_BASE_SECONDS + (int) ceil(max(0, $maxTokens) / self::ANSWER_TOKENS_PER_SECOND);
    }

    /**
     * The most tokens an answer can be expected to write in this many seconds
     * at the assumed pace: the budget that lets the provider stop the answer
     * itself, with what it wrote, before the socket is closed on it with
     * nothing.
     */
    public static function answerTokensWithin(int $seconds): int
    {
        return max(0, $seconds - self::ANSWER_BASE_SECONDS) * self::ANSWER_TOKENS_PER_SECOND;
    }

    /**
     * The weight of a request, counted without copying it.
     *
     * `json_encode` would answer the same question and briefly double a body
     * that can already be ~53MB, in a worker that has other things to spend
     * memory on.
     */
    private static function payloadBytes(mixed $value): int
    {
        if (is_string($value)) {
            return strlen($value);
        }

        if (! is_array($value)) {
            return 0;
        }

        $total = 0;

        foreach ($value as $item) {
            $total += self::payloadBytes($item);
        }

        return $total;
    }

    private function connect(): void
    {
        $handler = $this->createHttpHandler();
        $handler->push(Middleware::mapResponse($this->guardStructuredResponse(...)));
        // Pushed after the guard so it is nearer the wire and sees a response
        // first: a refusal the guard turns into an exception was still billed,
        // and is still counted.
        $handler->push(Middleware::mapResponse($this->captureWireUsage(...)));
        $guzzle = new HttpClient([
            'handler' => $handler,
            'connect_timeout' => 10,
            'timeout' => $this->requestTimeout,
            'read_timeout' => $this->requestTimeout,
        ] + ($this->freshConnection && defined('CURLOPT_FRESH_CONNECT') ? [
            'curl' => [CURLOPT_FRESH_CONNECT => true, CURLOPT_FORBID_REUSE => true],
        ] : []));
        // Blocking as far as the SDK can tell; yields to the other tasks when
        // this completer runs inside ConcurrentRequests::run().
        $httpClient = new FiberAwareHttpClient($guzzle);

        $this->openAi = \OpenAI::factory()
            ->withApiKey($this->apiKey)
            ->withHttpClient($httpClient)
            // Structured streams are already accumulated before exposing a result.
            // Buffer their wire data too, to inspect refusal fields the SDK drops
            // and apply the HTTP timeout to the whole response, not just headers.
            ->withStreamHandler(fn (RequestInterface $request): ResponseInterface => $this->expectsStructuredResponse()
                ? $httpClient->sendRequest($request)
                : $guzzle->send($request, ['stream' => true]))
            ->make();
    }

    /**
     * The bottom of the Guzzle stack.
     *
     * Guzzle's default handler, except while ConcurrentRequests::run() is
     * driving several completions at once - then an asynchronous send joins the
     * shared multi handle instead. Tests replace the whole stack.
     */
    protected function createHttpHandler(): HandlerStack
    {
        return HandlerStack::create(ConcurrentRequests::handler());
    }

    /**
     * Wait at least this long for a response, however small the request.
     *
     * Set, it replaces the wait derived from the completion budget: the caller
     * has sized this call itself, often against a deadline of its own.
     */
    public function setMinimumRequestTimeout(int $seconds): self
    {
        $this->minimumRequestTimeout = max(0, $seconds);

        return $this;
    }

    public function requestTimeout(): int
    {
        return $this->requestTimeout;
    }

    /** Ask for this service tier (`default`, `priority`, `flex`); null restores Standard. */
    public function useServiceTier(?string $tier): self
    {
        $this->serviceTier = $tier === null || trim($tier) === '' ? null : trim($tier);

        return $this;
    }

    public function serviceTier(): string
    {
        return $this->serviceTier ?? self::SERVICE_TIER;
    }

    public function setAiModel(string $model)
    {
        $this->model = $model;

        return $this;
    }

    public function setSystemMessage(string $systemMessage): self
    {
        $this->systemMessage = $systemMessage;

        return $this;
    }

    /**
     * Name what the calls through this completer are for, in the usage record.
     *
     * A class name or a short label, never text from the request: the record
     * is read by people who must not see what an author wrote.
     */
    public function setPurpose(?string $purpose): self
    {
        $this->purpose = $purpose;

        return $this;
    }

    public function purpose(): ?string
    {
        return $this->purpose;
    }

    public function useStreaming(): self
    {
        $this->useStreaming = true;

        return $this;
    }

    /**
     * Ask a reasoning model for a given depth of thought.
     *
     * Sent only to models that understand it: the parameter is rejected outright
     * by the older chat models, and this completer is still pointed at them by
     * the odd caller. Null clears it and restores the provider default.
     */
    public function setReasoningEffort(?string $effort): self
    {
        $this->reasoningEffort = $effort;

        return $this;
    }

    public function supportsReasoningEffort(): bool
    {
        return $this->isReasoningModel();
    }

    /**
     * GPT-5 and every generation after it reason before they answer.
     *
     * Read from the version in the model id rather than a list of names, so the
     * next generation is handled as a reasoning model - sent
     * `max_completion_tokens` and no sampling parameters - instead of being
     * mistaken for one of the older chat models that rejects both.
     */
    private function isReasoningModel(): bool
    {
        [$major] = $this->modelVersion();

        return $major >= 5;
    }

    /**
     * The effort this request will actually run at: the one asked for, or the
     * model's own default.
     *
     * GPT-5.1, 5.2 and 5.4 default to `none` - which is what every prompt on
     * gpt-5.4-mini ran at without saying so. Every other reasoning model,
     * GPT-6.1 Sol included, defaults to `medium`, and Sol cannot go lower
     * than `low` at all.
     */
    private function effectiveReasoningEffort(): ?string
    {
        if (! $this->isReasoningModel()) {
            return null;
        }

        if ($this->reasoningEffort !== null) {
            return $this->reasoningEffort;
        }

        [$major, $minor] = $this->modelVersion();

        return $major === 5 && in_array($minor, [1, 2, 4], true) ? 'none' : 'medium';
    }

    /**
     * Whether `temperature` may be sent at all.
     *
     * A model that is reasoning rejects it with a 400, along with `top_p` and
     * logprobs; only a reasoning model running at `none`, or a model that does
     * not reason, accepts it. Decided here rather than by each prompt, because
     * the answer depends on the model a prompt happens to be pointed at.
     */
    private function acceptsTemperature(): bool
    {
        $effort = $this->effectiveReasoningEffort();

        return $effort === null || $effort === 'none';
    }

    /**
     * Whether the model charges for writing its prompt cache.
     *
     * From GPT-5.6 on, a cache write is billed at 1.25x the input rate and,
     * by default, OpenAI writes one at the end of the latest user message.
     * Every prompt here sends its instructions and its data in that one
     * message, built fresh each time, so the write is never read back: a
     * standing 25% surcharge on input. Those requests are sent in explicit
     * mode without a breakpoint, which turns caching off for them.
     */
    private function billsCacheWrites(): bool
    {
        [$major, $minor] = $this->modelVersion();

        return $major > 5 || ($major === 5 && $minor >= 6);
    }

    /**
     * The model's generation, as [major, minor]: `gpt-6.1-sol` is [6, 1],
     * `gpt-5.4-mini` [5, 4], `gpt-6-astra` [6, 0]. [0, 0] for anything else.
     *
     * @return array{int, int}
     */
    private function modelVersion(): array
    {
        if (! preg_match('/^gpt-(\d+)(?:\.(\d+))?(?:-|$)/', $this->model, $version)) {
            return [0, 0];
        }

        return [(int) $version[1], (int) ($version[2] ?? 0)];
    }

    public function expectsJson(): self
    {
        $this->expectsJson = true;

        return $this;
    }

    public function doesNotExpectJson(): self
    {
        $this->expectsJson = false;

        return $this;
    }

    public function setJsonSchema(array $schema): self
    {
        $this->completionInput['response_format'] = [
            'type' => 'json_schema',
            'json_schema' => [
                'name' => 'response_schema',
                'strict' => true,
                'schema' => $schema
            ]
        ];

        return $this;
    }

    public function completeChat(array $messages, ?int $maxTokens = 4096, ?float $temperature = 0.81, ?bool $exceptJson = null): self
    {
        if (! is_null($exceptJson)) {
            $this->expectsJson = $exceptJson;
        }
        $this->computeChatCompletion($messages, $maxTokens, $temperature)
            ->queryCompletion();

        return $this;
    }

    public function getBool(): bool
    {
        switch (strtolower($this->result)) {
            case 'true':
                return true;
            case 'false':
                return false;
            default:
                throw new \InvalidArgumentException("Expected a boolean value, got {$this->result}");
        }
    }

    public function getArray(): array
    {
        if (($this->completionInput['response_format']['type'] ?? null) === 'json_schema') {
            $this->assertCompleteStructuredResponse($this->finishReason, $this->result);

            try {
                $payload = json_decode($this->result, true, flags: JSON_THROW_ON_ERROR);
            } catch (\JsonException) {
                throw new InvalidStructuredResponseException('OpenAI returned invalid JSON for a structured response.');
            }

            if (!is_array($payload)) {
                throw new InvalidStructuredResponseException('OpenAI structured response must be a JSON object or array.');
            }

            // Associative decoding maps both {} and [] to PHP arrays.
            $type = str_starts_with(ltrim($this->result), '{') ? 'object' : 'array';
            $schemaTypes = (array) ($this->completionInput['response_format']['json_schema']['schema']['type'] ?? ['object', 'array']);
            if (!in_array($type, $schemaTypes, true)) {
                throw new InvalidStructuredResponseException('OpenAI structured response has the wrong top-level JSON type.');
            }

            return $payload;
        }

        for ($i = 0; $i < $this->retries; $i++) {
            $this->assertCompleteStructuredResponse($this->finishReason, $this->result);

            $payload = Str::of($this->result)->trim();
            if ($payload->contains('```json')) {
                $payload = $payload->after('```json')->before('```');
            } elseif ($payload->contains('```')) {
                $payload = $payload->after('```')->before('```');
            }
            $payload = $payload->toString();
            $exception = null;

            try {
                $newPayload = (new JsonFixer())->fix($payload);
                $decoded = json_decode($newPayload, true);
                if (!is_array($decoded)) {
                    throw new InvalidStructuredResponseException('OpenAI structured response must be a JSON object or array.');
                }

                return $decoded;
            } catch (\Aws\Exception\InvalidJsonException $e) {
                $exception = $e;
                Log::warning('Invalid JSON returned by OpenAI, retrying', [
                    'model' => $this->model,
                    'attempt' => $i + 1,
                    'output_bytes' => strlen($payload),
                ]);
                $this->queryCompletion();
            }
        }
        throw $exception;
    }

    public function getHtml(): string
    {
        $payload = Str::of($this->result)->trim();
        if ($payload->contains('```html')) {
            $payload = $payload->after('```html')->before('```');
        } elseif ($payload->contains('```')) {
            $payload = $payload->after('```')->before('```');
        }

        return $payload->toString();
    }

    public function getString(): string
    {
        return trim($this->result);
    }

    public function getInputTokens(): int
    {
        return $this->inputTokens;
    }

    public function getCachedInputTokens(): int
    {
        return $this->cachedInputTokens;
    }

    public function getOutputTokens(): int
    {
        return $this->outputTokens;
    }

    public function getReasoningTokens(): ?int
    {
        return $this->reasoningTokens;
    }

    protected function computeChatCompletion(array $messages, ?int $maxTokens = 4096, ?float $temperature = 0.81): self
    {
        if (isset($this->systemMessage) && $messages[0]['role'] !== 'system') {
            $messages = array_merge([[
                'role' => 'system',
                'content' => $this->systemMessage,
            ]], $messages);
        }

        $completionInput = [
            'model' => $this->model,
            'messages' => $messages,
            'service_tier' => $this->serviceTier(),
        ];

        if (!is_null($maxTokens)) {
            $completionInput[$this->maxTokensParameter()] = $maxTokens;
        }

        if (!is_null($temperature) && $this->acceptsTemperature()) {
            $completionInput['temperature'] = $temperature;
        }

        if (!is_null($this->reasoningEffort) && $this->supportsReasoningEffort()) {
            $completionInput['reasoning_effort'] = $this->reasoningEffort;
        }

        if ($this->billsCacheWrites()) {
            $completionInput['prompt_cache_options'] = ['mode' => 'explicit'];
        }

        if ($this->expectsJson && !isset($this->completionInput['response_format'])) {
            $completionInput['response_format'] = [
                'type' => 'json_object',
            ];
        } elseif (isset($this->completionInput['response_format'])) {
            $completionInput['response_format'] = $this->completionInput['response_format'];
        }

        $this->completionInput = $completionInput;

        return $this;
    }

    private function maxTokensParameter(): string
    {
        return $this->isReasoningModel() ? 'max_completion_tokens' : 'max_tokens';
    }

    protected function queryCompletion(): self
    {
        $this->result = null;
        $this->finishReason = null;
        $this->inputTokens = 0;
        $this->outputTokens = 0;
        $this->reasoningTokens = null;
        $this->cachedInputTokens = 0;

        $this->useTimeoutFor($this->completionInput);

        if ($this->useStreaming) {
            return $this->queryStreamedCompletion();
        }

        $attempt = 1;

        while (true) {
            try {
                $response = $this->createCompletion($attempt);
                $this->inputTokens = $response->usage?->promptTokens ?? 0;
                $this->outputTokens = $response->usage?->completionTokens ?? 0;
                $this->cachedInputTokens = $response->usage?->promptTokensDetails?->cachedTokens ?? 0;
                $this->reasoningTokens = self::tokenCount($this->wireUsage['reasoning_tokens'] ?? null)
                    ?? self::tokenCount($response->usage?->completionTokensDetails?->reasoningTokens);
                $choice = $response->choices[0] ?? null;
                $this->finishReason = $choice?->finishReason;
                if ($this->expectsStructuredResponse()) {
                    $this->assertCompleteStructuredResponse($this->finishReason, $choice?->message->content);
                }
                $this->result = $choice?->message->content;
                return $this;
            } catch (ErrorException|TransporterException|RateLimitException|ServerException $exception) {
                if (! $this->shouldRetry($exception)) {
                    throw $exception;
                }
                $this->pauseBeforeRetry($exception, $attempt);
                if ($attempt >= $this->attemptsFor($exception)) {
                    throw $exception;
                }
                $attempt++;
            }
        }
    }

    /**
     * One attempt at the request, recorded in the usage log however it ends.
     *
     * Recorded here rather than once per request because every attempt is a
     * separate request to the provider: a rate-limited one costs nothing, a
     * refused or cut-off one is billed in full, and a retried document part is
     * paid for twice.
     */
    private function createCompletion(int $attempt): CreateResponse
    {
        $this->wireUsage = null;
        $startedAt = hrtime(true);
        $response = null;
        $failure = null;

        try {
            return $response = $this->openAi->chat()->create($this->completionInput);
        } catch (\Throwable $exception) {
            $failure = $exception;

            throw $exception;
        } finally {
            $this->meterAttempt(
                $attempt,
                $startedAt,
                $failure,
                $response?->usage,
                $response?->model,
                $response?->id,
                ($response?->choices[0] ?? null)?->finishReason,
                // Neither answered nor failed: abandoned mid-request, its fiber unwound (the
                // losing leg of a hedged call, cancelled once the other answered).
                cancelled: $response === null && $failure === null,
            );
        }
    }

    /**
     * How many times in all a request failing this way may be tried.
     *
     * A rate limit gets more than the caller's usual allowance. It is the one
     * failure that is guaranteed to clear by itself, and the one a document
     * read in parallel parts is most likely to meet: several large requests
     * land on the same per-minute token budget at the same moment.
     */
    private function attemptsFor(\Throwable $exception): int
    {
        return $exception instanceof RateLimitException
            ? max($this->retries, self::RATE_LIMIT_ATTEMPTS)
            : $this->retries;
    }

    /**
     * Log a failed attempt and back off before the next one.
     *
     * `TransporterException` belongs here as much as `ErrorException` does.
     * It is what the SDK throws for a PSR-18 transport failure — a refused or
     * timed-out connection to api.openai.com — which is the single most
     * retry-worthy thing that can go wrong and used to be the one failure that
     * skipped the retry loop entirely. A blip mid-request would surface to the
     * author as "generation failed" on a request a second attempt would have
     * completed.
     *
     * The wait is exponential rather than immediate for the same reason: a
     * provider that just refused a connection is not ready to accept one on
     * the next line, and an instant retry mostly buys a second identical
     * failure. Bounded so the caller's own HTTP timeout still governs.
     */
    protected function pauseBeforeRetry(\Throwable $exception, int $attempt): void
    {
        Log::warning('OpenAI request failed, retrying', [
            'model' => $this->model,
            'attempt' => $attempt,
            'exception_class' => $exception::class,
            'exception' => $exception->getMessage(),
            'status' => $exception instanceof RateLimitException || $exception instanceof ServerException
                ? $exception->response->getStatusCode()
                : null,
        ]);

        if ($attempt >= $this->attemptsFor($exception)) {
            return;
        }

        // Yields to the other requests of a parallel document read instead of
        // stalling them all; a plain sleep everywhere else.
        ConcurrentRequests::sleep($this->backoffMilliseconds($exception, $attempt));
    }

    /**
     * How long to wait before trying again.
     *
     * A rate limit is waited out for as long as the provider says it needs -
     * within reason - and otherwise for seconds rather than milliseconds, since
     * the budget it refills is measured per minute. The jitter keeps the parts
     * of one document, all refused at the same moment, from coming back in
     * lockstep and being refused together again.
     */
    private function backoffMilliseconds(\Throwable $exception, int $attempt): int
    {
        if (! $exception instanceof RateLimitException) {
            return min(self::RETRY_BACKOFF_CAP_MS, self::RETRY_BACKOFF_BASE_MS * (2 ** ($attempt - 1)));
        }

        $hinted = self::retryAfterMilliseconds($exception->response);
        $base = $hinted ?? min(self::RATE_LIMIT_BACKOFF_CAP_MS, self::RATE_LIMIT_BACKOFF_BASE_MS * (2 ** ($attempt - 1)));

        return min(self::RATE_LIMIT_BACKOFF_CAP_MS, $base) + random_int(0, 500);
    }

    /**
     * The provider's own estimate of when a rate-limited request may succeed.
     *
     * `retry-after-ms` and `retry-after` when present; otherwise the reset
     * time of whichever budget ran out, which OpenAI reports as a duration like
     * `1s`, `6m0s` or `250ms`.
     */
    private static function retryAfterMilliseconds(ResponseInterface $response): ?int
    {
        $milliseconds = $response->getHeaderLine('retry-after-ms');
        if (is_numeric($milliseconds)) {
            return max(0, (int) ceil((float) $milliseconds));
        }

        $seconds = $response->getHeaderLine('retry-after');
        if (is_numeric($seconds)) {
            return max(0, (int) ceil((float) $seconds * 1000));
        }

        $resets = array_filter(array_map(
            static fn (string $header) => self::durationMilliseconds($response->getHeaderLine($header)),
            ['x-ratelimit-reset-tokens', 'x-ratelimit-reset-requests'],
        ), static fn (?int $value) => $value !== null);

        return $resets === [] ? null : max($resets);
    }

    private static function durationMilliseconds(string $duration): ?int
    {
        $duration = trim($duration);

        if ($duration === '' || ! preg_match('/^(?:(\d+(?:\.\d+)?)h)?(?:(\d+(?:\.\d+)?)m(?!s))?(?:(\d+(?:\.\d+)?)s)?(?:(\d+(?:\.\d+)?)ms)?$/', $duration, $parts)) {
            return null;
        }

        $total = ((float) ($parts[1] ?? 0)) * 3_600_000
            + ((float) ($parts[2] ?? 0)) * 60_000
            + ((float) ($parts[3] ?? 0)) * 1000
            + ((float) ($parts[4] ?? 0));

        return (int) ceil($total);
    }

    /**
     * Is this failure worth a second attempt?
     *
     * Narrowed to PSR-18 network failures rather than every transport error. A
     * `NetworkExceptionInterface` cause means the transport never completed an
     * exchange with the provider, so nothing was decided and asking again is
     * the only way to get an answer. Any other transport failure did reach
     * OpenAI and got a considered response; repeating it just asks the same
     * question twice and gets the same refusal.
     *
     * A chat completion has no side effects on our side, so the worst case of
     * a repeat is one extra completion billed — cheaper than failing a request
     * whose tokens were already spent either way.
     */
    private function shouldRetry(\Throwable $exception): bool
    {
        // An account the provider will not serve - out of credit, over a
        // spend limit, a revoked key - refuses the next attempt the same way,
        // and every attempt and backoff is time the author spends waiting to
        // be told so.
        if (AiFailure::code($exception) === AiFailure::UNAVAILABLE) {
            return false;
        }

        if ($exception instanceof ErrorException || $exception instanceof ServerException || $exception instanceof RateLimitException) {
            return true;
        }

        $cause = $exception->getPrevious();

        if (! $cause instanceof NetworkExceptionInterface) {
            return false;
        }

        // A refused or dropped connection is worth another attempt. A request
        // that ran out of time is not: the whole body - up to ~53MB of base64
        // attachments - would be uploaded again and the model would re-run from
        // the start, so the author waits a second full timeout to be told the
        // same thing. cURL reports both as a ConnectException; only the handler
        // context says which happened.
        $errno = $cause instanceof ConnectException
            ? ($cause->getHandlerContext()['errno'] ?? null)
            : null;

        // cURL's timeout errno, named rather than inlined - but the extension
        // is not a declared requirement of this application, and Guzzle falls
        // back to a stream handler without it. Reading the constant
        // unconditionally would turn a network blip into a fatal error at the
        // exact moment this method exists to survive one.
        $timedOut = defined('CURLE_OPERATION_TIMEDOUT') ? CURLE_OPERATION_TIMEDOUT : 28;

        return $errno !== $timedOut;
    }

    protected function queryStreamedCompletion(): self
    {
        Log::debug('OpenAI streaming request started', [
            'model' => $this->model,
            'message_count' => count($this->completionInput['messages'] ?? []),
            'structured_output' => isset($this->completionInput['response_format']),
        ]);

        $attempt = 1;

        // Without it a stream reports no usage at all, and every streamed call
        // would be recorded as having cost nothing.
        $this->completionInput['stream_options'] = ['include_usage' => true];

        // Streamed calls used to get no retry at all, so a refused connection
        // failed the request outright while the identical non-streamed call
        // would have tried again. Only a failure raised before any content
        // arrives is safe to repeat: once deltas have been consumed a second
        // attempt would concatenate two different completions.
        while (true) {
            try {
                return $this->consumeMeteredStream($attempt);
            } catch (ErrorException|TransporterException|RateLimitException|ServerException $exception) {
                if (! $this->shouldRetry($exception)) {
                    throw $exception;
                }
                $this->pauseBeforeRetry($exception, $attempt);
                if ($attempt >= $this->attemptsFor($exception)) {
                    throw $exception;
                }
                $attempt++;
            }
        }
    }

    /**
     * One streamed attempt, recorded in the usage log however it ends.
     */
    private function consumeMeteredStream(int $attempt): self
    {
        $this->wireUsage = null;
        $startedAt = hrtime(true);
        $failure = null;
        $consumed = false;

        try {
            $this->consumeStream();
            $consumed = true;

            return $this;
        } catch (\Throwable $exception) {
            $failure = $exception;

            throw $exception;
        } finally {
            $this->meterAttempt($attempt, $startedAt, $failure, finishReason: $this->finishReason, cancelled: ! $consumed && $failure === null);
        }
    }

    private function consumeStream(): self
    {
        $result = '';
        $this->finishReason = null;
        $response = $this->openAi->chat()->createStreamed($this->completionInput);
        foreach ($response as $chunk) {
            $this->inputTokens = $chunk->usage?->promptTokens ?? $this->inputTokens;
            $this->outputTokens = $chunk->usage?->completionTokens ?? $this->outputTokens;
            $this->reasoningTokens = self::tokenCount($chunk->usage?->completionTokensDetails?->reasoningTokens) ?? $this->reasoningTokens;
            if ($chunk->usage !== null) {
                $this->wireUsage = array_merge($this->wireUsage ?? [], self::usageFromSdk($chunk->usage), [
                    'model' => $chunk->model,
                    'id' => $chunk->id,
                ]);
            }
            $choice = $chunk->choices[0] ?? null;
            if ($choice === null) {
                continue;
            }
            if ($this->expectsStructuredResponse() && $this->finishReason !== null) {
                throw new InvalidStructuredResponseException('OpenAI returned structured content after completion.');
            }
            if ($choice->finishReason !== null) {
                $this->finishReason = $choice->finishReason;
                if ($this->expectsStructuredResponse() && $this->finishReason !== 'stop') {
                    throw InvalidStructuredResponseException::incomplete(
                        $this->finishReason,
                        $this->outputTokens,
                        $this->completionInput[$this->maxTokensParameter()] ?? null,
                        $result . ($choice->delta->content ?? ''),
                        $this->reasoningTokens,
                        $this->inputTokens > 0 ? $this->inputTokens : null,
                    );
                }
            }
            $result .= $choice->delta->content ?? '';
        }

        if ($this->expectsStructuredResponse()) {
            $this->assertCompleteStructuredResponse($this->finishReason, $result);
        }
        $this->result = $result;

        return $this;
    }

    /**
     * Read what a response says it used, before anything decides what to do
     * with its answer.
     *
     * The SDK keeps the prompt and completion counts but drops the service
     * tier and the cache-write count, and a refusal never reaches it at all:
     * the guard throws on it first, and OpenAI bills it all the same. A stream
     * is left alone here; its usage arrives in the last chunk and is read as
     * the stream is consumed.
     */
    private function captureWireUsage(ResponseInterface $response): ResponseInterface
    {
        $requestId = $response->getHeaderLine('x-request-id');
        $this->wireUsage = ['request_id' => $requestId !== '' ? $requestId : null];

        if ($response->getStatusCode() >= 400 || str_contains(strtolower($response->getHeaderLine('Content-Type')), 'event-stream')) {
            return $response;
        }

        $contents = (string) $response->getBody();
        $payload = json_decode($contents, true);

        if (is_array($payload)) {
            $this->wireUsage = array_merge($this->wireUsage, self::usageFromPayload($payload));
        }

        return $response->withBody(Utils::streamFor($contents));
    }

    /**
     * The counts and identifiers of a response body, in either API's naming.
     *
     * @return array<string, mixed>
     */
    private static function usageFromPayload(array $payload): array
    {
        $usage = is_array($payload['usage'] ?? null) ? $payload['usage'] : [];
        $input = $usage['prompt_tokens_details'] ?? $usage['input_tokens_details'] ?? [];
        $output = $usage['completion_tokens_details'] ?? $usage['output_tokens_details'] ?? [];
        $input = is_array($input) ? $input : [];
        $output = is_array($output) ? $output : [];

        return [
            'id' => is_string($payload['id'] ?? null) ? $payload['id'] : null,
            'model' => is_string($payload['model'] ?? null) ? $payload['model'] : null,
            'service_tier' => is_string($payload['service_tier'] ?? null) ? $payload['service_tier'] : null,
            'prompt_tokens' => self::tokenCount($usage['prompt_tokens'] ?? $usage['input_tokens'] ?? null),
            'completion_tokens' => self::tokenCount($usage['completion_tokens'] ?? $usage['output_tokens'] ?? null),
            'cached_tokens' => self::tokenCount($input['cached_tokens'] ?? null),
            'cache_write_tokens' => self::tokenCount($input['cache_write_tokens'] ?? null),
            'reasoning_tokens' => self::tokenCount($output['reasoning_tokens'] ?? null),
        ];
    }

    /**
     * @return array<string, int|null>
     */
    private static function usageFromSdk(CreateResponseUsage $usage): array
    {
        return [
            'prompt_tokens' => self::tokenCount($usage->promptTokens),
            'completion_tokens' => self::tokenCount($usage->completionTokens),
            'cached_tokens' => self::tokenCount($usage->promptTokensDetails?->cachedTokens),
            'reasoning_tokens' => self::tokenCount($usage->completionTokensDetails?->reasoningTokens),
        ];
    }

    private static function tokenCount(mixed $value): ?int
    {
        return is_int($value) && $value >= 0 ? $value : null;
    }

    /**
     * Hand one attempt to the usage meter. Never throws: recording what a call
     * used must not change what the call returns or throws.
     */
    private function meterAttempt(
        int $attempt,
        int $startedAt,
        ?\Throwable $failure,
        ?CreateResponseUsage $usage = null,
        ?string $model = null,
        ?string $id = null,
        ?string $finishReason = null,
        bool $cancelled = false,
    ): void {
        try {
            $meter = AiUsageMeter::instance();

            if ($meter === null) {
                return;
            }

            $wire = $this->wireUsage ?? [];
            $sdk = $usage !== null ? self::usageFromSdk($usage) : [];
            $maxTokens = $this->completionInput[$this->maxTokensParameter()] ?? null;

            $meter->record(new AiUsageAttempt(
                purpose: $this->purpose,
                model: $this->model,
                modelVersion: $wire['model'] ?? $model,
                serviceTier: $wire['service_tier'] ?? ($this->completionInput['service_tier'] ?? null),
                reasoningEffort: $this->effectiveReasoningEffort(),
                maxCompletionTokens: is_int($maxTokens) ? $maxTokens : null,
                attempt: $attempt,
                outcome: $cancelled ? AiUsageEvent::OUTCOME_CANCELLED : $this->attemptOutcome($failure, $finishReason),
                promptTokens: $wire['prompt_tokens'] ?? $sdk['prompt_tokens'] ?? null,
                cachedTokens: $wire['cached_tokens'] ?? $sdk['cached_tokens'] ?? null,
                cacheWriteTokens: $wire['cache_write_tokens'] ?? null,
                completionTokens: $wire['completion_tokens'] ?? $sdk['completion_tokens'] ?? null,
                reasoningTokens: $wire['reasoning_tokens'] ?? $sdk['reasoning_tokens'] ?? null,
                requestBytes: $this->payloadBytes,
                durationMs: (int) round((hrtime(true) - $startedAt) / 1_000_000),
                providerRequestId: $wire['request_id'] ?? $wire['id'] ?? $id,
            ));
        } catch (\Throwable) {
            // The meter swallows its own failures; this is for anything above it.
        }
    }

    /**
     * How an attempt ended, in the usage log's terms.
     */
    private function attemptOutcome(?\Throwable $failure, ?string $finishReason): string
    {
        if ($failure === null) {
            return $this->expectsStructuredResponse() && $finishReason !== 'stop'
                ? AiUsageEvent::OUTCOME_INCOMPLETE
                : AiUsageEvent::OUTCOME_OK;
        }

        if (! $failure instanceof InvalidStructuredResponseException && $failure->getPrevious() instanceof InvalidStructuredResponseException) {
            $failure = $failure->getPrevious();
        }

        return match (true) {
            $failure instanceof InvalidStructuredResponseException => match (true) {
                str_contains($failure->getMessage(), 'refused') => AiUsageEvent::OUTCOME_REFUSED,
                $failure->finishReason !== null => AiUsageEvent::OUTCOME_INCOMPLETE,
                default => AiUsageEvent::OUTCOME_INVALID,
            },
            $failure instanceof RateLimitException => AiUsageEvent::OUTCOME_RATE_LIMITED,
            $failure instanceof ErrorException, $failure instanceof ServerException => AiUsageEvent::OUTCOME_PROVIDER_ERROR,
            $failure instanceof TransporterException => AiUsageEvent::OUTCOME_TRANSPORT_ERROR,
            default => AiUsageEvent::OUTCOME_ERROR,
        };
    }

    private function expectsStructuredResponse(): bool
    {
        return in_array($this->completionInput['response_format']['type'] ?? null, ['json_schema', 'json_object'], true);
    }

    private function assertCompleteStructuredResponse(?string $finishReason, ?string $content): void
    {
        if ($finishReason !== 'stop') {
            throw InvalidStructuredResponseException::incomplete(
                $finishReason,
                $this->outputTokens,
                $this->completionInput[$this->maxTokensParameter()] ?? null,
                $content,
                $this->reasoningTokens,
                $this->inputTokens > 0 ? $this->inputTokens : null,
            );
        }
        if ($content === null || trim($content) === '') {
            throw new InvalidStructuredResponseException('OpenAI returned no content for a structured response.');
        }
    }

    private function guardStructuredResponse(ResponseInterface $response): ResponseInterface
    {
        if (!$this->expectsStructuredResponse() || $response->getStatusCode() >= 400) {
            return $response;
        }

        // The SDK currently discards message.refusal and delta.refusal during hydration.
        $contents = (string) $response->getBody();
        if ($this->useStreaming) {
            foreach (explode("\n", $contents) as $line) {
                if (!str_starts_with($line, 'data:')) {
                    continue;
                }
                $data = trim(substr($line, 5));
                if ($data === '[DONE]') {
                    break;
                }
                $this->assertStructuredResponseMetadata($data, 'delta');
            }
        } else {
            $this->assertStructuredResponseMetadata($contents, 'message');
        }

        return $response->withBody(Utils::streamFor($contents));
    }

    private function assertStructuredResponseMetadata(string $json, string $messageKey): void
    {
        try {
            $response = json_decode($json, true, flags: JSON_THROW_ON_ERROR);
        } catch (\JsonException) {
            throw new InvalidStructuredResponseException('OpenAI returned invalid structured response metadata.');
        }

        if ($messageKey === 'delta' && is_array($response)
            && (isset($response['error']) || in_array($response['type'] ?? null, ['ping', 'keepalive'], true))) {
            return;
        }
        if (!is_array($response) || !is_array($response['choices'] ?? null)) {
            throw new InvalidStructuredResponseException('OpenAI returned invalid structured response metadata.');
        }
        foreach ($response['choices'] as $choice) {
            $message = $choice[$messageKey] ?? ($messageKey === 'delta' ? [] : null);
            if (!is_array($choice) || !is_int($choice['index'] ?? null) || !is_array($message)
                || ($messageKey === 'message' && !is_string($message['role'] ?? null))
                || (isset($message['content']) && !is_string($message['content']))
                || (isset($message['role']) && !is_string($message['role']))
                || (isset($choice['finish_reason']) && !is_string($choice['finish_reason']))) {
                throw new InvalidStructuredResponseException('OpenAI returned invalid structured response metadata.');
            }
            if (($message['refusal'] ?? null) !== null) {
                throw new InvalidStructuredResponseException('OpenAI refused the structured response.');
            }
        }
    }
}
