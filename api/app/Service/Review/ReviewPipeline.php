<?php

namespace App\Service\Review;

use App\Service\AI\AiFailure;
use App\Service\OpenAi\ConcurrentRequests;
use App\Service\Review\Model\ReviewModel;
use App\Service\Studio\Engine\DocsEngineClient;
use App\Service\Studio\Engine\DocsEngineException;
use App\Service\Studio\Engine\EngineFile;
use Illuminate\Contracts\Cache\LockTimeoutException;
use Illuminate\Support\Facades\Cache;
use Throwable;

/**
 * One proposal, start to answer.
 *
 *   reading      the engine draws every page (and its thumbnail) and reads
 *                the text layer — a helper for naming the insurer, never the
 *                truth of what was filled in
 *   identifying  the model names the form from page one, in parallel with…
 *   checking     …every page read by the model at once: issues, facts, and
 *                the form's own printed instructions
 *   reasoning    one call over the whole document decides what really
 *                applies (who is insured, who must sign, cross-page rules),
 *                in parallel with…
 *   verifying    …a zoomed second look at every "missing / unanswered /
 *                unsigned / unticked" claim, which may disprove it or
 *                sharpen its box
 *   summarizing  code writes the findings, checklist, verdict and texts
 *
 * Progress is reported through `$progress(event, payload)` as it happens,
 * so the screen shows real intermediate facts, never a fake bar. Nothing
 * here logs document content.
 */
class ReviewPipeline
{
    /** Held around every engine call a review makes (engineCall). */
    public const ENGINE_LOCK = 'proposal-review:engine';

    private const READ_MAX_TOKENS = 9000;
    private const REASON_MAX_TOKENS = 9000;

    /** @var list<array<string, mixed>> */
    private array $calls = [];

    public function __construct(
        private DocsEngineClient $engine,
        private ReviewRulebook $rulebook,
        private ReviewAssembler $assembler,
    ) {
    }

