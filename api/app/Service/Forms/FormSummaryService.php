<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;
use App\Service\Storage\FilenameUrlEncoder;
use Carbon\CarbonInterface;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\URL;
use Illuminate\Validation\ValidationException;
use Stevebauman\Purify\Facades\Purify;

class FormSummaryService
{
    private const TEXT_LIST_LIMIT = 10;
    private const CACHE_TTL_MINUTES = 15;
    private const MAX_SUBMISSIONS_FOR_SUMMARY = 10000;

    private array $blockTypes;

    public function __construct()
    {
        $this->blockTypes = $this->loadBlockTypes();
    }

    private function loadBlockTypes(): array
    {
        $path = resource_path('data/forms/blocks_types.json');

        if (!File::exists($path)) {
            Log::warning('blocks_types.json not found, using empty config');

            return [];
        }

        $content = File::get($path);
        $decoded = json_decode($content, true);

        if (json_last_error() !== JSON_ERROR_NONE) {
            Log::warning('Failed to parse blocks_types.json: ' . json_last_error_msg());

            return [];
        }

        return $decoded;
    }

    public function generateSummary(
        Form $form,
        ?string $dateFrom = null,
        ?string $dateTo = null,
        string $status = 'completed',
        ?string $timezone = null
    ): array {
        $timezone ??= 'Asia/Jerusalem';
        $cacheKey = $this->getCacheKey($form, $dateFrom, $dateTo, $status, $timezone);

        return Cache::remember($cacheKey, self::CACHE_TTL_MINUTES * 60, function () use ($form, $dateFrom, $dateTo, $status, $timezone) {
            return $this->computeSummary($form, $dateFrom, $dateTo, $status, $timezone);
        });
    }

    private function getFormSummaryCacheVersionKey(Form $form): string
    {
        return 'form_summary_version_' . $form->id;
    }

    private function getFormSummaryCacheVersion(Form $form): int
    {
        return (int) Cache::get($this->getFormSummaryCacheVersionKey($form), 0);
    }

    /**
     * Clear all summary cache entries for a form by incrementing its cache version
     */
    public function clearFormSummaryCache(Form $form): void
    {
        Cache::increment($this->getFormSummaryCacheVersionKey($form));
    }

    private function computeSummary(Form $form, ?string $dateFrom, ?string $dateTo, string $status, string $timezone): array
    {
        $query = $this->buildBaseQuery($form, $dateFrom, $dateTo, $status, $timezone);
        $totalSubmissions = $query->count();

        if ($totalSubmissions === 0) {
            return [
                'total_submissions' => 0,
                'processed_submissions' => 0,
                'is_limited' => false,
                'fields' => [],
            ];
        }

        // Check if we need to limit submissions for performance
        $isLimited = $totalSubmissions > self::MAX_SUBMISSIONS_FOR_SUMMARY;
        $processedCount = min($totalSubmissions, self::MAX_SUBMISSIONS_FOR_SUMMARY);

        $inputProperties = $this->getInputProperties($form);

        // Initialize accumulators for each field
        $accumulators = [];
        foreach ($inputProperties as $prop) {
            $accumulators[$prop['id']] = $this->initializeAccumulator($prop);
        }

        // Process submissions in chunks for memory efficiency
        // Limited to MAX_SUBMISSIONS_FOR_SUMMARY most recent submissions.
        // `chunk()` pages with OFFSET, and Postgres does not keep the order of
        // rows that share a `created_at` second from one page's query to the
        // next: without the id tiebreaker a tie straddling a page boundary was
        // counted twice while its neighbour was never counted at all.
        $this->buildBaseQuery($form, $dateFrom, $dateTo, $status, $timezone)
            ->select(['id', 'data', 'created_at'])
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->limit(self::MAX_SUBMISSIONS_FOR_SUMMARY)
            ->chunk(1000, function ($submissions) use ($inputProperties, &$accumulators) {
                foreach ($submissions as $submission) {
                    $data = $submission->data ?? [];

                    // Ensure data is array (handle potential JSON parsing issues)
                    if (!is_array($data)) {
                        continue;
                    }

                    foreach ($inputProperties as $prop) {
                        $fieldId = $prop['id'];
                        $value = $data[$fieldId] ?? null;

                        if ($this->hasValue($value)) {
                            $this->accumulateValue($accumulators[$fieldId], $value, $prop, $submission->id);
                        }
                    }
                }
            });

        // Finalize and format results
        $fieldSummaries = [];
        foreach ($inputProperties as $prop) {
            $fieldSummaries[] = $this->finalizeField($prop, $accumulators[$prop['id']], $processedCount, $form->id);
        }

        return [
            'total_submissions' => $totalSubmissions,
            'processed_submissions' => $processedCount,
            'is_limited' => $isLimited,
            'fields' => $fieldSummaries,
        ];
    }

