function parsePayment(payment) {
	// The `payment` collection of a Formy delivery, with `paid_at` as a date.
	//
	// Formy sends `paid_at` as ISO 8601 text in UTC with microseconds, for
	// example "2026-10-23T09:41:00.000000Z", and the trigger's interface types
	// it as a date, so the webhook's output parses it here. The format reads
	// the same instant without the fraction too. An unpaid payment has no
	// `paid_at` and keeps null. A delivery without a payment has no `payment`
	// key: this returns undefined for it, so the bundle gains no empty one.
	if (!payment || typeof payment !== 'object') {
		return undefined;
	}

	const parsed = Object.assign({}, payment);
	parsed.paid_at = typeof payment.paid_at === 'string' && payment.paid_at !== ''
		? iml.parseDate(payment.paid_at, 'YYYY-MM-DDTHH:mm:ss.SSSSSSZ')
		: null;

	return parsed;
}
