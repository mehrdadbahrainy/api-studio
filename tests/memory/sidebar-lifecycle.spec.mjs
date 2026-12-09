import {test,expect} from '@playwright/test';
import {seedSidebarWorkspace} from '../helpers/sidebar-workspace.mjs';
import {sidebarLifecycle} from './sidebar-lifecycle.mjs';
test.skip(process.env.API_STUDIO_SIDEBAR_LIFECYCLE!=='1','Dedicated sidebar lifecycle diagnostic');
for(const size of [13,503,2000])test('sidebar lifecycle '+size,async({page,browser})=>{
 test.setTimeout(360000);
 await page.setViewportSize({width:1280,height:850});await page.goto('/');
 await seedSidebarWorkspace(page,size,'Lifecycle');
 const before=await page.evaluate(()=>localStorage.getItem('api-studio.workspace.v1'));
 await sidebarLifecycle(page,{size,count:200,name:'sidebar-lifecycle-'+size,runtime:browser.version()});
 expect(await page.evaluate(()=>localStorage.getItem('api-studio.workspace.v1'))).toBe(before);
 await page.reload();await expect(page.locator('.request-nav')).toHaveCount(size);
 await expect(page.locator('.request-name-input')).toHaveValue('Lifecycle request 0');
});
