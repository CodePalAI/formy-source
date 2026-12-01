<?php

use App\Service\OpenAi\GptCompleter;
use App\Service\OpenAi\InvalidStructuredResponseException;
use GuzzleHttp\Exception\ConnectException;
use GuzzleHttp\Exception\RequestException;
use GuzzleHttp\Handler\MockHandler;
use GuzzleHttp\HandlerStack;
use GuzzleHttp\Middleware;
use GuzzleHttp\Psr7\Request;
use GuzzleHttp\Psr7\Response;
use Illuminate\Support\Facades\Log;
use OpenAI\Exceptions\TransporterException;
use Tests\Helpers\OpenAiStream;
use Psr\Log\AbstractLogger;

uses(\Tests\TestHelpers::class);

function gptCompleterTransport(array $responses, array &$history, string $model = 'gpt-5.4-mini'): GptCompleter
{
    $handler = HandlerStack::create(new MockHandler($responses));
    $handler->push(Middleware::history($history));

    return new class ($handler, $model) extends GptCompleter {
        public function __construct(private HandlerStack $handler, string $model)
        {
            parent::__construct($model, 'test-key', 3);
        }

        protected function createHttpHandler(): HandlerStack
        {
            return $this->handler;
        }
    };
}

function gptCompletionBody(?string $content = '{"operations":[]}', ?string $finishReason = 'stop'): array
{
    return [
        'id' => 'chatcmpl-test',
        'object' => 'chat.completion',
        'created' => 1,
        'model' => 'gpt-5.4-mini',
        'choices' => [[
            'index' => 0,
            'message' => ['role' => 'assistant', 'content' => $content, 'refusal' => null],
            'finish_reason' => $finishReason,
        ]],
        'usage' => ['prompt_tokens' => 12, 'completion_tokens' => 8, 'total_tokens' => 20],
    ];
}

function gptCompletionResponse(array $body): Response
{
    return new Response(200, ['Content-Type' => 'application/json'], json_encode($body, JSON_THROW_ON_ERROR));
}

function gptStreamChunk(array $delta = [], ?string $finishReason = null): array
{
    return ['choices' => [['index' => 0, 'delta' => $delta, 'finish_reason' => $finishReason]]];
}

function gptStreamResponse(array $chunks, bool $done = true): Response
{
    $body = '';
    foreach ($chunks as $chunk) {
        $body .= 'data: ' . json_encode(array_merge([
            'id' => 'chatcmpl-test',
            'object' => 'chat.completion.chunk',
            'created' => 1,
            'model' => 'gpt-5.4-mini',
        ], $chunk), JSON_THROW_ON_ERROR) . "\n\n";
    }

    return new Response(200, ['Content-Type' => 'text/event-stream'], $body . ($done ? "data: [DONE]\n\n" : ''));
}

beforeEach(function () {
    $this->previousLogger = Log::getFacadeRoot();
    $this->logger = new class () extends AbstractLogger {
        public array $records = [];

        public function log($level, string|Stringable $message, array $context = []): void
        {
            $this->records[] = ['level' => $level, 'message' => (string) $message, 'context' => $context];
        }
    };
    Log::swap($this->logger);

    $this->history = [];
    $this->messages = [['role' => 'user', 'content' => 'private prompt sentinel']];
    $this->schema = [
        'type' => 'object',
        'properties' => ['operations' => ['type' => 'array', 'items' => ['type' => 'object']]],
        'required' => ['operations'],
        'additionalProperties' => false,
    ];
});

afterEach(function () {
    if ($this->previousLogger !== null) {
        Log::swap($this->previousLogger);
    } else {
        Log::clearResolvedInstance('log');
    }
});

it('parses complete schema JSON without rewriting content or generating again', function () {
    $expected = ['operations' => [['action' => 'update', 'content' => "שורה אחת\nשורה שנייה\t"]]];
    $content = "\r\n" . json_encode($expected, JSON_THROW_ON_ERROR) . "\t\n";
    $completer = gptCompleterTransport([gptCompletionResponse(gptCompletionBody($content))], $this->history)
        ->setJsonSchema($this->schema);

    $result = $completer->completeChat($this->messages, 128, 0.2);

    expect($result)->toBe($completer)
        ->and($completer->getArray())->toBe($expected)
        ->and($completer->getArray())->toBe($expected)
        ->and($completer->getInputTokens())->toBe(12)
        ->and($completer->getOutputTokens())->toBe(8)
        ->and($this->history)->toHaveCount(1)
        ->and($this->history[0]['options']['timeout'])->toBe(90)
        ->and($this->history[0]['options']['connect_timeout'])->toBe(10);

    $request = $this->history[0]['request'];
    $payload = json_decode((string) $request->getBody(), true, flags: JSON_THROW_ON_ERROR);
    expect($request->getUri()->getPath())->toBe('/v1/chat/completions')
        ->and($payload['response_format']['type'])->toBe('json_schema')
        ->and($payload['response_format']['json_schema']['schema'])->toBe($this->schema)
        ->and($payload['max_completion_tokens'])->toBe(128);
});

