import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Config } from '../config.js';
import type { Db } from '../db.js';
import type { RateLimitStore } from '../rateLimit.js';
import { rateLimit } from '../rateLimit.js';
import { apiError, authenticateSessionOrApiKey, newId, requirePermission, requireSession, requireStaffPermission } from '../security.js';
import { PgEvidenceRepository } from './repository.js';
import { EvidenceStorageError } from './encryptedFileStore.js';
import { EvidenceError, EvidenceService, type EvidenceRecord, type EvidenceStore, type MalwareScanner } from './service.js';

export interface EvidenceRuntime { store: EvidenceStore; scanner: MalwareScanner }
export function logEvidenceStorageFailure(logger:{error:(fields:Record<string,string>)=>void},error:EvidenceStorageError){logger.error({event:'evidence_storage_failure',operation:error.operation,failureCode:error.failureCode});}

const metadataSchema = z.object({
  category: z.enum(['BUSINESS_REGISTRATION','TAX_REGISTRATION','DIRECTOR_IDENTIFICATION','BENEFICIAL_OWNER_IDENTIFICATION','ADDRESS','BANK_ACCOUNT','ADDITIONAL_COMPLIANCE','IDENTITY_DOCUMENT','PROOF_OF_ADDRESS']),
  ownerType: z.enum(['MERCHANT','DIRECTOR','BENEFICIAL_OWNER','REPRESENTATIVE']).default('MERCHANT'),
  ownerId: z.string().max(100).optional(),
});
const idSchema = z.string().min(1).max(128);
const safe = (record: EvidenceRecord) => ({
  id:record.id,applicationId:record.applicationId,category:record.category,verificationType:record.verificationType,
  ownerType:record.ownerType,ownerId:record.ownerId,fileName:record.fileName,mediaType:record.mediaType,
  sizeBytes:record.sizeBytes,sha256:record.sha256,scanState:record.scanState,reviewState:record.reviewState,
  failureCode:record.failureCode,scannedAt:record.scannedAt,scanStartedAt:record.scanStartedAt,
  scanCompletedAt:record.scanCompletedAt,reviewStartedAt:record.reviewStartedAt,createdAt:record.createdAt,updatedAt:record.updatedAt,
});
const unavailable = (r: FastifyRequest,p: FastifyReply) => p.code(503).send(apiError(r,'EVIDENCE_SERVICE_UNAVAILABLE','Private evidence storage and malware scanning are not configured.'));
const asEvidenceError = (error: unknown): error is EvidenceError => error instanceof EvidenceError;

