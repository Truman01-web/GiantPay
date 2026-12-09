import { resolve, relative, isAbsolute, sep } from 'node:path';
import { mkdir, realpath } from 'node:fs/promises';
import type { Config } from '../config.js';
import type { EvidenceRuntime } from './routes.js';
import { EncryptedFileStore, EvidenceStorageError } from './encryptedFileStore.js';
import { HttpMalwareScanner } from './httpMalwareScanner.js';
import { loadEvidenceKeyring } from './keyring.js';

const configured=(config:Config)=>[config.EVIDENCE_STORAGE_ROOT,config.EVIDENCE_ENCRYPTION_KEY,config.MALWARE_SCANNER_URL,config.MALWARE_SCANNER_TOKEN];
export async function createConfiguredEvidenceRuntime(config:Config):Promise<EvidenceRuntime|undefined>{
  const values=configured(config),any=values.some(Boolean);
  if(!any)return undefined;
  if(values.some(value=>!value))throw new Error('Private evidence storage requires a root, encryption key, scanner URL, and scanner credential.');
  const root=resolve(config.EVIDENCE_STORAGE_ROOT!);
  if(!isAbsolute(root))throw new Error('Evidence storage root must resolve to an absolute path.');
  const publicRoots=[resolve(process.cwd(),'public'),resolve(process.cwd(),'dist'),resolve(process.cwd(),'../public'),resolve(process.cwd(),'../dist')];
  if(publicRoots.some(webRoot=>{const rel=relative(webRoot,root);return rel===''||(!rel.startsWith(`..${sep}`)&&rel!=='..'&&!isAbsolute(rel));}))throw new Error('Evidence storage root must be outside public web directories.');
  let actualRoot:string;
  try { await mkdir(root,{recursive:true,mode:0o700}); actualRoot=await realpath(root); }
  catch { throw new EvidenceStorageError('IO','inspect'); }
  const actualPublicRoots=await Promise.all(publicRoots.map(async path=>{try{return await realpath(path);}catch{return path;}}));
  if(actualPublicRoots.some(webRoot=>{const rel=relative(webRoot,actualRoot);return rel===''||(!rel.startsWith(`..${sep}`)&&rel!=='..'&&!isAbsolute(rel));}))throw new Error('Evidence storage root must be outside public web directories.');
  const keyring=loadEvidenceKeyring(config.EVIDENCE_ENCRYPTION_KEY,config.EVIDENCE_ENCRYPTION_KEY_ID??'v1',config.EVIDENCE_DECRYPTION_KEYS);
  if(!keyring)throw new Error('Evidence encryption key configuration is invalid.');
  const store=new EncryptedFileStore(actualRoot,keyring.keys.get(keyring.activeKeyId)!,512*1024*1024,5_000,keyring.keys,keyring.activeKeyId);
  await store.inspectKeyUsage(10*1024*1024);
  return {store,scanner:new HttpMalwareScanner(config.MALWARE_SCANNER_URL!,config.MALWARE_SCANNER_TOKEN!)};
}