it('accepts only the requested JSON container type including empty containers', function (array $schema, string $content, array $expected) {
    $completer = gptCompleterTransport([gptCompletionResponse(gptCompletionBody($content))], $this->history)
        ->setJsonSchema($schema)
        ->completeChat($this->messages);

    expect($completer->getArray())->toBe($expected)
        ->and($this->history)->toHaveCount(1);
})->with([
    'empty object' => [['type' => 'object'], '{}', []],
    'empty array' => [['type' => 'array'], '[]', []],
    'array' => [['type' => 'array'], '[{"action":"delete","ref":"b1"}]', [['action' => 'delete', 'ref' => 'b1']]],
    'numeric object keys' => [['type' => 'object'], '{"0":"value"}', ['value']],
    'union' => [['type' => ['object', 'null']], '{}', []],
    'unspecified container' => [[], '[]', []],
]);

it('rejects scalars and mismatched schema containers without retrying', function (array $schema, string $content) {
    $completer = gptCompleterTransport([
        gptCompletionResponse(gptCompletionBody($content)),
        gptCompletionResponse(gptCompletionBody()),
    ], $this->history)->setJsonSchema($schema)->completeChat($this->messages);

    expect(fn () => $completer->getArray())->toThrow(InvalidStructuredResponseException::class);
    expect($this->history)->toHaveCount(1);
})->with([
    'array instead of object' => [['type' => 'object'], '[]'],
    'object instead of array' => [['type' => 'array'], '{}'],
    'numeric object is not an array' => [['type' => 'array'], '{"0":"value"}'],
    'null' => [['type' => ['object', 'null']], 'null'],
    'boolean' => [['type' => 'object'], 'true'],
    'number' => [['type' => 'object'], '42'],
    'string' => [['type' => 'object'], '"text"'],
]);

it('rejects non-stop structured completions before parsing even when the JSON is valid', function (?string $finishReason, bool $schema) {
    $completer = gptCompleterTransport([
        gptCompletionResponse(gptCompletionBody('{"operations":[]}', $finishReason)),
        gptCompletionResponse(gptCompletionBody()),
    ], $this->history);
    $schema ? $completer->setJsonSchema($this->schema) : $completer->expectsJson();

    expect(fn () => $completer->completeChat($this->messages))->toThrow(InvalidStructuredResponseException::class);
    expect(fn () => $completer->getArray())->toThrow(InvalidStructuredResponseException::class);
    expect($this->history)->toHaveCount(1)
        ->and($this->logger->records)->toBe([]);
})->with(['length', 'content_filter', 'refusal', 'tool_calls', 'function_call', 'unknown', null])
    ->with(['schema' => true, 'legacy JSON mode' => false]);

it('never repairs or regenerates malformed schema JSON', function (string $content, bool $streamed) {
    $response = $streamed
        ? gptStreamResponse([gptStreamChunk(['content' => $content], 'stop')])
        : gptCompletionResponse(gptCompletionBody($content));
    $completer = gptCompleterTransport([$response, gptCompletionResponse(gptCompletionBody())], $this->history)
        ->setJsonSchema($this->schema);
    if ($streamed) {
        $completer->useStreaming();
    }
    $completer->completeChat($this->messages);

    expect(fn () => $completer->getArray())->toThrow(
        InvalidStructuredResponseException::class,
        'OpenAI returned invalid JSON for a structured response.'
    );
    expect(fn () => $completer->getArray())->toThrow(InvalidStructuredResponseException::class);
    expect($this->history)->toHaveCount(1);
})->with([
    'truncated object' => '{"operations":[{"action":"delete","ref":"b1"}]',
    'truncated operation array' => '{"operations":[{"action":"delete","ref":"b1"},',
    'JSON fence' => "```json\n{\"operations\":[]}\n```",
    'generic fence' => "```\n{\"operations\":[]}\n```",
    'prose prefix' => 'Here is the JSON: {"operations":[]}',
    'trailing prose' => '{"operations":[]} done',
    'multiple documents' => '{"operations":[]}{"operations":[]}',
    'unescaped control character' => "{\"operations\":[],\"text\":\"line\nbreak\"}",
])->with(['buffered' => false, 'streamed' => true]);

