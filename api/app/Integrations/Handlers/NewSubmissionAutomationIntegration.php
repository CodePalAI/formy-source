<?php

namespace App\Integrations\Handlers;

/**
 * Deliveries to a connector trigger that promises a *new* submission: the
 * "New Submission" trigger of Formy's n8n node and of its Activepieces piece
 * (`integrations/n8n`, `integrations/activepieces`).
 *
 * The automation family's delivery - one attempt, ten seconds, the trimmed
 * payload - with one rule of its own, the one Zapier's trigger keeps for the
 * same reason: a correction to a response that already exists (the
 * respondent's edit link, an owner's fix) is not sent. Neither platform
 * de-duplicates incoming hooks, so sending it would run the workflow a second
 * time for the same person - a second CRM lead, a second contract. A
 * respondent sending the form again onto the record it matches
 * (`database_fields_update`) is a new submission, and is sent.
 */
abstract class NewSubmissionAutomationIntegration extends ExternalAutomationIntegration
{
    public function handle(): void
    {
        if ($this->event->isEdit && !$this->event->matchedExisting) {
            $this->skip('automation_edit_not_sent');

            return;
        }

        parent::handle();
    }
}
