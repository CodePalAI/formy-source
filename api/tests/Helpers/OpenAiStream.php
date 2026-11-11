<?php

namespace Tests\Helpers;

/**
 * A chat completion as OpenAI streams it when the request sets
 * `stream_options.include_usage`, which every streamed call from
 * GptCompleter does:
 *
 * - a first chunk with the role and empty content,
 * - the content in several deltas, never splitting a character,
 * - a finish chunk with an empty delta and the finish reason,
 * - then one chunk with NO choices (`"choices": []`) that carries the usage,
 * - and `data: [DONE]`.
 *
 * Every chunk before the last says `"usage": null`, as OpenAI's do.
 */
final class OpenAiStream
{
    /** @var array<string, mixed> */
    public const USAGE = [
        'prompt_tokens' => 1_200,
        'completion_tokens' => 300,
        'total_tokens' => 1_500,
        'prompt_tokens_details' => ['cached_tokens' => 0, 'audio_tokens' => 0],
        'completion_tokens_details' => ['reasoning_tokens' => 100, 'audio_tokens' => 0, 'accepted_prediction_tokens' => 0, 'rejected_prediction_tokens' => 0],
    ];

    /**
     * @param  array<string, mixed>  $usage
     */
    public static function body(string $content, string $model = 'gpt-5.4', string $finishReason = 'stop', array $usage = self::USAGE): string
    {
        $chunk = static fn (array $choices, ?array $usage = null): array => [
            'id' => 'chatcmpl-scripted',
            'object' => 'chat.completion.chunk',
            'created' => 1,
            'model' => $model,
            'system_fingerprint' => 'fp_scripted',
            'choices' => $choices,
            'usage' => $usage,
        ];

        $chunks = [$chunk([['index' => 0, 'delta' => ['role' => 'assistant', 'content' => '', 'refusal' => null], 'finish_reason' => null]])];
        foreach (self::pieces($content) as $piece) {
            $chunks[] = $chunk([['index' => 0, 'delta' => ['content' => $piece], 'finish_reason' => null]]);
        }
        $chunks[] = $chunk([['index' => 0, 'delta' => new \stdClass(), 'finish_reason' => $finishReason]]);
        $chunks[] = $chunk([], $usage);

        return implode('', array_map(
            static fn (array $data): string => 'data: ' . json_encode($data, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR) . "\n\n",
            $chunks,
        )) . "data: [DONE]\n\n";
    }

    /**
     * The decoded `data:` payloads of a body, in order, without `[DONE]`.
     *
     * @return list<array<string, mixed>>
     */
    public static function chunks(string $body): array
    {
        preg_match_all('/^data: (.+)$/m', $body, $lines);

        return array_values(array_map(
            static fn (string $data): array => json_decode($data, true, flags: JSON_THROW_ON_ERROR),
            array_filter($lines[1], static fn (string $data): bool => trim($data) !== '[DONE]'),
        ));
    }

    /**
     * Up to four pieces, split on characters, not bytes: a delta never ends
     * inside a Hebrew letter.
     *
     * @return list<string>
     */
    private static function pieces(string $content): array
    {
        $characters = mb_str_split($content);
        if ($characters === []) {
            return [];
        }

        return array_map(
            static fn (array $piece): string => implode('', $piece),
            array_chunk($characters, max(1, (int) ceil(count($characters) / 4))),
        );
    }
}