    /**
     * @param  array{overlays?: bool, verify?: bool}  $options
     * @param  (callable(string, array<string, mixed>): void)|null  $progress
     * @return array<string, mixed>
     */
    public function run(EngineFile $file, ReviewModel $model, array $options = [], ?callable $progress = null): array
    {
        $this->calls = [];
        $notify = $progress ?? static function (): void {
        };
        $started = microtime(true);
        $timings = [];

        // ---------------------------------------------------------------- reading
        $notify('stage', ['stage' => 'reading']);
        $prepared = $this->prepare($file);
        $timings['reading'] = round(microtime(true) - $started, 2);
        $pageCount = (int) $prepared['page_count'];

        $fingerprint = ReviewFingerprint::of((array) ($prepared['lines'] ?? []));
        $overlaysOn = (bool) ($options['overlays'] ?? config('review.overlays', true));
        $overlay = $this->rulebook->overlayFor($fingerprint['carrier']['key'] ?? null, $fingerprint['text'], $overlaysOn);

        $notify('prepared', [
            'page_count' => $pageCount,
            'pages' => $prepared['pages_meta'],
            'thumbs' => $prepared['thumbs'],
            'carrier' => $fingerprint['carrier'],
            'scanned' => (bool) ($prepared['scanned'] ?? false),
        ]);

        // ------------------------------------------------- identifying + checking
        $notify('stage', ['stage' => 'identifying']);
        $phase = microtime(true);
        $rules = $this->rulebook->promptList();
        $renders = $prepared['renders'];
        $pagesDone = 0;
        $tasks = [
            'identify' => function () use ($model, $renders, $notify) {
                $answer = $this->call($model, 'identify', [
                    ['role' => 'system', 'content' => ReviewPrompts::identifySystem()],
                    ['role' => 'user', 'content' => [
                        ['type' => 'text', 'text' => 'עמוד 1.'],
                        self::image($renders[1]['b64'], 'low'),
                    ]],
                ], ReviewPrompts::identifySchema(), [
                    'model' => config('review.identify_model') ?: config('review.model'),
                    'tier' => config('review.service_tier.identify', 'priority'),
                    'max_tokens' => 2500,
                    'timeout' => 60,
                ]);
                $data = ReviewValidators::redactDeep($answer);
                $notify('identified', ['identify' => $data]);
                $notify('stage', ['stage' => 'checking']);

                return $data;
            },
        ];
        $readSystem = ReviewPrompts::readSystem($rules);
        $warm = ! $this->needsCacheWarmup($readSystem);
        if (! $warm) {
            // A tiny request writes the shared reading instructions to the
            // provider's prompt cache (a cache write is readable within about
            // a second); the pages wait for it, then all read them from the
            // cache at a twentieth of the price.
            $tasks['warmup'] = function () use ($model, $readSystem, &$warm) {
                try {
                    // Same schema and effort as a page read: both are part of the
                    // cached prefix, so anything else would warm a different one.
                    $this->call($model, 'warmup', [
                        ['role' => 'system', 'content' => [self::cached($readSystem)]],
                        ['role' => 'user', 'content' => 'No page is attached: this request only prepares the instructions. Answer with empty lists, an empty page_kind and null form fields.'],
                    ], ReviewPrompts::readSchema(), [
                        'model' => config('review.model'),
                        'tier' => config('review.service_tier.read', 'default'),
                        'max_tokens' => 1200,
                        'timeout' => 25,
                    ]);
                } finally {
                    $warm = true;
                }
            };
        }
        $maxWait = max(0, (int) config('review.cache_warmup_ms', 4000));
        foreach ($renders as $page => $render) {
            $tasks['p' . $page] = function () use ($model, $page, $render, $pageCount, $readSystem, $overlay, $notify, &$pagesDone, &$warm, $maxWait) {
                for ($waited = 0; ! $warm && $waited < $maxWait; $waited += 100) {
                    ConcurrentRequests::sleep(100);
                }
                $messages = [
                    ['role' => 'system', 'content' => [self::cached($readSystem)]],
                    ['role' => 'user', 'content' => [
                        ['type' => 'text', 'text' => ReviewPrompts::readUser($page, $pageCount, $render['width'], $render['height'], $overlay)],
                        self::image($render['b64']),
                    ]],
                ];
                $options = [
                    'model' => config('review.model'),
                    'tier' => config('review.service_tier.read', 'default'),
                    'max_tokens' => self::READ_MAX_TOKENS,
                    'timeout' => 170,
                ];
                try {
                    $answer = $this->call($model, 'read', $messages, ReviewPrompts::readSchema(), $options);
                } catch (Throwable $first) {
                    if (in_array(AiFailure::code($first), [AiFailure::UNAVAILABLE], true)) {
                        throw $first;
                    }
                    $answer = $this->call($model, 'read', $messages, ReviewPrompts::readSchema(), $options + ['retry' => 1]);
                }
                $read = self::normaliseRead(ReviewValidators::redactDeep($answer), $page, $render['width'], $render['height'], $render['clip']);
                $pagesDone++;
                $notify('page_read', [
                    'page' => $page,
                    'pages_done' => $pagesDone,
                    'leads' => array_map(static fn (array $issue) => [
                        'page' => $page, 'bbox' => $issue['box'], 'severity' => $issue['sev'],
                    ], array_values(array_filter($read['issues'], static fn ($i) => $i['box'] !== null))),
                ]);

                return $read;
            };
        }

        $results = ConcurrentRequests::run($tasks, null, max(1, (int) config('review.concurrency', 16)));
        $identify = $results['identify']['value'] ?? null;
        $reads = [];
        $failedPages = [];
        $lastError = null;
        foreach ($renders as $page => $render) {
            $result = $results['p' . $page] ?? null;
            if ($result !== null && $result['error'] === null && is_array($result['value'])) {
                $reads[$page] = $result['value'];
            } else {
                $failedPages[] = $page;
                $lastError = $result['error'] ?? $lastError;
            }
        }
        $timings['checking'] = round(microtime(true) - $phase, 2);
        if ($reads === []) {
            throw $this->modelFailure($lastError);
        }

        // ------------------------------------------------- reasoning + verifying
        $phase = microtime(true);
        $peopleByPage = array_map(static fn (array $read) => $read['people'], $reads);
        $allFacts = array_merge(...array_values(array_map(static fn (array $read) => $read['facts'], $reads)) ?: [[]]);
        $signedOn = ReviewPeople::signingDate($allFacts);
        $people = ReviewPeople::validate(ReviewPeople::merge($peopleByPage), $signedOn);

        $targets = ($options['verify'] ?? config('review.verify.enabled', true)) ? $this->verificationTargets($reads) : [];
        $crops = $targets === [] ? [] : $this->crops($file, $targets);
        // Names, ID numbers, the agent's name and signing dates the readers
        // read differently on different pages are read again, letter by letter,
        // while the reasoner works: a "differs between pages" finding is then
        // judged on that zoomed reading (ReviewTranscriptions).
        $comparing = (bool) ($options['compare'] ?? config('review.compare.enabled', true));
        $groups = $comparing ? array_slice(ReviewAssembler::identityGroups($reads), 0, max(0, (int) config('review.compare.max', 8)), true) : [];
        // These wait for nothing (the reasoner takes longer): the standard tier.
        // A slow one is given up (its findings then get the short read after the reasoning).
        $groupTasks = $groups === [] ? [] : $this->compareTasks($file, $model, $groups, 'g:', (string) config('review.service_tier.verify', 'default'), 15);

        $notify('stage', ['stage' => 'reasoning']);
        $notify('stage', ['stage' => 'verifying', 'verifying' => count($crops)]);

        $phaseTasks = [
            'reason' => fn () => ReviewValidators::redactDeep($this->call($model, 'reason', [
                ['role' => 'system', 'content' => [self::cached(ReviewPrompts::reasonSystem($rules))]],
                ['role' => 'user', 'content' => ReviewPrompts::reasonUser(
                    $this->reasonInput($pageCount, $reads, $failedPages, $people, $signedOn),
                    $overlay,
                )],
            ], ReviewPrompts::reasonSchema(), [
                'model' => config('review.model'),
                'tier' => config('review.service_tier.reason', 'priority'),
                'max_tokens' => self::REASON_MAX_TOKENS,
                'timeout' => 150,
            ])),
        ];
        foreach ($crops as $id => $crop) {
            $issue = $targets[$id];
            $phaseTasks['v:' . $id] = fn () => $this->verifyOne($model, $issue, $crop);
        }
        $phaseTasks += $groupTasks;
        $phaseResults = ConcurrentRequests::run($phaseTasks, null, max(1, (int) config('review.concurrency', 16)));
        $groupResults = [];
        foreach (self::judged($phaseResults, 'g:') as $key => $judged) {
            $groupResults[$key] = $judged + array_intersect_key($groups[$key], ['person' => 1, 'kind' => 1, 'read' => 1]);
        }
        $reason = $phaseResults['reason']['error'] === null ? $phaseResults['reason']['value'] : null;
        $verifications = [];
        foreach ($crops as $id => $crop) {
            $result = $phaseResults['v:' . $id] ?? null;
            if ($result !== null && $result['error'] === null && is_array($result['value'])) {
                $verifications[$id] = $result['value'];
            }
        }
        $timings['reasoning'] = round(microtime(true) - $phase, 2);

        // ------------------------------------------- comparing across pages
        // A "differs between pages" finding no early reading covers is read
        // again now (rare: it adds a short wait).
        $phase = microtime(true);
        $draftResults = [];
        if ($comparing) {
            $fallback = array_slice($this->assembler->consistencyTargets($reads, $people, $reason, $groupResults), 0, max(0, (int) config('review.compare.max', 8)), true);
            if ($fallback !== []) {
                $notify('stage', ['stage' => 'verifying', 'verifying' => count($fallback)]);
                $tasks = $this->compareTasks($file, $model, $fallback, 'd:', (string) config('review.service_tier.compare', 'priority'));
                $draftResults = $tasks === [] ? [] : self::judged(ConcurrentRequests::run($tasks, null, max(1, (int) config('review.concurrency', 16))), 'd:');
            }
        }
        $comparisons = ['groups' => $groupResults, 'drafts' => $draftResults];
        $timings['comparing'] = round(microtime(true) - $phase, 2);

        // ------------------------------------------------------------ summarizing
        $notify('stage', ['stage' => 'summarizing']);
        $answer = $this->assembler->assemble(
            $pageCount,
            $reads,
            $failedPages,
            $people,
            $reason,
            $verifications,
            $identify,
            $fingerprint['carrier'],
            $overlay,
            $comparisons,
        );
        $timings['total'] = round(microtime(true) - $started, 2);

        return $answer + [
            'pages' => $prepared['pages_meta'],
            'page_count' => $pageCount,
            'scanned' => (bool) ($prepared['scanned'] ?? false),
            'text_layer' => $prepared['text_layer'] ?? null,
            'overlay' => $overlay['id'] ?? null,
            'signed_on' => $signedOn?->toDateString(),
            'people_index' => array_values(array_map(static fn (array $p) => [
                'name' => $p['name'], 'id_hash' => $p['id_hash'],
            ], $people)),
            'usage' => $this->usage($timings, $started),
            'debug' => [
                'reads' => $reads,
                'identify' => $identify,
                'reason' => $reason,
                'verifications' => $verifications,
                'targets' => array_keys($targets),
                'failed_pages' => $failedPages,
            ],
        ];
    }

