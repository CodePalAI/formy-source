<?php

namespace App\Service\AI\Prompts;

use App\Service\OpenAi\GptCompleter;
use App\Service\OpenAi\InvalidStructuredResponseException;
use Illuminate\Support\Facades\Log;
use ReflectionClass;
use ReflectionProperty;

abstract class Prompt
{
    protected GptCompleter $completer;

    /**
     * Blueprint paths whose untranslated copy the Hebrew guard dropped during
     * the most recent `processOutput()`. The guard repairs what the product has
     * a Hebrew default for rather than failing the generation over it, and the
     * dispatching job logs whatever went — reporting from here would mean
     * reaching for a facade in code that unit tests run without an application.
     *
     * @var array<int, string>
     */
    protected array $droppedCopy = [];

    /**
     * Blueprint paths whose untranslated copy the guard kept, because there is
     * no Hebrew default to put in its place and a proper noun is not a defect.
     * Reported for the same reason as `droppedCopy` and from the same place.
     *
     * @var array<int, string>
     */
    protected array $untranslatedCopy = [];

    /**
     * @return array<int, string>
     */
    public function droppedCopy(): array
    {
        return $this->droppedCopy;
    }

    /**
     * @return array<int, string>
     */
    public function untranslatedCopy(): array
    {
        return $this->untranslatedCopy;
    }

    protected ?array $jsonSchema = null;

    protected ?float $temperature = 0.7;

    protected ?int $maxTokens = 4096;

    /**
     * The model behind every generative feature an author uses: building a
     * form, editing it in conversation, adding fields, logic and formulas, and
     * reading an uploaded document.
     *
     * One model for all of them, so an author meets the same assistant on
     * every path and a change of model is a change of one line. GPT-6.1 Sol,
     * on the Standard tier (see `GptCompleter::SERVICE_TIER`). It always
     * reasons - `low` is its floor - so a prompt on it states its effort and
     * budgets for the thinking; see `LOW_EFFORT_REASONING_TOKENS`.
     */
    public const AUTHORING_MODEL = 'gpt-6.1-sol';

    /**
     * For internal tools that are not worth the authoring model's price or its
     * latency: generating template metadata for the gallery.
     */
    public const INTERNAL_MODEL = 'gpt-5.4-mini';

    /**
     * Room to think at `low` effort, on top of a prompt's answer budget.
     *
     * `max_completion_tokens` caps reasoning and answer together. A prompt sized
     * for its answer alone loses the end of that answer to deliberation, and a
     * structured reply cut off at the limit is refused rather than repaired, so
     * the author is told the request failed.
     */
    public const LOW_EFFORT_REASONING_TOKENS = 4_000;

    /**
     * Inherited by every customer-facing prompt. The ones that are not - the
     * spam checks, template metadata - name a cheaper model themselves.
     */
    protected string $model = self::AUTHORING_MODEL;

    /**
     * How hard the model thinks before answering, when it is one that reasons.
     *
     * Null leaves the provider default in place, which is right for the short,
     * shaped prompts — a spam check does not need deliberation. That default
     * is the model's, not "off": `none` on gpt-5.4, `medium` on the authoring
     * model, which cannot go below `low`. So a prompt on the authoring model
     * states its effort. A prompt that has to read a whole form and decide
     * what to change says so explicitly too, because the setting is also a
     * claim on `maxTokens`: reasoning is billed against the same ceiling as
     * the answer, so a prompt that reasons has to budget for both. See
     * `FormChatEditPrompt::resolveMaxTokens()`.
     */
    protected ?string $reasoningEffort = null;

    protected bool $useStreaming = false;

    /**
     * Static method to create and execute a prompt in one step
     *
     * @param array $args Arguments to pass to the prompt constructor
     * @return mixed The result of executing the prompt
     */
    public static function run(...$args): mixed
    {
        $reflection = new ReflectionClass(static::class);
        $instance = $reflection->newInstanceArgs($args);
        return $instance->execute();
    }

    public function __construct()
    {
        $this->completer = new GptCompleter($this->model);
    }

