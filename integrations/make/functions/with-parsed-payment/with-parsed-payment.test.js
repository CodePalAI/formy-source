it('parses the payment of a delivery that has one', () => {
	const delivery = withParsedPayment({ submission_id: 1337, payment: { status: 'paid', paid_at: '2026-10-23T09:41:00.000000Z' } });
	assert.equal(delivery.submission_id, 1337);
	assert.equal(delivery.payment.status, 'paid');
	assert.equal(Object.prototype.toString.call(delivery.payment.paid_at), '[object Date]');
	assert.equal(delivery.payment.paid_at.toISOString(), '2026-10-23T09:41:00.000Z');
});

it('adds no payment key to a delivery without one', () => {
	const delivery = withParsedPayment({ submission_id: 1338 });
	assert.equal(Object.prototype.hasOwnProperty.call(delivery, 'payment'), false);
	assert.equal(delivery.submission_id, 1338);
});