    private function initializeAccumulator(array $property): array
    {
        $summaryType = $this->getSummaryType($property['type'] ?? '');

        return match ($summaryType) {
            'distribution' => ['counts' => [], 'answered' => 0],
            'numeric_stats' => ['values' => [], 'decimals' => 0, 'answered' => 0],
            'rating' => ['values' => [], 'distribution' => [], 'answered' => 0],
            'boolean' => ['true' => 0, 'false' => 0, 'answered' => 0],
            'text_list' => ['values' => [], 'value_count' => 0, 'answered' => 0],
            'date_summary' => ['dates' => [], 'answered' => 0],
            'matrix' => ['rows' => [], 'answered' => 0],
            'payment' => ['total_amount' => 0, 'answered' => 0],
            default => ['answered' => 0],
        };
    }

    private function accumulateValue(array &$acc, mixed $value, array $property, int $submissionId): void
    {
        $summaryType = $this->getSummaryType($property['type'] ?? '');

        try {
            if ($summaryType === 'rating') {
                if ($this->accumulateRating($acc, $value, $property)) {
                    $acc['answered']++;
                }

                return;
            }

            $acc['answered']++;

            match ($summaryType) {
                'distribution' => $this->accumulateDistribution($acc, $value),
                'numeric_stats' => $this->accumulateNumeric($acc, $value),
                'boolean' => $this->accumulateBoolean($acc, $value),
                'text_list' => $this->accumulateText($acc, $value, $submissionId),
                'date_summary' => $this->accumulateDate($acc, $value),
                'matrix' => $this->accumulateMatrix($acc, $value, $property),
                'payment' => $this->accumulatePayment($acc, $value),
                default => null,
            };
        } catch (\Throwable $e) {
            // Log but don't fail - user may have changed field type
            Log::debug('Summary accumulation error for field ' . ($property['id'] ?? 'unknown') . ': ' . $e->getMessage());
        }
    }

    private function accumulateDistribution(array &$acc, mixed $value): void
    {
        // Handle multi_select (array) and single select (string)
        $values = is_array($value) ? $value : [$value];

        foreach ($values as $v) {
            // Convert to string for counting, handle objects/arrays gracefully
            if (is_array($v) || is_object($v)) {
                $v = json_encode($v);
            }

            $v = (string) $v;

            if ($v !== '' && $v !== 'null') {
                $acc['counts'][$v] = ($acc['counts'][$v] ?? 0) + 1;
            }
        }
    }

    private function accumulateNumeric(array &$acc, mixed $value): void
    {
        // Handle string numbers, arrays with first value, etc.
        $numericValue = $this->extractNumericValue($value);

        if ($numericValue !== null) {
            $acc['values'][] = $numericValue;
            $acc['decimals'] = max($acc['decimals'] ?? 0, $this->numericDecimalPlaces($value));
        }
    }

    private function accumulateRating(array &$acc, mixed $value, array $property): bool
    {
        $numericValue = $this->extractNumericValue($value);

        if ($numericValue === null) {
            return false;
        }

        $maxRating = (int) ($property['rating_max_value'] ?? 5);
        $rating = (int) round($numericValue);

        if ($rating < 1 || $rating > $maxRating) {
            return false;
        }

        $acc['values'][] = $numericValue;
        $acc['distribution'][$rating] = ($acc['distribution'][$rating] ?? 0) + 1;

        return true;
    }

    private function accumulateBoolean(array &$acc, mixed $value): void
    {
        // Handle various truthy/falsy representations
        $boolValue = $this->extractBooleanValue($value);
        $key = $boolValue ? 'true' : 'false';
        $acc[$key]++;
    }

    private function accumulateText(array &$acc, mixed $value, int $submissionId): void
    {
        $items = is_array($value) && !$this->isAssociativeArray($value) ? $value : [$value];
        foreach ($items as $item) {
            $stringValue = $this->extractStringValue($item);
            if ($stringValue === null) {
                continue;
            }

            $acc['value_count']++;
            if (count($acc['values']) < self::TEXT_LIST_LIMIT) {
                $acc['values'][] = [
                    'value' => $stringValue,
                    'submission_id' => $submissionId,
                ];
            }
        }
    }

    private function isAssociativeArray(array $arr): bool
    {
        return array_keys($arr) !== range(0, count($arr) - 1);
    }

    private function accumulateDate(array &$acc, mixed $value): void
    {
        $dateValue = $this->extractStringValue($value);

        if ($dateValue !== null) {
            $acc['dates'][] = $dateValue;
        }
    }

