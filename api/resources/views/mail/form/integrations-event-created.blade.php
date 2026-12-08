@use('App\Service\Email\MailMarkdown')
@component('mail::message', ['mailSupport' => $mailSupport ?? null])

{{ __('messages.mail.integration_issue.greeting') }}

{!! __('messages.mail.integration_issue.body', ['integration' => MailMarkdown::text($integration_name), 'title' => MailMarkdown::text($form->title)]) !!}

@component('mail::panel')
{{$error}}
@endcomponent

@if(($attempts ?? 1) > 1)
{{ __('messages.mail.integration_issue.retried', ['attempts' => $attempts]) }}

@endif
@if($mailed_once_a_day ?? false)
{{ __('messages.mail.integration_issue.webhook_once_a_day') }}

@endif
@if(!empty($error_detail))
{{-- Vendor strings are English inside an RTL email. `.ltr-content` is the
     layout's own escape hatch for exactly this; `dir` is repeated on the
     element so the ordering still holds if a client strips <style>. --}}
<p style="font-size: 13px; color: #6b7280;">
    <b>{{ __('messages.mail.integration_issue.technical_detail') }}</b><br>
    <span dir="ltr" class="ltr-content" style="display: block; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; word-break: break-word;">{!! MailMarkdown::htmlBlock(MailMarkdown::text($error_detail)) !!}</span>
</p>
@endif

{{ __('messages.mail.integration_issue.contact') }}

@endcomponent