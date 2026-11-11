@extends('pdf.employees.layout')

@section('title', $title)

@section('page_margin', '0')

@section('style')
    .sheet { position: relative; width: 210mm; height: 296.5mm; overflow: hidden; break-after: page; }
    .sheet img.page { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
    .sheet .spot { position: absolute; display: flex; align-items: center; justify-content: center; font-weight: 600;
                   color: #1d3fb3; font-size: 10.5pt; line-height: 1.1; white-space: nowrap; overflow: hidden; }
    .sheet .spot span { background: rgba(255, 255, 255, 0.82); padding: 0 3px; border-radius: 3px; }
    .text-sheet { padding: 16mm 15mm 20mm; break-after: page; }
    .text-sheet .body { white-space: pre-wrap; line-height: 1.7; }
    .closing { padding: 16mm 15mm 20mm; }
    .closing-foot { margin-top: 26px; font-size: 8pt; color: var(--ink-muted); }
    .closing .digest { font-size: 8pt; color: var(--ink-muted); word-break: break-all; margin-top: 18px; }
@endsection

@section('body')
    @foreach ($sheets as $sheet)
        <section class="sheet">
            <img class="page" src="{{ $sheet['image'] }}" alt="">
            @foreach ($sheet['spots'] as $spot)
                <div class="spot" style="left: {{ $spot['x'] }}%; top: {{ $spot['y'] }}%; width: {{ $spot['w'] }}%; height: {{ $spot['h'] }}%;"><span @if ($spot['ltr']) class="ltr" @endif>{{ $spot['value'] }}</span></div>
            @endforeach
        </section>
    @endforeach

    @if ($text !== null)
        <section class="text-sheet">
            @include('pdf.employees.partials.brand')
            <h1>{{ $title }}</h1>
            <div class="body">{{ $text }}</div>
        </section>
    @endif

    <section class="closing">
        @include('pdf.employees.partials.brand')
        <h1>אישור החוזה</h1>
        <p class="lede">{{ $employeeName }}@if ($idNumber) · ת״ז <span class="ltr">{{ $idNumber }}</span>@endif</p>
        <div class="card">
            <div><strong>{{ $contractName }}</strong></div>
            @if ($contractFile)<div class="muted">{{ $contractFile }}</div>@endif
        </div>
        @include('pdf.employees.partials.signature')
        @if ($digest)<div class="digest">טביעת אצבע של קובץ החוזה (SHA-256): <span class="ltr">{{ $digest }}</span></div>@endif
        <div class="closing-foot">הופק ב-Formy · {{ $generated }}</div>
    </section>
@endsection
