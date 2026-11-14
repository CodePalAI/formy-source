<?php

namespace App\Http\Requests\Concerns;

use App\Models\Workspace;
use App\Service\AI\AiWorkspaceContext;

/**
 * The workspace an AI request works in, for gates that depend on it: inside a
 * workspace covered by an enterprise contract the contract's tier applies
 * rather than the author's own. See {@see AiWorkspaceContext}.
 */
trait ResolvesAiWorkspace
{
    private bool $aiWorkspaceResolved = false;

    private ?Workspace $aiWorkspace = null;

    public function aiWorkspace(): ?Workspace
    {
        if (! $this->aiWorkspaceResolved) {
            $this->aiWorkspaceResolved = true;
            $this->aiWorkspace = $this->resolveAiWorkspace();
        }

        return $this->aiWorkspace;
    }

    protected function resolveAiWorkspace(): ?Workspace
    {
        $routeWorkspace = $this->route('workspace');
        if ($routeWorkspace instanceof Workspace) {
            return AiWorkspaceContext::resolve($this->user(), null, $routeWorkspace->id);
        }

        return AiWorkspaceContext::resolve($this->user(), $this->input('form_id'), $this->input('workspace_id'));
    }
}