    // ------------------------------------------------------------------ engine

    /** @return array<string, mixed> */
    private function prepare(EngineFile $file): array
    {
        $dpi = min((int) config('review.render.dpi', 150), DocsEngineClient::REVIEW_MAX_PAGE_DPI);
        $quality = (int) config('review.render.quality', 82);
        $trim = (bool) config('review.render.trim', true);
        try {
            $prepared = $this->engineCall(fn () => $this->engine->reviewPrepare($file, $dpi, null, (int) config('review.render.thumb_width', 160), $quality, $trim));
            $count = (int) ($prepared['page_count'] ?? 0);
            if ($count > min((int) config('review.limits.max_pages', 12), DocsEngineClient::REVIEW_MAX_PAGES)) {
                throw new ReviewFailure('too_many_pages');
            }
            $renders = [];
            $keep = static fn (array $render) => [
                'b64' => (string) $render['image_b64'],
                'width' => (int) $render['width'],
                'height' => (int) $render['height'],
                'clip' => array_map('intval', (array) ($render['clip'] ?? [0, 0, 1000, 1000])),
            ];
            foreach ((array) ($prepared['renders'] ?? []) as $render) {
                $renders[(int) $render['page']] = $keep($render);
            }
            $missing = array_values(array_diff(range(1, max(1, $count)), array_keys($renders)));
            foreach (array_chunk($missing, 12) as $chunk) {
                $more = $this->engineCall(fn () => $this->engine->reviewRender($file, $chunk, $dpi, $quality, $trim));
                foreach ((array) ($more['renders'] ?? []) as $render) {
                    $renders[(int) $render['page']] = $keep($render);
                }
            }
        } catch (DocsEngineException $exception) {
            throw new ReviewFailure(match ($exception->errorCode) {
                'encrypted' => 'encrypted',
                'unsupported_format' => 'not_pdf',
                'corrupt_input' => 'corrupt',
                'input_too_large' => 'too_large',
                'review_too_many_pages' => 'too_many_pages',
                'review_limit' => 'engine_limit',
                default => 'engine_unavailable',
            }, null, $exception);
        }
        ksort($renders);

        $thumbs = [];
        $meta = [];
        foreach ((array) ($prepared['pages'] ?? []) as $page) {
            $number = (int) $page['page'];
            $meta[] = [
                'index' => $number,
                'width' => (float) $page['width'],
                'height' => (float) $page['height'],
                'rotation' => (int) ($page['rotation'] ?? 0),
                'scanned' => (bool) ($page['scanned'] ?? false),
            ];
            if (isset($page['thumb']['image_b64'])) {
                $thumbs[$number] = base64_decode((string) $page['thumb']['image_b64'], true) ?: null;
            }
        }

        return [
            'page_count' => (int) $prepared['page_count'],
            'renders' => $renders,
            'thumbs' => array_filter($thumbs),
            'pages_meta' => $meta,
            'lines' => (array) ($prepared['lines'] ?? []),
            'scanned' => (bool) ($prepared['scanned'] ?? false),
            'text_layer' => $prepared['text_layer'] ?? null,
            'engine_version' => $prepared['engine_version'] ?? null,
        ];
    }

