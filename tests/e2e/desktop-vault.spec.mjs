import { expect, test } from '@playwright/test';

const LEGACY = 'api-studio.workspace.v1';
const PROTECTED = 'test.api-studio.dpapi-file';
const ENCRYPTED = 'test.api-studio.encrypted-file';
const PASS = 'test-vault-password-123';

/**
 * Tauri IPC is mocked in Chromium; Angular, WebCrypto, real import UI and
 * desktop initialization run in the browser. DPAPI in this mock is a marker
 * encoding ONLY, not production cryptography. Windows native acceptance
 * independently exercises real CurrentUser DPAPI on the installed MSI.
 */
async function desktop(page) {
  await page.addInitScript(() => {
    window.isTauri = true;
    let receipt=null;
    window.__vaultTestCounts={commits:0,writes:0,recoveries:0,legacyWrites:0};
    const readProtected=()=>{const item=localStorage.getItem('test.api-studio.dpapi-file');return item===null?null:decodeURIComponent(atob(item.slice(11)));};
    window.__TAURI_INTERNALS__ = {
      invoke: async (command, args = {}) => {
        if (command === 'is_system_vault_supported') return true;
        if (command === 'password_mode_enabled') return localStorage.getItem('test.password-mode') === '1';
        if (command === 'set_password_mode') {
          if(args.enabled)localStorage.setItem('test.password-mode','1');
          else localStorage.removeItem('test.password-mode');
          return null;
        }
        if (command === 'protected_workspace_exists') return localStorage.getItem('test.api-studio.dpapi-file') !== null;
        if (command === 'read_protected_workspace') {
          const item = localStorage.getItem('test.api-studio.dpapi-file');
          return item === null ? null : decodeURIComponent(atob(item.slice(11)));
        }
        if (command === 'commit_protected_workspace') {
          window.__vaultTestCounts.commits++;
          if(!(args instanceof Uint8Array)||args.length<=32||args.length>20*1024*1024+32)throw Error('Invalid compressed frame');
          const id=new TextDecoder('utf-8',{fatal:true}).decode(args.slice(0,32));
          if(!/^[a-f0-9]{32}$/.test(id)||receipt?.id===id)throw Error('Invalid operation identifier');
          const reader=new Blob([args.slice(32)]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
          const decoder=new TextDecoder('utf-8',{fatal:true});let payload='',length=0;
          try{while(true){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>20*1024*1024)throw Error('Decoded workspace too large');payload+=decoder.decode(value,{stream:true});}payload+=decoder.decode();}
          finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
          const parsed=JSON.parse(payload);
          if(length<30||parsed.version!==1||!Array.isArray(parsed.collections)||!Array.isArray(parsed.environments)||!Array.isArray(parsed.history))throw Error('Invalid workspace');
          const prior=readProtected();
          const fault=localStorage.getItem('test.commit-fault');
          if(fault==='before-write'){receipt=null;throw Error('Simulated lost invocation');}
          let failed=false;
          try{
            window.__vaultTestCounts.writes++;
            if(localStorage.getItem('test.fail-save')==='1')throw Error('Simulated disk write failed');
            localStorage.setItem('test.api-studio.dpapi-file','dpapi-mock:'+btoa(encodeURIComponent(payload)));
          }catch{failed=true;}
          let outcome='uncertain';
          for(let attempt=0;attempt<2;attempt++){
            if(fault==='verify-failed')continue;
            const actual=readProtected();
            if(actual===payload){outcome='committed';break;}
            if(failed&&actual===prior){outcome='not-committed';break;}
          }
          receipt={id,outcome};
          if(fault==='lose-ack'||fault==='lose-ack-retry'||fault==='lose-ack-unrecoverable')throw Error('Simulated lost acknowledgement');
          return outcome;
        }
        if(command==='recover_protected_commit'){
          window.__vaultTestCounts.recoveries++;
          const fault=localStorage.getItem('test.commit-fault');
          if(fault==='lose-ack-unrecoverable'||(fault==='lose-ack-retry'&&window.__vaultTestCounts.recoveries===1))throw Error('Simulated recovery failure');
          if(!receipt||receipt.id!==args.operationId)return 'uncertain';
          if(receipt.outcome!=='committed')return receipt.outcome;
          const actual=readProtected();
          if(actual===null)return 'uncertain';
          const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(actual))),b=>b.toString(16).padStart(2,'0')).join('');
          return digest===args.digest?'committed':'uncertain';
        }
        if (command === 'write_protected_workspace') {
          window.__vaultTestCounts.legacyWrites++;
          if (localStorage.getItem('test.fail-save') === '1') throw new Error('Simulated disk write failed');
          localStorage.setItem('test.api-studio.dpapi-file', 'dpapi-mock:' + btoa(encodeURIComponent(args.payload)));
          return null;
        }
        if (command === 'remove_protected_workspace') {
          localStorage.removeItem('test.api-studio.dpapi-file');
          return null;
        }
        if (command === 'read_encrypted_workspace') return localStorage.getItem('test.api-studio.encrypted-file');
        if (command === 'legacy_stronghold_exists') return localStorage.getItem('test.legacy-stronghold') === '1';
        if (command === 'write_encrypted_workspace') {
          if (localStorage.getItem('test.fail-save') === '1') throw new Error('Simulated encrypted write failure');
          localStorage.setItem('test.api-studio.encrypted-file', args.payload);
          return null;
        }
        if (command === 'plugin:app|version') return '0.1.3';
        throw new Error('Unexpected desktop IPC command: ' + command);
      }
    };
  });
}
async function openPasswordless(page) {
  await expect(page.locator('.vault-backdrop')).toBeHidden({ timeout:30_000 });
  await expect(page.getByRole('textbox', {name:'Request URL'})).toBeVisible();
}
async function enablePassword(page) {
  await page.getByRole('button', {name:'Workspace actions'}).click();
  await page.getByRole('button', {name:'Security settings'}).click();
  await page.getByLabel('New workspace passphrase').fill(PASS);
  await page.getByRole('button', {name:'Enable passphrase on next start'}).click();
  await expect(page.getByRole('heading', {name:'Security settings'})).toBeHidden();
}

