<?php

declare(strict_types=1);

namespace App\Services\Evidence\Admission;

use App\Models\Forms\Form;
use App\Service\Forms\FormCustomDomainPolicy;

final class CustomCodeTrigger
{
    /** @return array{css: bool, js: bool, blocks: bool} */
    public function evaluate(Form $form): array
    {
        $workspaceSettings = (array) ($form->workspace?->settings ?? []);
        $workspaceCss = trim((string) ($workspaceSettings['custom_css'] ?? '')) !== '';
        $workspaceJs = trim((string) ($workspaceSettings['custom_code'] ?? '')) !== '';
        $formCss = trim((string) ($form->custom_css ?? '')) !== '';
        $formJs = trim((string) ($form->custom_code ?? '')) !== '';

        $hasCustomDomain = trim((string) ($form->custom_domain ?? '')) !== ''
            || $this->workspaceHasCustomDomain($form);
        $selfHostedRunsCustomJs = FormCustomDomainPolicy::selfHostedRunsCustomCode();

        // Matches the runtime injectors: CSS from workspace/form is rendered on every public form;
        // JS is injected only where custom domains are used, or when self-hosted installs opt in.
        return [
            'css' => $workspaceCss || $formCss,
            'js' => ($workspaceJs || $formJs) && ($hasCustomDomain || $selfHostedRunsCustomJs),
            'blocks' => $this->hasCodeBlock($form) && ($hasCustomDomain || $selfHostedRunsCustomJs),
        ];
    }

    private function workspaceHasCustomDomain(Form $form): bool
    {
        $domains = $form->workspace?->custom_domains;

        return is_array($domains) && count(array_filter($domains)) > 0;
    }

    private function hasCodeBlock(Form $form): bool
    {
        foreach ((array) ($form->properties ?? []) as $property) {
            if (! is_array($property) || ($property['type'] ?? null) !== 'nf-code') {
                continue;
            }
            if (trim((string) ($property['content'] ?? '')) !== '') {
                return true;
            }
        }

        return false;
    }
}
