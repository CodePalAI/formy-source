<?php

namespace Tests\Helpers;

use App\Models\User;
use App\Models\Workspace;
use App\Service\Review\Model\ReviewModel;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;

/**
 * Fakes for the proposal review's two outside dependencies: the docs engine
 * (`Http::fake`, shaped like services/docs-engine/README.md "Proposal
 * review") and the model (a {@see ScriptedReviewModel} answering by purpose).
 * Synthetic data only — no customer document is ever a fixture.
 */
final class ReviewFakes
{
    public const ENGINE = 'http://docs-engine.test';

    /** A 1×1 white JPEG. */
    public const JPEG_B64 = '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

    public static function configure(): void
    {
        config([
            'services.docs_engine.url' => self::ENGINE,
            'services.docs_engine.retries' => 0,
            'services.docs_engine.retry_sleep_ms' => 0,
            'services.docs_engine.transport' => 'inline',
            'services.openai.api_key' => 'test-key',
            'review.cache_warmup_ms' => 0,
            'review.queue' => 'default',
            'review.engine.wait_seconds' => 0,
        ]);
    }

    /** A logged-in member of a workspace on the review allowlist. */
    public static function actingMember(?User $user = null): array
    {
        $test = test();
        $user ??= $test->createUser();
        $workspace = $test->createUserWorkspace($user);
        app(\App\Service\Review\ReviewAccess::class)->enable($workspace);
        $test->actingAsUser($user);

        return [$user, $workspace];
    }

    /** A synthetic two-page "PDF" as an upload. */
    public static function pdf(string $name = 'הצעה.pdf', string $body = 'one'): \Illuminate\Http\UploadedFile
    {
        return \Illuminate\Http\UploadedFile::fake()->createWithContent($name, "%PDF-1.7\n% synthetic {$body}\n%%EOF\n");
    }

    /**
     * The engine: prepare answers with $pages pages; crop with one crop per item.
     *
     * @param  array<string, mixed>  $overrides  'prepare' / 'crop' answers or a status to fail with
     */
    public static function engine(int $pages = 2, array $overrides = []): void
    {
        $page = static fn (int $n) => [
            'page' => $n, 'width' => 595.2, 'height' => 842.0, 'rotation' => 0, 'words' => 120, 'image_cover' => 0.0,
            'scanned' => false, 'thumb' => ['width' => 160, 'height' => 226, 'image_b64' => self::JPEG_B64],
        ];
        $render = static fn (int $n) => ['page' => $n, 'dpi' => 200, 'width' => 1000, 'height' => 1414, 'format' => 'jpeg', 'image_b64' => self::JPEG_B64, 'clip' => [0, 0, 1000, 1000]];

        Http::fake([
            self::ENGINE . '/v1/review/prepare' => $overrides['prepare'] ?? Http::response([
                'engine_version' => '0.5.3.5',
                'page_count' => $pages,
                'pages' => array_map($page, range(1, $pages)),
                'renders' => array_map($render, range(1, min(12, $pages))),
                'words' => [],
                'lines' => [['page' => 1, 'text' => 'מגדל חברה לביטוח בע"מ — הצעה לביטוח בריאות', 'bbox' => [100, 20, 900, 40]]],
                'text_layer' => 'full',
                'scanned' => false,
            ]),
            self::ENGINE . '/v1/review/render' => fn (Request $request) => Http::response([
                'engine_version' => '0.5.3.5',
                'renders' => array_map($render, (array) $request['pages']),
            ]),
            self::ENGINE . '/v1/review/crop' => $overrides['crop'] ?? (fn (Request $request) => Http::response([
                'engine_version' => '0.5.3.5',
                'crops' => array_map(static fn (array $crop) => [
                    'id' => $crop['id'], 'page' => $crop['page'], 'bbox' => $crop['bbox'], 'dpi' => 260,
                    'width' => 600, 'height' => 600, 'format' => 'jpeg', 'image_b64' => self::JPEG_B64,
                ], (array) $request['crops']),
            ])),
        ]);
    }

    public static function model(array $answers = []): ScriptedReviewModel
    {
        $model = new ScriptedReviewModel($answers);
        app()->instance(ReviewModel::class, $model);

        return $model;
    }

    /** A page reading with one issue per given spec. */
    public static function read(array $issues = [], array $facts = [], array $people = [], array $form = []): array
    {
        return [
            'page_kind' => 'עמוד בדיקה',
            'form' => $form + ['carrier' => null, 'product' => null, 'form_code' => null, 'version' => null],
            'people' => $people,
            'form_rules' => [],
            'facts' => $facts,
            'issues' => array_map(static fn (array $issue, int $i) => $issue + [
                'id' => 'i' . ($i + 1), 'rule' => 'mandatory_marked', 'cat' => 'missing_field', 'sev' => 'blocking',
                'check' => 'missing', 'who' => null, 't' => 'שדה חובה ריק', 'value' => null,
                'box' => [100, 100, 300, 140], 'conf' => 0.9,
            ], $issues, array_keys($issues)),
        ];
    }
}