it('rejects refusals before SDK hydration even alongside valid JSON and stop', function (?string $content, bool $schema) {
    $body = gptCompletionBody($content);
    $body['choices'][0]['message']['refusal'] = 'private refusal sentinel';
    $completer = gptCompleterTransport([
        gptCompletionResponse($body),
        gptCompletionResponse(gptCompletionBody()),
    ], $this->history);
    $schema ? $completer->setJsonSchema($this->schema) : $completer->expectsJson();

    expect(fn () => $completer->completeChat($this->messages))->toThrow(
        InvalidStructuredResponseException::class,
        'OpenAI refused the structured response.'
    );
    expect($this->history)->toHaveCount(1)
        ->and($this->logger->records)->toBe([]);
})->with(['{"operations":[]}', null])->with(['schema' => true, 'legacy JSON mode' => false]);

it('rejects missing or empty structured content before parsing', function (array $message) {
    $body = gptCompletionBody();
    $body['choices'][0]['message'] = $message;
    $completer = gptCompleterTransport([
        gptCompletionResponse($body),
        gptCompletionResponse(gptCompletionBody()),
    ], $this->history)->setJsonSchema($this->schema);

    expect(fn () => $completer->completeChat($this->messages))->toThrow(InvalidStructuredResponseException::class);
    expect($this->history)->toHaveCount(1);
})->with([
    'missing content' => [['role' => 'assistant']],
    'null content' => [['role' => 'assistant', 'content' => null]],
    'empty content' => [['role' => 'assistant', 'content' => '']],
    'whitespace content' => [['role' => 'assistant', 'content' => " \r\n\t"]],
    'non-string content' => [['role' => 'assistant', 'content' => ['operations' => []]]],
]);

it('rejects empty or missing choices without SDK warnings or another generation', function (bool $missing) {
    $body = gptCompletionBody();
    $body['choices'] = [];
    if ($missing) {
        unset($body['choices']);
    }
    $completer = gptCompleterTransport([
        gptCompletionResponse($body),
        gptCompletionResponse(gptCompletionBody()),
    ], $this->history)->setJsonSchema($this->schema);

    expect(fn () => $completer->completeChat($this->messages))->toThrow(InvalidStructuredResponseException::class);
    expect($this->history)->toHaveCount(1);
})->with([false, true]);

it('does not require optional usage metadata for a complete structured response', function () {
    $body = gptCompletionBody();
    unset($body['usage']);
    $completer = gptCompleterTransport([gptCompletionResponse($body)], $this->history)
        ->setJsonSchema($this->schema)->completeChat($this->messages);

    expect($completer->getArray())->toBe(['operations' => []])
        ->and($completer->getInputTokens())->toBe(0)
        ->and($completer->getOutputTokens())->toBe(0);
});

it('rejects malformed wire metadata with a safe exception and no regeneration', function (bool $streamed) {
    $body = '{"choices":private response sentinel';
    $response = new Response(200, ['Content-Type' => $streamed ? 'text/event-stream' : 'application/json'], $streamed ? "data: {$body}\n\n" : $body);
    $completer = gptCompleterTransport([$response, gptCompletionResponse(gptCompletionBody())], $this->history)
        ->setJsonSchema($this->schema);
    if ($streamed) {
        $completer->useStreaming();
    }

    expect(fn () => $completer->completeChat($this->messages))->toThrow(
        InvalidStructuredResponseException::class,
        'OpenAI returned invalid structured response metadata.'
    );
    expect($this->history)->toHaveCount(1)
        ->and(json_encode($this->logger->records, JSON_THROW_ON_ERROR))
        ->not->toContain('private prompt sentinel', 'private response sentinel', 'test-key');
})->with([false, true]);

it('accumulates streamed content including the role and terminal chunks and tolerates usage-only chunks', function () {
    $response = gptStreamResponse([
        gptStreamChunk(['role' => 'assistant', 'content' => '{"operations":[', 'refusal' => null]),
        gptStreamChunk(['content' => '{"action":"delete","ref":"b1"}']),
        gptStreamChunk(['content' => ']}'], 'stop'),
        ['choices' => [], 'usage' => ['prompt_tokens' => 12, 'completion_tokens' => 8, 'total_tokens' => 20]],
    ]);
    $completer = gptCompleterTransport([$response], $this->history)
        ->setJsonSchema($this->schema)->useStreaming()->completeChat($this->messages);

    expect($completer->getArray())->toBe(['operations' => [['action' => 'delete', 'ref' => 'b1']]])
        ->and($completer->getInputTokens())->toBe(12)
        ->and($completer->getOutputTokens())->toBe(8)
        ->and($this->history)->toHaveCount(1)
        ->and($this->history[0]['options']['stream'] ?? false)->toBeFalse()
        // Sized from `completeChat()`'s default 4,096-token ceiling.
        ->and($this->history[0]['options']['timeout'])->toBe(GptCompleter::answerTimeout(4096));

    $payload = json_decode((string) $this->history[0]['request']->getBody(), true, flags: JSON_THROW_ON_ERROR);
    expect($payload['stream'])->toBeTrue();
});

