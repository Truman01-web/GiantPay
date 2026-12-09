import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { PgEvidenceRepository } from '../src/evidence/repository.js';
import type { EvidenceStore } from '../src/evidence/service.js';
import { MemoryRateLimitStore } from '../src/rateLimit.js';
import { tokenHash } from '../src/security.js';
import { requireSafeTestDatabase } from './integrationGuard.js';
import { provisionSyntheticStaff } from './staffTestFixtures.js';

const url = process.env.TEST_DATABASE_URL
  ? requireSafeTestDatabase(process.env.TEST_DATABASE_URL, process.env.ALLOW_REMOTE_TEST_DATABASE === 'true').toString()
  : undefined;
const suite = url ? describe : describe.skip;
const schema = `evidence_repo_${randomUUID().replaceAll('-', '')}`;
let admin: pg.Pool;
let db: pg.Pool;
let repository: PgEvidenceRepository;
let appWithoutRuntime: Awaited<ReturnType<typeof buildApp>>;
let appWithRuntime: Awaited<ReturnType<typeof buildApp>>;
const objects = new Map<string, Buffer>();
let failStoreRead=false;
const store: EvidenceStore = {
  async put(id, value) { objects.set(id, Buffer.from(value)); },
  async get(id) { if(failStoreRead)throw new Error('EACCES C:\\private\\giantpay\\evidence\\evd-secret.bin');const value = objects.get(id); if (!value) throw new Error('missing test object'); return Buffer.from(value); },
  async delete(id) { objects.delete(id); },
};
const session = (token: string) => ({ cookie: `giantpay_session=${token}; giantpay_csrf=c`, origin: 'http://127.0.0.1:5173', 'x-csrf-token': 'c' });
const staffSession = (token: string) => ({ cookie: `giantpay_staff_session=${token}; giantpay_staff_csrf=c`, origin: 'http://127.0.0.1:5174', 'x-csrf-token': 'c' });
const multipartEvidence=(bytes:Buffer,filename='record.pdf',mimetype='application/pdf')=>{
  const boundary='synthetic-evidence-boundary';
  const before=`--${boundary}\r\nContent-Disposition: form-data; name="metadata"\r\n\r\n{"category":"BUSINESS_REGISTRATION","ownerType":"MERCHANT"}\r\n--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${mimetype}\r\n\r\n`;
  return {boundary,payload:Buffer.concat([Buffer.from(before),bytes,Buffer.from(`\r\n--${boundary}--\r\n`)])};
};
let serial = 0;

const evidence = (overrides: Record<string, unknown> = {}) => {
  serial += 1;
  const suffix = String(serial).padStart(4, '0');
  return {
    id: `evd_test_${suffix}`,
    applicationId: 'app1',
    merchantId: 'm1',
    uploaderId: 'u1',
    category: 'BUSINESS_REGISTRATION',
    verificationType: 'KYB' as const,
    ownerType: 'MERCHANT',
    ownerId: null,
    fileName: `evidence-${suffix}.pdf`,
    mediaType: 'application/pdf' as const,
    sizeBytes: 12,
    sha256: suffix.padStart(64, '0'),
    idempotencyKey: `upload-key-${suffix}`,
    requestSha256: suffix.padStart(64, 'a'),
    ...overrides,
  };
};