    protected function initialize(): void
    {
        // Names the call in the usage log by the prompt that made it, never by
        // anything it says.
        $this->completer->setPurpose(static::class);

        if ($this->jsonSchema) {
            $this->completer->setJsonSchema($this->jsonSchema);
        }

        if ($this->getSystemMessage()) {
            $this->completer->setSystemMessage($this->getSystemMessage());
        }

        if ($this->useStreaming) {
            $this->completer->useStreaming();
        }

        if ($this->reasoningEffort !== null) {
            $this->completer->setReasoningEffort($this->reasoningEffort);
        }
    }

    /**
     * Override this method to set a custom system message
     */
    protected function getSystemMessage(): ?string
    {
        return null;
    }

    /**
     * Must return the prompt template with placeholders
     */
    abstract protected function getPromptTemplate(): string;

    public function getCompleter(): GptCompleter
    {
        return $this->completer;
    }

    /** Length of the prompt the last `execute()` sent, for a caller that reports failures itself. */
    protected ?int $promptChars = null;

    public function execute(): mixed
    {
        $this->initialize();
        $prompt = $this->buildPrompt();
        $this->promptChars = mb_strlen($prompt);

        try {
            $this->completer->completeChat(
                [['role' => 'user', 'content' => $this->userMessageContent($prompt)]],
                $this->maxTokens,
                $this->temperature
            );

            return $this->jsonSchema ? $this->completer->getArray() : $this->completer->getString();
        } catch (\Exception $e) {
            if ($this->reportsFailure($e)) {
                Log::error('Error while executing prompt', array_merge([
                    'exception_class' => $e::class,
                    'model' => $this->model,
                    'prompt_chars' => $this->promptChars,
                    'structured_output' => $this->jsonSchema !== null,
                    // Not `max_tokens`: Sentry scrubs any key containing "token".
                    'completion_limit' => $this->maxTokens,
                ], $e instanceof InvalidStructuredResponseException ? $e->context() : []));
            }
            throw $e;
        }
    }

    /**
     * Whether a failed call is logged as an error here. A prompt that recovers
     * from a failure itself - a document part read on from where its answer
     * was cut off - says so, and reports it its own way.
     */
    protected function reportsFailure(\Exception $exception): bool
    {
        return true;
    }

    /**
     * The user turn's content: a plain string here, an array of parts for a
     * prompt that carries files.
     *
     * A hook rather than a second `execute()` in every multimodal subclass,
     * because everything around the call — structured output, the refusal
     * handling, the logging above — is identical whether or not there are
     * attachments. Only the shape of `content` differs.
     */
    protected function userMessageContent(string $prompt): string|array
    {
        return $prompt;
    }

    protected function buildPrompt(): string
    {
        $template = $this->getPromptTemplate();
        $variables = $this->getPromptVariables();

        return strtr($template, $variables);
    }

    protected function getPromptVariables(): array
    {
        $variables = [];
        $reflection = new ReflectionClass($this);

        foreach ($reflection->getProperties(ReflectionProperty::IS_PUBLIC) as $property) {
            $name = $property->getName();
            $value = $property->getValue($this);

            if (is_scalar($value)) {
                $variables['{' . $name . '}'] = (string) $value;
            }
        }

        return $variables;
    }

    public function setTemperature(float $temperature): self
    {
        $this->temperature = $temperature;
        return $this;
    }

    public function setMaxTokens(int $maxTokens): static
    {
        $this->maxTokens = $maxTokens;
        return $this;
    }

    public function setGptCompleter(GptCompleter $completer): self
    {
        $this->completer = $completer;
        return $this;
    }

    /**
     * Run this prompt on a model other than the one it declares.
     *
     * Rebuilds the completer, which takes its model at construction. Call it
     * before `execute()`; schema, system message and effort are handed to the
     * completer then.
     */
    public function useModel(string $model): static
    {
        $this->model = $model;
        $this->completer = new GptCompleter($model);

        return $this;
    }

    public function useStreaming(): self
    {
        $this->useStreaming = true;
        return $this;
    }

    public function setReasoningEffort(?string $effort): static
    {
        $this->reasoningEffort = $effort;
        return $this;
    }
}