    /**
     * The claims worth a zoomed second look — an empty field, a blank
     * answer, a missing signature or tick — strongest first, capped.
     *
     * @return array<string, array<string, mixed>> issue id => issue (with page)
     */
    private function verificationTargets(array $reads): array
    {
        $candidates = [];
        foreach ($reads as $page => $read) {
            foreach ($read['issues'] as $issue) {
                if (! in_array($issue['check'], ['missing', 'unanswered', 'unsigned', 'unticked'], true) || $issue['box'] === null) {
                    continue;
                }
                [$x0, $y0, $x1, $y1] = $issue['box'];
                // A whole column or section is a statement about a person, not a spot to look at.
                if ($y1 - $y0 > 320 || $x1 - $x0 > 650) {
                    continue;
                }
                $candidates[] = $issue + ['page' => $page];
            }
        }
        usort($candidates, static fn ($a, $b) => [$a['sev'] === 'blocking' ? 0 : 1, -$a['conf']] <=> [$b['sev'] === 'blocking' ? 0 : 1, -$b['conf']]);
        $targets = [];
        foreach (array_slice($candidates, 0, max(0, (int) config('review.verify.max', 18))) as $issue) {
            $targets[$issue['id']] = $issue;
        }

        return $targets;
    }

    /**
     * One engine call for every crop: the suspected box with room around it,
     * at 300 dpi, the box outlined.
     *
     * @param  array<string, array<string, mixed>>  $targets
     * @return array<string, array<string, mixed>>  issue id => crop {bbox, width, height, b64}
     */
    private function crops(EngineFile $file, array $targets): array
    {
        $margin = (int) config('review.verify.margin', 110);
        $min = (int) config('review.verify.min_size', 240);
        $items = [];
        $ids = [];
        foreach (array_values($targets) as $i => $issue) {
            [$x0, $y0, $x1, $y1] = $issue['box'];
            $region = self::region([$x0 - $margin, $y0 - $margin, $x1 + $margin, $y1 + $margin], $min);
            $items[] = ['id' => (string) $i, 'page' => (int) $issue['page'], 'bbox' => $region, 'dpi' => (int) config('review.verify.dpi', 300), 'outline' => ReviewAssembler::safeBox($issue['box'])];
            $ids[(string) $i] = $issue['id'];
        }
        try {
            $answer = $this->engineCall(fn () => $this->engine->reviewCrops($file, $items, (int) config('review.verify.dpi', 300)));
        } catch (DocsEngineException) {
            return [];
        }
        $crops = [];
        foreach ((array) ($answer['crops'] ?? []) as $crop) {
            $id = $ids[(string) $crop['id']] ?? null;
            if ($id !== null && isset($crop['image_b64'])) {
                $crops[$id] = ['bbox' => $crop['bbox'], 'width' => (int) $crop['width'], 'height' => (int) $crop['height'], 'b64' => (string) $crop['image_b64']];
            }
        }

        return $crops;
    }