// Since the usage log, a streamed call asks for its usage, and OpenAI then
// ends the stream with a chunk that has no choices. Both readers of a stream -
// the guard that inspects its raw chunks and the loop that assembles the
// answer - must pass over that chunk: no choices[0], nothing added to the
// text, and the finish reason the chunk before it gave still standing.
it('reads a stream exactly as OpenAI sends it with usage on, whose last chunk has no choices', function (bool $structured) {
    $content = $structured ? '{"operations":[{"action":"delete","ref":"שדה 1"}]}' : 'זה הטופס שביקשתם.';
    $body = OpenAiStream::body($content, 'gpt-5.4-mini');
    $completer = gptCompleterTransport([new Response(200, ['Content-Type' => 'text/event-stream'], $body)], $this->history);
    if ($structured) {
        $completer->setJsonSchema($this->schema);
    }
    $completer->useStreaming()->completeChat($this->messages);

    $chunks = OpenAiStream::chunks($body);
    $sent = json_decode((string) $this->history[0]['request']->getBody(), true, flags: JSON_THROW_ON_ERROR);

    expect(end($chunks))->toMatchArray(['choices' => [], 'usage' => OpenAiStream::USAGE])
        ->and(array_column(array_slice($chunks, 0, -1), 'usage'))->each->toBeNull()
        ->and($sent['stream'])->toBeTrue()
        ->and($sent['stream_options'])->toBe(['include_usage' => true])
        ->and($structured ? $completer->getArray() : $completer->getString())
        ->toBe($structured ? ['operations' => [['action' => 'delete', 'ref' => 'שדה 1']]] : $content)
        ->and($completer->getInputTokens())->toBe(OpenAiStream::USAGE['prompt_tokens'])
        ->and($completer->getOutputTokens())->toBe(OpenAiStream::USAGE['completion_tokens'])
        ->and($this->history)->toHaveCount(1);
})->with(['plain text' => false, 'structured' => true]);

it('rejects streamed non-stop or absent terminal reasons without exposing partial content or retrying', function (?string $finishReason, bool $done) {
    $completer = gptCompleterTransport([
        gptStreamResponse([gptStreamChunk(['content' => '{"operations":[]}'], $finishReason)], $done),
        gptStreamResponse([gptStreamChunk(['content' => '{"operations":[]}'], 'stop')]),
    ], $this->history)->setJsonSchema($this->schema)->useStreaming();

    expect(fn () => $completer->completeChat($this->messages))->toThrow(InvalidStructuredResponseException::class);
    expect(fn () => $completer->getArray())->toThrow(InvalidStructuredResponseException::class);
    expect($this->history)->toHaveCount(1);
})->with(['length', 'content_filter', 'refusal', 'tool_calls', null])->with([false, true]);

it('rejects streamed refusal metadata even when the SDK would discard it', function () {
    $completer = gptCompleterTransport([
        gptStreamResponse([
            gptStreamChunk(['role' => 'assistant', 'content' => '{"operations":[]}']),
            gptStreamChunk(['refusal' => 'private refusal sentinel'], 'stop'),
        ]),
        gptStreamResponse([gptStreamChunk(['content' => '{"operations":[]}'], 'stop')]),
    ], $this->history)->setJsonSchema($this->schema)->useStreaming();

    expect(fn () => $completer->completeChat($this->messages))->toThrow(
        InvalidStructuredResponseException::class,
        'OpenAI refused the structured response.'
    );
    expect(fn () => $completer->getArray())->toThrow(InvalidStructuredResponseException::class);
    expect($this->history)->toHaveCount(1)
        ->and(json_encode($this->logger->records, JSON_THROW_ON_ERROR))
        ->not->toContain('private prompt sentinel', 'private refusal sentinel', 'test-key', '{"operations":[]}');
});

it('rejects empty structured streams and empty streamed content', function (array $chunks) {
    $completer = gptCompleterTransport([
        gptStreamResponse($chunks),
        gptStreamResponse([gptStreamChunk(['content' => '{"operations":[]}'], 'stop')]),
    ], $this->history)->setJsonSchema($this->schema)->useStreaming();

    expect(fn () => $completer->completeChat($this->messages))->toThrow(InvalidStructuredResponseException::class);
    expect($this->history)->toHaveCount(1);
})->with([
    'no chunks' => [[]],
    'empty choices' => [[['choices' => []]]],
    'role without content' => [[gptStreamChunk(['role' => 'assistant'], 'stop')]],
    'whitespace content' => [[gptStreamChunk(['content' => " \n\t"], 'stop')]],
]);

