@component('mail::message', [
    'mailSupport' => $mailSupport ?? null,
    'preheader' => $preheader,
])

{{ __('studio.mail.greeting', ['name' => $name]) }}

{{ __('studio.mail.intro') }}

{{ \App\Service\Studio\StudioHebrew::trans('studio.mail.instruction', ['instruction' => $instruction], null, null) }}

@if ($cancelled)
{{ __('studio.mail.cancelled_note') }}
@endif

@if ($green + $yellow + $red + $unchanged > 0)
@component('mail::panel')
**{{ __('studio.mail.counts_title') }}**

@if ($green > 0)
- 🟢 {{ trans_choice('studio.mail.green', $green, ['count' => $green]) }}
@endif
@if ($yellow > 0)
- 🟡 {{ trans_choice('studio.mail.yellow', $yellow, ['count' => $yellow]) }}
@endif
@if ($red > 0)
- 🔴 {{ trans_choice('studio.mail.red', $red, ['count' => $red]) }}
@endif
@if ($unchanged > 0)
- {{ trans_choice('studio.mail.unchanged', $unchanged, ['count' => $unchanged]) }}
@endif
@endcomponent
@endif

@component('mail::button', ['url' => $url])
{{ __('studio.mail.cta') }}
@endcomponent

{{ __('studio.mail.footer') }}

@endcomponent
