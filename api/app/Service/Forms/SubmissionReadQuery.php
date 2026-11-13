<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Relations\HasMany;
use InvalidArgumentException;

final class SubmissionReadQuery
{
    public static function forForm(
        Form $form,
        string $status,
        ?string $dateFrom = null,
        ?string $dateTo = null,
        ?string $timezone = null
    ): HasMany {
        if (! in_array($status, ['all', FormSubmission::STATUS_COMPLETED, FormSubmission::STATUS_PARTIAL], true)) {
            throw new InvalidArgumentException('Unsupported submission status.');
        }

        $timezone ??= 'Asia/Jerusalem';
        $query = $form->submissions();
        if ($status !== 'all') {
            $query->where('status', $status);
        }
        if ($dateFrom) {
            $query->where('created_at', '>=', CarbonImmutable::createFromFormat('!Y-m-d', $dateFrom, $timezone)->startOfDay()->utc()->toDateTimeString());
        }
        if ($dateTo) {
            $query->where('created_at', '<', CarbonImmutable::createFromFormat('!Y-m-d', $dateTo, $timezone)->startOfDay()->addDay()->utc()->toDateTimeString());
        }

        return $query;
    }
}
