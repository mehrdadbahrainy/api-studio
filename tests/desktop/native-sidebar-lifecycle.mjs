import {expect} from '@playwright/test';
import {sidebarWorkspace} from '../helpers/sidebar-workspace.mjs';
import {sidebarLifecycle} from '../memory/sidebar-lifecycle.mjs';
import {collectNativeProcesses} from './native-memory.mjs';
import {assertOffscreenNavigation} from '../helpers/sidebar-offscreen-acceptance.mjs';

export async function nativeSidebarLifecycle(page,rootPid){
 if(process.env.GITHUB_ACTIONS!=='true'||process.env.API_STUDIO_DISPOSABLE_RUNNER!=='1')throw Error('Disposable native CI only');
 // Last acceptance workload: explicitly replace the disposable workspace via
 // the real installed UI, after all existing migration/crash/performance tests.
 const size=2000;
 await page.getByRole('tab',{name:'Collections'}).click();
 await page.getByRole('button',{name:'Workspace actions'}).click();
 await page.locator('.import-choice input[type=file]').setInputFiles({name:'qa-sidebar-workspace.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(sidebarWorkspace(size,'Lifecycle')))});
 const review=page.getByRole('dialog',{name:'Confirm workspace import'});
 await expect(review).toContainText('Replace ALL current collections');
 await review.getByRole('button',{name:'Confirm import',exact:true}).click();
 await expect(page.locator('.toast')).toContainText('Workspace restored',{timeout:30000});
 await expect(page.locator('.request-nav')).toHaveCount(size,{timeout:30000});
 await expect(page.locator('.request-name-input')).toHaveValue('Lifecycle request 0');
 const read=()=>page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('read_protected_workspace'));
 await expect.poll(async()=>{const w=JSON.parse(await read());return w.collections.length===1&&w.collections[0].requests.length===size&&w.collections[0].requests[0].id==='qa-sidebar-0';},{timeout:30000}).toBe(true);
 await page.reload();await expect(page.locator('.vault-backdrop')).toBeHidden({timeout:30000});
 await expect(page.locator('.request-nav')).toHaveCount(size);
 await expect(page.locator('.request-name-input')).toHaveValue('Lifecycle request 0');
 const before=await read();
 const cdp=await page.context().newCDPSession(page);let runtime;
 try{runtime=(await cdp.send('Browser.getVersion')).product;}finally{await cdp.detach();}
 await sidebarLifecycle(page,{size,count:200,name:'native-sidebar-lifecycle-2000',runtime,nativeSample:()=>collectNativeProcesses(rootPid)});
 expect(await read()).toBe(before);
 expect(await page.evaluate(()=>localStorage.getItem('api-studio.workspace.v1'))).toBeNull();
 await page.reload();await expect(page.locator('.vault-backdrop')).toBeHidden({timeout:30000});
 await expect(page.locator('.request-nav')).toHaveCount(size);
 expect(await read()).toBe(before);
 console.log('PASS: native sidebar lifecycle completed 200 cycles with 2000 protected saved requests');
 await assertOffscreenNavigation(page,{size,prefix:'Lifecycle'});
 const original=JSON.parse(before);
 await expect.poll(async()=>{const current=JSON.parse(await read());return JSON.stringify(current.collections)===JSON.stringify(original.collections)&&JSON.stringify(current.history)===JSON.stringify(original.history)&&JSON.stringify(current.environments)===JSON.stringify(original.environments)&&JSON.stringify(current.scenarios)===JSON.stringify(original.scenarios);},{timeout:30000}).toBe(true);
 console.log('PASS: installed offscreen production geometry, offscreen role and keyboard activation, search and protected collection integrity');
}
