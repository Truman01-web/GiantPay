import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { chmod, lstat, mkdir, open, readdir, rename, unlink } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import type { EvidenceStore } from './service.js';

const LEGACY_HEADER = Buffer.from('GPE1');
const HEADER = Buffer.from('GPE2');
const KEY_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/;
const withDeadline = async <T>(promise: Promise<T>, ms: number): Promise<T> => {
  let timer: NodeJS.Timeout | undefined;
  try { return await Promise.race([promise, new Promise<T>((_, reject) => { timer = setTimeout(() => reject(new EvidenceStorageError('TIMEOUT', 'read')), ms); })]); }
  finally { if (timer) clearTimeout(timer); }
};

export class EvidenceStorageError extends Error {
  constructor(readonly failureCode: 'IO' | 'INVALID_OBJECT' | 'QUOTA' | 'TIMEOUT' | 'KEY_UNAVAILABLE', readonly operation: 'read' | 'write' | 'delete' | 'rotate' | 'inspect') {
    super('Private evidence storage operation failed.');
    this.name = 'EvidenceStorageError';
  }
}

export class EncryptedFileStore implements EvidenceStore {
  private root: string;
  private readonly keys: ReadonlyMap<string, Buffer>;
  constructor(root: string, key: Buffer, private quotaBytes = 512 * 1024 * 1024, private operationTimeoutMs = 5_000, keys: ReadonlyMap<string, Buffer> = new Map([['v1', key]]), private activeKeyId = 'v1') {
    if (key.length !== 32 || !KEY_ID.test(activeKeyId) || !keys.has(activeKeyId) || [...keys.values()].some(value => value.length !== 32)) throw new Error('Evidence encryption key configuration is invalid.');
    this.keys = new Map(keys);
    this.root = resolve(root);
  }
  private path(id: string) {
    if (!/^evd_[A-Za-z0-9_-]{8,100}$/.test(id)) throw new EvidenceStorageError('INVALID_OBJECT', 'inspect');
    const path = resolve(this.root, `${id}.bin`);
    if (!path.startsWith(`${this.root}${sep}`)) throw new EvidenceStorageError('INVALID_OBJECT', 'inspect');
    return path;
  }
  private async prepare() {
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    const rootStat = await lstat(this.root);
    if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) throw new EvidenceStorageError('INVALID_OBJECT', 'inspect');
    await chmod(this.root, 0o700);
  }
  private async usage() {
    let total = 0;
    for (const name of await readdir(this.root)) {
      const item = await lstat(resolve(this.root, name));
      if (item.isSymbolicLink()) throw new EvidenceStorageError('INVALID_OBJECT', 'inspect');
      if (item.isFile()) total += item.size;
    }
    return total;
  }
  private encrypt(value: Buffer) {
    const id = Buffer.from(this.activeKeyId, 'ascii');
    const prefix = Buffer.concat([HEADER, Buffer.from([id.length]), id]);
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', this.keys.get(this.activeKeyId)!, iv);
    cipher.setAAD(prefix);
    const encrypted = Buffer.concat([cipher.update(value), cipher.final()]);
    return Buffer.concat([prefix, iv, cipher.getAuthTag(), encrypted]);
  }
  private decrypt(payload: Buffer, maximumBytes: number) {
    if (payload.length < 32) throw new EvidenceStorageError('INVALID_OBJECT', 'read');
    let offset: number, prefix: Buffer, keyId: string;
    if (payload.subarray(0, 4).equals(LEGACY_HEADER)) {
      keyId = 'v1'; offset = 4; prefix = payload.subarray(0, 4);
    } else if (payload.subarray(0, 4).equals(HEADER)) {
      const length = payload[4] ?? 0;
      if (length < 1 || length > 32 || payload.length < 5 + length + 28) throw new EvidenceStorageError('INVALID_OBJECT', 'read');
      offset = 5 + length; prefix = payload.subarray(0, offset); keyId = payload.subarray(5, offset).toString('ascii');
      if (!KEY_ID.test(keyId)) throw new EvidenceStorageError('INVALID_OBJECT', 'read');
    } else throw new EvidenceStorageError('INVALID_OBJECT', 'read');
    const key = this.keys.get(keyId);
    if (!key) throw new EvidenceStorageError('KEY_UNAVAILABLE', 'read');
    const decipher = createDecipheriv('aes-256-gcm', key, payload.subarray(offset, offset + 12));
    if (payload.subarray(0, 4).equals(HEADER)) decipher.setAAD(prefix);
    decipher.setAuthTag(payload.subarray(offset + 12, offset + 28));
    const value = Buffer.concat([decipher.update(payload.subarray(offset + 28)), decipher.final()]);
    if (value.length > maximumBytes) throw new EvidenceStorageError('INVALID_OBJECT', 'read');
    return { value, keyId };
  }
  private async readPayload(id: string, maximumBytes: number) {
    await this.prepare();
    const path = this.path(id), item = await lstat(path);
    if (item.isSymbolicLink() || !item.isFile() || item.size > maximumBytes + 128) throw new EvidenceStorageError('INVALID_OBJECT', 'read');
    const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try { return this.decrypt(await handle.readFile(), maximumBytes); }
    finally { await handle.close(); }
  }
  private async readKeyId(id:string,maximumBytes:number){
    await this.prepare();
    const path=this.path(id),item=await lstat(path);
    if(item.isSymbolicLink()||!item.isFile()||item.size>maximumBytes+128)throw new EvidenceStorageError('INVALID_OBJECT','inspect');
    const handle=await open(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
    let payload:Buffer;try{payload=await handle.readFile();}finally{await handle.close();}
    let keyId:string;
    if(payload.subarray(0,4).equals(LEGACY_HEADER))keyId='v1';
    else if(payload.subarray(0,4).equals(HEADER)){const length=payload[4]??0;if(length<1||length>32||payload.length<5+length+28)throw new EvidenceStorageError('INVALID_OBJECT','inspect');keyId=payload.subarray(5,5+length).toString('ascii');if(!KEY_ID.test(keyId))throw new EvidenceStorageError('INVALID_OBJECT','inspect');}
    else throw new EvidenceStorageError('INVALID_OBJECT','inspect');
    if(!this.keys.has(keyId))throw new EvidenceStorageError('KEY_UNAVAILABLE','inspect');
    return keyId;
  }
  async put(id: string, value: Buffer) {
    try {
      await withDeadline((async () => {
        await this.prepare();
        const payload = this.encrypt(value);
        if ((await this.usage()) + payload.length > this.quotaBytes) throw new EvidenceStorageError('QUOTA', 'write');
        const handle = await open(this.path(id), 'wx', 0o600);
        try { await handle.writeFile(payload); await handle.sync(); } catch (error) { await handle.close(); await unlink(this.path(id)).catch(() => undefined); throw error; }
        await handle.close();
      })(), this.operationTimeoutMs);
    } catch (error) { if (error instanceof EvidenceStorageError) throw error; throw new EvidenceStorageError((error as NodeJS.ErrnoException)?.code === 'EEXIST' ? 'INVALID_OBJECT' : 'IO', 'write'); }
  }
  async get(id: string, maximumBytes: number) {
    try { return await withDeadline((async () => (await this.readPayload(id, maximumBytes)).value)(), this.operationTimeoutMs); }
    catch (error) { if (error instanceof EvidenceStorageError) throw error; throw new EvidenceStorageError('IO', 'read'); }
  }
  async rotate(id: string, maximumBytes: number) {
    try {
      await withDeadline((async () => {
        const current = await this.readPayload(id, maximumBytes);
        if (current.keyId === this.activeKeyId) return;
        const target = this.path(id), temporary = `${target}.${randomBytes(16).toString('hex')}.rotate`;
        const handle = await open(temporary, 'wx', 0o600);
        try { await handle.writeFile(this.encrypt(current.value)); await handle.sync(); } finally { await handle.close(); }
        await rename(temporary, target);
      })(), this.operationTimeoutMs);
    } catch (error) { if (error instanceof EvidenceStorageError) throw error; throw new EvidenceStorageError('IO', 'rotate'); }
  }
  private async objectIds() {
    await this.prepare();
    const ids:string[]=[];
    for (const name of await readdir(this.root)) {
      if (!name.endsWith('.bin')) continue;
      const id=name.slice(0,-4), item=await lstat(resolve(this.root,name));
      if (!/^evd_[A-Za-z0-9_-]{8,100}$/.test(id)||item.isSymbolicLink()||!item.isFile()) throw new EvidenceStorageError('INVALID_OBJECT','inspect');
      ids.push(id);
    }
    return ids.sort();
  }
  async inspectKeyUsage(maximumBytes: number) {
    try {
      const usage:Record<string,number>={};
      for (const id of await this.objectIds()) {
        const keyId=await this.readKeyId(id,maximumBytes);
        usage[keyId]=(usage[keyId]??0)+1;
      }
      return usage;
    } catch (error) { if (error instanceof EvidenceStorageError) throw error; throw new EvidenceStorageError('IO','inspect'); }
  }
  async rotateAll(maximumBytes: number) {
    const ids=await this.objectIds();
    let rotated=0;
    for (const id of ids) {
      const before=await this.readPayload(id,maximumBytes);
      if (before.keyId===this.activeKeyId) continue;
      await this.rotate(id,maximumBytes);
      rotated++;
    }
    return { examined:ids.length,rotated };
  }
  async delete(id: string) {
    try { await withDeadline(unlink(this.path(id)).catch((e: NodeJS.ErrnoException) => { if (e.code !== 'ENOENT') throw e; }), this.operationTimeoutMs); }
    catch (error) { if (error instanceof EvidenceStorageError) throw error; throw new EvidenceStorageError('IO', 'delete'); }
  }
}