    /**
     * The model calls that read one detail again in every place it is
     * written (one engine call for all the crops; one short call per
     * detail), ready to run beside other calls.
     *
     * @param  array<string, array{claim: string, who: string|null, places: list<array{page: int, bbox: list<int|float>}>, margin?: int}>  $targets
     * @return array<string, \Closure>  task key => call
     */
    private function compareTasks(EngineFile $file, ReviewModel $model, array $targets, string $prefix, string $tier, int $timeout = 30): array
    {
        $items = [];
        $owners = [];
        foreach ($targets as $key => $target) {
            $margin = $target['margin'] ?? (count($target['places']) > 1 ? (int) config('review.compare.margin', 35) : (int) config('review.compare.margin_single', 140));
            foreach ($target['places'] as $n => $place) {
                [$x0, $y0, $x1, $y1] = $place['bbox'];
                $id = (string) count($items);
                $items[] = [
                    'id' => $id,
                    'page' => (int) $place['page'],
                    'bbox' => self::region([$x0 - $margin, $y0 - $margin, $x1 + $margin, $y1 + $margin], (int) config('review.compare.min_size', 150)),
                    'dpi' => (int) config('review.compare.dpi', 200),
                ];
                $owners[$id] = [$key, $n];
            }
        }
        if ($items === []) {
            return [];
        }
        try {
            $answer = $this->engineCall(fn () => $this->engine->reviewCrops($file, $items, (int) config('review.compare.dpi', 200)));
        } catch (DocsEngineException) {
            return [];
        }
        $images = [];
        foreach ((array) ($answer['crops'] ?? []) as $crop) {
            [$key, $n] = $owners[(string) $crop['id']] ?? [null, null];
            if ($key !== null && isset($crop['image_b64'])) {
                $images[$key][$n] = (string) $crop['image_b64'];
            }
        }

        $tasks = [];
        foreach ($images as $key => $crops) {
            ksort($crops);
            $target = $targets[$key];
            $content = [['type' => 'text', 'text' => ReviewPrompts::compareUser($target['claim'], $target['who'], count($crops))]];
            foreach (array_values($crops) as $b64) {
                $content[] = self::image($b64);
            }
            $tasks[$prefix . $key] = fn () => ReviewValidators::redactDeep($this->call($model, 'compare', [
                ['role' => 'system', 'content' => [self::cached(ReviewPrompts::compareSystem())]],
                ['role' => 'user', 'content' => $content],
            ], ReviewPrompts::compareSchema(), [
                'model' => config('review.verify_model') ?: config('review.model'),
                'tier' => $tier,
                'max_tokens' => 1200,
                'timeout' => $timeout,
                'cap' => $timeout + 3,
            ]));
        }

        return $tasks;
    }

    /**
     * What code makes of the readings (ReviewTranscriptions::judge), per key.
     *
     * @param  array<string, array{error: mixed, value: mixed}>  $results
     * @return array<string, array{verdict: string, values: list<string>, subject: string}>
     */
    private static function judged(array $results, string $prefix): array
    {
        $out = [];
        foreach ($results as $task => $result) {
            if (! str_starts_with((string) $task, $prefix) || $result['error'] !== null || ! is_array($result['value'])) {
                continue;
            }
            $subject = in_array($result['value']['subject'] ?? null, ReviewTranscriptions::SUBJECTS, true) ? $result['value']['subject'] : 'other';
            $judged = $subject === 'other'
                ? ['verdict' => 'unverified', 'values' => []]
                : ReviewTranscriptions::judge($subject === 'agent_name' ? 'name' : $subject, (array) ($result['value']['values'] ?? []));
            $out[substr((string) $task, strlen($prefix))] = $judged + ['subject' => $subject];
        }

        return $out;
    }