test('fresh Windows desktop starts passwordless, saves protected data, survives reload', async ({page}) => {
  await desktop(page);
  await page.goto('/');
  await openPasswordless(page);
  await page.getByRole('textbox', {name:'Request name'}).fill('Stored under Windows account');
  await page.getByRole('button', {name:/Save request/}).click();
  await expect(page.locator('.toast')).toContainText('Request saved');
  const bytes=await page.evaluate(key=>localStorage.getItem(key),PROTECTED);
  assertNotPlaintext(bytes, 'Stored under Windows account');
  await page.reload();
  await openPasswordless(page);
  await expect(page.getByRole('textbox', {name:'Request name'})).toHaveValue('Stored under Windows account');
});

function assertNotPlaintext(value, text) {
  expect(value).toBeTruthy();
  expect(value).not.toContain(text);
  expect(value).toContain('dpapi-mock:');
}

test('legacy v0.1.0 plaintext migrates only after verified Windows-protected save', async ({page}) => {
  await page.goto('/');
  await page.getByRole('textbox', {name:'Request name'}).fill('Legacy request preserved');
  await page.getByRole('button', {name:/Save request/}).click();
  await expect(page.locator('.toast')).toContainText('Request saved');
  expect(await page.evaluate(key=>localStorage.getItem(key),LEGACY)).toContain('Legacy request preserved');
  await desktop(page);
  await page.reload();
  await openPasswordless(page);
  expect(await page.evaluate(key=>localStorage.getItem(key),LEGACY)).toBeNull();
  await expect(page.getByRole('textbox', {name:'Request name'})).toHaveValue('Legacy request preserved');
  assertNotPlaintext(await page.evaluate(key=>localStorage.getItem(key),PROTECTED),'Legacy request preserved');
});

