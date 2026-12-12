import { describe, expect, it } from 'vitest';
import { scanToPayApi } from './scanToPay';

describe('scanToPayApi mock routes', () => {
  it('lists QR codes through the registered mock handlers', async () => {
    const result = await scanToPayApi.list({ page: 1, pageSize: 10 });
    expect(result.data.length).toBeGreaterThan(0);
    expect(result.data[0]).toHaveProperty('checkoutUrl');
  });

  it('loads public QR checkout details through the registered mock handlers', async () => {
    const result = await scanToPayApi.getCheckoutInfo('demo_qr_custom______________________________');
    expect(result).toMatchObject({ mode: 'CUSTOMER_ENTERED', status: 'READY', minAmountMinor: 50000 });
  });
});