    /** @return array{verdict: string, observed: string, box: list<int>|null} */
    private function verifyOne(ReviewModel $model, array $issue, array $crop): array
    {
        $answer = ReviewValidators::redactDeep($this->call($model, 'verify', [
            ['role' => 'system', 'content' => ReviewPrompts::verifySystem()],
            ['role' => 'user', 'content' => [
                ['type' => 'text', 'text' => ReviewPrompts::verifyUser($issue, $crop['width'], $crop['height'])],
                self::image($crop['b64']),
            ]],
        ], ReviewPrompts::verifySchema(), [
            'model' => config('review.verify_model') ?: config('review.model'),
            'tier' => config('review.service_tier.verify', 'default'),
            'max_tokens' => 3000,
            'timeout' => 60,
        ]));

        $box = null;
        $raw = $answer['box'] ?? null;
        if (in_array($answer['verdict'] ?? null, ['confirmed', 'different'], true) && is_array($raw) && count($raw) === 4) {
            [$cx0, $cy0, $cx1, $cy1] = $crop['bbox'];
            $sx = ($cx1 - $cx0) / max(1, $crop['width']);
            $sy = ($cy1 - $cy0) / max(1, $crop['height']);
            $px = array_map('floatval', $raw);
            $inside = $px[0] >= -2 && $px[1] >= -2 && $px[2] <= $crop['width'] + 2 && $px[3] <= $crop['height'] + 2 && $px[2] > $px[0] && $px[3] > $px[1];
            $share = (($px[2] - $px[0]) * ($px[3] - $px[1])) / max(1, $crop['width'] * $crop['height']);
            if ($inside && $share < 0.6) {
                $box = ReviewAssembler::safeBox([$cx0 + $px[0] * $sx, $cy0 + $px[1] * $sy, $cx0 + $px[2] * $sx, $cy0 + $px[3] * $sy]);
            }
        }

        $verdict = in_array($answer['verdict'] ?? null, ['confirmed', 'not_found', 'different', 'unclear'], true) ? $answer['verdict'] : 'unclear';
        $corrected = trim((string) ($answer['t'] ?? ''));
        if ($verdict === 'different' && $corrected === '') {
            $verdict = 'unclear';
        }

        return [
            'verdict' => $verdict,
            'observed' => mb_substr((string) ($answer['observed'] ?? ''), 0, 300),
            't' => $verdict === 'different' ? mb_substr($corrected, 0, 300) : null,
            'box' => $box,
        ];
    }

    /**
     * One proposal-review engine call at a time, across every worker: the
     * calls share the engine's workers with Document Studio. The wait is
     * bounded, and when it runs out the check fails out loud (`engine_busy`,
     * with a retry) instead of hanging. The lock expires by itself should a
     * worker die holding it.
     *
     * @template T
     *
     * @param  \Closure(): T  $call
     * @return T
     */
    private function engineCall(\Closure $call): mixed
    {
        $lock = Cache::lock(self::ENGINE_LOCK, max(1, (int) config('review.engine.lock_seconds', 40)));
        try {
            $lock->block(max(0, (int) config('review.engine.wait_seconds', 45)));
        } catch (LockTimeoutException) {
            throw new ReviewFailure('engine_busy');
        }
        try {
            return $call();
        } finally {
            $lock->release();
        }
    }

    // ------------------------------------------------------------------ model

    /** @return array<string, mixed> */
    private function call(ReviewModel $model, string $purpose, array $messages, array $schema, array $options): array
    {
        try {
            $answer = $model->complete($purpose, $messages, $schema, $options);
        } catch (Throwable $exception) {
            $this->calls[] = ['purpose' => $purpose, 'failed' => true, 'error' => AiFailure::code($exception)];

            throw $exception;
        }
        $this->calls[] = $answer['usage'];

        return (array) $answer['data'];
    }

    private function modelFailure(?Throwable $error): ReviewFailure
    {
        if ($error === null) {
            return new ReviewFailure('not_read');
        }

        return match (AiFailure::code($error)) {
            AiFailure::UNAVAILABLE => new ReviewFailure('ai_unavailable', null, $error),
            AiFailure::BUSY => new ReviewFailure('ai_busy', null, $error),
            default => new ReviewFailure('not_read', null, $error),
        };
    }

    /** @return array<string, mixed> */
    private function usage(array $timings, float $started): array
    {
        $by = [];
        $cost = 0.0;
        $spent = 0.0;
        foreach ($this->calls as $call) {
            $purpose = (string) ($call['purpose'] ?? 'other');
            $row = $by[$purpose] ?? ['calls' => 0, 'failed' => 0, 'input_tokens' => 0, 'output_tokens' => 0, 'cost_usd' => 0.0, 'max_seconds' => 0.0, 'replayed' => 0];
            $row['calls']++;
            if ($call['failed'] ?? false) {
                $row['failed']++;
            } else {
                $row['input_tokens'] += (int) ($call['input_tokens'] ?? 0);
                $row['output_tokens'] += (int) ($call['output_tokens'] ?? 0);
                $row['cost_usd'] = round($row['cost_usd'] + (float) ($call['cost_usd'] ?? 0), 6);
                $row['max_seconds'] = max($row['max_seconds'], (float) ($call['seconds'] ?? 0));
                $row['replayed'] += ($call['replayed'] ?? false) ? 1 : 0;
                if (! ($call['replayed'] ?? false)) {
                    $spent += (float) ($call['cost_usd'] ?? 0);
                }
                $row['model'] = $call['model'] ?? null;
                $row['tier'] = $call['tier'] ?? null;
                $cost += (float) ($call['cost_usd'] ?? 0);
            }
            $by[$purpose] = $row;
        }

        return [
            'stages' => $by,
            'timings' => $timings,
            'seconds' => round(microtime(true) - $started, 2),
            'cost_usd' => round($cost, 4),
            // What this run paid: answers replayed from a recording cost nothing now.
            'spent_usd' => round($spent, 4),
            'model' => config('review.model'),
        ];
    }

