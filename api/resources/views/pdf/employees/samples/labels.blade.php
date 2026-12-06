{{--
    One transparent sprite of the sample hires' names and ID numbers, typed
    in ink. The loader cuts each row out and lays it into a document's slot.
--}}
@extends('pdf.employees.samples.frame')

@section('style')
    .rows { padding: 8px 16px; }
    .rows div { height: 52px; display: flex; align-items: center; justify-content: flex-start; }
    .rows span { font-size: 32px; font-weight: 500; color: #1f2a44; line-height: 1.15; white-space: nowrap; padding: 2px 4px; }
@endsection

@section('body')
    <section class="sheet" data-sheet="1">
        <div class="rows">
            @foreach ($rows as $key => $text)
                <div><span data-row="{{ $key }}" @if (str_starts_with($key, 'id:')) class="ltr" @endif>{{ $text }}</span></div>
            @endforeach
        </div>
    </section>
@endsection
