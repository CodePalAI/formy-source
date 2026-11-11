<?php

namespace Tests\Helpers;

use App\Models\Studio\StudioWorkspaceAccess;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Studio\StudioCompleterFactory;
use App\Service\OpenAi\GptCompleter;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;

/**
 * Fakes for the Document Studio's two outside dependencies: the docs engine
 * (`Http::fake`, shaped like services/docs-engine/README.md) and OpenAI (a
 * {@see ScriptedCompleter} per prompt, answered by the test).
 */
final class StudioFakes
{
    public const ENGINE = 'http://docs-engine.test';

    /** @var array<string, mixed> The engine's current answers; later `engine()` calls replace entries. */
    private static array $endpoints = [];

    private static ?object $fakedFor = null;

    public static function configure(): void
    {
        self::$endpoints = [];
        self::$fakedFor = null;

        config([
            'services.docs_engine.url' => self::ENGINE,
            'services.docs_engine.retries' => 0,
            'services.docs_engine.retry_sleep_ms' => 0,
            'services.docs_engine.transport' => 'inline',
            'services.openai.api_key' => 'test-key',
            'studio.plan.compile_mode' => 'queue',
        ]);
    }

    public static function grant(Workspace $workspace): void
    {
        StudioWorkspaceAccess::query()->updateOrCreate(['workspace_id' => $workspace->id], ['enabled_at' => now()]);
    }

    /** The demo organisation's profile (resources/studio/profiles/btl.json), as B sets it on its workspaces. */
    public static function btlProfile(Workspace $workspace): void
    {
        app(\App\Service\Studio\StudioProfile::class)->put($workspace, json_decode((string) file_get_contents(resource_path('studio/profiles/btl.json')), true));
    }

    /** A member with a studio-enabled workspace, logged in. */
    public static function actingMember(?User $user = null): array
    {
        $test = test();
        $user ??= $test->createUser();
        $workspace = $test->createUserWorkspace($user);
        self::grant($workspace);
        $test->actingAsUser($user);

        return [$user, $workspace];
    }

    /**
     * @return array<string, mixed>
     */
    public static function inspect(array $overrides = []): array
    {
        return array_replace_recursive([
            'engine_version' => '0.1.0',
            'format' => 'pdf',
            'page_count' => 2,
            'page_sizes' => [['width' => 595.3, 'height' => 841.9, 'name' => 'A4'], ['width' => 595.3, 'height' => 841.9, 'name' => 'A4']],
            'page_size' => 'A4',
            'producer' => 'Microsoft® Word LTSC',
            'tagged' => true,
            'fonts' => [['name' => 'Arial', 'subset' => true, 'embedded' => true]],
            'language' => 'he',
            'form_code' => '972',
            'version_label' => '04.2026',
            'title_guess' => 'בקשה לקבלת מענק',
            'text_excerpt' => "המוסד לביטוח לאומי\nבקשה לקבלת מענק",
            'text' => "המוסד לביטוח לאומי\nבקשה לקבלת מענק. יש להגיש למוסד לביטוח לאומי. אם המוסד יפקיד את הכסף לחשבון.\nלפי חוק הביטוח הלאומי. פקס 02-6709000. בל/972 (04.2026)",
            'health' => [
                'old_name' => 2,
                'old_name_variants' => ['המוסד לביטוח לאומי' => 1, 'למוסד לביטוח לאומי' => 1],
                'short_refs' => 1,
                'cross_line_hits' => 0,
                'fax' => 1,
                'whatsapp' => 0,
                'fax_without_whatsapp' => true,
                'has_gender_note' => false,
                'version_year' => 2026,
                'outdated_year' => false,
                'old_logo' => true,
                'new_logo' => false,
                'untagged' => false,
            ],
            'thumbnail_b64' => base64_encode(self::png()),
        ], $overrides);
    }

