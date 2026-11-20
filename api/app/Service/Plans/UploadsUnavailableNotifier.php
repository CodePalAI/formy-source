<?php

namespace App\Service\Plans;

use App\Mail\UploadsUnavailableMail;
use App\Models\Forms\Form;
use App\Service\Audit\AuditLogger;
use App\Service\Audit\RequestContext;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;

/**
 * Tells an owner that a response arrived without the files their form asks for.
 *
 * A template or the AI can put an upload question on a Free form. Respondents
 * are shown that uploads are unavailable and send the form without a file, so
 * the owner receives answers that silently lack the photos or documents they
 * wanted and has no reason to look at plans. File upload is one of the walls
 * our payers actually bought at; this makes it visible at the moment a
 * response arrives.
 */
final class UploadsUnavailableNotifier
{
    /** At most one message per form per week. */
    public const THROTTLE_DAYS = 7;

    public const GATE = 'uploads_unavailable_email';

    public function notify(Form $form): void
    {
        try {
            $field = $this->unavailableUploadField($form);
            if ($field === null) {
                return;
            }

            $workspace = $form->workspace;
            $owner = $workspace ? PlanPolicy::quotaOwner($workspace) : null;
            if ($owner === null || blank($owner->email)) {
                return;
            }

            if (! DurableThrottle::claim('uploads-unavailable:form:'.$form->id, now()->addDays(self::THROTTLE_DAYS))) {
                return;
            }

            $target = PlanPolicy::minimumTierForFeature('file_upload');
            $sellable = in_array($target, [PlanPolicy::TIER_LITE, PlanPolicy::TIER_BASIC, PlanPolicy::TIER_PRO], true);
            $upgradeUrl = $sellable && PlanPolicy::tierForWorkspace($workspace) === PlanPolicy::TIER_FREE
                ? front_url('/redirect/checkout?'.http_build_query([
                    'plan' => $target,
                    'source_surface' => SignerBlockedNotifier::SOURCE_SURFACE,
                    'gate' => self::GATE,
                ]))
                : front_url('/pricing');
            $fileBytes = $sellable ? PlanPolicy::limit($target, 'file_size_bytes') : null;

            Mail::to($owner)->queue(new UploadsUnavailableMail(
                owner: $owner,
                formTitle: (string) $form->title,
                fieldName: (string) ($field['name'] ?? ''),
                targetTier: $sellable ? $target : null,
                fileSizeMb: is_numeric($fileBytes) ? (int) round($fileBytes / 1_000_000) : null,
                upgradeUrl: $upgradeUrl,
            ));

            AuditLogger::record('plan.uploads_unavailable_notified', [
                'actor' => null,
                'target' => $owner,
                // Raised inside a respondent's request: the event is about the
                // owner, and nothing about the person filling the form belongs
                // in a billing record kept for two years.
                'context' => RequestContext::empty(),
                'summary' => 'A response arrived on a form whose upload question the plan refuses.',
                'meta' => ['form_id' => $form->id, 'workspace_id' => $workspace->id],
            ]);
        } catch (\Throwable $e) {
            Log::error('uploads_unavailable.notify_failed', ['form_id' => $form->id, 'error' => $e->getMessage()]);
        }
    }

    /** The first visible upload question the plan cannot accept files for. */
    private function unavailableUploadField(Form $form): ?array
    {
        $fields = collect($form->properties ?? [])->filter(fn ($field) => is_array($field)
            && (($field['type'] ?? null) === 'files' || (($field['type'] ?? null) === 'url' && ($field['file_upload'] ?? false)))
            && ! ($field['hidden'] ?? false));

        if ($fields->isEmpty() || $form->hasFeature('file_upload')) {
            return null;
        }

        return $fields->first();
    }
}
