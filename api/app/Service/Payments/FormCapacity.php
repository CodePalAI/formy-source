<?php

namespace App\Service\Payments;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Payments\FormPayment;

/**
 * The places a form's response limit counts, when the form takes payments.
 *
 * A response that is waiting for its payment holds its place, so a class
 * cannot be oversold while people are on the payment page. A response whose
 * payment expired or was cancelled gives its place back, so a form closed by
 * its limit reopens by itself. The counts the owner sees do not change: the
 * response is still there.
 */
final class FormCapacity
{
    public const CACHE_KEY = 'payment_places_taken';

    private const CACHE_SECONDS = 15 * 60;

    /** Statuses whose response no longer holds a place. */
    public const FREED_STATUSES = [FormPayment::STATUS_EXPIRED, FormPayment::STATUS_CANCELLED];

    public static function placesTaken(Form $form): int
    {
        return $form->remember(self::CACHE_KEY, self::CACHE_SECONDS, static function () use ($form): int {
            $completed = $form->submissions()->where('status', FormSubmission::STATUS_COMPLETED)->count();
            $freed = FormPayment::query()
                ->where('form_id', $form->id)
                ->whereIn('status', self::FREED_STATUSES)
                ->whereHas('submission', fn ($query) => $query->where('status', FormSubmission::STATUS_COMPLETED))
                ->count();

            return max(0, $completed - $freed);
        });
    }

    /** Does this form count places rather than responses? */
    public static function countsPlaces(Form $form): bool
    {
        return PaymentBlock::formHasBlock($form);
    }

    public static function limitReached(Form $form): bool
    {
        $limit = (int) $form->max_submissions_count;

        return $limit > 0 && $limit <= self::placesTaken($form);
    }

    /** A place was taken or given back. */
    public static function forget(Form $form): void
    {
        $form->forget(self::CACHE_KEY);
        $form->forget('submissions_count');
    }
}
