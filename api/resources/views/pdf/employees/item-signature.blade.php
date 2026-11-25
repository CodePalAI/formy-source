@extends('pdf.employees.layout')

@section('title', $title)

@section('body')
    @include('pdf.employees.partials.brand')

    <h1>{{ $title }}</h1>
    <p class="lede">{{ $employeeName }}@if ($idNumber) · ת״ז <span class="ltr">{{ $idNumber }}</span>@endif</p>

    <div class="card">
        <div>{{ $pagesLine }}</div>
        @if ($submittedLine)<div class="muted">{{ $submittedLine }}</div>@endif
    </div>

    @include('pdf.employees.partials.signature')
    @include('pdf.employees.partials.footer')
@endsection