test('failed Windows protected migration leaves legacy data intact and can retry', async ({page}) => {
  await page.goto('/');
  await page.getByRole('textbox', {name:'Request name'}).fill('Keep my old workspace');
  await page.getByRole('button', {name:/Save request/}).click();
  await expect(page.locator('.toast')).toContainText('Request saved');
  await page.evaluate(()=>localStorage.setItem('test.fail-save','1'));
  await desktop(page);
  await page.reload();
  await expect(page.getByRole('alert')).toContainText(/protected workspace/i);
  expect(await page.evaluate(key=>localStorage.getItem(key),LEGACY)).toContain('Keep my old workspace');
  expect(await page.evaluate(key=>localStorage.getItem(key),PROTECTED)).toBeNull();
  await page.evaluate(()=>localStorage.removeItem('test.fail-save'));
  await page.reload();
  await openPasswordless(page);
  await expect(page.getByRole('textbox', {name:'Request name'})).toHaveValue('Keep my old workspace');
});

test('optional passphrase requires password on next start and wrong password preserves encrypted file', async ({page}) => {
  await desktop(page);
  await page.goto('/');
  await openPasswordless(page);
  await page.getByRole('textbox', {name:'Request name'}).fill('Optional password request');
  await page.getByRole('button', {name:/Save request/}).click();
  await enablePassword(page);
  expect(await page.evaluate(key=>localStorage.getItem(key),PROTECTED)).toBeNull();
  const old=await page.evaluate(key=>localStorage.getItem(key),ENCRYPTED);
  expect(old).toContain('ciphertext');
  expect(old).not.toContain('Optional password request');
  await page.reload();
  await expect(page.locator('#vault-passphrase')).toBeVisible();
  await page.locator('#vault-passphrase').fill('totally-wrong-password');
  await page.getByRole('button', {name:'Unlock existing encrypted vault'}).click();
  await expect(page.getByRole('alert')).toContainText(/Incorrect passphrase/i);
  expect(await page.evaluate(key=>localStorage.getItem(key),ENCRYPTED)).toBe(old);
  await page.locator('#vault-passphrase').fill(PASS);
  await page.getByRole('button', {name:'Unlock existing encrypted vault'}).click();
  await expect(page.locator('.vault-backdrop')).toBeHidden();
  await expect(page.getByRole('textbox', {name:'Request name'})).toHaveValue('Optional password request');
  // Explicit password mode must survive more than one successful unlock.
  await page.reload();
  await expect(page.locator('#vault-passphrase')).toBeVisible();
  await page.locator('#vault-passphrase').fill(PASS);
  await page.getByRole('button', {name:'Unlock existing encrypted vault'}).click();
  await expect(page.locator('.vault-backdrop')).toBeHidden();
  await page.getByRole('button', {name:'Workspace actions'}).click();
  await page.getByRole('button', {name:'Security settings'}).click();
  await page.getByRole('button', {name:'Use Windows protection without app password'}).click();
  await expect(page.getByRole('heading', {name:'Security settings'})).toBeHidden();
  await page.reload();
  await openPasswordless(page);
  assertNotPlaintext(await page.evaluate(key=>localStorage.getItem(key),PROTECTED),'Optional password request');
});

test('unreadable protected file does not silently overwrite or reset data',async ({page})=>{
  await desktop(page);
  await page.goto('/');
  await openPasswordless(page);
  const old=await page.evaluate(key=>{
    localStorage.setItem(key,'dpapi-mock:INVALID-NOT-BASE64');
    return localStorage.getItem(key);
  },PROTECTED);
  await page.reload();
  await expect(page.locator('.vault-error')).toBeVisible();
  await expect(page.locator('#vault-passphrase')).toHaveCount(0);
  expect(await page.evaluate(key=>localStorage.getItem(key),PROTECTED)).toBe(old);
});

