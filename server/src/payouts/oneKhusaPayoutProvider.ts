import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

export interface OneKhusaPayoutCredentials {
  apiKey: string;
  apiSecret: string;
  organisationId: string;
  merchantAccountNumber: number;
  baseUrl: string;
}

export interface OneKhusaPayoutInput {
  sourceReferenceNumber: string;
  beneficiaryName: string;
  beneficiaryAccountNumber: string;
  connectorId: number;
  transactionAmount: number;
  transactionDescription: string;
  capturedBy: string;
}

export interface OneKhusaPayoutAcknowledgement {
  merchantAccountNumber: number;
  transactionReferenceNumber: string;
  responseCode: string;
}

export interface OneKhusaPayoutStatus {
  merchantAccountNumber?: number | string;
  transactionReferenceNumber: string;
  sourceReferenceNumber?: string;
  amountSent?: number;
  transactionAmount?: number;
  sourceCurrencyCode?: string;
  currencyCode?: string;
  transactionFee?: number;
  transactionStatusCode: string;
  transactionStatusName?: string;
  responseCode?: string;
  responseMessage?: string;
  beneficiaryAccountNumber?: number | string;
}

export interface OneKhusaFeeQuote {
  currencyCode: string;
  transactionAmount: number;
  convenienceFeeAmount: number;
  transactionFeeAmount: number;
  merchantFeeAmount: number;
  governmentLevyFeeAmount: number;
  totalFeeBeforeVat: number;
  vatAmount: number;
  netFeeAmount: number;
}

export interface OneKhusaPayoutWebhook {
  event: 'payout.success' | 'payout.failed' | 'payout.reversed';
  sourceReferenceNumber: string;
  transactionReferenceNumber: string;
  transactionAmount: number;
  transactionFee: number;
  transactionStatusCode: 'S' | 'F' | 'R';
  responseCode: string;
  connectorId: number;
  beneficiaryAccountNumber: string;
  beneficiaryAccountName?: string;
  sourceAccountNumber?: string;
  transactionDescription?: string;
  transactionCode?: string;
  transactionDate: string;
  processedDate?: string;
}

export interface OneKhusaPayoutClient {
  getAccessToken(credentials: OneKhusaPayoutCredentials): Promise<{ accessToken: string; expiryInMinutes: number }>;
  addSinglePayout(input: OneKhusaPayoutInput, merchantAccountNumber: number, accessToken: string, idempotencyKey: string): Promise<OneKhusaPayoutAcknowledgement>;
  getSinglePayout(merchantAccountNumber: number, transactionReferenceNumber: string, accessToken: string): Promise<OneKhusaPayoutStatus>;
  findSinglePayout(merchantAccountNumber: number, sourceReferenceNumber: string, transactionDate: string, accessToken: string): Promise<OneKhusaPayoutStatus[]>;
  calculatePayoutFee(merchantAccountNumber: number, transactionCode: 'MBA'|'MMW', transactionAmount: number, accessToken: string): Promise<OneKhusaFeeQuote>;
  reviewSinglePayout(merchantAccountNumber: number, transactionReferenceNumber: string, actionedBy: string, accessToken: string, idempotencyKey: string): Promise<OneKhusaPayoutAcknowledgement>;
  approveSinglePayout(merchantAccountNumber: number, transactionReferenceNumber: string, actionedBy: string, accessToken: string, idempotencyKey: string): Promise<OneKhusaPayoutAcknowledgement>;
}

export class OneKhusaPayoutError extends Error {
  constructor(message: string, public readonly httpStatus?: number, public readonly definiteRejection = false) {
    super(message);
    this.name = 'OneKhusaPayoutError';
  }
}