    /**
     * Fake every engine endpoint. Each entry may be an array (the JSON body),
     * a callable receiving the request, or an `Http::response()`.
     *
     * @param  array<string, mixed>  $endpoints  'healthz' | 'inspect' | 'concordance' | 'match' | 'apply' | 'render' | 'generate' | 'convert' | 'forecast'
     */
    public static function engine(array $endpoints = []): void
    {
        $defaults = [
            'inspect' => fn () => self::inspect(),
            'concordance' => fn () => Http::response(['engine_version' => '0.1.0', 'error' => ['code' => 'not_implemented', 'message' => 'not yet', 'message_he' => 'עוד לא', 'status' => 501]], 501),
            'match' => fn () => ['engine_version' => '0.1.0', 'matches' => [], 'protected' => []],
            'apply' => fn () => ['engine_version' => '0.1.0', 'changed' => false, 'ops' => [], 'qa' => ['grade' => 'green', 'checks' => [], 'reasons_he' => []], 'previews' => []],
            'render' => fn (Request $request) => [
                'engine_version' => '0.1.0',
                'page_count' => count($request['pages'] ?? [1]),
                'pages' => array_map(fn (int $page) => ['page' => $page, 'width' => 910, 'height' => 1287, 'png_b64' => base64_encode(self::png())], $request['pages'] ?? [1]),
            ],
            'generate' => fn () => Http::response(['error' => ['code' => 'not_implemented']], 501),
            'convert' => fn () => Http::response(['error' => ['code' => 'not_implemented']], 501),
            'forecast' => fn (Request $request) => self::forecast($request),
        ];

        self::$endpoints = array_merge(self::$endpoints === [] ? $defaults : self::$endpoints, $endpoints);

        // One fake per application: Http::fake() stacks callbacks and the
        // first one answers, so later calls only swap the answers it reads.
        if (self::$fakedFor === app()) {
            return;
        }
        self::$fakedFor = app();

        Http::fake(function (Request $request) {
            if (! str_starts_with($request->url(), self::ENGINE)) {
                return null;
            }

            $endpoints = self::$endpoints;

            $path = trim((string) parse_url($request->url(), PHP_URL_PATH), '/');
            $name = $path === 'healthz' ? 'healthz' : str_replace('v1/', '', $path);
            $handler = $endpoints[$name] ?? null;

            // Its version, unless a test gives its own answer: a body, or a failure (`Http::failedConnection()`).
            if ($name === 'healthz' && ($handler === null || is_array($handler))) {
                return Http::response($handler ?? ['status' => 'ok', 'engine_version' => '0.1.0']);
            }

            if ($handler === null) {
                return Http::response(['error' => ['code' => 'not_found']], 404);
            }

            $result = is_callable($handler) ? $handler($request) : $handler;

            return is_array($result) ? Http::response($result) : $result;
        });
    }

    /**
     * An engine forecast: every input graded by the callback (input => grade
     * and codes), green with no codes by default.
     *
     * @param  (callable(array<string, mixed>): array{0: string, 1?: list<string>})|null  $grade
     * @return array<string, mixed>
     */
    public static function forecast(Request $request, ?callable $grade = null): array
    {
        $results = array_map(static function (array $input) use ($grade) {
            [$value, $codes] = ($grade ?? static fn () => ['green', []])($input) + [1 => []];

            return ['id' => $input['id'], 'format' => 'pdf', 'grade' => $value, 'reason_codes' => $codes, 'note_codes' => [], 'ops' => 1, 'skipped_requested' => 0, 'seconds' => 0.1];
        }, (array) ($request['inputs'] ?? []));

        return ['engine_version' => '0.5.0', 'results' => $results, 'summary' => array_count_values(array_column($results, 'grade')), 'documents' => count($results)];
    }

    /**
     * Route every studio prompt to a scripted completer. The script gets the
     * completer (its schema tells the prompts apart) and returns the answer.
     *
     * @param  callable(ScriptedCompleter): array  $script
     * @return \ArrayObject<int, ScriptedCompleter>  every completer made, in order
     */
    public static function llm(callable $script): \ArrayObject
    {
        $made = new \ArrayObject();

        app()->instance(StudioCompleterFactory::class, new class ($script, $made) extends StudioCompleterFactory {
            public function __construct(private $script, private \ArrayObject $made)
            {
            }

            public function make(string $model): GptCompleter
            {
                $completer = new ScriptedCompleter($this->script, $model);
                $this->made->append($completer);

                return $completer;
            }
        });

        return $made;
    }

    /** True when this completer was asked to understand a chat request (call 1). */
    public static function isUnderstand(ScriptedCompleter $call): bool
    {
        return isset($call->schema['properties']['ops'], $call->schema['properties']['intent']);
    }

    /** True when this completer was asked to compile a change from the candidate table (call 2). */
    public static function isCompileChange(ScriptedCompleter $call): bool
    {
        return isset($call->schema['properties']['evidence_ids']);
    }

    /** A call-1 answer: the intent and its parts, everything else empty. */
    public static function understood(string $intent, array $fields = [], string $title = 'שיחה'): array
    {
        return array_merge(['intent' => $intent, 'title_he' => $title, 'search' => [], 'query' => null, 'ops' => [], 'scope' => null, 'clarify' => null, 'unsupported' => null], $fields);
    }

    /** A DSL query with every filter at rest. */
    public static function dsl(array $fields = [], array $filters = []): array
    {
        return array_merge(['all' => [], 'any' => [], 'variants_of' => null, 'filters' => array_merge([
            'folders' => [], 'form_codes' => [], 'language' => null, 'doc_type' => [], 'tagged' => null, 'has_old_logo' => null, 'version_year_lte' => null, 'version_year_gte' => null,
        ], $filters)], $fields);
    }

