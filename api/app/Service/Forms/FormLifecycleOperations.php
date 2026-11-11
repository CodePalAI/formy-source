<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;
use App\Models\User;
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