const tokenResponse = z.object({ accessToken: z.string().min(20), expiryInMinutes: z.number().int().positive() });
const acknowledgement = z.object({ merchantAccountNumber: z.union([z.number().int(), z.string()]), transactionReferenceNumber: z.string().min(1).max(100), responseCode: z.string().min(1).max(40) });
const statusResponse = z.object({
  merchantAccountNumber: z.union([z.number().int(), z.string()]).optional(),
  transactionReferenceNumber: z.string().min(1).max(100),
  sourceReferenceNumber: z.string().min(1).max(100).optional(),
  amountSent: z.number().finite().nonnegative().optional(),
  transactionAmount: z.number().finite().nonnegative().optional(),
  sourceCurrencyCode: z.string().length(3).optional(),
  currencyCode: z.string().length(3).optional(),
  transactionFee: z.number().finite().nonnegative().optional(),
  transactionStatusCode: z.string().min(1).max(8),
  transactionStatusName: z.string().max(80).optional(),
  responseCode: z.string().max(40).optional(),
  responseMessage: z.string().max(300).optional(),
  beneficiaryAccountNumber: z.union([z.number().int(), z.string()]).optional(),
}).passthrough();
const feeQuoteResponse = z.object({
  currencyCode: z.string().length(3),
  transactionAmount: z.number().finite().nonnegative(),
  convenienceFeeAmount: z.number().finite().nonnegative(),
  transactionFeeAmount: z.number().finite().nonnegative(),
  merchantFeeAmount: z.number().finite().nonnegative(),
  governmentLevyFeeAmount: z.number().finite().nonnegative(),
  totalFeeBeforeVat: z.number().finite().nonnegative(),
  vatAmount: z.number().finite().nonnegative(),
  netFeeAmount: z.number().finite().nonnegative(),
}).passthrough();
const payoutWebhook = z.object({
  sourceReferenceNumber: z.string().min(5).max(100),
  transactionReferenceNumber: z.string().min(1).max(100),
  transactionAmount: z.number().finite().positive(),
  transactionFee: z.number().finite().nonnegative(),
  transactionStatusCode: z.enum(['S','F','R']),
  responseCode: z.string().min(1).max(40),
  connectorId: z.number().int().positive(),
  beneficiaryAccountNumber: z.union([z.number().int(),z.string()]).transform(String),
  beneficiaryAccountName: z.string().max(160).optional(),
  sourceAccountNumber: z.union([z.number().int(),z.string()]).transform(String).optional(),
  transactionDescription: z.string().max(200).optional(),
  transactionCode: z.string().max(40).optional(),
  transactionDate: z.string().datetime({ offset: true }),
  processedDate: z.string().datetime({ offset: true }).optional(),
}).passthrough();

export class RealOneKhusaPayoutClient implements OneKhusaPayoutClient {
  readonly baseUrl = 'https://api.onekhusa.com/sandbox/v1';
  constructor(private readonly timeoutMs = 15_000, private readonly fetcher: typeof fetch = fetch) {}

