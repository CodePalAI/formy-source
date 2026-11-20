it('parses paid_at to the exact UTC instant', () => {
	const payment = parsePayment({ status: 'paid', amount: '360.00', paid_at: '2026-10-23T09:41:00.000000Z' });
	assert.equal(Object.prototype.toString.call(payment.paid_at), '[object Date]');
	assert.equal(payment.paid_at.toISOString(), '2026-10-23T09:41:00.000Z');
	assert.equal(payment.status, 'paid');
	assert.equal(payment.amount, '360.00');
});

it('keeps the milliseconds of a fraction', () => {
	assert.equal(parsePayment({ paid_at: '2026-10-23T09:41:05.123456Z' }).paid_at.toISOString(), '2026-10-23T09:41:05.123Z');
});

it('reads the same instant without a fraction', () => {
	assert.equal(parsePayment({ paid_at: '2026-10-23T09:41:00Z' }).paid_at.toISOString(), '2026-10-23T09:41:00.000Z');
});

it('keeps null when the payment has no paid_at', () => {
	assert.equal(parsePayment({ status: 'pending', paid_at: null }).paid_at, null);
});

it('leaves the delivery\'s own payment unchanged', () => {
	const delivered = { paid_at: '2026-10-23T09:41:00.000000Z' };
	parsePayment(delivered);
	assert.equal(delivered.paid_at, '2026-10-23T09:41:00.000000Z');
});

it('returns undefined when the delivery has no payment', () => {
	assert.equal(parsePayment(undefined), undefined);
	assert.equal(parsePayment(null), undefined);
});
