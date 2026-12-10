@use('App\Service\Email\MailMarkdown')
@component('mail::message', [
'noBranding' => $noBranding,
'emailAppearance' => $emailAppearance ?? [],
])

{!! $emailContent !!}

@if(!empty($paymentSummary))
@component('mail::panel')
{{ $paymentSummary }}
@endcomponent
@endif

{{-- The way back to this response in Formy, where the whole form and its PDF
     live. Offered only to the form's own people (see responseUrlFor()). It is
     the email's one button, except when the PDF was too large to attach: the
     download is the action then, and the link moves into the line under it as
     the way to the PDF once that download link has expired. --}}
@if(!empty($responseUrl ?? null) && empty($pdfDownloadUrl))
@component('mail::button', ['url' => $responseUrl])
{{ $responseButtonLabel }}
@endcomponent
@endif

@if(!empty($editSubmissionUrl))
@component('mail::button', ['url' => $editSubmissionUrl])
{{($form->editable_submissions_button_text ?? __('messages.mail.edit_submission_button'))}}
@endcomponent
@endif

@if($pdfAttached ?? false)
<p style="border-top: 1px solid #e5e7eb; padding-top: 16px;">
    {{ __('messages.mail.pdf_attached_note') }}
</p>
@else
@if(!empty($pdfDownloadUrl))
@component('mail::panel')
**{{ __('messages.mail.pdf_too_large_title') }}**

{{ __('messages.mail.pdf_too_large_note') }}@if($integrationData->include_submission_data ?? false) {{ __('messages.mail.pdf_too_large_answers_note') }}@endif
@endcomponent

@component('mail::button', ['url' => $pdfDownloadUrl])
{{ __('messages.mail.pdf_download_button') }}
@endcomponent

{{-- Belongs to the button above, so it stays centred in both directions.
     The RTL layout forces `text-align: right !important` on every paragraph
     in the content cell, which an inline declaration can only outrank with
     its own `!important`. --}}
<p style="font-size: 13px; color: #6b7280; text-align: center !important;">
    {{ $pdfDownloadValidity ?? '' }}@if(!empty($responseUrl ?? null))<br>{!! __('messages.mail.pdf_link_formy_fallback', ['url' => MailMarkdown::text($responseUrl)]) !!}@endif
</p>
@endif
{{--
  Uploaded images are inlined by content id rather than by URL. A remote `src`
  is blocked by default in most desktop clients, so a linked photo shows up as
  an empty box until the recipient clicks "show images".

  Two attributes on the tag below are not decoration:

  - `display: inline-block` rather than `block`. The RTL layout right-aligns
    every paragraph in the content cell, and `text-align` has no effect on a
    block-level box — a Hebrew email would show all its text on the right and
    the photo alone on the left.
  - a concrete `width`. Outlook on Windows renders through Word, which ignores
    `max-width` outright, so a 4000px phone photo would stretch the message far
    past the viewport. `max-width: 100%` still handles narrow phone screens in
    every client that supports it, and `height: auto` keeps the aspect ratio
    when it does.

  Everything from `<p>` to `</p>` below has to stay free of blank lines and of
  four-space indentation: the mail body is rendered through Markdown, and either
  one ends the raw-HTML block and turns the rest of the tag into a code sample.
  That holds for the answers too, which is why they go through
  `MailMarkdown::htmlBlock()`: a blank line typed into an answer would otherwise
  end the block and let the rest of it become live Markdown links and images.
--}}
@if($integrationData->include_submission_data)
@foreach($fields as $field)
@if(isset($field['value']))
<p style="max-width: 100%; white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; border-top: 1px solid #9ca3af;">
<b dir="auto" style="display: block;">{{$field['name']}}</b>
<span dir="auto" style="display: block;">@if(!empty($field['value_is_html'])){!! MailMarkdown::htmlBlock($field['value']) !!}@else{!! MailMarkdown::htmlBlock(e(is_array($field['value']) ? implode(', ', $field['value']) : $field['value'])) !!}@endif</span>
@foreach($field['email_data'] ?? [] as $uploadedFile)
@if(!empty($embeddedImages[$uploadedFile['file_name'] ?? '']))
<img src="cid:{{ $embeddedImages[$uploadedFile['file_name']] }}" alt="{{ $uploadedFile['label'] ?? $uploadedFile['file_name'] }}"@if(!empty($embeddedImageWidths[$uploadedFile['file_name']])) width="{{ $embeddedImageWidths[$uploadedFile['file_name']] }}"@endif style="display: inline-block; width: auto; max-width: 100%; height: auto; max-height: 420px; margin: 12px 0; border-radius: 6px; border: 1px solid #e5e7eb; background-color: #ffffff;">
@endif
@endforeach
</p>
@endif
@endforeach
@endif
@endif

@endcomponent
