<?php

declare(strict_types=1);

namespace App\Services\Evidence\Admission;

use App\Models\Forms\Form;
use App\Models\Workspace;
use App\Service\FeatureFlags\FeatureFlags;
use App\Service\Plans\PlanPolicy;

final class ProfileAdmission
{
    public function __construct(
        private readonly UseAllowlist $allowlist,
        private readonly CustomCodeTrigger $customCode,
        private readonly PlaneReadiness $readiness,
        private readonly ExternalMedia $media,
    ) {
    }

    public function evaluate(Form $form): ?AdmissionDecision
    {
        if (! $this->hasSignatureField($form)) {
            return null;
        }

        $purpose = (string) ($form->signing_document_type ?: 'general');
        $capacity = (string) ($form->signing_signer_capacity ?: 'self');
        $group = $this->allowlist->groupOf($purpose);
        $capacityOptions = $this->allowlist->capacityOptions($purpose);
        $optedIn = (string) $form->signing_evidence_profile === 'protected';
        $custom = $this->customCode->evaluate($form);
        $grant = $form->workspace ? FeatureFlags::workspaceHas($form->workspace, 'protected_signing') : false;
        $enrolled = $grant || self::inPilot($form->workspace);
        $planEligible = $grant || ($form->workspace && PlanPolicy::tierAtLeast(PlanPolicy::tierForWorkspace($form->workspace), PlanPolicy::TIER_LITE));

        $checks = [
            'purpose_blocked' => $group === 'blocked',
            'service_disabled' => ! (bool) config('evidence.enabled', false),
            'purpose_not_allowed' => $group !== 'allowed',
            'capacity_not_allowed' => ! in_array($capacity, $capacityOptions, true),
            'workspace_not_enrolled' => ! $enrolled,
            'plan_not_eligible' => ! $planEligible,
            'form_not_opted_in' => ! $optedIn,
            'custom_css_present' => $custom['css'],
            'custom_code_present' => $custom['js'],
            'custom_code_block_present' => $custom['blocks'],
            // The evidence keeps a media URL, not the bytes, so only Formy's own uploads qualify.
            'external_media_present' => $this->media->urls($form) !== [],
            'multi_party_not_in_pilot' => (bool) $form->signing_flow_enabled,
            'template_not_in_pilot' => $form->document_template !== null,
            // Any form whose later request can rewrite an existing response:
            // edit links, partial drafts and matching-record updates.
            'editable_submissions_not_in_pilot' => (bool) $form->editable_submissions
                || (bool) $form->enable_partial_submissions
                || ! empty($form->database_fields_update),
        ];

        $readiness = ['state' => 'running'];
        if (! in_array(true, $checks, true)) {
            $readiness = $this->readiness->current();
            $checks['plane_paused'] = $readiness['state'] === 'paused';
            $checks['plane_unavailable'] = $readiness['state'] === 'unavailable';
        }

        $reasons = [];
        foreach ($checks as $code => $failed) {
            if ($failed) {
                $reasons[] = new AdmissionReason($code);
            }
        }

        $blocking = array_values(array_filter($reasons, fn (AdmissionReason $reason): bool => $reason->code !== 'form_not_opted_in'));
        $first = $reasons[0]->code ?? null;
        $profile = match (true) {
            $first === 'purpose_blocked' => 'blocked',
            $first === null || in_array($first, ['plane_paused', 'plane_unavailable'], true) => 'protected',
            default => 'standard',
        };
        $availability = $profile === 'protected'
            ? match ($readiness['state'] ?? 'running') {
                'paused' => 'paused',
                'unavailable' => 'unavailable',
                default => 'available',
            }
        : null;

        return new AdmissionDecision(
            $profile,
            $availability,
            $reasons,
            $purpose,
            $group,
            $capacity,
            $capacityOptions,
            $optedIn,
            $blocking === [],
            $custom,
        );
    }

    /**
     * Whether owner-facing protected-evidence controls should exist at all for
     * this workspace. While the service is disabled, or the workspace is in
     * neither the pilot nor a grant, nothing about the profile applies to it,
     * so editors must not show the selector, notices or save confirmations.
     */
    public static function offeredTo(?Workspace $workspace): bool
    {
        return (bool) config('evidence.enabled', false) && self::isEnrolled($workspace);
    }

    private static function isEnrolled(?Workspace $workspace): bool
    {
        return $workspace !== null
            && (FeatureFlags::workspaceHas($workspace, 'protected_signing') || self::inPilot($workspace));
    }

    private static function inPilot(?Workspace $workspace): bool
    {
        return $workspace !== null
            && in_array((string) $workspace->id, (array) config('evidence.pilot_workspace_ids', []), true);
    }

    private function hasSignatureField(Form $form): bool
    {
        return collect($form->properties ?? [])->contains(fn (array $field): bool => ($field['type'] ?? null) === 'signature');
    }
}