it('does not allow later streamed chunks to override terminal status', function (string $firstReason) {
    $completer = gptCompleterTransport([
        gptStreamResponse([
            gptStreamChunk(['content' => '{"operations":[]}'], $firstReason),
            gptStreamChunk([], 'stop'),
        ]),
    ], $this->history)->setJsonSchema($this->schema)->useStreaming();

    expect(fn () => $completer->completeChat($this->messages))->toThrow(InvalidStructuredResponseException::class);
    expect($this->history)->toHaveCount(1);
})->with(['length', 'stop']);

it('discards a previous successful result when the next structured completion fails', function (bool $streamed) {
    $responses = $streamed
        ? [
            gptStreamResponse([gptStreamChunk(['content' => '{"operations":[]}'], 'stop')]),
            gptStreamResponse([gptStreamChunk(['content' => '{"operations":[]}'], 'length')]),
        ]
        : [
            gptCompletionResponse(gptCompletionBody()),
            gptCompletionResponse(gptCompletionBody('{"operations":[]}', 'length')),
        ];
    $completer = gptCompleterTransport($responses, $this->history)->setJsonSchema($this->schema);
    if ($streamed) {
        $completer->useStreaming();
    }
    expect($completer->completeChat($this->messages)->getArray())->toBe(['operations' => []]);

    expect(fn () => $completer->completeChat($this->messages))->toThrow(InvalidStructuredResponseException::class);
    expect(fn () => $completer->getArray())->toThrow(InvalidStructuredResponseException::class);
    expect($this->history)->toHaveCount(2);
})->with([false, true]);

it('preserves legacy JSON repair only after a successful completion', function (bool $jsonMode) {
    $completer = gptCompleterTransport([
        gptCompletionResponse(gptCompletionBody("```json\n{\"operations\":[]\n```")),
    ], $this->history);
    if ($jsonMode) {
        $completer->expectsJson();
    }

    expect($completer->completeChat($this->messages)->getArray())->toBe(['operations' => []])
        ->and($this->history)->toHaveCount(1);
})->with([false, true]);

it('preserves partial legacy text but does not interpret it as a successful array', function () {
    $completer = gptCompleterTransport([
        gptCompletionResponse(gptCompletionBody('{"operations":[]}', 'length')),
    ], $this->history)->completeChat($this->messages);

    expect($completer->getString())->toBe('{"operations":[]}');
    expect(fn () => $completer->getArray())->toThrow(InvalidStructuredResponseException::class);
    expect($this->history)->toHaveCount(1);
});

it('rejects scalar legacy array output with a typed failure instead of retrying', function (string $content) {
    $completer = gptCompleterTransport([
        gptCompletionResponse(gptCompletionBody($content)),
        gptCompletionResponse(gptCompletionBody()),
    ], $this->history)->completeChat($this->messages);

    expect(fn () => $completer->getArray())->toThrow(InvalidStructuredResponseException::class);
    expect($this->history)->toHaveCount(1);
})->with(['null', 'true', '42', '"text"']);

it('also rejects an incomplete response produced by an existing legacy JSON retry', function () {
    $completer = gptCompleterTransport([
        gptCompletionResponse(gptCompletionBody('{"operations":wat}')),
        gptCompletionResponse(gptCompletionBody('{"operations":[', 'length')),
        gptCompletionResponse(gptCompletionBody()),
    ], $this->history)->completeChat($this->messages);

    expect(fn () => $completer->getArray())->toThrow(InvalidStructuredResponseException::class);
    expect($this->history)->toHaveCount(2);
});

it('keeps legacy text streaming without requiring a successful structured finish reason', function () {
    $completer = gptCompleterTransport([
        gptStreamResponse([
            gptStreamChunk(['role' => 'assistant', 'content' => ' partial text ']),
            gptStreamChunk([], 'length'),
        ]),
    ], $this->history)->useStreaming()->completeChat($this->messages);

    expect($completer->getString())->toBe('partial text')
        ->and($this->history)->toHaveCount(1)
        ->and($this->history[0]['options']['stream'])->toBeTrue()
        ->and($this->history[0]['options']['read_timeout'])->toBe(GptCompleter::answerTimeout(4096));
    expect(fn () => $completer->getArray())->toThrow(InvalidStructuredResponseException::class);
});

it('does not compound provider retries with another generation for invalid schema JSON', function () {
    $completer = gptCompleterTransport([
        new Response(400, ['Content-Type' => 'application/json'], json_encode([
            'error' => ['message' => 'private provider error sentinel', 'type' => 'invalid_request_error', 'code' => 'test'],
        ], JSON_THROW_ON_ERROR)),
        gptCompletionResponse(gptCompletionBody('{"operations":[')),
        gptCompletionResponse(gptCompletionBody()),
    ], $this->history)->setJsonSchema($this->schema)->completeChat($this->messages);

    expect(fn () => $completer->getArray())->toThrow(InvalidStructuredResponseException::class);
    expect($this->history)->toHaveCount(2)
        ->and($this->logger->records)->toHaveCount(1)
        ->and(json_encode($this->logger->records, JSON_THROW_ON_ERROR))
        ->not->toContain('private provider error sentinel', 'private prompt sentinel', 'test-key', '{"operations":[');
});

