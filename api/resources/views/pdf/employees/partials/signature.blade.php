@if (($signatureImage ?? null) || ($signedLine ?? null) || ($confirmedLine ?? null))
    <div class="signature">
        @if ($consentText ?? null)<p class="muted" style="margin: 0 0 6px;">{{ $consentText }}</p>@endif
        @if ($signatureImage ?? null)<img src="{{ $signatureImage }}" alt="">@endif
        @if ($signedLine ?? null)<div>{{ $signedLine }}</div>@endif
        @if ($confirmedLine ?? null)<div>{{ $confirmedLine }}</div>@endif
    </div>
@endif
