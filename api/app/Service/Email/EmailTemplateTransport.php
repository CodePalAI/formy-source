<?php

namespace App\Service\Email;

class EmailTemplateTransport
{
    public function __construct(private readonly EmailConsentService $consent)
    {
    }

    public function mailerName(string $category): string
    {
        $default = (string) config('mail.default');

        if ($this->consent->isOptional($category)
            && config('mail.mailers.'.$default.'.transport') === 'ses'
            && filled(config('mail.mailers.ses-engagement.options.ConfigurationSetName'))) {
            return 'ses-engagement';
        }

        return $default;
    }
}