  private async request<T>(baseUrl: string, method: 'POST' | 'PUT', path: string, body: unknown, headers: Record<string,string> = {}): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetcher(`${baseUrl}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'Accept-Language': 'en', ...headers },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      const responseBody = await response.text();
      if (!response.ok) throw new OneKhusaPayoutError(`OneKhusa ${method} ${path} returned HTTP ${response.status}`, response.status, response.status >= 400 && response.status < 500);
      if (!responseBody.trim()) throw new OneKhusaPayoutError(`OneKhusa ${method} ${path} returned an empty response.`);
      let parsed: unknown;
      try { parsed = JSON.parse(responseBody); }
      catch { throw new OneKhusaPayoutError(`OneKhusa ${method} ${path} returned invalid JSON.`); }
      return parsed as T;
    } catch (error) {
      if (error instanceof OneKhusaPayoutError) throw error;
      // A transport failure is ambiguous for mutating calls. The caller must
      // reconcile by provider reference/source reference before any retry.
      throw new OneKhusaPayoutError('OneKhusa request outcome is unknown.');
    } finally { clearTimeout(timer); }
  }

  async getAccessToken(credentials: OneKhusaPayoutCredentials) {
    const value = await this.request<unknown>(credentials.baseUrl, 'POST', '/account/getAccessToken', {
      apiKey: credentials.apiKey,
      apiSecret: credentials.apiSecret,
      organisationId: credentials.organisationId,
      merchantAccountNumber: credentials.merchantAccountNumber,
    });
    const parsed = tokenResponse.safeParse(value);
    if (!parsed.success) throw new OneKhusaPayoutError('OneKhusa returned an invalid access-token response.');
    return parsed.data;
  }

  private auth(accessToken: string, idempotencyKey?: string) {
    return { Authorization: `Bearer ${accessToken}`, ...(idempotencyKey ? { 'X-Idempotency-Key': idempotencyKey } : {}) };
  }

  async addSinglePayout(input: OneKhusaPayoutInput, merchantAccountNumber: number, accessToken: string, idempotencyKey: string) {
    const raw = await this.request<unknown>(inputBase(this), 'POST', '/disbursements/single/add', { merchantAccountNumber, ...input }, this.auth(accessToken,idempotencyKey));
    const parsed = acknowledgement.safeParse(raw);
    if (!parsed.success) throw new OneKhusaPayoutError('OneKhusa returned an invalid payout acknowledgement.');
    return { ...parsed.data, merchantAccountNumber: Number(parsed.data.merchantAccountNumber) };
  }

  async getSinglePayout(merchantAccountNumber: number, transactionReferenceNumber: string, accessToken: string) {
    const raw = await this.request<unknown>(inputBase(this), 'POST', '/disbursements/single/getTransaction', { merchantAccountNumber, transactionReferenceNumber }, this.auth(accessToken));
    const parsed = statusResponse.safeParse(raw);
    if (!parsed.success) throw new OneKhusaPayoutError('OneKhusa returned an invalid payout status response.');
    return parsed.data;
  }

  async findSinglePayout(merchantAccountNumber: number, sourceReferenceNumber: string, transactionDate: string, accessToken: string) {
    const raw = await this.request<unknown>(inputBase(this), 'POST', '/disbursements/single/getTransactions', {
      merchantAccountNumber, transactionDate, pageNumber: 1, numberOfReturnedRows: 10,
      isIncremental: false, searchBy: 'SourceReferenceNumber', searchText: sourceReferenceNumber,
    }, this.auth(accessToken));
    if (!Array.isArray(raw)) throw new OneKhusaPayoutError('OneKhusa returned an invalid payout search response.');
    return raw.map((item) => {
      const parsed = statusResponse.safeParse(item);
      if (!parsed.success) throw new OneKhusaPayoutError('OneKhusa returned an invalid payout search item.');
      return parsed.data;
    });
  }

  async calculatePayoutFee(merchantAccountNumber: number, transactionCode: 'MBA'|'MMW', transactionAmount: number, accessToken: string) {
    const raw = await this.request<unknown>(inputBase(this), 'POST', '/merchants/fees/calculate', {
      merchantAccountNumber, feeType: 'D', transactionCode, transactionAmount,
    }, this.auth(accessToken));
    const parsed = feeQuoteResponse.safeParse(raw);
    if (!parsed.success || parsed.data.currencyCode !== 'MWK' || parsed.data.transactionAmount !== transactionAmount)
      throw new OneKhusaPayoutError('OneKhusa returned an invalid or mismatched payout fee quote.');
    return parsed.data;
  }

  async reviewSinglePayout(merchantAccountNumber: number, transactionReferenceNumber: string, actionedBy: string, accessToken: string, idempotencyKey: string) {
    const raw = await this.request<unknown>(inputBase(this), 'PUT', '/disbursements/single/review', { merchantAccountNumber, transactionReferenceNumber, actionedBy }, this.auth(accessToken,idempotencyKey));
    const parsed = acknowledgement.safeParse(raw);
    if (!parsed.success) throw new OneKhusaPayoutError('OneKhusa returned an invalid payout review response.');
    return { ...parsed.data, merchantAccountNumber: Number(parsed.data.merchantAccountNumber) };
  }

  async approveSinglePayout(merchantAccountNumber: number, transactionReferenceNumber: string, actionedBy: string, accessToken: string, idempotencyKey: string) {
    const raw = await this.request<unknown>(inputBase(this), 'PUT', '/disbursements/single/approve', { merchantAccountNumber, transactionReferenceNumber, actionedBy }, this.auth(accessToken,idempotencyKey));
    const parsed = acknowledgement.safeParse(raw);
    if (!parsed.success) throw new OneKhusaPayoutError('OneKhusa returned an invalid payout approval response.');
    return { ...parsed.data, merchantAccountNumber: Number(parsed.data.merchantAccountNumber) };
  }

}

// The client is only created with the fixed sandbox base URL until OneKhusa
// production access, endpoint, and account approval are independently verified.
function inputBase(client: RealOneKhusaPayoutClient) { return client.baseUrl; }

export class OneKhusaPayoutProvider {
  private token: { value: string; expiresAt: number } | null = null;
  constructor(private readonly credentials: OneKhusaPayoutCredentials, private readonly client: OneKhusaPayoutClient = new RealOneKhusaPayoutClient()) {
    if (credentials.baseUrl !== 'https://api.onekhusa.com/sandbox/v1') throw new Error('OneKhusa payouts are restricted to the official sandbox base URL.');
  }

  private async accessToken() {
    if (this.token && this.token.expiresAt - 30_000 > Date.now()) return this.token.value;
    const result = await this.client.getAccessToken(this.credentials);
    this.token = { value: result.accessToken, expiresAt: Date.now() + result.expiryInMinutes * 60_000 };
    return this.token.value;
  }

  async createPayout(input: OneKhusaPayoutInput, idempotencyKey: string) {
    return this.client.addSinglePayout(input, this.credentials.merchantAccountNumber, await this.accessToken(), idempotencyKey);
  }
  async getPayout(transactionReferenceNumber: string) {
    return this.client.getSinglePayout(this.credentials.merchantAccountNumber, transactionReferenceNumber, await this.accessToken());
  }
  async findPayouts(sourceReferenceNumber: string, transactionDate: string) {
    return this.client.findSinglePayout(this.credentials.merchantAccountNumber, sourceReferenceNumber, transactionDate, await this.accessToken());
  }
  async calculatePayoutFee(transactionCode: 'MBA'|'MMW', transactionAmount: number) {
    return this.client.calculatePayoutFee(this.credentials.merchantAccountNumber, transactionCode, transactionAmount, await this.accessToken());
  }
  async reviewPayout(transactionReferenceNumber: string, actionedBy: string, idempotencyKey: string) {
    return this.client.reviewSinglePayout(this.credentials.merchantAccountNumber, transactionReferenceNumber, actionedBy, await this.accessToken(), idempotencyKey);
  }
  async approvePayout(transactionReferenceNumber: string, actionedBy: string, idempotencyKey: string) {
    return this.client.approveSinglePayout(this.credentials.merchantAccountNumber, transactionReferenceNumber, actionedBy, await this.accessToken(), idempotencyKey);
  }

  parseAndVerifyWebhook(rawBody: Buffer, eventValue: unknown, signatureValue: unknown, secrets: Record<string,string|undefined>): OneKhusaPayoutWebhook {
    if (typeof eventValue !== 'string' || !['payout.success','payout.failed','payout.reversed'].includes(eventValue))
      throw new OneKhusaPayoutError('Unknown OneKhusa payout webhook event.', 400, true);
    if (typeof signatureValue !== 'string' || !/^[0-9a-f]{128}$/i.test(signatureValue))
      throw new OneKhusaPayoutError('Invalid OneKhusa payout webhook signature.', 401, true);
    const secret = secrets[eventValue];
    if (!secret) throw new OneKhusaPayoutError('OneKhusa payout webhook secret is not configured.');
    const expected = createHmac('sha512', secret).update(rawBody).digest();
    const received = Buffer.from(signatureValue, 'hex');
    if (received.length !== expected.length || !timingSafeEqual(expected, received))
      throw new OneKhusaPayoutError('OneKhusa payout webhook signature verification failed.', 401, true);
    let body: unknown;
    try { body = JSON.parse(rawBody.toString('utf8')); }
    catch { throw new OneKhusaPayoutError('OneKhusa payout webhook payload is invalid JSON.', 422, true); }
    const parsed = payoutWebhook.safeParse(body);
    if (!parsed.success) throw new OneKhusaPayoutError('OneKhusa payout webhook payload is invalid.', 422, true);
    const expectedStatus = eventValue === 'payout.success' ? 'S' : eventValue === 'payout.failed' ? 'F' : 'R';
    if (parsed.data.transactionStatusCode !== expectedStatus)
      throw new OneKhusaPayoutError('OneKhusa payout webhook event and status code do not match.', 422, true);
    return { ...parsed.data, event: eventValue as OneKhusaPayoutWebhook['event'], beneficiaryAccountNumber: String(parsed.data.beneficiaryAccountNumber), ...(parsed.data.sourceAccountNumber ? { sourceAccountNumber: String(parsed.data.sourceAccountNumber) } : {}) };
  }
}