    private function accumulateMatrix(array &$acc, mixed $value, array $property): void
    {
        // Matrix values are typically objects/arrays with row -> column mapping
        if (!is_array($value)) {
            return;
        }

        foreach ($value as $row => $column) {
            if (!isset($acc['rows'][$row])) {
                $acc['rows'][$row] = [];
            }

            $columnKey = is_array($column) ? json_encode($column) : (string) $column;
            $acc['rows'][$row][$columnKey] = ($acc['rows'][$row][$columnKey] ?? 0) + 1;
        }
    }

    private function accumulatePayment(array &$acc, mixed $value): void
    {
        if (is_array($value) && isset($value['amount'])) {
            $acc['total_amount'] += (float) ($value['amount'] ?? 0);
        } elseif (is_numeric($value)) {
            $acc['total_amount'] += (float) $value;
        }
    }

    /**
     * Extract numeric value from various input types
     */
    private function extractNumericValue(mixed $value): ?float
    {
        if (is_numeric($value)) {
            return (float) $value;
        }

        if (is_string($value)) {
            $cleaned = preg_replace('/[^0-9.\-]/', '', $value);
            if (is_numeric($cleaned)) {
                return (float) $cleaned;
            }
        }

        if (is_array($value) && !empty($value)) {
            // Try first element
            return $this->extractNumericValue(reset($value));
        }

        return null;
    }

    private function numericDecimalPlaces(mixed $value): int
    {
        if (is_array($value) && !empty($value)) {
            return $this->numericDecimalPlaces(reset($value));
        }

        if (is_string($value)) {
            $cleaned = preg_replace('/[^0-9.\-]/', '', $value);

            if (!is_string($cleaned) || !is_numeric($cleaned) || !str_contains($cleaned, '.')) {
                return 0;
            }

            return min(strlen(rtrim(substr($cleaned, strpos($cleaned, '.') + 1), "\r\n")), 6);
        }

        if (is_float($value)) {
            $normalized = rtrim(rtrim(sprintf('%.10F', round($value, 10)), '0'), '.');

            return str_contains($normalized, '.')
                ? min(strlen(substr($normalized, strpos($normalized, '.') + 1)), 6)
                : 0;
        }

        return 0;
    }

    private function canonicalNumericKey(mixed $value): ?string
    {
        $numericValue = $this->extractNumericValue($value);

        if ($numericValue === null) {
            return null;
        }

        $normalized = rtrim(rtrim(sprintf('%.10F', round($numericValue, 10)), '0'), '.');

        return $normalized === '-0' ? '0' : $normalized;
    }

    /**
     * Extract boolean value from various input types
     */
    private function extractBooleanValue(mixed $value): bool
    {
        if (is_bool($value)) {
            return $value;
        }

        if (is_string($value)) {
            $lower = strtolower($value);

            return in_array($lower, ['true', '1', 'yes', 'on'], true);
        }

        if (is_numeric($value)) {
            return (bool) $value;
        }

        return !empty($value);
    }

    /**
     * Extract string value from various input types
     */
    private function extractStringValue(mixed $value): ?string
    {
        if (is_string($value) && $value !== '') {
            return $value;
        }

        if (is_numeric($value)) {
            return (string) $value;
        }

        if (is_array($value)) {
            // For arrays, return JSON or first element
            if (count($value) === 1) {
                return $this->extractStringValue(reset($value));
            }

            return json_encode($value);
        }

        if (is_bool($value)) {
            return $value ? 'Yes' : 'No';
        }

        return null;
    }

    private function finalizeField(array $property, array $acc, int $total, int $formId): array
    {
        $summaryType = $this->getSummaryType($property['type'] ?? '');

        return [
            'id' => $property['id'],
            'name' => $property['name'] ?? 'Unnamed Field',
            'type' => $property['type'] ?? 'unknown',
            // The type alone does not say whether the values are file names: a
            // `url` field carries uploads when `file_upload` is on. Without
            // this the summary listed a signed link as raw text.
            'carries_uploads' => SubmissionFilePathService::carriesUploads($property),
            'answered_count' => $acc['answered'],
            'total_submissions' => $total,
            'summary_type' => $summaryType,
            'data' => $this->formatData($summaryType, $acc, $property, $formId),
        ];
    }

    private function formatData(string $summaryType, array $acc, array $property, int $formId): array
    {
        return match ($summaryType) {
            'distribution' => $this->formatDistribution($acc),
            'numeric_stats' => $this->formatNumericStats($acc, $property),
            'rating' => $this->formatRating($acc, $property),
            'boolean' => $this->formatBoolean($acc),
            'text_list' => $this->formatTextList($acc, $property, $formId),
            'date_summary' => $this->formatDateSummary($acc),
            'matrix' => $this->formatMatrix($acc, $property),
            'payment' => $this->formatPayment($acc),
            default => [],
        };
    }

