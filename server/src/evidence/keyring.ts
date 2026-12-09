const KEY_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/;

export interface EvidenceKeyring { activeKeyId: string; keys: ReadonlyMap<string, Buffer> }

const decodeKey = (encoded: unknown): Buffer => {
  if (typeof encoded !== 'string' || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) throw new Error('Evidence encryption key configuration is invalid.');
  const key = Buffer.from(encoded, 'base64');
  if (key.length !== 32 || key.toString('base64') !== encoded) throw new Error('Evidence encryption key configuration is invalid.');
  return key;
};

export function loadEvidenceKeyring(activeKey: string | undefined, activeKeyId = 'v1', historicalKeys?: string): EvidenceKeyring | undefined {
  if (!activeKey) {
    if (activeKeyId !== 'v1' || historicalKeys) throw new Error('Evidence encryption key configuration is invalid.');
    return undefined;
  }
  if (!KEY_ID.test(activeKeyId)) throw new Error('Evidence encryption key configuration is invalid.');
  const keys = new Map<string, Buffer>();
  let historical: unknown = {};
  if (historicalKeys) {
    try { historical = JSON.parse(historicalKeys); } catch { throw new Error('Evidence encryption key configuration is invalid.'); }
  }
  if (!historical || typeof historical !== 'object' || Array.isArray(historical) || Object.keys(historical).length > 8) throw new Error('Evidence encryption key configuration is invalid.');
  for (const [id, value] of Object.entries(historical)) {
    if (!KEY_ID.test(id) || id === activeKeyId) throw new Error('Evidence encryption key configuration is invalid.');
    keys.set(id, decodeKey(value));
  }
  keys.set(activeKeyId, decodeKey(activeKey));
  if (keys.size > 9) throw new Error('Evidence encryption key configuration is invalid.');
  return { activeKeyId, keys };
}
