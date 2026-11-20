<?php

namespace App\Models\AI;

use Illuminate\Database\Eloquent\Model;

/**
 * One request sent to the AI provider: what it used, what it cost, how it
 * ended. Append-only, and free of anything the request was about.
 *
 * @see \App\Service\AI\Usage\AiUsageMeter
 */
class AiUsageEvent extends Model
{
    public const UPDATED_AT = null;

    public const OUTCOME_OK = 'ok';
    /** The answer stopped before it finished - a token ceiling, a content filter. Billed. */
    public const OUTCOME_INCOMPLETE = 'incomplete';
    /** The model declined to answer. Billed. */
    public const OUTCOME_REFUSED = 'refused';
    /** The provider answered with something unusable. Billed when it reported usage. */
    public const OUTCOME_INVALID = 'invalid';
    public const OUTCOME_RATE_LIMITED = 'rate_limited';
    public const OUTCOME_PROVIDER_ERROR = 'provider_error';
    /** The request never got an answer: a refused connection or a timeout. Cost unknown. */
    public const OUTCOME_TRANSPORT_ERROR = 'transport_error';
    /** Abandoned before any answer came: the losing request of a hedged call, cancelled once the other answered. Cost unknown. */
    public const OUTCOME_CANCELLED = 'cancelled';
    public const OUTCOME_ERROR = 'error';

    protected $table = 'ai_usage_events';

    protected $guarded = ['id'];

    protected function casts(): array
    {
        return [
            'ai_form_completion_id' => 'integer',
            'user_id' => 'integer',
            'workspace_id' => 'integer',
            'is_guest' => 'boolean',
            'document_units' => 'integer',
            'max_completion_tokens' => 'integer',
            'attempt' => 'integer',
            'prompt_tokens' => 'integer',
            'cached_tokens' => 'integer',
            'cache_write_tokens' => 'integer',
            'completion_tokens' => 'integer',
            'reasoning_tokens' => 'integer',
            'cost_micros' => 'integer',
            'request_bytes' => 'integer',
            'duration_ms' => 'integer',
            'created_at' => 'datetime',
        ];
    }
}