    private function formatDistribution(array $acc): array
    {
        $total = array_sum($acc['counts']);
        $distribution = [];

        // Sort by count descending
        arsort($acc['counts']);

        foreach ($acc['counts'] as $value => $count) {
            $distribution[] = [
                'value' => (string) $value,
                'count' => $count,
                'percentage' => $total > 0 ? round(($count / $total) * 100, 1) : 0,
            ];
        }

        return ['distribution' => $distribution];
    }

    private function formatNumericStats(array $acc, array $property): array
    {
        $kind = $this->getNumericKind($property);
        $decimals = $kind === 'duration' ? 0 : min((int) ($acc['decimals'] ?? 0), 6);

        if (empty($acc['values'])) {
            return [
                'count' => 0,
                'sum' => null,
                'average' => null,
                'min' => null,
                'max' => null,
                'decimals' => 0,
                'kind' => $kind,
            ];
        }

        $sum = array_sum($acc['values']);

        return [
            'count' => count($acc['values']),
            'sum' => $kind === 'measure' ? null : round($sum, $decimals),
            'average' => round(array_sum($acc['values']) / count($acc['values']), 2),
            'min' => min($acc['values']),
            'max' => max($acc['values']),
            'decimals' => $decimals,
            'kind' => $kind,
        ];
    }

    private function formatLegacyNumericStats(array $acc): array
    {
        if (empty($acc['values'])) {
            return ['average' => null, 'min' => null, 'max' => null, 'count' => 0];
        }

        return [
            'average' => round(array_sum($acc['values']) / count($acc['values']), 2),
            'min' => min($acc['values']),
            'max' => max($acc['values']),
            'count' => count($acc['values']),
        ];
    }

    private function getNumericKind(array $property): string
    {
        return match ($property['type'] ?? '') {
            'scale', 'slider' => 'measure',
            'computed' => match ($property['mode'] ?? 'number') {
                'time_difference' => 'duration',
                'date_part' => 'measure',
                default => 'quantity',
            },
            default => 'quantity',
        };
    }

    private function formatRating(array $acc, array $property): array
    {
        $maxRating = $property['rating_max_value'] ?? 5;
        $stats = $this->formatLegacyNumericStats($acc);

        // Build distribution for all possible ratings
        $distribution = [];
        for ($i = 1; $i <= $maxRating; $i++) {
            $distribution[$i] = $acc['distribution'][$i] ?? 0;
        }

        return array_merge($stats, [
            'distribution' => $distribution,
            'max_rating' => $maxRating,
        ]);
    }

    private function formatBoolean(array $acc): array
    {
        $total = $acc['true'] + $acc['false'];

        return [
            'distribution' => [
                [
                    'value' => 'Yes',
                    'count' => $acc['true'],
                    'percentage' => $total > 0 ? round(($acc['true'] / $total) * 100, 1) : 0,
                ],
                [
                    'value' => 'No',
                    'count' => $acc['false'],
                    'percentage' => $total > 0 ? round(($acc['false'] / $total) * 100, 1) : 0,
                ],
            ],
        ];
    }

    /**
     * The dashboard renders a rich_text field's answers as HTML. Only answers
     * submitted while the field was rich_text were cleaned on the way in: an
     * answer typed into a short-text field that the owner later turned into
     * rich_text is stored as the respondent wrote it. So clean on the way out,
     * as FormSubmissionResource does for the submissions table.
     *
     * @param  array<int, array{value: string}>  $values
     * @return array<int, array{value: string}>
     */
    private function cleanRichText(array $values, array $property): array
    {
        if (($property['type'] ?? null) !== 'rich_text') {
            return $values;
        }

        return array_map(function (array $item): array {
            $item['value'] = Purify::clean((string) $item['value']);

            return $item;
        }, $values);
    }

    private function formatTextList(array $acc, array $property = [], int $formId = 0): array
    {
        $values = $this->generateSignedFileUrls($this->cleanRichText($acc['values'], $property), $property, $formId);

        return [
            'values' => $values,
            'displayed_count' => count($values),
            'total_count' => $acc['value_count'],
            'has_more' => $acc['value_count'] > self::TEXT_LIST_LIMIT,
            'next_offset' => self::TEXT_LIST_LIMIT,
        ];
    }

