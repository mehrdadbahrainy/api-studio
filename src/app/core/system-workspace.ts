import { invoke } from '@tauri-apps/api/core';
import { loadWorkspace, hasLegacyWorkspace, removeLegacyWorkspace } from './storage';
import type { Workspace } from './models';
import {BoundedPersistenceQueue,PersistenceMode} from './bounded-persistence';
import {UncertainCommitError} from './verified-write';
import { parseWorkspace } from './workspace-utils';

/**
 * Windows-only storage with transparent CURRENT_USER DPAPI protection.
 * No user-entered app passphrase is required. An account/password reset or a
 * different Windows profile may prevent recovery: private JSON backups matter.
 */
export class SystemWorkspace {
  private readonly queue=new BoundedPersistenceQueue<string>(async snapshot=>{
    const maxBytes=20*1024*1024;
    const plain=new TextEncoder().encode(snapshot);
    if(plain.byteLength<30||plain.byteLength>maxBytes)throw new Error('Invalid protected workspace payload size.');
    const operationId=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
    const compressed=new Uint8Array(await new Response(new Blob([plain]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
    if(compressed.byteLength>maxBytes)throw new Error('Compressed workspace exceeds storage limit.');
    const body=new Uint8Array(32+compressed.byteLength);
    body.set(new TextEncoder().encode(operationId));body.set(compressed,32);
    let outcome:unknown;
    try{outcome=await invoke<string>('commit_protected_workspace',body);}
    catch{
      // Reconcile only the actual completed operation, not a matching stale
      // snapshot. An absent receipt is uncertain; never retransmit the write.
      try{
        const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',plain)),b=>b.toString(16).padStart(2,'0')).join('');
        for(let attempt=0;attempt<2;attempt++){
          try{outcome=await invoke<string>('recover_protected_commit',{operationId,digest});}catch{continue;}
          if(outcome==='committed'||outcome==='not-committed')break;
        }
      }catch{throw new UncertainCommitError();}
    }
    if(outcome==='committed')return;
    if(outcome==='not-committed')throw new Error('Protected workspace save failed. Previous contents were preserved.');
    throw new UncertainCommitError();
  });

  static async supported(): Promise<boolean> {
    return invoke<boolean>('is_system_vault_supported');
  }

  static async openOrCreate(): Promise<{vault: SystemWorkspace; workspace: Workspace; migrated: boolean} | null> {
    if (!await this.supported()) return null;
    if (await invoke<boolean>('password_mode_enabled')) {
      const encrypted=await invoke<string | null>('read_encrypted_workspace');
      if(!encrypted)throw new Error('Password mode is active but its encrypted workspace is missing. Existing files were preserved.');
      return null; // Respect the user's optional passphrase choice on every restart.
    }
    const exists = await invoke<boolean>('protected_workspace_exists');
    if (exists) {
      const content = await invoke<string | null>('read_protected_workspace');
      if (!content) throw new Error('A protected workspace exists but could not be opened. Existing data was preserved.');
      let workspace: Workspace;
      try { workspace = parseWorkspace(JSON.parse(content)); }
      catch { throw new Error('Protected workspace is not valid. Existing data was preserved.'); }
      return {vault: new SystemWorkspace(), workspace, migrated: false};
    }
    // An existing v0.1.2 passphrase vault may contain customer data. Never
    // auto-create a new empty protected workspace over an inaccessible vault.
    if (await invoke<string | null>('read_encrypted_workspace') !== null) return null;
    if (await invoke<boolean>('legacy_stronghold_exists')) {
      throw new Error('An earlier v0.1.1 Stronghold vault exists. It has been preserved. Restore from a private JSON backup before starting a new workspace.');
    }
    const migrated = hasLegacyWorkspace();
    const legacy = loadWorkspace();
    if (migrated && legacy.warning)
      throw new Error('Older workspace could not be read. Existing data was preserved.');
    const vault = await this.create(legacy.workspace);
    if (migrated) removeLegacyWorkspace();
    return {vault, workspace:legacy.workspace, migrated};
  }

  static async create(workspace: Workspace): Promise<SystemWorkspace> {
    const vault = new SystemWorkspace();
    await vault.save(workspace);
    return vault;
  }

  save(workspace:Workspace,mode:PersistenceMode='exact'):Promise<void>{
    return this.queue.enqueueSnapshot(()=>{parseWorkspace(workspace);return JSON.stringify(workspace);},mode);
  }
  flush():Promise<void>{return this.queue.flush();}
}
