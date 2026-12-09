import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  OneKhusaPayoutError,
  OneKhusaPayoutProvider,
  RealOneKhusaPayoutClient,
  type OneKhusaPayoutCredentials,
} from '../src/payouts/oneKhusaPayoutProvider.js';

const credentials: OneKhusaPayoutCredentials = {
  apiKey: 'sandbox-key', apiSecret: 'sandbox-secret', organisationId: 'org-sandbox',
  merchantAccountNumber: 35253486, baseUrl: 'https://api.onekhusa.com/sandbox/v1',
};

describe('OneKhusa single payout provider adapter', () => {
  it('uses the documented sandbox routes, bearer token, and stable idempotency key', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ accessToken: 'x'.repeat(24), expiryInMinutes: 15 }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ merchantAccountNumber: 35253486, transactionReferenceNumber: 'TX-123', responseCode: 'S100' }), { status: 200 }));
    const provider = new OneKhusaPayoutProvider(credentials, new RealOneKhusaPayoutClient(500, fetcher));
    const result = await provider.createPayout({
      sourceReferenceNumber: 'GP1234567890', beneficiaryName: 'Test Beneficiary', beneficiaryAccountNumber: '0999123456',
      connectorId: 123, transactionAmount: 10, transactionDescription: 'Sandbox test', capturedBy: 'merchant@example.mw',
    }, 'giantpay-idempotency-123');

    expect(result).toEqual({ merchantAccountNumber: 35253486, transactionReferenceNumber: 'TX-123', responseCode: 'S100' });
    expect(fetcher.mock.calls[0]?.[0]).toBe('https://api.onekhusa.com/sandbox/v1/account/getAccessToken');
    expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body))).toMatchObject({ merchantAccountNumber: 35253486, organisationId: 'org-sandbox' });
    expect(fetcher.mock.calls[1]?.[0]).toBe('https://api.onekhusa.com/sandbox/v1/disbursements/single/add');
    expect(fetcher.mock.calls[1]?.[1]?.headers).toMatchObject({ Authorization: `Bearer ${'x'.repeat(24)}`, 'X-Idempotency-Key': 'giantpay-idempotency-123' });
    expect(JSON.parse(String(fetcher.mock.calls[1]?.[1]?.body))).toMatchObject({ transactionAmount: 10, connectorId: 123, sourceReferenceNumber: 'GP1234567890' });
  });

  it('keeps transport failures ambiguous so callers must reconcile before retrying', async () => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValue(new Error('connection reset'));
    const client = new RealOneKhusaPayoutClient(100, fetcher);
    await expect(client.getAccessToken(credentials)).rejects.toMatchObject({ definiteRejection: false } satisfies Partial<OneKhusaPayoutError>);
  });

  it('uses the current documented transaction-code fee quote contract', async () => {
    const quote={currencyCode:'MWK',transactionAmount:100,convenienceFeeAmount:1,transactionFeeAmount:2,merchantFeeAmount:0,governmentLevyFeeAmount:0.1,totalFeeBeforeVat:3.1,vatAmount:0.5,netFeeAmount:3.6};
    const fetcher=vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({accessToken:'x'.repeat(24),expiryInMinutes:15}),{status:200}))
      .mockResolvedValueOnce(new Response(JSON.stringify(quote),{status:200}));
    const provider=new OneKhusaPayoutProvider(credentials,new RealOneKhusaPayoutClient(500,fetcher));
    await expect(provider.calculatePayoutFee('MBA',100)).resolves.toEqual(quote);
    expect(fetcher.mock.calls[1]?.[0]).toBe('https://api.onekhusa.com/sandbox/v1/merchants/fees/calculate');
    expect(JSON.parse(String(fetcher.mock.calls[1]?.[1]?.body))).toEqual({merchantAccountNumber:35253486,feeType:'D',transactionCode:'MBA',transactionAmount:100});
  });

  it('verifies the event-specific HMAC-SHA512 against the exact webhook bytes', () => {
    const secret = 'event-secret';
    const raw = Buffer.from(JSON.stringify({
      sourceReferenceNumber: 'GP1234567890', transactionReferenceNumber: 'TX-123', transactionAmount: 10,
      transactionFee: 1, transactionStatusCode: 'S', responseCode: 'S100', connectorId: 123,
      beneficiaryAccountNumber: '0999123456', transactionDate: '2026-12-09T10:00:00Z',
    }));
    const signature = createHmac('sha512', secret).update(raw).digest('hex');
    const provider = new OneKhusaPayoutProvider(credentials, new RealOneKhusaPayoutClient());
    const result = provider.parseAndVerifyWebhook(raw, 'payout.success', signature, { 'payout.success': secret });
    expect(result).toMatchObject({ event: 'payout.success', transactionStatusCode: 'S', beneficiaryAccountNumber: '0999123456' });
    expect(() => provider.parseAndVerifyWebhook(Buffer.from(`${raw.toString()} `), 'payout.success', signature, { 'payout.success': secret })).toThrow(/signature/i);
    expect(() => provider.parseAndVerifyWebhook(raw, 'payout.failed', signature, { 'payout.failed': secret })).toThrow(/status code/i);
  });

  it('rejects production and non-sandbox provider base URLs', () => {
    expect(() => new OneKhusaPayoutProvider({ ...credentials, baseUrl: 'https://api.onekhusa.com/live/v1' })).toThrow(/sandbox/i);
  });
});