    /**
     * Generate signed URLs for the field types that hold uploads.
     *
     * Keyed off the whole property, not its type: a `url` field with
     * `file_upload` holds stored file names too, and matching on the type alone
     * left the summary listing them as bare text nobody could open.
     *
     * Values are objects: {value: string, submission_id: int}
     */
    private function generateSignedFileUrls(array $values, array $property, int $formId): array
    {
        if (!SubmissionFilePathService::carriesUploads($property) || $formId <= 0) {
            return $values;
        }

        // The summary payload itself is cached (see CACHE_TTL_MINUTES), so the
        // links inside it have to stay valid well past that window — a
        // shorter-lived signature would be served from cache already expired.
        $form = Form::with('workspace')->find($formId);
        $expiresAt = $form?->workspace
            ? app(ExternalSubmissionFileLinkPolicy::class)->expiresAt($form->workspace)
            : now()->addHours(ExternalSubmissionFileLinkPolicy::DEFAULT_EXPIRATION_HOURS);

        return array_map(function ($item) use ($formId, $expiresAt) {
            if (empty($item['value'])) {
                return $item;
            }

            $item['file_name'] = $item['value'];
            $item['value'] = URL::publicSignedRoute(
                'open.forms.submissions.file',
                [$formId, FilenameUrlEncoder::encode($item['file_name'])],
                $expiresAt
            );

            return $item;
        }, $values);
    }

    private function formatDateSummary(array $acc): array
    {
        if (empty($acc['dates'])) {
            return ['earliest' => null, 'latest' => null, 'count' => 0];
        }

        $sorted = collect($acc['dates'])->sort()->values();

        return [
            'earliest' => $sorted->first(),
            'latest' => $sorted->last(),
            'count' => count($acc['dates']),
        ];
    }

    private function formatMatrix(array $acc, array $property): array
    {
        $rowsData = [];

        foreach ($acc['rows'] as $row => $columns) {
            arsort($columns);
            $rowTotal = array_sum($columns);

            $rowsData[$row] = [
                'distribution' => collect($columns)->map(function ($count, $column) use ($rowTotal) {
                    return [
                        'value' => $column,
                        'count' => $count,
                        'percentage' => $rowTotal > 0 ? round(($count / $rowTotal) * 100, 1) : 0,
                    ];
                })->values()->toArray(),
            ];
        }

        return ['rows' => $rowsData];
    }

    private function formatPayment(array $acc): array
    {
        return [
            'total_amount' => round($acc['total_amount'], 2),
            'transaction_count' => $acc['answered'],
            'average_amount' => $acc['answered'] > 0
                ? round($acc['total_amount'] / $acc['answered'], 2)
                : 0,
        ];
    }

    /**
     * Get additional text values for "Load More" functionality
     */
    public function getFieldTextValues(
        Form $form,
        string $fieldId,
        int $offset = 0,
        ?string $dateFrom = null,
        ?string $dateTo = null,
        string $status = 'completed',
        ?string $timezone = null
    ): ?array {
        // Find the field property
        $property = collect($form->properties)->firstWhere('id', $fieldId);

        if (!$property) {
            return null;
        }

        $query = $this->buildBaseQuery($form, $dateFrom, $dateTo, $status, $timezone);

        // Get submissions with this field value
        $submissions = $query
            ->select(['id', 'data', 'created_at'])
            ->orderByDesc('created_at')
            ->get();

        // Extract values for this field
        $allValues = [];
        foreach ($submissions as $submission) {
            $data = $submission->data ?? [];
            if (!is_array($data)) {
                continue;
            }

            $value = $data[$fieldId] ?? null;
            if ($this->hasValue($value)) {
                // Handle arrays (e.g., file uploads with multiple files)
                if (is_array($value) && !$this->isAssociativeArray($value)) {
                    foreach ($value as $item) {
                        $stringValue = $this->extractStringValue($item);
                        if ($stringValue !== null) {
                            $allValues[] = [
                                'value' => $stringValue,
                                'submission_id' => $submission->id,
                            ];
                        }
                    }
                } else {
                    $stringValue = $this->extractStringValue($value);
                    if ($stringValue !== null) {
                        $allValues[] = [
                            'value' => $stringValue,
                            'submission_id' => $submission->id,
                        ];
                    }
                }
            }
        }

        $totalCount = count($allValues);
        $paginatedValues = array_slice($allValues, $offset, self::TEXT_LIST_LIMIT);

        // Generate signed URLs for file types
        $paginatedValues = $this->generateSignedFileUrls($this->cleanRichText($paginatedValues, $property), $property, $form->id);

        return [
            'values' => $paginatedValues,
            'displayed_count' => count($paginatedValues),
            'total_count' => $totalCount,
            'has_more' => ($offset + self::TEXT_LIST_LIMIT) < $totalCount,
            'next_offset' => $offset + self::TEXT_LIST_LIMIT,
        ];
    }