export async function registerEvidenceRoutes(app:FastifyInstance,config:Config,db:Db,limits:RateLimitStore,runtime?:EvidenceRuntime){
  const auth=authenticateSessionOrApiKey(db,config.PASSWORD_PEPPER,limits,config);
  const session=async(r:FastifyRequest,p:FastifyReply)=>requireSession(r,p);
  const repository=new PgEvidenceRepository(db,config.WEBHOOK_SECRET_KEY??config.COOKIE_SECRET);
  const service=runtime?new EvidenceService(repository,runtime.store,runtime.scanner):null;
  const merchantRead=[auth,session,requirePermission('onboarding:read')];
  const merchantWrite=[auth,session,requirePermission('onboarding:write')];
  const staff=(permission:string)=>requireStaffPermission(db,config,permission);
  const getMerchantEvidence=async(r:FastifyRequest)=>{
    const id=idSchema.parse((r.params as any).id),record=await repository.find(id,r.actor!.merchantId!);
    return record;
  };
  const getStaffEvidence=async(r:FastifyRequest)=>{
    const applicationId=idSchema.parse((r.params as any).id),evidenceId=idSchema.parse((r.params as any).evidenceId);
    return repository.findForApplication(evidenceId,applicationId);
  };
  const sendDownload=async(r:FastifyRequest,p:FastifyReply,record:EvidenceRecord,authorizedReviewer=false)=>{
    if(!service)return unavailable(r,p);
    try{
      const value=await service.download(record,authorizedReviewer);
      await repository.auditDownload(record,r.actor!.id);
      const extension=record.mediaType==='application/pdf'?'pdf':record.mediaType==='image/png'?'png':'jpg';
      return p.header('Content-Type',record.mediaType)
        .header('Content-Disposition',`attachment; filename="evidence-${record.id}.${extension}"`)
        .header('X-Content-Type-Options','nosniff').header('Cache-Control','no-store, private').send(value);
    }catch(error){
      if(error instanceof EvidenceStorageError){logEvidenceStorageFailure(r.log,error);return p.code(503).send(apiError(r,'EVIDENCE_STORAGE_UNAVAILABLE','Private evidence storage is unavailable.'));}
      if(asEvidenceError(error))return p.code(error.status).send(apiError(r,error.code,error.message));throw error;
    }
  };

  app.post('/v1/merchants/onboarding/evidence/upload',{bodyLimit:11*1024*1024,preHandler:[...merchantWrite,rateLimit(limits,config,'onboarding-evidence-upload',10,3600,r=>String(r.actor!.merchantId))]},async(r,p)=>{
    if(!service)return unavailable(r,p);
    try{
      const key=z.string().min(8).max(128).parse(r.headers['idempotency-key']);
      const part=await r.file({limits:{fileSize:10*1024*1024,files:1,fields:4}});
      if(!part)throw new EvidenceError('EVIDENCE_FILE_REQUIRED',400,'One evidence file is required.');
      const value=await part.toBuffer();
      const raw=(part.fields as any).metadata?.value;
      const metadata=metadataSchema.parse(JSON.parse(typeof raw==='string'?raw:'{}'));
      const application=await db.query(`SELECT id,verification_type FROM onboarding_applications WHERE merchant_id=$1`,[r.actor!.merchantId]);
      if(!application.rowCount)throw new EvidenceError('EVIDENCE_APPLICATION_NOT_FOUND',404,'Onboarding application was not found.');
      const record=await service.upload({id:newId('evd'),applicationId:application.rows[0].id,merchantId:r.actor!.merchantId!,uploaderId:r.actor!.id,category:metadata.category,verificationType:application.rows[0].verification_type,ownerType:metadata.ownerType,ownerId:metadata.ownerId,fileName:part.filename,mediaType:part.mimetype,value,idempotencyKey:key});
      return p.code(record.scanState==='CLEAN'?201:202).send(safe(record));
    }catch(error){
      if(error instanceof EvidenceError&&error.diagnostic){r.log.error({event:'evidence_storage_failure',operation:error.diagnostic.operation,failureCode:error.diagnostic.failureCode});return p.code(error.status).send(apiError(r,error.code,error.message));}
      if(asEvidenceError(error))return p.code(error.status).send(apiError(r,error.code,error.message));
      if(error instanceof z.ZodError||error instanceof SyntaxError)return p.code(400).send(apiError(r,'EVIDENCE_METADATA_INVALID','Evidence metadata is invalid.'));
      if((error as any)?.code==='FST_REQ_FILE_TOO_LARGE')return p.code(413).send(apiError(r,'EVIDENCE_SIZE_INVALID','Evidence must be no larger than 10 MiB.'));
      throw error;
    }
  });

  app.get('/v1/merchants/onboarding/evidence',{preHandler:merchantRead},async r=>({data:(await repository.listForMerchant(r.actor!.merchantId!)).map(safe)}));
  app.get('/v1/merchants/onboarding/evidence/:id',{preHandler:merchantRead},async(r,p)=>{const record=await getMerchantEvidence(r);return record?safe(record):p.code(404).send(apiError(r,'EVIDENCE_NOT_FOUND','Evidence was not found.'));});
  app.get('/v1/merchants/onboarding/evidence/:id/download',{preHandler:merchantRead},async(r,p)=>{const record=await getMerchantEvidence(r);return record?sendDownload(r,p,record):p.code(404).send(apiError(r,'EVIDENCE_NOT_FOUND','Evidence was not found.'));});
  app.get('/v1/merchants/onboarding/verification/status',{preHandler:merchantRead},async(r,p)=>{
    const application=(await db.query('SELECT id,status,verification_type,submitted_at,updated_at FROM onboarding_applications WHERE merchant_id=$1',[r.actor!.merchantId])).rows[0];
    if(!application)return p.code(404).send(apiError(r,'ONBOARDING_NOT_FOUND','Onboarding application not found.'));
    const evidence=await repository.listForMerchant(r.actor!.merchantId!);
    const requiredDocuments=application.verification_type==='KYC'?['IDENTITY_DOCUMENT','PROOF_OF_ADDRESS']:['BUSINESS_REGISTRATION','TAX_REGISTRATION'];
    const required=requiredDocuments.map(category=>({category,approved:evidence.some(item=>item.category===category&&item.reviewState==='APPROVED')}));
    return {id:application.id,status:application.status,verificationType:application.verification_type,requiredDocuments:required,evidence:evidence.map(safe),updatedAt:application.updated_at};
  });
  app.get('/v1/merchants/onboarding/verification/history',{preHandler:merchantRead},async r=>({data:(await db.query(`SELECT h.id,h.evidence_id AS "evidenceId",h.action,h.from_state AS "fromState",h.to_state AS "toState",h.occurred_at AS "occurredAt" FROM onboarding_evidence_review_events h JOIN onboarding_evidence e ON e.id=h.evidence_id AND e.application_id=h.application_id AND e.merchant_id=h.merchant_id WHERE e.merchant_id=$1 ORDER BY h.occurred_at,h.id`,[r.actor!.merchantId])).rows}));

  app.get('/v1/compliance/applications/:id/evidence',{preHandler:[staff('compliance:read')]},async(r,p)=>{
    const applicationId=idSchema.parse((r.params as any).id);
    const exists=await db.query('SELECT 1 FROM onboarding_applications WHERE id=$1', [applicationId]);
    if(!exists.rowCount)return p.code(404).send(apiError(r,'ONBOARDING_NOT_FOUND','Application was not found.'));
    return {data:(await repository.listForApplication(applicationId)).map(safe)};
  });
  app.get('/v1/compliance/applications/:id/evidence/:evidenceId',{preHandler:[staff('compliance:read')]},async(r,p)=>{const record=await getStaffEvidence(r);return record?safe(record):p.code(404).send(apiError(r,'EVIDENCE_NOT_FOUND','Evidence was not found.'));});
  app.get('/v1/compliance/applications/:id/evidence/:evidenceId/history',{preHandler:[staff('compliance:read')]},async(r,p)=>{
    const record=await getStaffEvidence(r);if(!record)return p.code(404).send(apiError(r,'EVIDENCE_NOT_FOUND','Evidence was not found.'));
    return {data:await repository.reviewHistory(record.id,record.applicationId)};
  });
  app.get('/v1/compliance/applications/:id/evidence/:evidenceId/download',{preHandler:[staff('compliance:read')]},async(r,p)=>{const record=await getStaffEvidence(r);return record?sendDownload(r,p,record,true):p.code(404).send(apiError(r,'EVIDENCE_NOT_FOUND','Evidence was not found.'));});
  app.post('/v1/compliance/applications/:id/evidence/:evidenceId/review',{preHandler:[staff('compliance:review')]},async(r,p)=>{
    try{const applicationId=idSchema.parse((r.params as any).id),evidenceId=idSchema.parse((r.params as any).evidenceId);return safe(await repository.startReview(evidenceId,applicationId,r.actor!.id));}
    catch(error){if(asEvidenceError(error))return p.code(error.status).send(apiError(r,error.code,error.message));throw error;}
  });
  const decide=(decision:'APPROVED'|'REJECTED'|'REUPLOAD_REQUIRED')=>async(r:FastifyRequest,p:FastifyReply)=>{
    try{
      const body=z.object({reason:z.string().trim().min(10).max(1000)}).parse(r.body);
      const result=await repository.decideReview(idSchema.parse((r.params as any).evidenceId),idSchema.parse((r.params as any).id),r.actor!.id,decision,body.reason);
      return safe(result);
    }catch(error){if(asEvidenceError(error))return p.code(error.status).send(apiError(r,error.code,error.message));if(error instanceof z.ZodError)return p.code(400).send(apiError(r,'EVIDENCE_REVIEW_INVALID','A review reason of at least 10 characters is required.'));throw error;}
  };
  app.post('/v1/compliance/applications/:id/evidence/:evidenceId/approve',{preHandler:[staff('compliance:approve')]},decide('APPROVED'));
  app.post('/v1/compliance/applications/:id/evidence/:evidenceId/reject',{preHandler:[staff('compliance:review')]},decide('REJECTED'));
  app.post('/v1/compliance/applications/:id/evidence/:evidenceId/request-reupload',{preHandler:[staff('compliance:review')]},decide('REUPLOAD_REQUIRED'));
}
