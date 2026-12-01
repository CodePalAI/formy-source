<?php

namespace App\Service\AI;

use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Support\Facades\Gate;

/**
 * Which workspace an editor AI request is working in.
 *
 * The workspace decides who pays: inside one covered by an enterprise
 * contract, AI is drawn from the organisation's pooled quota and the contract's
 * tier applies; everywhere else the author's own plan does. A form's own
 * workspace always wins. Without a form, the workspace the client names is
 * used only when the author may create forms there, so naming somebody else's
 * workspace can neither borrow its plan nor spend its quota. Anything else
 * resolves to null, which is the self-serve path exactly as before.
 */
final class AiWorkspaceContext
{
    public static function resolve(?User $user, mixed $formId, mixed $workspaceId): ?Workspace
    {
        if ($user === null) {
            return null;
        }

        if (is_numeric($formId) && (int) $formId > 0) {
            $form = Form::query()->find((int) $formId);

            return $form !== null && Gate::forUser($user)->allows('update', $form)
                ? $form->workspace
                : null;
        }

        if (is_numeric($workspaceId) && (int) $workspaceId > 0) {
            $workspace = $user->workspaces()->find((int) $workspaceId);

            return $workspace instanceof Workspace && Gate::forUser($user)->allows('create', [Form::class, $workspace])
                ? $workspace
                : null;
        }

        return null;
    }

    /**
     * The workspace a completion's attributes point at: the form's, then the
     * chat's, then a bulk import's.
     *
     * @param  array<string, mixed>  $attributes
     */
    public static function fromAttributes(?User $user, array $attributes): ?Workspace
    {
        $context = is_array($attributes['context'] ?? null) ? $attributes['context'] : [];
        $import = is_array($context['import'] ?? null) ? $context['import'] : [];

        return self::resolve(
            $user,
            $attributes['form_id'] ?? null,
            $context['workspace_id'] ?? $import['workspace_id'] ?? null,
        );
    }
}