    public function getFieldBreakdown(
        Form $form,
        string $fieldId,
        string $by,
        ?string $dateFrom,
        ?string $dateTo,
        string $status = 'completed',
        ?string $timezone = null
    ): ?array {
        $timezone ??= 'Asia/Jerusalem';
        $numericProperty = $this->getNumericSummaryProperty($form, $fieldId);

        if ($numericProperty === null) {
            return null;
        }

        $byConfig = $this->getBreakdownDimension($form, $fieldId, $by);
        $cacheKey = $this->getBreakdownCacheKey($form, $fieldId, $by, $dateFrom, $dateTo, $status, $timezone);

        return Cache::remember($cacheKey, self::CACHE_TTL_MINUTES * 60, function () use ($form, $numericProperty, $byConfig, $dateFrom, $dateTo, $status, $timezone) {
            return $this->computeFieldBreakdown($form, $numericProperty, $byConfig, $dateFrom, $dateTo, $status, $timezone);
        });
    }

    private function getNumericSummaryProperty(Form $form, string $fieldId): ?array
    {
        $property = $this->getInputProperties($form)->firstWhere('id', $fieldId);

        if (!$property || $this->getSummaryType($property['type'] ?? '') !== 'numeric_stats') {
            return null;
        }

        return $property;
    }

    private function getBreakdownDimension(Form $form, string $fieldId, string $by): array
    {
        if ($by === '_month') {
            return ['id' => '_month', 'type' => 'month', 'by_type' => 'month', 'multi_valued' => false];
        }

        if ($by === $fieldId) {
            throw ValidationException::withMessages(['by' => trans('validation.in')]);
        }

        $property = collect($form->properties ?? [])->firstWhere('id', $by);

        if (!$property || !$this->isEligibleBreakdownProperty($property)) {
            throw ValidationException::withMessages(['by' => trans('validation.in')]);
        }

        $type = $property['type'];

        return [
            'id' => $by,
            'type' => $type,
            'property' => $property,
            'by_type' => match ($type) {
                'select' => 'choice',
                'multi_select' => 'multi_choice',
                'checkbox' => 'boolean',
                'date' => 'month',
                default => $type,
            },
            'multi_valued' => $type === 'multi_select',
        ];
    }

    private function isEligibleBreakdownProperty(array $property): bool
    {
        return match ($property['type'] ?? null) {
            'select', 'multi_select', 'checkbox', 'number' => true,
            'date' => !($property['date_range'] ?? false),
            'text' => !($property['multi_lines'] ?? false)
                && !($property['secret_input'] ?? false)
                && !($property['generates_uuid'] ?? false)
                && !($property['generates_auto_increment_id'] ?? false),
            default => false,
        };
    }

    private function computeFieldBreakdown(
        Form $form,
        array $numericProperty,
        array $byConfig,
        ?string $dateFrom,
        ?string $dateTo,
        string $status,
        string $timezone
    ): array {
        $query = $this->buildBaseQuery($form, $dateFrom, $dateTo, $status, $timezone);
        $totalSubmissions = $query->count();
        $processedCount = min($totalSubmissions, self::MAX_SUBMISSIONS_FOR_SUMMARY);
        $kind = $this->getNumericKind($numericProperty);
        $values = [];
        $groups = [];
        $empty = $this->newBreakdownAccumulator();
        $total = $this->newBreakdownAccumulator();

        $this->buildBaseQuery($form, $dateFrom, $dateTo, $status, $timezone)
            ->select(['id', 'data', 'created_at'])
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->limit(self::MAX_SUBMISSIONS_FOR_SUMMARY)
            ->chunk(1000, function ($submissions) use ($numericProperty, $byConfig, $timezone, &$groups, &$empty, &$total, &$values) {
                foreach ($submissions as $submission) {
                    $data = $submission->data ?? [];

                    if (!is_array($data)) {
                        continue;
                    }

                    $value = $data[$numericProperty['id']] ?? null;
                    $numericValue = $this->extractNumericValue($value);

                    if ($numericValue === null) {
                        continue;
                    }

                    $values[] = $value;
                    $this->addBreakdownValue($total, $numericValue);
                    $keys = $this->getBreakdownKeys($byConfig, $data, $submission->created_at, $timezone);

                    if ($keys === []) {
                        $this->addBreakdownValue($empty, $numericValue);
                        continue;
                    }

                    foreach ($keys as $keyData) {
                        $key = $keyData['key'];

                        if (!isset($groups[$key])) {
                            $groups[$key] = $this->newBreakdownAccumulator($key, $keyData['label']);
                        }

                        $this->addBreakdownValue($groups[$key], $numericValue);

                        if (array_key_exists('original_label', $keyData)) {
                            $label = $keyData['original_label'];
                            $groups[$key]['label_counts'][$label] = ($groups[$key]['label_counts'][$label] ?? 0) + 1;
                        }
                    }
                }
            });

        $decimals = $kind === 'duration' ? 0 : $this->breakdownDecimals($values);
        $ranked = $this->rankBreakdownGroups($groups, $byConfig['by_type'], $kind, $decimals);

        return [
            'field_id' => $numericProperty['id'],
            'by' => $byConfig['id'],
            'by_type' => $byConfig['by_type'],
            'kind' => $kind,
            'decimals' => $decimals,
            'groups' => $ranked['groups'],
            'others' => $ranked['others'],
            'empty' => $empty['count'] > 0 ? $this->formatBreakdownAccumulator($empty, $kind, $decimals, false) : null,
            'total' => $this->formatBreakdownAccumulator($total, $kind, $decimals, false),
            'multi_valued' => $byConfig['multi_valued'],
            'processed_submissions' => $processedCount,
            'total_submissions' => $totalSubmissions,
            'is_limited' => $totalSubmissions > self::MAX_SUBMISSIONS_FOR_SUMMARY,
        ];
    }

