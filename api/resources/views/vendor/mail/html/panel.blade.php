@props(['dir' => null, 'variant' => null])

@php
$panelDir = in_array($dir, ['ltr', 'rtl', 'auto'], true) ? $dir : null;
$panelAlign = $panelDir === 'rtl' ? 'right' : ($panelDir === 'ltr' ? 'left' : null);
$panelClass = $panelDir === 'ltr' ? 'panel-item ltr-content break-all' : 'panel-item';
$contentClass = $variant === 'code' ? 'panel-content panel-content-code' : 'panel-content';
@endphp

<table class="panel" width="100%" cellpadding="0" cellspacing="0" role="presentation">
<tr>
<td class="{{ $contentClass }}">
<table width="100%" cellpadding="0" cellspacing="0" role="presentation">
<tr>
<td class="{{ $panelClass }}" @if($panelDir) dir="{{ $panelDir }}" @endif @if($panelAlign) align="{{ $panelAlign }}" style="direction: {{ $panelDir }}; text-align: {{ $panelAlign }}; unicode-bidi: plaintext;" @endif>
{{ Illuminate\Mail\Markdown::parse($slot) }}
</td>
</tr>
</table>
</td>
</tr>
</table>
