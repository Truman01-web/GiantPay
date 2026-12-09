import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { createConfiguredEvidenceRuntime } from '../src/evidence/runtime.js';

const roots:string[]=[];
const config=(overrides:Record<string,string>={})=>loadConfig({NODE_ENV:'test',DATABASE_URL:'postgres://user:pass@127.0.0.1:5432/giantpay_test',PASSWORD_PEPPER:'p'.repeat(32),COOKIE_SECRET:'c'.repeat(32),FRONTEND_ORIGIN:'http://127.0.0.1:5173',PAYMENT_PROVIDER:'sandbox',SANDBOX_WEBHOOK_SECRET:'w'.repeat(32),...overrides});
afterEach(async()=>{while(roots.length)await rm(roots.pop()!,{recursive:true,force:true})});

describe('private evidence runtime configuration',()=>{
  it('stays unavailable unless storage and an external scanner are both explicitly configured',async()=>{
    expect(await createConfiguredEvidenceRuntime(config())).toBeUndefined();
    await expect(createConfiguredEvidenceRuntime(config({EVIDENCE_STORAGE_ROOT:join(tmpdir(),'partial-evidence')}))).rejects.toThrow(/requires a root/);
  });
  it('constructs encrypted local storage with the vendor-neutral scanner adapter',async()=>{
    const root=await mkdtemp(join(tmpdir(),'giantpay-runtime-'));roots.push(root);
    const runtime=await createConfiguredEvidenceRuntime(config({EVIDENCE_STORAGE_ROOT:root,EVIDENCE_ENCRYPTION_KEY:Buffer.alloc(32,1).toString('base64'),MALWARE_SCANNER_URL:'https://scanner.example.test/scan',MALWARE_SCANNER_TOKEN:'synthetic-token'}));
    expect(runtime?.store).toBeDefined();expect(runtime?.scanner.name).toBe('configured-http-scanner');
  });
  it('rejects a storage root inside a served public directory',async()=>{
    const root=resolve(process.cwd(),'public','evidence-test');
    await expect(createConfiguredEvidenceRuntime(config({EVIDENCE_STORAGE_ROOT:root,EVIDENCE_ENCRYPTION_KEY:Buffer.alloc(32,1).toString('base64'),MALWARE_SCANNER_URL:'https://scanner.example.test/scan',MALWARE_SCANNER_TOKEN:'synthetic-token'}))).rejects.toThrow(/outside public/);
  });
});