    private function newBreakdownAccumulator(?string $key = null, ?string $label = null): array
    {
        return [
            'key' => $key,
            'label' => $label,
            'count' => 0,
            'sum' => 0.0,
            'label_counts' => [],
        ];
    }

    private function addBreakdownValue(array &$acc, float $value): void
    {
        $acc['count']++;
        $acc['sum'] += $value;
    }

    private function getBreakdownKeys(array $byConfig, array $data, CarbonInterface|string|null $createdAt, string $timezone): array
    {
        if ($byConfig['type'] === 'month') {
            $key = $createdAt instanceof CarbonInterface
                ? $createdAt->copy()->timezone($timezone)->format('Y-m')
                : (string) $createdAt;

            return [['key' => $key, 'label' => $key]];
        }

        $value = $data[$byConfig['id']] ?? null;

        if (!$this->hasValue($value)) {
            return [];
        }

        return match ($byConfig['type']) {
            'select' => $this->breakdownStringKey($value, false),
            'multi_select' => $this->breakdownMultiChoiceKeys($value),
            'checkbox' => [['key' => $this->extractBooleanValue($value) ? 'true' : 'false', 'label' => null]],
            'text' => $this->breakdownStringKey($value, true),
            'number' => $this->breakdownNumberKey($value),
            'date' => $this->breakdownDateKey($value),
            default => [],
        };
    }

    private function breakdownStringKey(mixed $value, bool $normalize): array
    {
        $stringValue = $this->extractStringValue($value);

        if ($stringValue === null) {
            return [];
        }

        $label = trim(preg_replace('/\s+/u', ' ', $stringValue) ?? $stringValue);

        if ($label === '') {
            return [];
        }

        if (!$normalize) {
            return [['key' => $label, 'label' => $label]];
        }

        $key = mb_strtolower($label);
        if (class_exists(\Normalizer::class)) {
            $key = \Normalizer::normalize($key, \Normalizer::FORM_C) ?: $key;
        }

        return [['key' => $key, 'label' => $label, 'original_label' => $label]];
    }

    private function breakdownMultiChoiceKeys(mixed $value): array
    {
        $items = is_array($value) && !$this->isAssociativeArray($value) ? $value : [$value];
        $keys = [];

        foreach ($items as $item) {
            $keys = array_merge($keys, $this->breakdownStringKey($item, false));
        }

        return $keys;
    }

    private function breakdownNumberKey(mixed $value): array
    {
        $key = $this->canonicalNumericKey($value);

        return $key === null ? [] : [['key' => $key, 'label' => $key]];
    }

    private function breakdownDateKey(mixed $value): array
    {
        $stringValue = $this->extractStringValue($value);

        if ($stringValue === null || preg_match('/^\d{4}-\d{2}/', $stringValue) !== 1) {
            return [];
        }

        $key = substr($stringValue, 0, 7);

        return [['key' => $key, 'label' => $key]];
    }

    private function breakdownDecimals(array $values): int
    {
        $decimals = 0;

        foreach ($values as $value) {
            $decimals = max($decimals, $this->numericDecimalPlaces($value));
        }

        return min($decimals, 6);
    }

