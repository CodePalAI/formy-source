<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;
use App\Models\User;
use App\Service\Auth\EmailVerificationGate;
use App\Service\Plans\PlanPolicy;
use App\Service\Plans\SignedAllowance;
use RuntimeException;

final readonly class FormLifecycleOperations
{
    public function __construct(private FormDefinitionOperations $definitions)
    {
    }

    public function trash(User $actor, Form $target, int $expectedRevision): array
    {
        return $this->definitions->locked($actor, $target, $expectedRevision, function (Form $form): array {
            $status = 'no_op';
            if (! $form->trashed()) {
                $form->delete();
                $status = 'updated';
            }

            return [
                'form' => $form,
                'status' => $status,
                'definition_revision' => $form->definition_revision,
                'etag' => $form->definitionEtag(),
            ];
        }, 'delete');
    }

    /**
     * Makes a draft or closed form public, the one way the dashboard, a bulk
     * publish and an approved MCP publish all do it. The gates run under the
     * actor, workspace and form locks, so an email that lost its verification
     * or a workspace that filled up since the caller looked refuses here.
     */
    public function publish(User $actor, Form $target, int $expectedRevision, string $surface): array
    {
        return $this->definitions->locked($actor, $target, $expectedRevision, function (Form $form) use ($actor, $surface): array {
            abort_if($form->trashed(), 404);
            $status = 'no_op';
            $signatureFormOpened = false;
            if ($form->visibility !== 'public') {
                EmailVerificationGate::assertCanPublishForms($actor, ['surface' => $surface, 'form_id' => $form->id]);
                PlanPolicy::assertCanActivateForm($form->workspace, $form->id);
                // A draft may hold more questions than the plan publishes.
                PlanPolicy::assertFieldCount($form->workspace, $form->properties ?? [], ['action' => 'publish']);
                $before = clone $form;
                // Kept once set: the dashboard shows when the form first went
                // live, not its most recent toggle.
                if ($form->published_at === null) {
                    $form->published_at = now();
                }
                $form->visibility = 'public';
                if (! $form->save()) {
                    throw new RuntimeException('The native form save did not persist the visibility change.');
                }
                $status = 'updated';
                $signatureFormOpened = SignedAllowance::opensSignatureForm($before, $form);
            }

            return [
                'form' => $form,
                'status' => $status,
                'definition_revision' => $form->definition_revision,
                'etag' => $form->definitionEtag(),
                'signature_form_opened' => $signatureFormOpened,
            ];
        });
    }

    public function unpublish(User $actor, Form $target, int $expectedRevision): array
    {
        return $this->definitions->locked($actor, $target, $expectedRevision, function (Form $form): array {
            abort_if($form->trashed(), 404);
            $status = 'no_op';
            if ($form->visibility !== 'draft') {
                $form->visibility = 'draft';
                if (! $form->save()) {
                    throw new RuntimeException('The native form save did not persist the visibility change.');
                }
                $status = 'updated';
            }

            return [
                'form' => $form,
                'status' => $status,
                'definition_revision' => $form->definition_revision,
                'etag' => $form->definitionEtag(),
            ];
        });
    }
}
