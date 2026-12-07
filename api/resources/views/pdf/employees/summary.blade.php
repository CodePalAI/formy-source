@extends('pdf.employees.layout')

@section('title', 'סיכום קליטה')

@section('style')
    .hero { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; margin-bottom: 18px; }
    .hero .who .id { color: var(--ink-muted); font-size: 10pt; }
    .chip { display: inline-block; border-radius: 999px; padding: 3px 11px; font-size: 9pt; font-weight: 500; border: 1px solid var(--stroke); background: var(--mist); white-space: nowrap; }
    .chip.completed { background: var(--done-surface); border-color: var(--done); color: var(--done); }
    .chip.returned { background: var(--danger-surface); border-color: var(--danger); color: var(--danger); }
    .chip.review { background: var(--review-surface); border-color: var(--review-edge); color: var(--review-ink); }
    .progress { color: var(--ink-muted); font-size: 9pt; margin-top: 5px; text-align: end; }
    .facts { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px 18px; }
    .fact .label { color: var(--ink-muted); font-size: 8.5pt; }
    .fact .value { font-weight: 500; }
    .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 14px; }
    .pair .card h3 { margin: 0 0 6px; font-size: 10pt; font-weight: 600; }
    .pair .card .row { display: flex; justify-content: space-between; gap: 10px; padding: 2px 0; }
    .pair .card .row .label { color: var(--ink-muted); }
    .route td.name { font-weight: 500; }
    .route td.date { white-space: nowrap; color: var(--ink-muted); font-size: 9pt; }
    .optional { color: var(--ink-muted); font-size: 8.5pt; font-weight: 400; }
@endsection

@section('body')
    <div class="brand">
        @if ($logo)<img src="{{ $logo }}" alt="">@endif
        <span class="org">{{ $orgName }}</span>
        <span class="kicker">סיכום קליטה</span>
    </div>

    <div class="hero">
        <div class="who">
            <h1>{{ $employee['full_name'] }}</h1>
            @if ($employee['id_number'])
                <div class="id">ת״ז <span class="ltr">{{ $employee['id_number'] }}</span></div>
            @endif
        </div>
        <div>
            <span class="chip {{ $status }}">{{ $statusLabel }}</span>
            <div class="progress">{{ $progress['done'] }} מתוך {{ $progress['total'] }} הושלמו</div>
        </div>
    </div>

    <div class="card">
        <div class="facts">
            @foreach ($facts as $fact)
                <div class="fact">
                    <div class="label">{{ $fact['label'] }}</div>
                    <div class="value">@if ($fact['ltr'])<span class="ltr">{{ $fact['value'] }}</span>@else{{ $fact['value'] }}@endif</div>
                </div>
            @endforeach
        </div>
    </div>

    <div class="pair">
        <div class="card">
            <h3>פנסיה</h3>
            @forelse ($pension as $row)
                <div class="row"><span class="label">{{ $row[0] }}</span><span>{{ $row[1] }}</span></div>
            @empty
                <div class="muted">אין טופס פנסיה בתיק.</div>
            @endforelse
        </div>
        @if ($showBank)
            <div class="card">
                <h3>חשבון בנק</h3>
                @forelse ($bank as $row)
                    <div class="row"><span class="label">{{ $row[0] }}</span><span class="ltr">{{ $row[1] }}</span></div>
                @empty
                    <div class="muted">הפרטים לא נקראו מהמסמך. אפשר לראות אותם באישור הבנק בתיק.</div>
                @endforelse
            </div>
        @else
            <div class="card">
                <h3>חוזה</h3>
                <div class="row"><span class="label">מצב</span><span>{{ $contractLine }}</span></div>
            </div>
        @endif
    </div>

    @if ($showBank)
        <div class="card" style="margin-top: 12px;">
            <div class="row" style="display:flex;justify-content:space-between;"><span class="muted">חוזה</span><span>{{ $contractLine }}</span></div>
        </div>
    @endif

    <h2>מסמכי הקליטה</h2>
    <table class="route">
        <thead>
            <tr><th style="width: 52px;">מפתוח</th><th>מסמך</th><th style="width: 120px;">מצב</th><th style="width: 74px;">הוגש</th><th style="width: 130px;">אושר</th></tr>
        </thead>
        <tbody>
            @foreach ($checklist as $row)
                <tr>
                    <td><span class="mark {{ $row['state'] }}">{{ $row['index'] }}</span></td>
                    <td class="name">{{ $row['name'] }}@unless ($row['required']) <span class="optional">(רשות)</span>@endunless</td>
                    <td><span class="state {{ $row['state'] }}"><span class="glyph">{{ $row['glyph'] }}</span>{{ $row['label'] }}</span></td>
                    <td class="date">{{ $row['submitted'] ?? '—' }}</td>
                    <td class="date">{{ $row['reviewed'] ?? '—' }}</td>
                </tr>
            @endforeach
        </tbody>
    </table>

    <div class="footer"><span>הופק ב-Formy · {{ $generated }}</span><span>{{ $orgName }}</span></div>
@endsection