    private function rankBreakdownGroups(array $groups, string $byType, string $kind, int $decimals): array
    {
        foreach ($groups as &$group) {
            if (($group['label_counts'] ?? []) !== []) {
                $group['label'] = $this->mostFrequentLabel($group['label_counts']);
            }
        }
        unset($group);

        if ($byType === 'month') {
            ksort($groups, SORT_STRING);
            $others = null;

            if (count($groups) > 60) {
                $folded = array_slice($groups, 0, -60, true);
                $groups = array_slice($groups, -60, null, true);
                $others = $this->formatFoldedBreakdown($folded, $kind, $decimals);
            }

            return [
                'groups' => array_map(fn (array $group) => $this->formatBreakdownAccumulator($group, $kind, $decimals, true), array_values($groups)),
                'others' => $others,
            ];
        }

        uasort($groups, function (array $a, array $b) use ($kind) {
            $primary = $kind === 'measure'
                ? $b['count'] <=> $a['count']
                : $b['sum'] <=> $a['sum'];

            if ($primary !== 0) {
                return $primary;
            }

            return strcmp((string) ($a['label'] ?? $a['key']), (string) ($b['label'] ?? $b['key']));
        });

        $others = null;
        if (count($groups) > 10) {
            $folded = array_slice($groups, 10, null, true);
            $groups = array_slice($groups, 0, 10, true);
            $others = $this->formatFoldedBreakdown($folded, $kind, $decimals);
        }

        return [
            'groups' => array_map(fn (array $group) => $this->formatBreakdownAccumulator($group, $kind, $decimals, true), array_values($groups)),
            'others' => $others,
        ];
    }

    private function mostFrequentLabel(array $counts): string
    {
        uksort($counts, fn (string $a, string $b) => $counts[$b] <=> $counts[$a] ?: strcmp($a, $b));

        return (string) array_key_first($counts);
    }

    private function formatFoldedBreakdown(array $groups, string $kind, int $decimals): array
    {
        $folded = $this->newBreakdownAccumulator();

        foreach ($groups as $group) {
            $folded['count'] += $group['count'];
            $folded['sum'] += $group['sum'];
        }

        $formatted = $this->formatBreakdownAccumulator($folded, $kind, $decimals, false);
        $formatted['groups'] = count($groups);

        return $formatted;
    }

    private function formatBreakdownAccumulator(array $acc, string $kind, int $decimals, bool $includeKey): array
    {
        $formatted = [];

        if ($includeKey) {
            $formatted['key'] = $acc['key'];
            $formatted['label'] = $acc['label'];
        }

        $formatted['count'] = $acc['count'];
        $formatted['sum'] = $kind === 'measure' ? null : round($acc['sum'], $decimals);
        $formatted['average'] = $acc['count'] > 0 ? round($acc['sum'] / $acc['count'], 2) : null;

        return $formatted;
    }

    private function getSummaryType(string $fieldType): string
    {
        if (empty($fieldType) || !isset($this->blockTypes[$fieldType])) {
            return 'text_list'; // Safe default
        }

        return $this->blockTypes[$fieldType]['summary_type'] ?? 'text_list';
    }

    private function hasValue(mixed $value): bool
    {
        if ($value === null || $value === '' || $value === []) {
            return false;
        }

        if (is_string($value) && (trim($value) === '' || $value === 'null')) {
            return false;
        }

        return true;
    }

    private function getInputProperties(Form $form): Collection
    {
        return collect($form->properties ?? [])->filter(function ($prop) {
            $type = $prop['type'] ?? null;

            if (!$type || !isset($this->blockTypes[$type])) {
                return false;
            }

            if ($type === 'computed' && !config('formy.computed_fields')) {
                return false;
            }

            return ($this->blockTypes[$type]['is_input'] ?? false) === true;
        });
    }

    private function buildBaseQuery(Form $form, ?string $dateFrom, ?string $dateTo, string $status, ?string $timezone = null)
    {
        return SubmissionReadQuery::forForm($form, $status, $dateFrom, $dateTo, $timezone);
    }

    private function getCacheKey(Form $form, ?string $dateFrom, ?string $dateTo, string $status, string $timezone): string
    {
        $version = $this->getFormSummaryCacheVersion($form);

        return sprintf(
            'form_summary_v3_%d_v%d_%s_%s_%s_%s_%d',
            $form->id,
            $version,
            $dateFrom ?? 'all',
            $dateTo ?? 'all',
            $status,
            $timezone,
            $form->updated_at?->timestamp ?? 0 // Invalidate when form is updated
        );
    }

    private function getBreakdownCacheKey(
        Form $form,
        string $fieldId,
        string $by,
        ?string $dateFrom,
        ?string $dateTo,
        string $status,
        string $timezone
    ): string {
        $version = $this->getFormSummaryCacheVersion($form);

        return sprintf(
            'form_summary_breakdown_v3_%d_v%d_%s_%s_%s_%s_%s_%s_%d',
            $form->id,
            $version,
            $fieldId,
            $by,
            $dateFrom ?? 'all',
            $dateTo ?? 'all',
            $status,
            $timezone,
            $form->updated_at?->timestamp ?? 0
        );
    }
}
