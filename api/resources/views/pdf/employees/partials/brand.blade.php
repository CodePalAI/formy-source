<div class="brand">
    @if ($logo ?? null)<img src="{{ $logo }}" alt="">@endif
    <span class="org">{{ $orgName }}</span>
    @isset($kicker)<span class="kicker">{{ $kicker }}</span>@endisset
</div>
