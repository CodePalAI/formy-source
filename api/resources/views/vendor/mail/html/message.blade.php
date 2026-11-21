@props(['preheader' => null])

@php
$appearance = isset($emailAppearance) && is_array($emailAppearance) ? $emailAppearance : [];
$logoUrl = $appearance['logoUrl'] ?? null;

// Who sent this and where they are. Required of advertising mail in Israel and
// asked for by every deliverability guide; omitted entirely when no address is
// configured, because a footer with a dangling label reads worse than none.
$senderIdentity = config('email.sender_identity', []);
$senderLine = implode(' · ', array_filter([
    $senderIdentity['name'] ?? null ?: ($senderIdentity['address'] ?? null ? config('app.name') : null),
    $senderIdentity['address'] ?? null,
    $senderIdentity['contact'] ?? null,
]));
// Only worth printing when there is an address; a lone company name adds
// nothing the header did not already say.
$showSenderLine = ! empty($senderIdentity['address'] ?? null);

$footerLineStyle = 'font-size: 13px; line-height: 1.6; color: #68687c; text-align: center !important;';
@endphp
<x-mail::layout :email-appearance="$appearance" :preheader="$preheader">
    {{-- Header --}}
    <x-slot:header>
        @if(!empty($logoUrl))
        <x-mail::header :url="config('app.url')">
            <img src="{{ $logoUrl }}" class="logo" alt="{{ config('app.name') }}" style="max-height: 40px; height: auto; width: auto;">
        </x-mail::header>
        @elseif (!(isset($noBranding) && $noBranding))
        <x-mail::header :url="config('app.url')">
            {{ config('app.name') }}
        </x-mail::header>
        @else
        <div style="margin-top:25px;" />
        @endif
    </x-slot:header>

    {{-- Body --}}
    {{ $slot }}

    {{-- Subcopy --}}
    @isset($subcopy)
    <x-slot:subcopy>
        <x-mail::subcopy>
            {{ $subcopy }}
        </x-mail::subcopy>
    </x-slot:subcopy>
    @endisset

    {{--
        Footer.

        Every line below is flush against the left margin on purpose. This slot
        is run through the Markdown parser, and CommonMark reads any line
        indented by four or more spaces as an indented code block — the markup
        came back wrapped in a <pre>, and the unbalanced tags leaked as literal
        text into the plain-text part of the message. Indenting this to match
        the surrounding Blade is the one edit that silently breaks it.
    --}}
    <x-slot:footer>
        <x-mail::footer>
@if (!(isset($noBranding) && $noBranding))
@if (!empty($mailSupport))
<p style="{{ $footerLineStyle }} margin: 0 0 12px;">{{ $mailSupport['can_reply'] ? __('messages.mail.support.reply') : __('messages.mail.support.contact', ['app' => config('app.name')]) }}<br><a href="mailto:{{ $mailSupport['email'] }}" dir="ltr" style="display: inline-block; unicode-bidi: isolate; color: #68687c; text-decoration: underline;">{{ $mailSupport['email'] }}</a></p>
@endif
@if (!empty($mailUnsubscribeUrl))
<p style="{{ $footerLineStyle }} margin: 0 0 12px;">{{ __('messages.mail.unsubscribe.line') }} <a href="{{ $mailUnsubscribeUrl }}" style="color: #68687c; text-decoration: underline;">{{ __('messages.mail.unsubscribe.link') }}</a></p>
@endif
{{--
    The year-and-name run is bidi-isolated because its trailing full stop is a
    neutral character: set beside Hebrew it takes the paragraph's direction and
    jumps to the far side of the name, rendering ".Formy 2026 ©".
--}}
<p style="{{ $footerLineStyle }} margin: 0;"><span dir="ltr" style="unicode-bidi: isolate;">© {{ date('Y') }} {{ config('app.name') }}.</span> @lang('All rights reserved.')@if ($showSenderLine)<br><span style="unicode-bidi: plaintext;">{{ $senderLine }}</span>@endif</p>
{{-- Branding is suppressed, but the sender's identity is still required of
     advertising mail regardless of whose brand it carries. --}}
@elseif ($showSenderLine)
<p style="{{ $footerLineStyle }} margin: 0;"><span style="unicode-bidi: plaintext;">{{ $senderLine }}</span></p>
@endif
        </x-mail::footer>
    </x-slot:footer>
</x-mail::layout>
