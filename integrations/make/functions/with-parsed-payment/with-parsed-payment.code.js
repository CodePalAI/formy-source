function withParsedPayment(delivery) {
	// The delivery with its `payment` collection passed through parsePayment,
	// so `paid_at` is a date. A delivery without a payment comes back as it
	// was: setting the key in the webhook's output instead would give every
	// such bundle an empty `payment`.
	if (!delivery || typeof delivery !== 'object' || !delivery.payment) {
		return delivery;
	}

	return Object.assign({}, delivery, { payment: iml.parsePayment(delivery.payment) });
}
