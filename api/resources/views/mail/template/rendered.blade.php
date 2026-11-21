{{--
    The bridge between admin-authored content and the product's mail branding.

    `$bodyHtml` arrives as a *variable*, already rendered by EmailBlockRenderer.
    That is the point: Blade compiles this file, never the admin's content, so
    nothing an admin types can become PHP. Passing template text into Blade as
    source instead would be remote code execution.

    Wrapped in `x-mail::message` so these emails inherit the same header, logo,
    footer, colours and RTL handling as the hand-written Mailables. A separate
    layout would drift from the rest of the product's mail within a release.
--}}
<x-mail::message :email-appearance="$emailAppearance ?? []" :mail-support="$mailSupport ?? null">
{!! $bodyHtml !!}
</x-mail::message>