    /** One phrase for a DSL or a search, with its options. */
    public static function phrase(string $phrase, ?string $morphology = 'he_prefixes', ?bool $digits = null): array
    {
        return ['phrase' => $phrase, 'morphology' => $morphology, 'digits_flexible' => $digits];
    }

    /** A call-2 answer. */
    public static function compiled(array $rules, ?array $clarify = null, array $assumptions = []): array
    {
        return ['evidence_ids' => [], 'rules' => $rules, 'clarify' => $clarify, 'unsupported' => [], 'questions_he' => [], 'assumptions_he' => $assumptions];
    }

    /** True when this completer was asked to compile a plan. */
    public static function isPlan(ScriptedCompleter $call): bool
    {
        return isset($call->schema['properties']['rules']);
    }

    /** True when this completer was asked for a change's names in Arabic, read off the forms. */
    public static function isArabicLookup(ScriptedCompleter $call): bool
    {
        return isset($call->schema['properties']['names']['items']['properties']['find_ar']);
    }

    /**
     * A disambiguation answer: every occurrence id in the prompt, classified
     * by the given callback (id, context text) => [decision, class, confidence].
     */
    public static function disambiguate(ScriptedCompleter $call, ?callable $classify = null): array
    {
        preg_match_all('/<occurrence id="([^"]+)" pattern="[^"]*">([^<]*)<\/occurrence>/u', $call->userText(), $matches, PREG_SET_ORDER);

        return ['decisions' => array_map(function (array $match) use ($classify) {
            [$decision, $class, $confidence] = $classify !== null
                ? $classify($match[1], $match[2])
                : ['replace', 'brand_reference', 0.9];

            return [
                'id' => $match[1],
                'decision' => $decision,
                'context_class' => $class,
                'confidence' => $confidence,
                'reason_he' => 'הסבר קצר',
            ];
        }, $matches)];
    }

    /** The sentence around the ⟦match⟧ in a disambiguation context line. */
    public static function sentence(string $context): string
    {
        $open = mb_strpos($context, '⟦');
        $close = mb_strpos($context, '⟧');
        if ($open === false || $close === false) {
            return $context;
        }

        $before = mb_substr($context, 0, $open);
        $after = mb_substr($context, $close + 1);
        $start = mb_strrpos($before, '.');
        $end = mb_strpos($after, '.');

        return ($start === false ? $before : mb_substr($before, $start + 1))
            . mb_substr($context, $open, $close - $open + 1)
            . ($end === false ? $after : mb_substr($after, 0, $end));
    }

    /**
     * The plan a model might compile for the BTL rename + logo request.
     *
     * @return array<string, mixed>
     */
    public static function planAnswer(): array
    {
        $rule = fn (array $fields) => array_merge([
            'id' => 'r1', 'type' => 'rename_entity', 'enabled' => true, 'summary_he' => '', 'language' => 'he',
            'find' => null, 'replace' => null, 'morphology' => null, 'extra_variants' => [], 'exceptions' => [],
            'ambiguous' => [], 'asset' => null, 'match' => null, 'text' => null, 'placement' => null, 'style' => null,
            'skip_if_present' => null, 'value' => null, 'only_if_changed' => null, 'note_he' => null,
        ], $fields);

        return [
            'summary_he' => 'החלפת שם הארגון והלוגו',
            'rules' => [
                $rule([
                    'id' => 'r1', 'find' => 'המוסד לביטוח לאומי', 'replace' => 'הביטוח הלאומי', 'morphology' => 'he_definite_np',
                    'summary_he' => 'החלפת השם הישן בשם החדש',
                    'extra_variants' => ['המוסד לביטוח הלאומי'],
                    'exceptions' => ['חוק הביטוח הלאומי'],
                    'ambiguous' => [['pattern' => 'המוסד', 'morphology' => 'he_definite_np', 'note_he' => 'התייחסות מקוצרת']],
                ]),
                $rule(['id' => 'r2', 'type' => 'replace_logo', 'asset' => 'studio_asset:new_logo', 'match' => 'header_logo', 'summary_he' => 'החלפת הלוגו']),
                $rule(['id' => 'r3', 'type' => 'rename_entity', 'language' => 'ar', 'find' => 'مؤسسة التأمين الوطني', 'replace' => 'التأمين الوطني', 'morphology' => 'literal']),
            ],
            'questions_he' => ['לאיזה מספר וואטסאפ להפנות?'],
        ];
    }

    /** A 2×2 PNG. */
    public static function png(): string
    {
        $image = imagecreatetruecolor(2, 2);
        ob_start();
        imagepng($image);
        $bytes = (string) ob_get_clean();
        imagedestroy($image);

        return $bytes;
    }
}
