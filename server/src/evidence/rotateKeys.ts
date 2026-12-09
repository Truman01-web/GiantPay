import { isAbsolute, relative, resolve, sep } from 'node:path';
import { realpath, stat } from 'node:fs/promises';
import { loadConfig } from '../config.js';
import { EncryptedFileStore } from './encryptedFileStore.js';
import { loadEvidenceKeyring } from './keyring.js';

async function main() {
  const apply=process.argv.includes('--apply');
  if(process.argv.some(arg=>arg!=='--apply'))throw new Error('Usage: npm run evidence:keys [--apply]');
  const config=loadConfig();
  if(!config.EVIDENCE_STORAGE_ROOT)throw new Error('Private evidence storage root is required.');
  const root=await realpath(resolve(config.EVIDENCE_STORAGE_ROOT));
  if(!(await stat(root)).isDirectory())throw new Error('Private evidence storage root must be a directory.');
  const publicRoots=[resolve(process.cwd(),'public'),resolve(process.cwd(),'dist'),resolve(process.cwd(),'../public'),resolve(process.cwd(),'../dist')];
  if(publicRoots.some(webRoot=>{const rel=relative(webRoot,root);return rel===''||(!rel.startsWith(`..${sep}`)&&rel!=='..'&&!isAbsolute(rel));}))throw new Error('Private evidence storage root must be outside public web directories.');
  const keyring=loadEvidenceKeyring(config.EVIDENCE_ENCRYPTION_KEY,config.EVIDENCE_ENCRYPTION_KEY_ID??'v1',config.EVIDENCE_DECRYPTION_KEYS);
  if(!keyring)throw new Error('Evidence encryption key configuration is invalid.');
  const store=new EncryptedFileStore(root,keyring.keys.get(keyring.activeKeyId)!,512*1024*1024,30_000,keyring.keys,keyring.activeKeyId);
  const before=await store.inspectKeyUsage(10*1024*1024);
  if(!apply){console.log(JSON.stringify({mode:'check-only',activeKeyId:keyring.activeKeyId,keyUsage:before}));return;}
  const result=await store.rotateAll(10*1024*1024);
  const after=await store.inspectKeyUsage(10*1024*1024);
  console.log(JSON.stringify({mode:'applied',activeKeyId:keyring.activeKeyId,...result,keyUsage:after}));
}

main().catch(error=>{console.error(error instanceof Error?error.message:'Evidence key rotation failed.');process.exitCode=1;});