it('retries a transport failure that never reached the provider', function () {
    $completer = gptCompleterTransport([
        new ConnectException('Connection timed out', new Request('POST', 'https://api.openai.com/v1/chat/completions')),
        gptCompletionResponse(gptCompletionBody()),
    ], $this->history)->setJsonSchema($this->schema)->completeChat($this->messages);

    expect($completer->getArray())->toBe(['operations' => []])
        ->and($this->history)->toHaveCount(2);
});

it('does not retry a transport failure the provider already answered', function () {
    $completer = gptCompleterTransport([
        new RequestException(
            'Malformed response',
            new Request('POST', 'https://api.openai.com/v1/chat/completions'),
            new Response(200, [], 'not json'),
        ),
        gptCompletionResponse(gptCompletionBody()),
    ], $this->history)->setJsonSchema($this->schema);

    expect(fn () => $completer->completeChat($this->messages))->toThrow(TransporterException::class);
    expect($this->history)->toHaveCount(1);
});

/**
 * A structured answer can stop for reasons that have nothing in common: a
 * token ceiling is cured by raising the ceiling, a content filter never will
 * be, and a stream that ends with no reason at all never reached the
 * provider's verdict. They used to share one message, so production could
 * count these failures but not act on them.
 */
it('names why a structured completion stopped and carries the numbers that decide the fix', function (?string $finishReason, string $expected) {
    $completer = gptCompleterTransport([
        gptCompletionResponse(gptCompletionBody('{"operations":[]}', $finishReason)),
    ], $this->history)->setJsonSchema($this->schema);

    try {
        $completer->completeChat($this->messages, 1234);
        $this->fail('Expected an incomplete structured response to be rejected.');
    } catch (InvalidStructuredResponseException $exception) {
        expect($exception->getMessage())->toBe($expected)
            ->and($exception->finishReason)->toBe($finishReason)
            ->and($exception->outputTokens)->toBe(8)
            ->and($exception->maxTokens)->toBe(1234)
            ->and($exception->context())->toBe([
                'finish_reason' => $finishReason,
                'completion_used' => 8,
                'completion_limit' => 1234,
                'prompt_used' => 12,
                'answer_chars' => 17,
            ]);
    }
})->with([
    'ceiling' => ['length', 'OpenAI structured response hit its token ceiling before finishing.'],
    'filtered' => ['content_filter', 'OpenAI structured response was stopped by the content filter.'],
    'unknown reason' => ['tool_calls', 'OpenAI structured response did not finish successfully.'],
]);

it('reports a structured completion that never announced a reason as exactly that', function () {
    $completer = gptCompleterTransport([
        gptCompletionResponse(gptCompletionBody('{"operations":[]}', null)),
    ], $this->history)->setJsonSchema($this->schema);

    try {
        $completer->completeChat($this->messages, 1234);
        $this->fail('Expected an incomplete structured response to be rejected.');
    } catch (InvalidStructuredResponseException $exception) {
        expect($exception->getMessage())->toBe('OpenAI structured response ended without a completion signal.')
            ->and($exception->finishReason)->toBeNull()
            // A reason the provider never sent must not be invented in the
            // context either, or the log would assert something untrue.
            ->and($exception->context())->toBe(['completion_used' => 8, 'completion_limit' => 1234, 'prompt_used' => 12]);
    }
});

it('says when a cut-off answer spent its whole ceiling reasoning and never began', function () {
    // Completion 578 (FORMY-PHP-3J): 11,248 of 11,248 tokens reasoning, no
    // answer. Without the split, that and an answer that ran long look the
    // same in a log, and want opposite cures.
    $body = gptCompletionBody('', 'length');
    $body['usage'] = [
        'prompt_tokens' => 33_790,
        'completion_tokens' => 11_248,
        'total_tokens' => 45_038,
        'completion_tokens_details' => ['reasoning_tokens' => 11_248],
    ];
    $completer = gptCompleterTransport([gptCompletionResponse($body)], $this->history)->setJsonSchema($this->schema);

    try {
        $completer->completeChat($this->messages, 11_248);
        $this->fail('Expected an incomplete structured response to be rejected.');
    } catch (InvalidStructuredResponseException $exception) {
        expect($exception->exhaustedByReasoning())->toBeTrue()
            ->and($completer->getReasoningTokens())->toBe(11_248)
            ->and($exception->context())->toBe([
                'finish_reason' => 'length',
                'completion_used' => 11_248,
                'completion_limit' => 11_248,
                'reasoning_used' => 11_248,
                'prompt_used' => 33_790,
                'answer_chars' => 0,
            ])
            // Sentry scrubs any field whose name contains "token".
            ->and(array_filter(array_keys($exception->context()), fn (string $key) => str_contains($key, 'token')))->toBe([]);
    }
});