suite('persistent evidence repository', () => {
  beforeAll(async () => {
    admin = new pg.Pool({ connectionString: url! });
    await admin.query(`CREATE SCHEMA ${schema}`);
    db = new pg.Pool({ connectionString: url!, options: `-c search_path=${schema}` });
    for (const name of (await readdir(resolve('migrations'))).filter(name => name.endsWith('.sql')).sort()) {
      await db.query(await readFile(resolve('migrations', name), 'utf8'));
    }
    await db.query(`
      INSERT INTO merchants(id,name) VALUES('m1','One'),('m2','Two');
      INSERT INTO users(id,merchant_id,name,email,normalized_email,password_hash,role,permissions,status)
      VALUES('u1','m1','One','one@example.invalid','one@example.invalid','x','OWNER',ARRAY['onboarding:read','onboarding:write'],'ACTIVE'),
            ('u2','m2','Two','two@example.invalid','two@example.invalid','x','OWNER',ARRAY['onboarding:read','onboarding:write'],'ACTIVE'),
            ('limited','m1','Limited','limited@example.invalid','limited@example.invalid','x','ANALYST',ARRAY[]::text[],'ACTIVE'),
            ('reviewer',NULL,'Reviewer','reviewer@giantplus-mw.com','reviewer@giantplus-mw.com','x','PLATFORM_ADMIN',ARRAY['compliance:read','compliance:review','compliance:approve'],'ACTIVE'),
            ('approver',NULL,'Approver','approver@giantplus-mw.com','approver@giantplus-mw.com','x','PLATFORM_ADMIN',ARRAY['compliance:read','compliance:review','compliance:approve'],'ACTIVE'),
            ('restricted-staff',NULL,'Restricted','restricted@giantplus-mw.com','restricted@giantplus-mw.com','x','PLATFORM_ADMIN',ARRAY['platform.health.read'],'ACTIVE');
      INSERT INTO onboarding_applications(id,merchant_id,created_by) VALUES('app1','m1','u1'),('app2','m2','u2');
    `);
    for (const [token, user] of [['one-token', 'u1'], ['two-token', 'u2'], ['limited-token', 'limited'], ['review-token','reviewer'], ['approve-token','approver'], ['restricted-token','restricted-staff']] as const) {
      await db.query(`INSERT INTO sessions(token_hash,user_id,expires_at,absolute_expires_at,last_seen_at) VALUES($1,$2,now()+interval '1 hour',now()+interval '2 hours',now())`, [tokenHash(token), user]);
    }
    await provisionSyntheticStaff(db);
    repository = new PgEvidenceRepository(db, 'k'.repeat(32));
    const config = loadConfig({ NODE_ENV: 'test', DATABASE_URL: url!, PASSWORD_PEPPER: 'p'.repeat(32), COOKIE_SECRET: 'c'.repeat(32), FRONTEND_ORIGIN: 'http://127.0.0.1:5173', PAYMENT_PROVIDER: 'sandbox', SANDBOX_WEBHOOK_SECRET: 'w'.repeat(32) });
    appWithoutRuntime = await buildApp(config, db, undefined, undefined, new MemoryRateLimitStore());
    appWithRuntime = await buildApp(config, db, undefined, undefined, new MemoryRateLimitStore(), undefined, { store, scanner: { name: 'test-scanner', scan: async () => 'CLEAN' } });
  }, 60_000);

  afterAll(async () => {
    await appWithoutRuntime?.close();
    await appWithRuntime?.close();
    await db?.end();
    await admin?.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin?.end();
  }, 60_000);

  it('scopes lookup to the owning merchant and keeps private references out of the record', async () => {
    const inserted = await repository.reserve(evidence());
    expect(await repository.find(inserted.record.id, 'm2')).toBeNull();
    expect(await repository.find(inserted.record.id, 'm1')).toMatchObject({ merchantId: 'm1', scanState: 'QUARANTINED' });
    expect(inserted.record).not.toHaveProperty('storageReference');
    expect(inserted.record).not.toHaveProperty('storage_reference_ciphertext');
  });

  it('returns an identical retry and rejects conflicting key reuse', async () => {
    const input = evidence();
    const first = await repository.reserve(input);
    expect((await repository.reserve({ ...input, id: 'evd_retry_other' })).record.id).toBe(first.record.id);
    await expect(repository.reserve({ ...input, id: 'evd_conflict', requestSha256: 'f'.repeat(64) }))
      .rejects.toMatchObject({ code: 'EVIDENCE_IDEMPOTENCY_CONFLICT', status: 409 });
  });

  it('rejects duplicate document bytes even when a caller changes the idempotency key',async()=>{
    const original=evidence();
    await repository.reserve(original);
    await expect(repository.reserve(evidence({sha256:original.sha256,sizeBytes:original.sizeBytes}))).rejects.toMatchObject({code:'EVIDENCE_DUPLICATE_UPLOAD',status:409});
  });

  it('serializes simultaneous retries to one persistent record', async () => {
    const input = evidence();
    const [left, right] = await Promise.all([
      repository.reserve(input),
      repository.reserve({ ...input, id: 'evd_concurrent_other' }),
    ]);
    expect([left.created, right.created].sort()).toEqual([false, true]);
    expect(left.record.id).toBe(right.record.id);
  });

  it('rejects evidence creation after the application becomes immutable', async () => {
    const type=await appWithRuntime.inject({method:'PATCH',url:'/v1/merchants/onboarding/verification/type',headers:session('two-token'),payload:{verificationType:'KYC'}});
    expect(type.statusCode,type.body).toBe(200);
    expect(type.json().verificationType).toBe('KYC');
    await db.query(`UPDATE onboarding_applications SET status='SUBMITTED',submitted_snapshot='{}'::jsonb WHERE id='app2'`);
    await expect(repository.reserve(evidence({ applicationId: 'app2', merchantId: 'm2', uploaderId: 'u2' }))).rejects.toMatchObject({ code: 'EVIDENCE_APPLICATION_IMMUTABLE', status: 409 });
  });

  it('requires a clean scan and initiated review, enforces maker-checker, scopes staff access, and records decisions', async () => {
    const pending=await repository.reserve(evidence());
    const startUrl=`/v1/compliance/applications/app1/evidence/${pending.record.id}/review`;
    const early=await appWithRuntime.inject({method:'POST',url:startUrl,headers:staffSession('review-token')});
    expect(early.statusCode).toBe(409);
    await repository.transition(pending.record.id,'m1','QUARANTINED','SCANNING','u1',{scanner:'synthetic-test-only'});
    await repository.transition(pending.record.id,'m1','SCANNING','CLEAN','u1',{scanner:'synthetic-test-only'});
    await expect(db.query(`UPDATE onboarding_evidence SET review_state='APPROVED' WHERE id=$1`,[pending.record.id])).rejects.toThrow(/invalid onboarding evidence review transition/i);
    const auditBeforeUnauthorized=Number((await db.query(`SELECT count(*) FROM audit_events WHERE resource_id=$1`,[pending.record.id])).rows[0].count);
    expect((await appWithRuntime.inject({method:'POST',url:startUrl,headers:staffSession('restricted-token')})).statusCode).toBe(403);
    expect((await appWithRuntime.inject({method:'POST',url:`${startUrl.replace('/review','/approve')}`,headers:staffSession('restricted-token'),payload:{reason:'Unauthorized synthetic review attempt.'}})).statusCode).toBe(403);
    expect(Number((await db.query(`SELECT count(*) FROM audit_events WHERE resource_id=$1`,[pending.record.id])).rows[0].count)).toBe(auditBeforeUnauthorized);
    expect((await appWithRuntime.inject({url:'/v1/compliance/applications/app2/evidence',headers:staffSession('restricted-token')})).statusCode).toBe(403);
    const started=await appWithRuntime.inject({method:'POST',url:startUrl,headers:staffSession('review-token')});
    expect(started.statusCode,started.body).toBe(200);
    expect(started.json().reviewState).toBe('PENDING_REVIEW');
    const sameReviewer=await appWithRuntime.inject({method:'POST',url:`${startUrl.replace('/review','/approve')}`,headers:staffSession('review-token'),payload:{reason:'Synthetic evidence review decision.'}});
    expect(sameReviewer.statusCode).toBe(409);
    const approved=await appWithRuntime.inject({method:'POST',url:`${startUrl.replace('/review','/approve')}`,headers:staffSession('approve-token'),payload:{reason:'Synthetic evidence matches the requested document type.'}});
    expect(approved.statusCode,approved.body).toBe(200);
    expect(approved.json().reviewState).toBe('APPROVED');
    const merchantList=await appWithRuntime.inject({url:'/v1/merchants/onboarding/evidence',headers:session('one-token')});
    expect(merchantList.json().data).toEqual(expect.arrayContaining([expect.objectContaining({id:pending.record.id,reviewState:'APPROVED'})]));
    const verification=await appWithRuntime.inject({url:'/v1/merchants/onboarding/verification/status',headers:session('one-token')});
    expect(verification.json()).toMatchObject({verificationType:'KYB',requiredDocuments:[{category:'BUSINESS_REGISTRATION',approved:true},{category:'TAX_REGISTRATION',approved:false}]});
    expect((await appWithRuntime.inject({url:`/v1/merchants/onboarding/evidence/${pending.record.id}`,headers:session('two-token')})).statusCode).toBe(404);
    const history=await appWithRuntime.inject({url:`${startUrl.replace('/review','/history')}`,headers:staffSession('review-token')});
    expect(history.json().data.map((item:any)=>item.action)).toEqual(['REVIEW_STARTED','APPROVED']);
    const merchantHistory=await appWithRuntime.inject({url:'/v1/merchants/onboarding/verification/history',headers:session('one-token')});
    expect(merchantHistory.json().data).toEqual(expect.arrayContaining([expect.objectContaining({evidenceId:pending.record.id,action:'APPROVED'})]));
    expect(merchantHistory.json().data[0]).not.toHaveProperty('actorId');
    expect(merchantHistory.json().data[0]).not.toHaveProperty('reason');
    expect(Number((await db.query(`SELECT count(*) FROM audit_events WHERE resource_id=$1 AND action IN ('ONBOARDING_EVIDENCE_REVIEW_STARTED','ONBOARDING_EVIDENCE_APPROVED')`,[pending.record.id])).rows[0].count)).toBe(2);
    await expect(db.query('DELETE FROM onboarding_evidence_review_events WHERE evidence_id=$1',[pending.record.id])).rejects.toThrow(/append-only/i);
    await expect(db.query('UPDATE audit_events SET action=\'ALTERED\' WHERE resource_id=$1',[pending.record.id])).rejects.toThrow(/append-only/i);
    await expect(db.query('DELETE FROM audit_events WHERE resource_id=$1',[pending.record.id])).rejects.toThrow(/append-only/i);
    await expect(db.query('TRUNCATE audit_events')).rejects.toThrow(/append-only/i);
    await expect(db.query('TRUNCATE onboarding_evidence_review_events')).rejects.toThrow(/append-only/i);
  });

  it('records rejection and re-upload requests without making a document reviewable again', async () => {
    const item=await repository.reserve(evidence());
    await repository.transition(item.record.id,'m1','QUARANTINED','SCANNING','u1',{scanner:'synthetic-test-only'});
    await repository.transition(item.record.id,'m1','SCANNING','CLEAN','u1',{scanner:'synthetic-test-only'});
    await db.query(`UPDATE onboarding_applications SET status='SUBMITTED',submitted_snapshot='{}'::jsonb,submitted_by='u1',submitted_at=now() WHERE id='app1'`);
    await db.query(`UPDATE onboarding_applications SET status='UNDER_REVIEW',reviewer_id='reviewer' WHERE id='app1'`);
    const base=`/v1/compliance/applications/app1/evidence/${item.record.id}`;
    await appWithRuntime.inject({method:'POST',url:`${base}/review`,headers:staffSession('review-token')});
    const request=await appWithRuntime.inject({method:'POST',url:`${base}/request-reupload`,headers:staffSession('review-token'),payload:{reason:'The synthetic image is too blurry to read.'}});
    expect(request.statusCode,request.body).toBe(200);
    expect(request.json().reviewState).toBe('REUPLOAD_REQUIRED');
    expect((await appWithRuntime.inject({method:'GET',url:`/v1/merchants/onboarding/evidence/${item.record.id}/download`,headers:session('one-token')})).statusCode).toBe(404);
    const bytes=Buffer.from('%PDF-1.7\nsynthetic reviewer-only view');
    item.record.sizeBytes=bytes.length;
    const digest=(await import('node:crypto')).createHash('sha256').update(bytes).digest('hex');
    await db.query('UPDATE onboarding_evidence SET size_bytes=$2,sha256=$3 WHERE id=$1',[item.record.id,bytes.length,digest]);
    objects.set(item.record.id,bytes);
    const reviewerDownload=await appWithRuntime.inject({method:'GET',url:`${base}/download`,headers:staffSession('review-token')});
    expect(reviewerDownload.statusCode,reviewerDownload.body).toBe(200);
    expect((await db.query(`SELECT status FROM onboarding_applications WHERE id='app1'`)).rows[0].status).toBe('INFORMATION_REQUIRED');
    expect(Number((await db.query(`SELECT count(*) FROM onboarding_information_requests WHERE application_id='app1' AND evidence_reference=$1`,[`onboarding_evidence:${item.record.id}`])).rows[0].count)).toBe(1);
    const retryForm=multipartEvidence(Buffer.from('%PDF-1.7\nsynthetic replacement document'));
    const replacement=await appWithRuntime.inject({method:'POST',url:'/v1/merchants/onboarding/evidence/upload',headers:{...session('one-token'),'content-type':`multipart/form-data; boundary=${retryForm.boundary}`,'idempotency-key':'synthetic-reupload-key'},payload:retryForm.payload});
    expect(replacement.statusCode,replacement.body).toBe(201);
    expect(replacement.json().reviewState).toBe('PENDING_REVIEW');
    expect(replacement.json().id).not.toBe(item.record.id);
    const replacementDownload=await appWithRuntime.inject({method:'GET',url:`/v1/merchants/onboarding/evidence/${replacement.json().id}/download`,headers:session('one-token')});
    expect(replacementDownload.statusCode,replacementDownload.body).toBe(200);
    expect((await appWithRuntime.inject({method:'POST',url:`${base}/review`,headers:staffSession('approve-token')})).statusCode).toBe(409);
  });

  it('records a reasoned staff rejection as an append-only decision',async()=>{
    const item=await repository.reserve(evidence());
    await repository.transition(item.record.id,'m1','QUARANTINED','SCANNING','u1',{scanner:'synthetic-test-only'});
    await repository.transition(item.record.id,'m1','SCANNING','CLEAN','u1',{scanner:'synthetic-test-only'});
    const base=`/v1/compliance/applications/app1/evidence/${item.record.id}`;
    await appWithRuntime.inject({method:'POST',url:`${base}/review`,headers:staffSession('review-token')});
    const rejected=await appWithRuntime.inject({method:'POST',url:`${base}/reject`,headers:staffSession('review-token'),payload:{reason:'Synthetic identity document does not match the listed holder.'}});
    expect(rejected.statusCode,rejected.body).toBe(200);
    expect(rejected.json().reviewState).toBe('REJECTED');
    expect((await appWithRuntime.inject({method:'GET',url:`/v1/merchants/onboarding/evidence/${item.record.id}/download`,headers:session('one-token')})).statusCode).toBe(404);
    expect((await appWithRuntime.inject({method:'GET',url:`${base}/download`,headers:staffSession('review-token')})).statusCode).toBe(404);
  });

  it('enforces transition races and writes state audit events atomically', async () => {
    const inserted = await repository.reserve(evidence());
    const [a, b] = await Promise.allSettled([
      repository.transition(inserted.record.id, 'm1', 'QUARANTINED', 'SCANNING', 'u1', { scanner: 'test' }),
      repository.transition(inserted.record.id, 'm1', 'QUARANTINED', 'SCANNING', 'u1', { scanner: 'test' }),
    ]);
    expect([a.status, b.status].sort()).toEqual(['fulfilled', 'rejected']);
    const audit = await db.query(`SELECT action FROM audit_events WHERE resource_id=$1 ORDER BY occurred_at`, [inserted.record.id]);
    expect(audit.rows.map(row => row.action)).toEqual(['ONBOARDING_EVIDENCE_QUARANTINED', 'ONBOARDING_EVIDENCE_SCANNING']);
  });

  it('rolls back the record when its quarantine audit write fails', async () => {
    await db.query(`CREATE FUNCTION fail_evidence_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='ONBOARDING_EVIDENCE_QUARANTINED' THEN RAISE EXCEPTION 'audit unavailable'; END IF; RETURN NEW; END $$`);
    await db.query(`CREATE TRIGGER fail_evidence_audit BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION fail_evidence_audit()`);
    const input = evidence();
    await expect(repository.reserve(input)).rejects.toThrow(/audit unavailable/);
    expect(Number((await db.query(`SELECT count(*) FROM onboarding_evidence WHERE id=$1`, [input.id])).rows[0].count)).toBe(0);
    await db.query(`DROP TRIGGER fail_evidence_audit ON audit_events`);
    await db.query(`DROP FUNCTION fail_evidence_audit()`);
  });

  it('returns explicit unavailable and permission responses when adapters or authority are absent', async () => {
    const retired = await appWithoutRuntime.inject({ method: 'POST', url: '/v1/merchants/onboarding/evidence', headers: { ...session('one-token'), 'idempotency-key': 'secure-metadata-denied' }, payload: { category: 'BUSINESS_REGISTRATION', ownerType: 'MERCHANT', mediaType: 'application/pdf', sizeBytes: 12, sha256: 'a'.repeat(64), fileName: 'record.pdf' } });
    expect(retired.statusCode, retired.body).toBe(410);
    expect(retired.json().error.code).toBe('EVIDENCE_METADATA_REGISTRATION_RETIRED');
    const unavailable = await appWithoutRuntime.inject({ method: 'POST', url: '/v1/merchants/onboarding/evidence/upload', headers: { ...session('one-token'), 'idempotency-key': 'unavailable-upload' } });
    expect(unavailable.statusCode, unavailable.body).toBe(503);
    expect(unavailable.json().error.code).toBe('EVIDENCE_SERVICE_UNAVAILABLE');
    expect((await appWithRuntime.inject({ method: 'GET', url: '/v1/merchants/onboarding/evidence/evd_unknown/download', headers: session('limited-token') })).statusCode).toBe(403);
  });

  it('accepts synthetic signatures only and makes uploaded clean files reviewable but not approved', async () => {
    const form=multipartEvidence(Buffer.from('%PDF-1.7\nsynthetic document'));
    const uploaded=await appWithRuntime.inject({method:'POST',url:'/v1/merchants/onboarding/evidence/upload',headers:{...session('one-token'),'content-type':`multipart/form-data; boundary=${form.boundary}`,'idempotency-key':'synthetic-upload-key'},payload:form.payload});
    expect(uploaded.statusCode,uploaded.body).toBe(201);
    expect(uploaded.json()).toMatchObject({verificationType:'KYB',scanState:'CLEAN',reviewState:'PENDING_REVIEW'});
    expect(uploaded.json().scanStartedAt).toBeTruthy();
    expect(uploaded.json().scanCompletedAt).toBeTruthy();
    expect((await appWithRuntime.inject({url:`/v1/merchants/onboarding/evidence/${uploaded.json().id}`,headers:session('one-token')})).json()).toMatchObject({id:uploaded.json().id,scanState:'CLEAN',reviewState:'PENDING_REVIEW'});
    const mismatch=multipartEvidence(Buffer.from('MZ synthetic executable'));
    const rejected=await appWithRuntime.inject({method:'POST',url:'/v1/merchants/onboarding/evidence/upload',headers:{...session('one-token'),'content-type':`multipart/form-data; boundary=${mismatch.boundary}`,'idempotency-key':'synthetic-mismatch-key'},payload:mismatch.payload});
    expect(rejected.statusCode).toBe(415);
    expect((await appWithRuntime.inject({url:`/v1/merchants/onboarding/evidence/${uploaded.json().id}/download`,headers:session('two-token')})).statusCode).toBe(404);
  });

  it('releases only tenant-scoped clean bytes with safe headers after an audit write', async () => {
    const value = Buffer.from('%PDF-1.7\ntest download');
    const digest = (await import('node:crypto')).createHash('sha256').update(value).digest('hex');
    const reserved = await repository.reserve(evidence({ sizeBytes: value.length, sha256: digest }));
    objects.set(reserved.record.id, value);
    await repository.transition(reserved.record.id, 'm1', 'QUARANTINED', 'SCANNING', 'u1', { scanner: 'test-scanner' });
    await repository.transition(reserved.record.id, 'm1', 'SCANNING', 'CLEAN', 'u1', { scanner: 'test-scanner' });
    expect((await appWithRuntime.inject({ method: 'GET', url: `/v1/merchants/onboarding/evidence/${reserved.record.id}/download`, headers: session('two-token') })).statusCode).toBe(404);
    const response = await appWithRuntime.inject({ method: 'GET', url: `/v1/merchants/onboarding/evidence/${reserved.record.id}/download`, headers: session('one-token') });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.rawPayload).toEqual(value);
    expect(response.headers['cache-control']).toBe('no-store, private');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['content-disposition']).toMatch(/^attachment; filename="evidence-evd_[A-Za-z0-9_-]+\.pdf"$/);
    expect(Number((await db.query(`SELECT count(*) FROM audit_events WHERE action='ONBOARDING_EVIDENCE_DOWNLOAD_AUTHORIZED' AND resource_id=$1`, [reserved.record.id])).rows[0].count)).toBe(1);
    failStoreRead=true;
    try{const failed=await appWithRuntime.inject({method:'GET',url:`/v1/merchants/onboarding/evidence/${reserved.record.id}/download`,headers:session('one-token')});expect(failed.statusCode).toBe(503);expect(failed.body).not.toContain('C:\\private');expect(failed.body).not.toContain('evd-secret');expect(failed.json().error.code).toBe('EVIDENCE_STORAGE_UNAVAILABLE');}
    finally{failStoreRead=false;}
  });

  it('approves an application only after every required clean evidence record is separately reviewed',async()=>{
    await db.query(`INSERT INTO merchants(id,name) VALUES('m3','Three');INSERT INTO users(id,merchant_id,name,email,normalized_email,password_hash,role,permissions,status) VALUES('u3','m3','Three','three@example.invalid','three@example.invalid','x','OWNER',ARRAY['onboarding:read','onboarding:write'],'ACTIVE');INSERT INTO onboarding_applications(id,merchant_id,created_by) VALUES('app3','m3','u3')`);
    const upload=async(category:string)=>{const item=await repository.reserve(evidence({applicationId:'app3',merchantId:'m3',uploaderId:'u3',category}));await repository.transition(item.record.id,'m3','QUARANTINED','SCANNING','u3',{scanner:'synthetic-test-only'});await repository.transition(item.record.id,'m3','SCANNING','CLEAN','u3',{scanner:'synthetic-test-only'});await repository.startReview(item.record.id,'app3','reviewer');return item.record;};
    const first=await upload('BUSINESS_REGISTRATION');
    await repository.decideReview(first.id,'app3','approver','APPROVED','Synthetic document independently reviewed and approved.');
    const second=await upload('TAX_REGISTRATION');
    await db.query(`UPDATE onboarding_applications SET status='SUBMITTED',submitted_snapshot='{}'::jsonb,submitted_by='u3',submitted_at=now() WHERE id='app3'`);
    const entered=await appWithRuntime.inject({method:'POST',url:'/v1/compliance/applications/app3/review',headers:staffSession('review-token')});
    expect(entered.statusCode,entered.body).toBe(200);
    const blocked=await appWithRuntime.inject({method:'POST',url:'/v1/compliance/applications/app3/approve',headers:{...staffSession('approve-token'),'idempotency-key':'app3-approve-missing-tax'},payload:{reason:'Synthetic application reviewed for approval.',evidenceReference:'test-review-app3'}});
    expect(blocked.statusCode,blocked.body).toBe(409);
    expect(blocked.json().error.code).toBe('ONBOARDING_EVIDENCE_NOT_APPROVED');
    expect((await db.query(`SELECT review_state FROM onboarding_evidence WHERE id=$1`,[first.id])).rows[0].review_state).toBe('APPROVED');
    await repository.decideReview(second.id,'app3','approver','APPROVED','Synthetic document independently reviewed and approved.');
    const approved=await appWithRuntime.inject({method:'POST',url:'/v1/compliance/applications/app3/approve',headers:{...staffSession('approve-token'),'idempotency-key':'app3-approve-complete'},payload:{reason:'All synthetic KYB evidence passed independent review.',evidenceReference:'test-review-app3-complete'}});
    expect(approved.statusCode,approved.body).toBe(200);
    expect(approved.json().status).toBe('APPROVED');
    expect(Number((await db.query(`SELECT count(*) FROM audit_events WHERE resource_id='app3' AND actor_id='approver' AND action='ONBOARDING_APPROVED'`)).rows[0].count)).toBe(1);
    expect(Number((await db.query(`SELECT count(*) FROM onboarding_review_decisions WHERE application_id='app3' AND decision='APPROVED'`)).rows[0].count)).toBe(1);
  });

  it('serializes application approval against a concurrent evidence rejection',async()=>{
    await db.query(`INSERT INTO merchants(id,name) VALUES('m4','Four');INSERT INTO users(id,merchant_id,name,email,normalized_email,password_hash,role,permissions,status) VALUES('u4','m4','Four','four@example.invalid','four@example.invalid','x','OWNER',ARRAY['onboarding:read','onboarding:write'],'ACTIVE');INSERT INTO onboarding_applications(id,merchant_id,created_by) VALUES('app4','m4','u4')`);
    const add=async(category:string,review=true)=>{const item=await repository.reserve(evidence({applicationId:'app4',merchantId:'m4',uploaderId:'u4',category}));await repository.transition(item.record.id,'m4','QUARANTINED','SCANNING','u4',{scanner:'synthetic-test-only'});await repository.transition(item.record.id,'m4','SCANNING','CLEAN','u4',{scanner:'synthetic-test-only'});if(review){await repository.startReview(item.record.id,'app4','reviewer');await repository.decideReview(item.record.id,'app4','approver','APPROVED','Synthetic document independently reviewed and approved.');}return item.record;};
    await add('BUSINESS_REGISTRATION');
    const tax=await add('TAX_REGISTRATION',false);
    await repository.startReview(tax.id,'app4','reviewer');
    await db.query(`UPDATE onboarding_applications SET status='SUBMITTED',submitted_snapshot='{}'::jsonb,submitted_by='u4',submitted_at=now() WHERE id='app4'`);
    const entered=await appWithRuntime.inject({method:'POST',url:'/v1/compliance/applications/app4/review',headers:staffSession('review-token')});
    expect(entered.statusCode,entered.body).toBe(200);
    const approval=()=>appWithRuntime.inject({method:'POST',url:'/v1/compliance/applications/app4/approve',headers:{...staffSession('approve-token'),'idempotency-key':'app4-approve-race'},payload:{reason:'Concurrent synthetic KYB approval attempt.',evidenceReference:'test-review-app4'}});
    const rejection=()=>appWithRuntime.inject({method:'POST',url:`/v1/compliance/applications/app4/evidence/${tax.id}/reject`,headers:staffSession('review-token'),payload:{reason:'Synthetic tax evidence was not acceptable.'}});
    const [approvalResponse,rejectionResponse]=await Promise.all([approval(),rejection()]);
    expect(approvalResponse.statusCode,approvalResponse.body).toBe(409);
    expect(rejectionResponse.statusCode).toBe(200);
    expect((await db.query(`SELECT status FROM onboarding_applications WHERE id='app4'`)).rows[0].status).toBe('UNDER_REVIEW');
    expect(Number((await db.query(`SELECT count(*) FROM audit_events WHERE resource_id='app4' AND action='ONBOARDING_APPROVAL_BLOCKED_EVIDENCE'`)).rows[0].count)).toBe(1);
  });
});
