<?php

namespace App\Service\Payments;

use App\Models\Forms\Form;
use App\Service\Forms\FormBrand;
use App\Models\Payments\FormPayment;
use App\Models\Payments\PaymentAttempt;
use App\Service\Forms\FormSubmissionProcessor;
use App\Services\Pdf\ThankYouPagePdfPayload;

/**
 * What the payer sees on the form's address after submitting, and when they
 * come back from the payment page or with their resume link.
 *
 * The token is their only key, so this shows only what they already know:
 * the form's look, the amount and the product, and the status. Never their
 * answers. The form's ending (its text, redirect and PDF) is given only once
 * the payment is verified.
 */
class RespondentPaymentView
{
    /** The payer's words for each status; `needs_review` is "being checked". */
    public const STATUS_IN_REVIEW = 'in_review';

    public function __construct(private readonly FormSubmissionProcessor $processor)
    {
    }

    public function for(FormPayment $payment, Form $form): array
    {
        $status = $payment->status === FormPayment::STATUS_NEEDS_REVIEW ? self::STATUS_IN_REVIEW : $payment->status;
        $view = [
            'status' => $status,
            'amount_minor' => (int) $payment->amount_minor,
            'currency' => $payment->currency,
            'product_name' => $payment->product_name,
            'max_installments' => (int) $payment->max_installments,
            'test_mode' => (bool) $payment->test_mode,
            'resume_expires_at' => $payment->resume_expires_at?->toIso8601String(),
            'can_pay' => $payment->isPayable() && PaymentsAvailability::killSwitchOn(),
            'last_attempt' => $this->lastAttempt($payment),
            'form' => $this->presentation($form),
        ];

        if ($payment->isPaid()) {
            $view['paid'] = $this->paidFacts($payment);
            $view['ending'] = $this->ending($payment, $form);
        }

        return $view;
    }

    /** A coarse word about the latest page: was the card declined? */
    private function lastAttempt(FormPayment $payment): ?array
    {
        $attempt = $payment->attempts()->latest('id')->first(['id', 'status', 'created_at']);
        if ($attempt === null) {
            return null;
        }

        return [
            'status' => in_array($attempt->status, [PaymentAttempt::STATUS_CREATING, PaymentAttempt::STATUS_ERROR], true)
                ? PaymentAttempt::STATUS_ERROR
                : $attempt->status,
            'created_at' => $attempt->created_at?->toIso8601String(),
        ];
    }

    private function paidFacts(FormPayment $payment): array
    {
        $attempt = $payment->paidAttempt;

        // The payer's own receipt: what Cardcom's page and email already
        // showed them, so they can quote it to the business.
        return array_filter([
            'paid_at' => $payment->paid_at?->toIso8601String(),
            'installments' => $attempt?->installments,
            'transaction_id' => $attempt?->transaction_id,
            'card_last4' => $attempt?->card_last4,
            'document_number' => $attempt?->document_number,
            'document_url' => $this->safeUrl($attempt?->document_url),
        ], static fn ($value) => $value !== null && $value !== '');
    }

    private function ending(FormPayment $payment, Form $form): array
    {
        $submission = $payment->submission;
        $data = is_array($submission?->data) ? $submission->data : [];

        // The thank-you page the form would have shown on submit, as the public
        // form describes it, so the page after paying is the same page.
        return array_merge(
            [
                'submitted_text' => $form->submitted_text,
                're_fillable' => (bool) $form->re_fillable,
                're_fill_button_text' => $form->re_fill_button_text,
                'confetti_on_submission' => (bool) $form->confetti_on_submission,
                'success_template' => $form->success_template,
                'success_cta_text' => $form->success_cta_text,
                'success_cta_url' => $form->success_cta_url,
            ],
            $this->processor->getRedirectData($form, $data),
            $submission === null ? [] : ThankYouPagePdfPayload::buildPayload($form, $submission->id),
        );
    }

    /** The form's look, as a password-protected form shows it: no questions. */
    private function presentation(Form $form): array
    {
        // The look the form itself wears, workspace brand included.
        $look = FormBrand::applyToFormArray(
            [
                'color' => $form->color,
                'font_family' => $form->font_family,
                'logo_picture' => $form->logo_picture,
                'settings' => $form->settings ?? [],
            ],
            FormBrand::effectiveBrand($form->workspace),
            false,
        );
        $background = FormBrand::normalizePageBackground(((array) $look['settings'])['page_background'] ?? null);

        return [
            'title' => $form->title,
            'slug' => $form->slug,
            'dark_mode' => $form->dark_mode,
            'transparent_background' => $form->transparent_background,
            'color' => $look['color'],
            'language' => $form->language,
            'theme' => $form->theme,
            'font_family' => $look['font_family'],
            'text_size' => $form->text_size ?? 'md',
            'width' => $form->width,
            'size' => $form->size,
            'border_radius' => $form->border_radius,
            'layout_rtl' => $form->layout_rtl,
            'no_branding' => $form->no_branding,
            'logo_picture' => $look['logo_picture'],
            'logo_settings' => $form->logo_settings ?? new \stdClass(),
            'cover_picture' => $form->cover_picture,
            'cover_settings' => $form->cover_settings ?? new \stdClass(),
            'custom_css' => $form->custom_css,
            'settings' => $background === null ? new \stdClass() : ['page_background' => $background],
        ];
    }

    private function safeUrl(?string $url): ?string
    {
        if ($url === null || filter_var($url, FILTER_VALIDATE_URL) === false) {
            return null;
        }

        return parse_url($url, PHP_URL_SCHEME) === 'https' ? $url : null;
    }
}