it('carries the ceiling diagnosis out of a streamed answer too', function () {
    $completer = gptCompleterTransport([
        gptStreamResponse([gptStreamChunk(['content' => '{"operations":[]}'], 'length')]),
    ], $this->history)->setJsonSchema($this->schema)->useStreaming();

    try {
        $completer->completeChat($this->messages, 4321);
        $this->fail('Expected an incomplete streamed structured response to be rejected.');
    } catch (InvalidStructuredResponseException $exception) {
        expect($exception->getMessage())->toBe('OpenAI structured response hit its token ceiling before finishing.')
            ->and($exception->finishReason)->toBe('length')
            ->and($exception->maxTokens)->toBe(4321);
    }
});

it('waits out a rate limit for as long as the provider asks and then succeeds', function () {
    $completer = gptCompleterTransport([
        new Response(429, ['Content-Type' => 'application/json', 'retry-after-ms' => '0'], json_encode([
            'error' => ['message' => 'Rate limit reached', 'type' => 'tokens', 'code' => 'rate_limit_exceeded'],
        ], JSON_THROW_ON_ERROR)),
        new Response(429, ['Content-Type' => 'application/json', 'x-ratelimit-reset-tokens' => '0ms'], json_encode([
            'error' => ['message' => 'Rate limit reached', 'type' => 'tokens', 'code' => 'rate_limit_exceeded'],
        ], JSON_THROW_ON_ERROR)),
        gptCompletionResponse(gptCompletionBody()),
    ], $this->history)->setJsonSchema($this->schema)->completeChat($this->messages);

    // Beyond the completer's two attempts: a rate limit always clears.
    expect($completer->getArray())->toBe(['operations' => []])
        ->and($this->history)->toHaveCount(3)
        ->and(collect($this->logger->records)->pluck('context.status')->all())->toBe([429, 429]);
});

it('does not wait for an account that is out of credit', function () {
    $completer = gptCompleterTransport([
        new Response(429, ['Content-Type' => 'application/json'], json_encode([
            'error' => ['message' => 'You exceeded your current quota', 'type' => 'insufficient_quota', 'code' => 'insufficient_quota'],
        ], JSON_THROW_ON_ERROR)),
        gptCompletionResponse(gptCompletionBody()),
    ], $this->history)->setJsonSchema($this->schema);

    expect(fn () => $completer->completeChat($this->messages))->toThrow(\OpenAI\Exceptions\RateLimitException::class);
    expect($this->history)->toHaveCount(1);
});

it('does not try again for an account the provider will not serve', function (int $status, array $error, string $thrown) {
    $completer = gptCompleterTransport([
        new Response($status, ['Content-Type' => 'application/json'], json_encode(['error' => $error], JSON_THROW_ON_ERROR)),
        gptCompletionResponse(gptCompletionBody()),
    ], $this->history)->setJsonSchema($this->schema);

    expect(fn () => $completer->completeChat($this->messages))->toThrow($thrown);
    expect($this->history)->toHaveCount(1);
})->with([
    'spend limit' => [429, ['message' => 'limit', 'type' => 'insufficient_quota', 'code' => 'organization_spend_limit_exceeded'], \OpenAI\Exceptions\RateLimitException::class],
    'revoked key' => [401, ['message' => 'Incorrect API key provided', 'type' => 'invalid_request_error', 'code' => 'invalid_api_key'], \OpenAI\Exceptions\ErrorException::class],
]);

it('retries a provider outage and then gives up with the provider error', function () {
    $completer = gptCompleterTransport([
        new Response(503, ['Content-Type' => 'application/json'], '{"error":{"message":"overloaded","type":"server_error","code":null}}'),
        gptCompletionResponse(gptCompletionBody()),
    ], $this->history)->setJsonSchema($this->schema)->completeChat($this->messages);

    expect($completer->getArray())->toBe(['operations' => []])
        ->and($this->history)->toHaveCount(2);

    $failing = gptCompleterTransport([
        new Response(500, ['Content-Type' => 'application/json'], '{"error":{"message":"boom","type":"server_error","code":null}}'),
        new Response(502, ['Content-Type' => 'application/json'], '{"error":{"message":"boom","type":"server_error","code":null}}'),
        new Response(504, ['Content-Type' => 'application/json'], '{"error":{"message":"boom","type":"server_error","code":null}}'),
        gptCompletionResponse(gptCompletionBody()),
    ], $this->history)->setJsonSchema($this->schema);

    // The test completer allows three attempts; an outage gets no more than that.
    expect(fn () => $failing->completeChat($this->messages))->toThrow(\OpenAI\Exceptions\ServerException::class);
});