    // ------------------------------------------------------------------ shaping

    /** @return array<string, mixed> */
    private static function image(string $b64, string $detail = 'original'): array
    {
        return ['type' => 'image_url', 'image_url' => ['url' => 'data:image/jpeg;base64,' . $b64, 'detail' => $detail]];
    }

    /**
     * A text part the provider may keep in its prompt cache (explicit
     * breakpoint; the completer sends these models in explicit cache mode,
     * so nothing else is ever written to the cache).
     *
     * @return array<string, mixed>
     */
    private static function cached(string $text): array
    {
        return ['type' => 'text', 'text' => $text, 'prompt_cache_breakpoint' => ['mode' => 'explicit']];
    }

    /**
     * Whether the reading instructions may be missing from the provider's
     * prompt cache: not used by this application within the cache's
     * lifetime (30 minutes, refreshed by every read; checked against 25).
     */
    private function needsCacheWarmup(string $system): bool
    {
        if ((int) config('review.cache_warmup_ms', 4000) <= 0) {
            return false;
        }
        $key = 'review:prompt-cache:' . substr(hash('sha256', $system . '|' . config('review.model')), 0, 24);
        try {
            $warm = \Illuminate\Support\Facades\Cache::has($key);
            \Illuminate\Support\Facades\Cache::put($key, true, now()->addMinutes(25));

            return ! $warm;
        } catch (Throwable) {
            return true;
        }
    }

    /**
     * A reader's answer with page-prefixed ids and boxes in 0..1000 of the page.
     *
     * @return array<string, mixed>
     */
    public static function normaliseRead(array $data, int $page, int $width, int $height, array $clip = [0, 0, 1000, 1000]): array
    {
        [$cx0, $cy0, $cx1, $cy1] = $clip;
        $sx = ($cx1 - $cx0) / max(1, $width);
        $sy = ($cy1 - $cy0) / max(1, $height);
        $box = static function (mixed $raw) use ($width, $height, $cx0, $cy0, $sx, $sy): ?array {
            if (! is_array($raw) || count($raw) !== 4) {
                return null;
            }
            [$x0, $y0, $x1, $y1] = array_map('floatval', array_values($raw));
            if ($x1 <= $x0 || $y1 <= $y0 || $x1 <= 0 || $y1 <= 0 || $x0 >= $width || $y0 >= $height) {
                return null;
            }

            return ReviewAssembler::safeBox([$cx0 + $x0 * $sx, $cy0 + $y0 * $sy, $cx0 + $x1 * $sx, $cy0 + $y1 * $sy]);
        };
        $seen = [];
        $id = static function (string $prefix, mixed $raw) use ($page, &$seen): string {
            $base = 'p' . $page . '.' . (preg_replace('/[^A-Za-z0-9_\-]+/', '', (string) $raw) ?: $prefix);
            $candidate = $base;
            $n = 2;
            while (isset($seen[$candidate])) {
                $candidate = $base . '_' . $n++;
            }
            $seen[$candidate] = true;

            return $candidate;
        };

        $issues = [];
        foreach ((array) ($data['issues'] ?? []) as $issue) {
            $issues[] = [
                'id' => $id('i', $issue['id'] ?? 'i'),
                'rule' => (string) ($issue['rule'] ?? ''),
                'cat' => in_array($issue['cat'] ?? null, ReviewPrompts::CATEGORIES, true) ? $issue['cat'] : 'other',
                'sev' => ($issue['sev'] ?? 'review') === 'blocking' ? 'blocking' : 'review',
                'check' => in_array($issue['check'] ?? null, ReviewPrompts::CHECKS, true) ? $issue['check'] : 'other',
                'who' => $issue['who'] ?? null,
                't' => (string) ($issue['t'] ?? ''),
                'value' => $issue['value'] ?? null,
                'box' => $box($issue['box'] ?? null),
                'conf' => max(0.0, min(1.0, (float) ($issue['conf'] ?? 0.7))),
            ];
        }
        $facts = [];
        foreach ((array) ($data['facts'] ?? []) as $fact) {
            $facts[] = [
                'id' => $id('f', $fact['id'] ?? 'f'),
                'kind' => (string) ($fact['kind'] ?? 'other'),
                'who' => $fact['who'] ?? null,
                'state' => (string) ($fact['state'] ?? 'na'),
                'refs' => array_values(array_map('strval', (array) ($fact['refs'] ?? []))),
                't' => (string) ($fact['t'] ?? ''),
                'box' => $box($fact['box'] ?? null),
            ];
        }
        $formRules = [];
        foreach ((array) ($data['form_rules'] ?? []) as $rule) {
            $formRules[] = [
                'id' => $id('r', $rule['id'] ?? 'r'),
                'kind' => (string) ($rule['kind'] ?? 'other'),
                'text' => (string) ($rule['text'] ?? ''),
                'applies_to' => $rule['applies_to'] ?? null,
                'box' => $box($rule['box'] ?? null),
            ];
        }

        return [
            'page' => $page,
            'kind' => (string) ($data['page_kind'] ?? ''),
            'form' => (array) ($data['form'] ?? []),
            'people' => array_values(array_map(static fn ($person) => ['box' => $box(is_array($person) ? ($person['box'] ?? null) : null)] + (array) $person, (array) ($data['people'] ?? []))),
            'issues' => $issues,
            'facts' => $facts,
            'form_rules' => $formRules,
        ];
    }

