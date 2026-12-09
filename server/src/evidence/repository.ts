import { createHash } from 'node:crypto';
import type { Db } from '../db.js';
import { transaction } from '../db.js';
import { encryptSecret } from '../developer/webhookSecurity.js';
import { newId } from '../security.js';
import { EvidenceError, type EvidenceRecord, type EvidenceRepository, type EvidenceScanState } from './service.js';

const view = (row: any): EvidenceRecord => ({
  id: row.id, applicationId: row.application_id, merchantId: row.merchant_id,
  uploaderId: row.created_by, category: row.category, verificationType: row.verification_type, ownerType: row.owner_type,
  ownerId: row.owner_id ?? null, fileName: row.file_name, mediaType: row.media_type,
  sizeBytes: Number(row.size_bytes), sha256: row.sha256, scanState: row.scan_state,
  reviewState: row.review_state, failureCode: row.scan_failure_code ?? null,
  scannedAt:row.scanned_at,scanStartedAt:row.scan_started_at,scanCompletedAt:row.scan_completed_at,reviewStartedAt:row.review_started_at,
  createdAt: row.created_at, updatedAt: row.updated_at,
});

export class PgEvidenceRepository implements EvidenceRepository {
  constructor(private db: Db, private encryptionSecret: string) {}
  async reserve(input: Omit<EvidenceRecord, 'scanState' | 'reviewState' | 'failureCode'> & { idempotencyKey: string; requestSha256: string }) {
    return transaction(this.db, async c => {
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${input.merchantId}:evidence:${input.idempotencyKey}`]);
      const prior = await c.query('SELECT * FROM onboarding_evidence WHERE merchant_id=$1 AND upload_idempotency_key=$2', [input.merchantId, input.idempotencyKey]);
      if (prior.rowCount) {
        if (prior.rows[0].upload_request_sha256 !== input.requestSha256) throw new EvidenceError('EVIDENCE_IDEMPOTENCY_CONFLICT', 409, 'The idempotency key was reused with different evidence.');
        return { created: false, record: view(prior.rows[0]) };
      }
      const application = await c.query('SELECT * FROM onboarding_applications WHERE id=$1 AND merchant_id=$2 FOR UPDATE', [input.applicationId, input.merchantId]);
      if (!application.rowCount) throw new EvidenceError('EVIDENCE_APPLICATION_NOT_FOUND', 404, 'Onboarding application was not found.');
      if (!['DRAFT','INFORMATION_REQUIRED'].includes(application.rows[0].status)) throw new EvidenceError('EVIDENCE_APPLICATION_IMMUTABLE', 409, 'Evidence cannot be changed in the current application state.');
      let inserted;
      try {
        inserted = await c.query(`INSERT INTO onboarding_evidence(id,application_id,merchant_id,category,verification_type,owner_type,owner_id,storage_reference_ciphertext,storage_reference_masked,media_type,size_bytes,sha256,file_name,created_by,scan_state,upload_idempotency_key,upload_request_sha256)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,'private-object',$9,$10,$11,$12,$13,'QUARANTINED',$14,$15) RETURNING *`, [input.id,input.applicationId,input.merchantId,input.category,input.verificationType,input.ownerType,input.ownerId,encryptSecret(input.id,this.encryptionSecret),input.mediaType,input.sizeBytes,input.sha256,input.fileName,input.uploaderId,input.idempotencyKey,input.requestSha256]);
      } catch (error) {
        if ((error as { code?: string }).code === '23505') throw new EvidenceError('EVIDENCE_DUPLICATE_UPLOAD',409,'This file has already been uploaded for this application.');
        throw error;
      }
      await c.query(`INSERT INTO audit_events(id,actor_id,merchant_id,action,resource_type,resource_id,metadata) VALUES($1,$2,$3,'ONBOARDING_EVIDENCE_QUARANTINED','onboarding_evidence',$4,$5)`, [newId('aud'),input.uploaderId,input.merchantId,input.id,{applicationId:input.applicationId,category:input.category,sha256:input.sha256}]);
      return { created: true, record: view(inserted.rows[0]) };
    });
  }
  async transition(id: string, merchantId: string, expected: EvidenceScanState, next: EvidenceScanState, actorId: string, metadata: Record<string, unknown> = {}) {
    return transaction(this.db, async c => {
      const current = await c.query('SELECT * FROM onboarding_evidence WHERE id=$1 AND merchant_id=$2 FOR UPDATE', [id,merchantId]);
      if (!current.rowCount) throw new EvidenceError('EVIDENCE_NOT_FOUND',404,'Evidence was not found.');
      if (current.rows[0].scan_state !== expected) throw new EvidenceError('EVIDENCE_STATE_CONFLICT',409,'Evidence changed while the operation was in progress.');
      const failure = next === 'REJECTED' || next === 'FAILED' ? String(metadata.reason ?? 'SCAN_FAILED') : null;
      const changed = await c.query(`UPDATE onboarding_evidence SET scan_state=$1,scan_failure_code=$2,scanner_name=coalesce($3,scanner_name),scanned_at=CASE WHEN $1='CLEAN' THEN now() ELSE scanned_at END,scan_started_at=CASE WHEN $1='SCANNING' THEN coalesce(scan_started_at,now()) ELSE scan_started_at END,scan_completed_at=CASE WHEN $1 IN ('CLEAN','REJECTED') THEN now() ELSE scan_completed_at END WHERE id=$4 RETURNING *`, [next,failure,typeof metadata.scanner==='string'?metadata.scanner:null,id]);
      await c.query(`INSERT INTO audit_events(id,actor_id,merchant_id,action,resource_type,resource_id,metadata) VALUES($1,$2,$3,$4,'onboarding_evidence',$5,$6)`, [newId('aud'),actorId,merchantId,`ONBOARDING_EVIDENCE_${next}`,id,metadata]);
      return view(changed.rows[0]);
    });
  }
  async fail(id: string, merchantId: string, expected: EvidenceScanState[], actorId: string, code: string) {
    await transaction(this.db, async c => {
      const changed = await c.query(`UPDATE onboarding_evidence SET scan_state='FAILED',scan_failure_code=$1,scan_started_at=coalesce(scan_started_at,now()),scan_completed_at=now() WHERE id=$2 AND merchant_id=$3 AND scan_state=ANY($4::text[]) RETURNING id`, [code,id,merchantId,expected]);
      if (changed.rowCount) await c.query(`INSERT INTO audit_events(id,actor_id,merchant_id,action,resource_type,resource_id,metadata) VALUES($1,$2,$3,'ONBOARDING_EVIDENCE_FAILED','onboarding_evidence',$4,$5)`, [newId('aud'),actorId,merchantId,id,{code}]);
    });
  }
  async find(id: string, merchantId: string) { const row=await this.db.query('SELECT * FROM onboarding_evidence WHERE id=$1 AND merchant_id=$2 AND removed_at IS NULL',[id,merchantId]); return row.rowCount?view(row.rows[0]):null; }
  async listForMerchant(merchantId: string) { const rows=await this.db.query('SELECT * FROM onboarding_evidence WHERE merchant_id=$1 AND removed_at IS NULL ORDER BY created_at,id',[merchantId]); return rows.rows.map(view); }
  async listForApplication(applicationId: string) { const rows=await this.db.query('SELECT * FROM onboarding_evidence WHERE application_id=$1 AND removed_at IS NULL ORDER BY created_at,id',[applicationId]); return rows.rows.map(view); }
  async findForApplication(id: string, applicationId: string) { const row=await this.db.query('SELECT * FROM onboarding_evidence WHERE id=$1 AND application_id=$2 AND removed_at IS NULL',[id,applicationId]); return row.rowCount?view(row.rows[0]):null; }
  async startReview(id: string, applicationId: string, actorId: string) {
    return transaction(this.db,async c=>{
      const current=await c.query('SELECT * FROM onboarding_evidence WHERE id=$1 AND application_id=$2 AND removed_at IS NULL FOR UPDATE',[id,applicationId]);
      if(!current.rowCount)throw new EvidenceError('EVIDENCE_NOT_FOUND',404,'Evidence was not found.');
      const row=current.rows[0];
      if(row.scan_state!=='CLEAN'||row.review_state!=='PENDING_REVIEW'||row.review_started_by)throw new EvidenceError('EVIDENCE_REVIEW_CONFLICT',409,'Only clean evidence awaiting review can enter review.');
      await c.query(`SELECT set_config('giantpay.evidence_review_action','REVIEW_STARTED',true),set_config('giantpay.evidence_review_actor',$1,true)`,[actorId]);
      await c.query('UPDATE onboarding_evidence SET review_started_by=$1,review_started_at=now() WHERE id=$2',[actorId,id]);
      await c.query(`INSERT INTO onboarding_evidence_review_events(id,evidence_id,application_id,merchant_id,action,from_state,to_state,actor_id) VALUES($1,$2,$3,$4,'REVIEW_STARTED','PENDING_REVIEW','PENDING_REVIEW',$5)`,[newId('evr'),id,applicationId,row.merchant_id,actorId]);
      await c.query(`INSERT INTO audit_events(id,actor_id,merchant_id,action,resource_type,resource_id) VALUES($1,$2,$3,'ONBOARDING_EVIDENCE_REVIEW_STARTED','onboarding_evidence',$4)`,[newId('aud'),actorId,row.merchant_id,id]);
      return view((await c.query('SELECT * FROM onboarding_evidence WHERE id=$1',[id])).rows[0]);
    });
  }
  async decideReview(id: string, applicationId: string, actorId: string, decision: 'APPROVED' | 'REJECTED' | 'REUPLOAD_REQUIRED', reason: string) {
    return transaction(this.db,async c=>{
      const applicationRow=await c.query('SELECT * FROM onboarding_applications WHERE id=$1 FOR UPDATE',[applicationId]);
      if(!applicationRow.rowCount)throw new EvidenceError('EVIDENCE_NOT_FOUND',404,'Evidence was not found.');
      const application=applicationRow.rows[0];
      const current=await c.query('SELECT * FROM onboarding_evidence WHERE id=$1 AND application_id=$2 AND removed_at IS NULL FOR UPDATE',[id,applicationId]);
      if(!current.rowCount)throw new EvidenceError('EVIDENCE_NOT_FOUND',404,'Evidence was not found.');
      const row=current.rows[0];
      if(row.scan_state!=='CLEAN'||row.review_state!=='PENDING_REVIEW'||!row.review_started_by)throw new EvidenceError('EVIDENCE_REVIEW_CONFLICT',409,'Evidence review has not been initiated.');
      if(decision==='APPROVED'&&row.review_started_by===actorId)throw new EvidenceError('EVIDENCE_MAKER_CHECKER_REQUIRED',409,'A different staff member must approve evidence.');
      if(decision==='REUPLOAD_REQUIRED'){
        if(application.merchant_id!==row.merchant_id||!['UNDER_REVIEW','INFORMATION_REQUIRED'].includes(application.status))throw new EvidenceError('EVIDENCE_REVIEW_CONFLICT',409,'A re-upload can only be requested during an active compliance review.');
        const requestId=newId('irq');
        await c.query(`INSERT INTO onboarding_information_requests(id,application_id,merchant_id,reason,evidence_reference,requested_by) VALUES($1,$2,$3,$4,$5,$6)`,[requestId,applicationId,row.merchant_id,reason,`onboarding_evidence:${id}`,actorId]);
        if(application.status==='UNDER_REVIEW'){
          await c.query(`SELECT set_config('giantpay.actor_id',$1,true),set_config('giantpay.transition_reason',$2,true),set_config('giantpay.evidence_reference',$3,true)`,[actorId,reason,`onboarding_evidence:${id}`]);
          await c.query(`UPDATE onboarding_applications SET status='INFORMATION_REQUIRED',updated_at=now() WHERE id=$1`,[applicationId]);
        }
        await c.query(`INSERT INTO audit_events(id,actor_id,merchant_id,action,resource_type,resource_id,metadata) VALUES($1,$2,$3,'ONBOARDING_INFORMATION_REQUESTED','onboarding_application',$4,$5)`,[newId('aud'),actorId,row.merchant_id,applicationId,{requestId,evidenceId:id,source:'evidence-review'}]);
      }
      await c.query(`SELECT set_config('giantpay.evidence_review_action',$1,true),set_config('giantpay.evidence_review_actor',$2,true)`,[decision,actorId]);
      const updated=(await c.query('UPDATE onboarding_evidence SET review_state=$1 WHERE id=$2 RETURNING *',[decision,id])).rows[0];
      await c.query(`INSERT INTO onboarding_evidence_review_events(id,evidence_id,application_id,merchant_id,action,from_state,to_state,reason,actor_id) VALUES($1,$2,$3,$4,$5,'PENDING_REVIEW',$5,$6,$7)`,[newId('evr'),id,applicationId,row.merchant_id,decision,reason,actorId]);
      await c.query(`INSERT INTO audit_events(id,actor_id,merchant_id,action,resource_type,resource_id,metadata) VALUES($1,$2,$3,$4,'onboarding_evidence',$5,'{}'::jsonb)`,[newId('aud'),actorId,row.merchant_id,`ONBOARDING_EVIDENCE_${decision}`,id]);
      return view(updated);
    });
  }
  async reviewHistory(id: string, applicationId: string) { const rows=await this.db.query(`SELECT id,action,from_state,to_state,reason,actor_id,occurred_at FROM onboarding_evidence_review_events WHERE evidence_id=$1 AND application_id=$2 ORDER BY occurred_at,id`,[id,applicationId]); return rows.rows; }
  async auditDownload(record: EvidenceRecord, actorId: string) { await this.db.query(`INSERT INTO audit_events(id,actor_id,merchant_id,action,resource_type,resource_id,metadata) VALUES($1,$2,$3,'ONBOARDING_EVIDENCE_DOWNLOAD_AUTHORIZED','onboarding_evidence',$4,$5)`,[newId('aud'),actorId,record.merchantId,record.id,{sha256:createHash('sha256').update(record.sha256).digest('hex')}]); }
}
