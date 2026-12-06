<?php

namespace App\Exceptions;

use App\Service\Plans\PlanPolicy;
use Illuminate\Contracts\Debug\ShouldntReport;
use Illuminate\Http\JsonResponse;
use RuntimeException;
use Throwable;

/**
 * Structured plan-limit denial.
 *
 * Thrown by controllers / requests whenever an authenticated owner/admin
 * action is blocked by the plan matrix. The render payload carries a
 * machine-readable shape the frontend `usePlanLimitUpgrade` composable can
 * classify into a scenario without parsing free text:
 *
 *   { "type": "plan_limit", "code": "active_forms", "feature": "forms",
 *     "limit": 3, "current": 3, "target_plan": "lite", "message": "..." }
 *
 * Public/respondent paths must never throw this — they should render a
 * neutral unavailable state via their own translations.
 *
 * This is expected business-rule control flow, not a fault: it implements
 * {@see ShouldntReport} so plan-limit denials never reach Sentry or the error
 * logs. (Every free-tier user hitting an upgrade gate would otherwise generate
 * an error-level event attributed to that user.)
 */
class PlanLimitException extends RuntimeException implements ShouldntReport
{
    public function __construct(
        public readonly string $limitCode,
        public readonly string $feature,
        public readonly ?int $limit = null,
        public readonly ?int $current = null,
        public readonly ?string $targetPlan = null,
        ?string $message = null,
        public readonly array $context = [],
        ?Throwable $previous = null,
    ) {
        $messageKey = 'messages.plan_limit.' . $limitCode;
        if ($targetPlan === null && !in_array($limitCode, ['ai_prompt_chars', 'sso'], true)) {
            $messageKey = 'messages.plan_limit.unavailable';
        }

        $resolvedMessage = $message ?? trans($messageKey, [
            'limit' => (string) ($limit ?? ''),
            'current' => (string) ($current ?? ''),
            'plan' => $targetPlan === null ? '' : PlanPolicy::tierLabel($targetPlan),
        ]);

        parent::__construct(
            $resolvedMessage === $messageKey
                ? trans('messages.plan_limit.unavailable')
                : $resolvedMessage,
            403,
            $previous,
        );
    }

    /**
     * Laravel will pick this up automatically and short-circuit the default
     * exception rendering pipeline. We emit the structured payload as JSON
     * with HTTP 403 so the FE classifier matches on `data.type` /
     * `data.code` rather than message text.
     */
    public function render($request): JsonResponse
    {
        return new JsonResponse($this->toArray(), 403);
    }

    public function toArray(): array
    {
        return [
            'type' => 'plan_limit',
            'code' => $this->limitCode,
            'feature' => $this->feature,
            'limit' => $this->limit,
            'current' => $this->current,
            'target_plan' => $this->targetPlan,
            'message' => $this->getMessage(),
            'context' => $this->context ?: null,
        ];
    }
}