test('old Stronghold v0.1.1 snapshot blocks silently creating a new workspace', async ({page})=>{
  await page.goto('/');
  await page.evaluate(()=>localStorage.setItem('test.legacy-stronghold','1'));
  await desktop(page);
  await page.reload();
  await expect(page.locator('.vault-error')).toContainText(/Stronghold vault exists/i);
  expect(await page.evaluate(key=>localStorage.getItem(key),PROTECTED)).toBeNull();
});

test('compressed commit reconciles lost acknowledgement without retransmitting write',async ({page})=>{
  await desktop(page);await page.goto('/');await openPasswordless(page);
  await page.evaluate(()=>{window.__vaultTestCounts={commits:0,writes:0,recoveries:0,legacyWrites:0};localStorage.setItem('test.commit-fault','lose-ack-retry');});
  await page.getByRole('textbox',{name:'Request name'}).fill('Verified فارسی 日本語 🚀');
  await page.getByRole('button',{name:/Save request/}).click();
  await expect(page.locator('.toast')).toContainText('Request saved');
  expect(await page.evaluate(()=>window.__vaultTestCounts)).toEqual({commits:1,writes:1,recoveries:2,legacyWrites:0});
  await page.evaluate(()=>localStorage.removeItem('test.commit-fault'));
  await page.reload();await openPasswordless(page);
  await expect(page.getByRole('textbox',{name:'Request name'})).toHaveValue('Verified فارسی 日本語 🚀');
});

test('missing commit receipt blocks further saves without retransmitting or overwriting disk',async ({page})=>{
  await desktop(page);await page.goto('/');await openPasswordless(page);
  const old=await page.evaluate(key=>{window.__vaultTestCounts={commits:0,writes:0,recoveries:0,legacyWrites:0};localStorage.setItem('test.commit-fault','before-write');return localStorage.getItem(key);},PROTECTED);
  await page.getByRole('textbox',{name:'Request name'}).fill('Unconfirmed edit');
  await page.getByRole('button',{name:/Save request/}).click();
  const recovery=page.getByRole('alert').filter({hasText:'Workspace storage state could not be verified'});
  await expect(recovery).toBeVisible();
  await expect(recovery).toContainText('Further saves and protection changes are blocked until restart.');
  await expect(recovery).toContainText('Export a private backup');
  expect(await page.evaluate(()=>window.__vaultTestCounts)).toEqual({commits:1,writes:0,recoveries:2,legacyWrites:0});
  expect(await page.evaluate(key=>localStorage.getItem(key),PROTECTED)).toBe(old);
  await page.evaluate(()=>localStorage.removeItem('test.commit-fault'));
  const save=page.getByRole('button',{name:/Save request/});
  await expect(save).toBeEnabled();
  await save.click();
  await page.keyboard.press('Control+s');
  // Open the actual security dialog as an additional UI barrier, rather
  // than assuming that a disabled Save button implements the write guard.
  await page.getByRole('button',{name:'Workspace actions'}).click();
  await page.getByRole('button',{name:'Security settings'}).click();
  await expect(page.getByRole('heading',{name:'Security settings'})).toBeVisible();
  await page.getByLabel('New workspace passphrase').fill(PASS);
  await expect(page.getByRole('button',{name:'Enable passphrase on next start'})).toBeDisabled();
  await expect.poll(()=>page.evaluate(()=>window.__vaultTestCounts)).toEqual({commits:1,writes:0,recoveries:2,legacyWrites:0});
  expect(await page.evaluate(key=>localStorage.getItem(key),PROTECTED)).toBe(old);
  expect(await page.evaluate(key=>localStorage.getItem(key),ENCRYPTED)).toBeNull();
  expect(await page.evaluate(()=>localStorage.getItem('test.password-mode'))).toBeNull();
});
