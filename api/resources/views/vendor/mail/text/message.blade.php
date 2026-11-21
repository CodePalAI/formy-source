@component('mail::layout')
    {{-- Header --}}
    @slot('header')
        @if (!(isset($noBranding) && $noBranding))
            @component('mail::header', ['url' => front_url()])
                {{ config('app.name') }}
            @endcomponent
        @endif
    @endslot

    {{-- Body --}}
    {{ $slot }}

    {{-- Subcopy --}}
    @isset($subcopy)
        @slot('subcopy')
            @component('mail::subcopy')
                {{ $subcopy }}
            @endcomponent
        @endslot
    @endisset

    {{-- Footer --}}
    @slot('footer')
        @component('mail::footer')
            @if (!(isset($noBranding) && $noBranding))
                @if (!empty($mailSupport))
                    {{ $mailSupport['can_reply'] ? __('messages.mail.support.reply') : __('messages.mail.support.contact', ['app' => config('app.name')]) }}
                    {{ $mailSupport['email'] }}

                @endif
                © {{ date('Y') }} {{ config('app.name') }}. @lang('All rights reserved.')
            @endif
        @endcomponent
    @endslot
@endcomponent
