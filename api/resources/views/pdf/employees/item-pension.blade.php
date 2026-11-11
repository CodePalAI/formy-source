@extends('pdf.employees.layout')

@section('title', $title)

@section('style')
    .choice { margin-top: 18px; }
    .choice td.label { width: 38%; color: var(--ink-muted); }
    .choice td.value { font-weight: 500; }
    .fund { font-size: 15pt; font-weight: 600; margin: 4px 0 0; }
@endsection

@section('body')
    @include('pdf.employees.partials.brand')

    <h1>{{ $title }}</h1>
    <p class="lede">{{ $employeeName }}@if ($idNumber) · ת״ז <span class="ltr">{{ $idNumber }}</span>@endif</p>

    <div class="card">
        <div class="muted">הקרן שנבחרה</div>
        <div class="fund">{{ $fundName ?? '—' }}</div>
        @if ($fundManager)<div class="muted">{{ $fundManager }}</div>@endif
    </div>

    <table class="choice">
        <tbody>
            @foreach ($rows as $row)
                <tr><td class="label">{{ $row[0] }}</td><td class="value">{{ $row[1] }}</td></tr>
            @endforeach
        </tbody>
    </table>

    @include('pdf.employees.partials.signature')
    @include('pdf.employees.partials.footer')
@endsection
