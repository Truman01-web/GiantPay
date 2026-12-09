import { createCipheriv, randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { EncryptedFileStore } from '../src/evidence/encryptedFileStore.js';
import { loadEvidenceKeyring } from '../src/evidence/keyring.js';

const roots:string[]=[];
const make=async()=>{const root=await mkdtemp(join(tmpdir(),'giantpay-keyring-'));roots.push(root);return root;};
afterEach(async()=>{while(roots.length)await rm(roots.pop()!,{recursive:true,force:true});});
const b64=(key:Buffer)=>key.toString('base64');

describe('versioned evidence encryption keys',()=>{
  it('validates active, historical, missing and malformed key configuration without echoing values',()=>{
    const old=Buffer.alloc(32,1),fresh=Buffer.alloc(32,2);
    expect(loadEvidenceKeyring(b64(old))?.activeKeyId).toBe('v1');
    expect(loadEvidenceKeyring(b64(fresh),'v2',JSON.stringify({v1:b64(old)}))?.keys.size).toBe(2);
    expect(()=>loadEvidenceKeyring(undefined,'v2')).toThrow('Evidence encryption key configuration is invalid.');
    expect(()=>loadEvidenceKeyring('not-a-key')).toThrow('Evidence encryption key configuration is invalid.');
    expect(()=>loadEvidenceKeyring(b64(fresh),'v2',JSON.stringify({v1:'secret-invalid'}))).toThrow('Evidence encryption key configuration is invalid.');
  });
  it('encrypts with the active version, decrypts an older supported version, then rotates atomically',async()=>{
    const root=await make(),old=Buffer.alloc(32,3),fresh=Buffer.alloc(32,4),value=Buffer.from('synthetic KYC evidence');
    const v1=new EncryptedFileStore(root,old,1024*1024,1000,new Map([['v1',old]]),'v1');
    await v1.put('evd_rotation1',value);
    const envelope=await readFile(join(root,'evd_rotation1.bin'));
    expect(envelope.subarray(0,4).toString()).toBe('GPE2');
    const rotating=new EncryptedFileStore(root,fresh,1024*1024,1000,new Map([['v1',old],['v2',fresh]]),'v2');
    expect(await rotating.get('evd_rotation1',100)).toEqual(value);
    await rotating.rotate('evd_rotation1',100);
    const activeOnly=new EncryptedFileStore(root,fresh,1024*1024,1000,new Map([['v2',fresh]]),'v2');
    expect(await activeOnly.get('evd_rotation1',100)).toEqual(value);
  });
  it('decrypts legacy GPE1 records as key version v1 and never falls back to plaintext',async()=>{
    const root=await make(),key=Buffer.alloc(32,5),value=Buffer.from('legacy synthetic evidence'),iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv),ciphertext=Buffer.concat([cipher.update(value),cipher.final()]);
    await writeFile(join(root,'evd_legacy01.bin'),Buffer.concat([Buffer.from('GPE1'),iv,cipher.getAuthTag(),ciphertext]));
    const store=new EncryptedFileStore(root,key);
    expect(await store.get('evd_legacy01',100)).toEqual(value);
    const absentKey=new EncryptedFileStore(root,Buffer.alloc(32,6),1024*1024,1000,new Map([['v2',Buffer.alloc(32,6)]]),'v2');
    await expect(absentKey.get('evd_legacy01',100)).rejects.toMatchObject({failureCode:'KEY_UNAVAILABLE'});
  });
  it('rejects unknown key identifiers without plaintext fallback',async()=>{
    const root=await make(),v2=Buffer.alloc(32,8),payload=Buffer.from('synthetic encrypted evidence');
    await new EncryptedFileStore(root,v2,1024*1024,1000,new Map([['v2',v2]]),'v2').put('evd_unknown1',payload);
    const v1=Buffer.alloc(32,7),reader=new EncryptedFileStore(root,v1,1024*1024,1000,new Map([['v1',v1]]),'v1');
    await expect(reader.get('evd_unknown1',100)).rejects.toMatchObject({failureCode:'KEY_UNAVAILABLE'});
  });
});
