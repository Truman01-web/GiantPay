import { describe, expect, it } from 'vitest';
import { evidenceSatisfiesSubmissionPolicy, missingRequiredApprovedEvidence } from '../src/onboarding/routes.js';

describe('onboarding evidence availability policy', () => {
  const record = (category: string, scan_state: string, removed_at: unknown = null) => ({ category, scan_state, removed_at });

  it('requires CLEAN evidence in secure binary mode', () => {
    expect(evidenceSatisfiesSubmissionPolicy('secure_binary', [record('BUSINESS_REGISTRATION','CLEAN'),record('TAX_REGISTRATION','CLEAN')])).toBe(true);
    expect(evidenceSatisfiesSubmissionPolicy('secure_binary', [record('BUSINESS_REGISTRATION','CLEAN')])).toBe(false);
    expect(evidenceSatisfiesSubmissionPolicy('secure_binary', [record('IDENTITY_DOCUMENT','CLEAN'),record('PROOF_OF_ADDRESS','CLEAN')],'KYC')).toBe(true);
    expect(evidenceSatisfiesSubmissionPolicy('secure_binary', [record('BUSINESS_REGISTRATION','HISTORICAL_METADATA')])).toBe(false);
  });

  it('allows honest historical metadata only in sandbox metadata mode', () => {
    expect(evidenceSatisfiesSubmissionPolicy('sandbox_metadata', [record('ADDITIONAL_COMPLIANCE','HISTORICAL_METADATA')])).toBe(true);
    expect(evidenceSatisfiesSubmissionPolicy('sandbox_metadata', [record('BUSINESS_REGISTRATION','QUARANTINED'), record('TAX_REGISTRATION','FAILED')])).toBe(false);
  });

  it('never accepts removed, quarantined, scanning, rejected or failed evidence', () => {
    for (const mode of ['secure_binary', 'sandbox_metadata'] as const) {
      expect(evidenceSatisfiesSubmissionPolicy(mode, [record('BUSINESS_REGISTRATION','CLEAN', new Date()), record('TAX_REGISTRATION','QUARANTINED'), record('IDENTITY_DOCUMENT','SCANNING'), record('ADDRESS','REJECTED'), record('BANK_ACCOUNT','FAILED')])).toBe(false);
    }
  });

  it('requires current clean approved evidence before application approval',()=>{
    const required=[{category:'BUSINESS_REGISTRATION',scan_state:'CLEAN',review_state:'APPROVED',removed_at:null},{category:'TAX_REGISTRATION',scan_state:'CLEAN',review_state:'APPROVED',removed_at:null}];
    expect(missingRequiredApprovedEvidence('KYB',[])).toEqual(['BUSINESS_REGISTRATION','TAX_REGISTRATION']);
    for(const review_state of ['PENDING_REVIEW','REJECTED','REUPLOAD_REQUIRED'])expect(missingRequiredApprovedEvidence('KYB',[required[0]!,{...required[1]!,review_state}])).toEqual(['TAX_REGISTRATION']);
    expect(missingRequiredApprovedEvidence('KYB',required)).toEqual([]);
    expect(missingRequiredApprovedEvidence('KYC',[{category:'IDENTITY_DOCUMENT',scan_state:'CLEAN',review_state:'APPROVED',removed_at:null},{category:'PROOF_OF_ADDRESS',scan_state:'CLEAN',review_state:'APPROVED',removed_at:new Date()}])).toEqual(['PROOF_OF_ADDRESS']);
  });
});
