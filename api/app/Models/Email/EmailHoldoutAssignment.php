<?php

namespace App\Models\Email;

use App\Models\Workspace;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One workspace's arm in one email experiment.
 *
 * Written once, at the moment the workspace first becomes eligible for optional
 * onboarding mail, and never rewritten. See the migration for why this is a row
 * and not a hash.
 *
 * @property int $workspace_id
 * @property string $experiment_key
 * @property string $cohort
 * @property \Illuminate\Support\Carbon $assigned_at
 */
class EmailHoldoutAssignment extends Model
{
    use HasFactory;

    /** Receives the optional onboarding mail. */
    public const COHORT_TREATMENT = 'treatment';

    /**
     * Receives none of it.
     *
     * Essential mail — verification, password resets, billing failures, the
     * responses to their own forms — is identical for both arms. A holdout
     * that withheld those would not be measuring the journey, it would be
     * measuring a broken account.
     */
    public const COHORT_HOLDOUT = 'holdout';

    protected $table = 'email_holdout_assignments';

    protected $fillable = [
        'workspace_id',
        'experiment_key',
        'cohort',
        'assigned_at',
    ];

    protected $casts = [
        'assigned_at' => 'datetime',
    ];

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }

    public function isHoldout(): bool
    {
        return $this->cohort === self::COHORT_HOLDOUT;
    }
}
