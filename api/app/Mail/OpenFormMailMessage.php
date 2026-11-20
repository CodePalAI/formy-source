<?php

namespace App\Mail;

use App\Service\Email\EmailSupport;
use Illuminate\Notifications\Messages\MailMessage;

class OpenFormMailMessage extends MailMessage
{
    /**
     * The line an inbox prints after the subject.
     *
     * This lives here rather than being passed through `with()`, which on a
     * MailMessage appends a body line rather than setting view data, and
     * `markdown()`/`view()`, which replace the whole view-data array along with
     * the view itself. Giving it a named setter also keeps the fluent
     * notifications consistent with the `preheader` prop on the Blade
     * templates, so both render paths reach the same slot in the layout.
     */
    protected ?string $preheader = null;

    public function preheader(?string $preheader): static
    {
        $this->preheader = $preheader;

        return $this;
    }

    public function data(): array
    {
        return array_merge(parent::data(), [
            'mailSupport' => app(EmailSupport::class)->footer(
                array_column($this->replyTo, 0),
                empty($this->from) ? [] : [$this->from[0]],
                $this->mailer,
            ),
            'preheader' => $this->preheader,
        ]);
    }
}
