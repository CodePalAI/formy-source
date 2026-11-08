@extends('pdf.employees.layout')

@section('title', $title)

@section('style')
    .answers td.label { width: 38%; color: var(--ink-muted); }
    .answers td.value { font-weight: 500; white-space: pre-wrap; }
    .block { color: var(--ink); margin: 10px 0 14px; }
    .block p { margin: 0 0 6px; }
    .entries { margin-top: 4px; }
    .entries th { font-size: 8.5pt; }
    .entries td { font-weight: 400; padding: 5px 6px; }
@endsection

@section('body')
    @include('pdf.employees.partials.brand')

    <h1>{{ $title }}</h1>
    <p class="lede">{{ $employeeName }}@if ($idNumber) · ת״ז <span class="ltr">{{ $idNumber }}</span>@endif</p>

    <table class="answers">
        <tbody>
            @foreach ($rows as $row)
                @if ($row['type'] === 'block')
                    <tr><td colspan="2"><div class="block">{!! $row['html'] !!}</div></td></tr>
                @elseif ($row['type'] === 'repeater')
                    <tr>
                        <td class="label">{{ $row['label'] }}</td>
                        <td class="value">
                            @if ($row['entries'] === [])
                                <span class="muted">אין</span>
                            @else
                                <table class="entries">
                                    <thead><tr>@foreach ($row['columns'] as $column)<th>{{ $column }}</th>@endforeach</tr></thead>
                                    <tbody>
                                        @foreach ($row['entries'] as $entry)
                                            <tr>@foreach ($entry as $cell)<td>{{ $cell }}</td>@endforeach</tr>
                                        @endforeach
                                    </tbody>
                                </table>
                            @endif
                        </td>
                    </tr>
                @else
                    <tr>
                        <td class="label">{{ $row['label'] }}</td>
                        <td class="value">@if ($row['ltr'] ?? false)<span class="ltr">{{ $row['value'] }}</span>@else{{ $row['value'] }}@endif</td>
                    </tr>
                @endif
            @endforeach
        </tbody>
    </table>

    @include('pdf.employees.partials.signature')
    @include('pdf.employees.partials.footer')
@endsection