it('answers several completions at once through the same completer code', function () {
    $history = [];
    $tasks = [];

    foreach (['one', 'two', 'three'] as $name) {
        $tasks[$name] = function () use ($name, &$history) {
            return gptCompleterTransport(
                [gptCompletionResponse(gptCompletionBody(json_encode(['operations' => [['name' => $name]]])))],
                $history,
            )->setJsonSchema($this->schema)->completeChat($this->messages)->getArray();
        };
    }

    $results = \App\Service\OpenAi\ConcurrentRequests::run($tasks);

    expect(array_map(fn ($result) => $result['value'], $results))->toBe([
        'one' => ['operations' => [['name' => 'one']]],
        'two' => ['operations' => [['name' => 'two']]],
        'three' => ['operations' => [['name' => 'three']]],
    ])->and($history)->toHaveCount(3);
});

it('waits for a long answer as long as writing its budget takes', function (?int $maxTokens, int $timeout) {
    $completer = gptCompleterTransport([gptCompletionResponse(gptCompletionBody())], $this->history, 'gpt-6.1-sol')
        ->setJsonSchema($this->schema)
        ->setReasoningEffort('low');

    $completer->completeChat($this->messages, $maxTokens);

    expect($completer->requestTimeout())->toBe($timeout)
        ->and($this->history[0]['options']['timeout'])->toBe($timeout)
        ->and($this->history[0]['options']['connect_timeout'])->toBe(10);
})->with([
    'no ceiling' => [null, 90],
    'a short answer' => [2_000, 90],
    'a formula' => [6_000, 150],
    'new fields' => [8_000, 190],
    'a whole form' => [16_000, 300],
    'a huge chat turn' => [38_000, 300],
]);

it('lets a caller that sized its own wait keep it', function () {
    $completer = gptCompleterTransport([gptCompletionResponse(gptCompletionBody())], $this->history, 'gpt-6.1-sol')
        ->setJsonSchema($this->schema)
        ->setMinimumRequestTimeout(120);

    $completer->completeChat($this->messages, 16_000);

    expect($completer->requestTimeout())->toBe(120)
        ->and($this->history[0]['options']['timeout'])->toBe(120);
});

it('sizes the answer wait from the completion budget alone', function (mixed $maxTokens, int $seconds) {
    expect(GptCompleter::answerTimeout($maxTokens))->toBe($seconds);
})->with([
    'none' => [null, 0],
    'zero' => [0, 0],
    'not a number' => ['16000', 0],
    'small' => [500, 40],
    'large' => [12_000, 270],
    'past the cap' => [1_000_000, GptCompleter::ANSWER_MAX_TIMEOUT],
]);

it('sends GPT-6.1 Sol requests on the wire at the Standard tier without temperature or cache writes', function () {
    $completer = gptCompleterTransport([gptCompletionResponse(gptCompletionBody())], $this->history, 'gpt-6.1-sol')
        ->setJsonSchema($this->schema)
        ->setReasoningEffort('low');

    $completer->completeChat($this->messages, 8_000, 0.7);

    $payload = json_decode((string) $this->history[0]['request']->getBody(), true, flags: JSON_THROW_ON_ERROR);
    expect($payload['model'])->toBe('gpt-6.1-sol')
        ->and($payload['max_completion_tokens'])->toBe(8_000)
        ->and($payload['reasoning_effort'])->toBe('low')
        ->and($payload['service_tier'])->toBe('default')
        ->and($payload['prompt_cache_options'])->toBe(['mode' => 'explicit'])
        ->and($payload)->not->toHaveKey('temperature')
        ->and($payload)->not->toHaveKey('max_tokens')
        ->and($completer->getArray())->toBe(['operations' => []]);
});

it('sends on a connection of its own when asked, never one already open', function () {
    $history = [];
    $completer = gptCompleterTransport([gptCompletionResponse(gptCompletionBody('first')), gptCompletionResponse(gptCompletionBody('again'))], $history);

    $completer->completeChat([['role' => 'user', 'content' => 'hi']], 100, 0.0);
    expect($completer->usesFreshConnection())->toBeFalse()
        ->and($history[0]['options'])->not->toHaveKey('curl');

    $completer->useFreshConnection()->completeChat([['role' => 'user', 'content' => 'hi']], 100, 0.0);
    expect($completer->usesFreshConnection())->toBeTrue()
        ->and($completer->getString())->toBe('again')
        ->and($history[1]['options']['curl'])->toBe([CURLOPT_FRESH_CONNECT => true, CURLOPT_FORBID_REUSE => true]);
});
