<?php

namespace App\Http\Requests\Forms;

use App\Models\Forms\Form;
use App\Open\MentionParser;
use App\Service\Forms\LogicHiddenAnswers;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Support\Facades\Log;

class CreatePaymentIntentRequest extends FormRequest
{
    private ?array $submissionDataWithComputed = null;

    private static ?array $stripeCurrencyCodes = null;

    private const ZERO_DECIMAL_CURRENCIES = [
        'BIF',
        'CLP',
        'DJF',
        'GNF',
        'JPY',
        'KMF',
        'KRW',
        'MGA',
        'PYG',
        'RWF',
        'UGX',
        'VND',
        'VUV',
        'XAF',
        'XOF',
        'XPF',
    ];

    private const THREE_DECIMAL_CURRENCIES = [
        'BHD',
        'JOD',
        'KWD',
        'OMR',
        'TND',
    ];

    public function authorize(): bool
    {
        return true; // Public endpoint
    }

    public function rules(): array
    {
        return [
            'submission_data' => ['sometimes', 'array'],
            'submission_data.*' => ['nullable'],
        ];
    }

    /**
     * Get submission data augmented with backend-computed fields.
     */
    public function getSubmissionDataWithComputed(): array
    {
        if ($this->submissionDataWithComputed !== null) {
            return $this->submissionDataWithComputed;
        }

        $submissionData = $this->input('submission_data', []);
        if (!is_array($submissionData)) {
            $submissionData = [];
        }

        $form = $this->route('form');
        if ($form instanceof Form) {
            // The totals the respondent's screen shows, and so the amount it
            // shows: without the answers their own path hid or skipped.
            $computedValues = LogicHiddenAnswers::computedValues($form, $submissionData);
            $this->submissionDataWithComputed = array_merge($submissionData, $computedValues);
        } else {
            $this->submissionDataWithComputed = $submissionData;
        }

        return $this->submissionDataWithComputed;
    }

    /**
     * Get formatted submission data for mention parsing.
     */
    public function getFormattedSubmissionData(): array
    {
        return collect($this->getSubmissionDataWithComputed())
            ->map(fn ($value, $key) => ['id' => $key, 'value' => $value])
            ->values()
            ->all();
    }

    public function getNormalizedCurrency(mixed $rawCurrency): ?string
    {
        if (!is_string($rawCurrency)) {
            return null;
        }

        $currency = strtoupper(trim($rawCurrency));
        if ($currency === '') {
            return null;
        }

        return in_array($currency, self::getStripeCurrencyCodes(), true) ? $currency : null;
    }

    public function resolveMinorAmount(mixed $rawAmount, string $currency): ?int
    {
        $amount = $this->resolveAmount($rawAmount);
        if ($amount === null || $amount <= 0) {
            $this->logAmountResolutionFailure('non_positive_amount', $rawAmount, $currency);
            return null;
        }

        $multiplier = 10 ** $this->currencyExponent($currency);
        $minorAmount = (int) round($amount * $multiplier, 0, PHP_ROUND_HALF_UP);

        if ($minorAmount <= 0) {
            $this->logAmountResolutionFailure('rounded_to_zero', $rawAmount, $currency);
            return null;
        }

        return $minorAmount;
    }

    /**
     * Emit a single reason-coded log line so a downstream alert can fire on
     * `payment.amount.resolution.failed > 0 / 5min`. Kept minimal on
     * purpose: one event per failure, never includes raw PII.
     */
    private function logAmountResolutionFailure(string $reason, mixed $rawAmount, string $currency): void
    {
        $form = $this->route('form');

        Log::warning('payment.amount.resolution.failed', [
            'reason' => $reason,
            'currency' => $currency,
            'raw_amount_type' => is_object($rawAmount) ? get_class($rawAmount) : gettype($rawAmount),
            'form_id' => $form instanceof Form ? $form->id : null,
        ]);
    }

    /**
     * Parse and resolve the payment amount from a raw value (which may contain mentions).
     */
    public function resolveAmount(mixed $rawAmount): ?float
    {
        if (is_numeric($rawAmount)) {
            $numericAmount = (float) $rawAmount;
            return $numericAmount > 0 ? $numericAmount : null;
        }

        $parsedAmount = (new MentionParser((string) $rawAmount, $this->getFormattedSubmissionData()))
            ->parseAsText();

        $submissionData = $this->getSubmissionDataWithComputed();
        $parsedAmount = preg_replace_callback('/\{([a-zA-Z0-9_-]+)\}/', function (array $matches) use ($submissionData) {
            $fieldId = $matches[1];
            $numericValue = $this->extractNumericValue($submissionData[$fieldId] ?? null);

            return $numericValue === null ? '' : (string) $numericValue;
        }, $parsedAmount) ?? '';

        $normalized = str_replace(',', '', $parsedAmount);
        $matches = [];
        $amount = null;

        if (preg_match('/-?\d+(?:\.\d+)?/', $normalized, $matches)) {
            $amount = (float) $matches[0];
        }

        return ($amount > 0) ? $amount : null;
    }

    private function currencyExponent(string $currency): int
    {
        $normalizedCurrency = strtoupper($currency);

        if (in_array($normalizedCurrency, self::THREE_DECIMAL_CURRENCIES, true)) {
            return 3;
        }

        if (in_array($normalizedCurrency, self::ZERO_DECIMAL_CURRENCIES, true)) {
            return 0;
        }

        return 2;
    }

    private static function getStripeCurrencyCodes(): array
    {
        if (self::$stripeCurrencyCodes !== null) {
            return self::$stripeCurrencyCodes;
        }

        $currencies = json_decode(file_get_contents(resource_path('data/stripe_currencies.json')), true);
        if (!is_array($currencies)) {
            self::$stripeCurrencyCodes = [];
            return self::$stripeCurrencyCodes;
        }

        self::$stripeCurrencyCodes = array_values(array_filter(array_map(function ($currency) {
            if (!is_array($currency) || !isset($currency['code']) || !is_string($currency['code'])) {
                return null;
            }

            return strtoupper($currency['code']);
        }, $currencies)));

        return self::$stripeCurrencyCodes;
    }

    private function extractNumericValue(mixed $value): ?float
    {
        if (is_int($value) || is_float($value)) {
            return (float) $value;
        }

        if (is_bool($value)) {
            return $value ? 1.0 : 0.0;
        }

        if (!is_string($value)) {
            return null;
        }

        $normalized = str_replace(',', '', trim($value));
        if ($normalized === '') {
            return null;
        }

        if (is_numeric($normalized)) {
            return (float) $normalized;
        }

        $matches = [];
        if (preg_match('/-?\d+(?:\.\d+)?/', $normalized, $matches) === 1) {
            return (float) $matches[0];
        }

        return null;
    }
}
