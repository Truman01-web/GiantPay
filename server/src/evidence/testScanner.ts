import type { MalwareScanner } from './service.js';

/** Synthetic fixture scanner only. Never use this scanner outside NODE_ENV=test. */
export class SyntheticTestScanner implements MalwareScanner {
  readonly name='synthetic-test-only';
  constructor(){if(process.env.NODE_ENV!=='test')throw new Error('SyntheticTestScanner is only available in test mode.');}
  async scan(value:Buffer,signal:AbortSignal):Promise<'CLEAN'|'INFECTED'>{
    if(signal.aborted)throw new Error('Synthetic scan aborted.');
    return value.includes(Buffer.from('GP-SYNTHETIC-INFECTED-FIXTURE'))?'INFECTED':'CLEAN';
  }
}