    /** @return array<string, mixed> */
    private function reasonInput(int $pageCount, array $reads, array $failedPages, array $people, $signedOn): array
    {
        $pages = [];
        foreach ($reads as $page => $read) {
            $pages[] = [
                'page' => $page,
                'kind' => $read['kind'],
                'facts' => array_map(static fn ($f) => array_diff_key($f, ['box' => 1]), $read['facts']),
                'issues' => array_map(static fn ($i) => array_diff_key($i, ['box' => 1, 'value' => 1]), $read['issues']),
                'form_rules' => array_map(static fn ($r) => array_diff_key($r, ['box' => 1]), $read['form_rules']),
            ];
        }

        $idIssues = [];
        foreach ($reads as $read) {
            foreach ($read['issues'] as $issue) {
                if ($issue['cat'] === 'id_number' && $issue['value'] !== null) {
                    $idIssues[] = ['issue' => $issue['id'], 'id_check' => self::idWords(ReviewValidators::israeliId($issue['value']))];
                }
            }
        }

        return [
            'file' => ['pages' => $pageCount, 'unread_pages' => $failedPages],
            'validated' => [
                'signing_date' => $signedOn?->toDateString(),
                'people' => array_values(array_map(static fn (array $p) => [
                    'who' => trim($p['printed_role'] . ($p['name'] !== '' ? ' — ' . $p['name'] : '')),
                    'id_check' => self::idWords(['status' => $p['id_status'], 'digits' => str_repeat('0', (int) $p['id_digits'])]),
                    'id_differs_between_pages' => $p['ids_differ'],
                    'birth_date' => $p['birth_date'],
                    'age_at_signing' => $p['age'],
                    'mobile' => $p['mobile_status'],
                ], $people)),
                'id_issues' => $idIssues,
            ],
            'pages' => $pages,
        ];
    }

    private static function idWords(array $check): string
    {
        return match ($check['status']) {
            'ok' => 'valid 9-digit ID',
            'checksum' => '9 digits, check digit fails (review)',
            'length' => strlen($check['digits']) . ' digits — not 9 (blocking)',
            default => 'missing',
        };
    }

    /** A crop region inside the page, at least `$min` units each way. */
    private static function region(array $box, int $min): array
    {
        [$x0, $y0, $x1, $y1] = $box;
        if ($x1 - $x0 < $min) {
            $cx = ($x0 + $x1) / 2;
            [$x0, $x1] = [$cx - $min / 2, $cx + $min / 2];
        }
        if ($y1 - $y0 < $min) {
            $cy = ($y0 + $y1) / 2;
            [$y0, $y1] = [$cy - $min / 2, $cy + $min / 2];
        }
        if ($x0 < 0) {
            [$x0, $x1] = [0, $x1 - $x0];
        }
        if ($y0 < 0) {
            [$y0, $y1] = [0, $y1 - $y0];
        }
        if ($x1 > 1000) {
            [$x0, $x1] = [max(0, $x0 - ($x1 - 1000)), 1000];
        }
        if ($y1 > 1000) {
            [$y0, $y1] = [max(0, $y0 - ($y1 - 1000)), 1000];
        }

        return [(int) round($x0), (int) round($y0), (int) round($x1), (int) round($y1)];
    }
}
