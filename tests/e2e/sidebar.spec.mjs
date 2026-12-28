import {expect,test} from '@playwright/test';
import {seedSidebarWorkspace} from '../helpers/sidebar-workspace.mjs';
import {assertOffscreenNavigation} from '../helpers/sidebar-offscreen-acceptance.mjs';

async function sidebarWidth(page) {
  return page.locator('.sidebar').evaluate(element=>element.getBoundingClientRect().width);
}

test('collections expand, collapse and persist without deleting saved requests',async({page})=>{
  await page.goto('/');
  const toggle=page.getByRole('button',{name:'Collapse Getting started'});
  await expect(toggle).toHaveAttribute('aria-expanded','true');
  await expect(page.locator('.collection-requests .request-nav')).toHaveCount(1);
  await toggle.click();
  await expect(page.getByRole('button',{name:'Expand Getting started'})).toHaveAttribute('aria-expanded','false');
  await expect(page.locator('.collection-requests')).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('button',{name:'Expand Getting started'})).toBeVisible();
  await expect(page.locator('.collection-requests')).toHaveCount(0);
  await page.getByRole('button',{name:'Expand Getting started'}).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.collection-requests .request-nav')).toHaveCount(1);
  await expect(page.getByRole('textbox',{name:'Request URL'})).toHaveValue(/jsonplaceholder/);
});

test('expand/collapse all and searching temporarily reveal matching requests',async({page})=>{
  await page.goto('/');
  await page.getByRole('button',{name:'New collection'}).click();
  await page.getByPlaceholder('Collection name').fill('Imported API');
  await page.getByRole('button',{name:'Add',exact:true}).click();
  await expect(page.locator('.collection-title')).toHaveCount(2);
  await page.getByRole('button',{name:'Collapse all collections'}).click();
  await expect(page.locator('.collection-requests')).toHaveCount(0);
  await page.getByRole('textbox',{name:'Filter requests'}).fill('sample TODO');
  await expect(page.locator('.collection-requests .request-nav')).toHaveCount(1);
  await page.getByRole('textbox',{name:'Filter requests'}).fill('');
  await expect(page.locator('.collection-requests')).toHaveCount(0);
  await page.getByRole('button',{name:'Expand all collections'}).click();
  await expect(page.locator('.collection-requests')).toHaveCount(2);
});

test('mouse resizing clamps width and restores the user preference on restart',async({page})=>{
  await page.setViewportSize({width:1300,height:850});
  await page.goto('/');
  const initial=await sidebarWidth(page);
  const splitter=page.getByRole('separator',{name:'Resize sidebar'});
  await expect(splitter).toBeVisible();
  const rect=await splitter.boundingBox();
  expect(rect).not.toBeNull();
  await page.mouse.move(rect.x+rect.width/2,rect.y+120);
  await page.mouse.down();
  await page.mouse.move(rect.x+rect.width/2+124,rect.y+120,{steps:7});
  await page.mouse.up();
  await expect.poll(()=>sidebarWidth(page)).toBeGreaterThan(initial+80);
  const final=await sidebarWidth(page);
  await page.reload();
  await expect.poll(()=>sidebarWidth(page)).toBeGreaterThan(final-3);
  const now=await sidebarWidth(page);
  expect(Math.abs(now-final)).toBeLessThan(4);
});

test('keyboard resizing supports arrows and boundaries',async({page})=>{
  await page.setViewportSize({width:1280,height:850});
  await page.goto('/');
  const splitter=page.getByRole('separator',{name:'Resize sidebar'});
  await splitter.focus();
  await page.keyboard.press('Home');
  await expect(splitter).toHaveAttribute('aria-valuenow','228');
  await page.keyboard.press('ArrowRight');
  await expect(splitter).toHaveAttribute('aria-valuenow','248');
  await page.keyboard.press('End');
  await expect(splitter).toHaveAttribute('aria-valuenow','480');
  await page.keyboard.press('ArrowRight');
  await expect(splitter).toHaveAttribute('aria-valuenow','480');
  await page.keyboard.press('ArrowLeft');
  await expect(splitter).toHaveAttribute('aria-valuenow','460');
});

test('compact navigation rail expands the editor and survives reload',async({page})=>{
  await page.setViewportSize({width:1280,height:850});
  await page.goto('/');
  const before=await sidebarWidth(page);
  await page.getByRole('button',{name:'Collapse sidebar'}).click();
  await expect(page.locator('.sidebar')).toHaveClass(/is-collapsed/);
  await expect.poll(()=>sidebarWidth(page)).toBeLessThan(before-100);
  await expect(page.getByRole('tab',{name:'History'})).toBeVisible();
  await page.reload();
  await expect(page.locator('.sidebar')).toHaveClass(/is-collapsed/);
  await page.getByRole('tab',{name:'Collections'}).click();
  await expect(page.locator('.sidebar')).not.toHaveClass(/is-collapsed/);
  await expect(page.getByRole('button',{name:'Collapse Getting started'})).toBeVisible();
});

test('icon-only buttons center their SVGs in both axes',async({page})=>{
  await page.goto('/');
  const names=['Collapse sidebar','New collection','New request','Workspace actions','Expand all collections'];
  for(const name of names){
    const button=page.getByRole('button',{name,exact:true});
    const geometry=await button.evaluate(element=>{
      const icon=element.querySelector('svg');
      if(!icon)return null;
      const a=element.getBoundingClientRect(),b=icon.getBoundingClientRect();
      return {x:Math.abs(a.left+a.width/2-b.left-b.width/2),
        y:Math.abs(a.top+a.height/2-b.top-b.height/2),size:b.width};
    });
    expect(geometry, name+' must have an icon').not.toBeNull();
    expect(geometry.size, name).toBeGreaterThanOrEqual(13);
    expect(geometry.x, name).toBeLessThanOrEqual(3);
    expect(geometry.y, name).toBeLessThanOrEqual(3);
  }
  const send=page.getByRole('button',{name:'Send',exact:true});
  const y=await send.evaluate(el=>{
    const svg=el.querySelector('svg'),a=el.getBoundingClientRect(),b=svg.getBoundingClientRect();
    return Math.abs(a.top+a.height/2-b.top-b.height/2);
  });
  expect(y).toBeLessThanOrEqual(3);
});

test('mobile sidebar can collapse without horizontal page overflow',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  await page.getByRole('button',{name:'Collapse sidebar'}).click();
  await expect(page.locator('.sidebar')).toHaveClass(/is-collapsed/);
  await expect(page.getByRole('textbox',{name:'Request URL'})).toBeVisible();
  const sizes=await page.evaluate(()=>({page:document.documentElement.scrollWidth,viewport:innerWidth}));
  expect(sizes.page).toBeLessThanOrEqual(sizes.viewport+3);
  await page.getByRole('button',{name:'Expand sidebar'}).click();
  await expect(page.getByRole('textbox',{name:'Filter requests'})).toBeVisible();
});

test('compact rail unmounts navigation and restores filter, collection state and editor draft',async({page})=>{
 await page.setViewportSize({width:1280,height:850});await page.goto('/');
 const filter=page.getByRole('textbox',{name:'Filter requests'});
 await page.getByRole('button',{name:'Collapse Getting started'}).click();
 await filter.fill('sample TODO');
 await expect(page.locator('.request-nav')).toHaveCount(1);
 await page.getByRole('button',{name:'New collection'}).click();
 await page.getByPlaceholder('Collection name').fill('Unsubmitted name');
 await page.getByRole('textbox',{name:'Request URL'}).fill('https://example.com/unsaved');
 const toggle=page.locator('.sidebar-toggle');
 await toggle.focus();await page.keyboard.press('Enter');
 await expect(toggle).toHaveAttribute('aria-expanded','false');
 await expect(toggle).toBeFocused();
 await expect(page.locator('.sidebar-scroll').locator('*')).toHaveCount(0);
 await expect(page.locator('.request-nav')).toHaveCount(0);
 await expect(page.getByRole('textbox',{name:'Request URL'})).toHaveValue('https://example.com/unsaved');
 await page.keyboard.press('Enter');
 await expect(toggle).toHaveAttribute('aria-expanded','true');
 await expect(toggle).toBeFocused();
 await expect(filter).toHaveValue('sample TODO');
 await expect(page.getByPlaceholder('Collection name')).toHaveValue('Unsubmitted name');
 await expect(page.locator('.request-nav')).toHaveCount(1);
 await filter.fill('');
 await expect(page.getByRole('button',{name:'Expand Getting started'})).toBeVisible();
 await expect(page.locator('.request-nav')).toHaveCount(0);
});
test('compact rail restores scroll and does not duplicate navigation after repeated remounts',async({page})=>{
 await page.setViewportSize({width:1280,height:850});await page.goto('/');
 await seedSidebarWorkspace(page,150,'Rail');
 await expect(page.locator('.request-nav')).toHaveCount(150);
 await expect(page.getByRole('textbox',{name:'Request name'})).toHaveValue('Rail request 0');
 await expect(page.getByRole('textbox',{name:'Request URL'})).toHaveValue('http://127.0.0.1:4311/echo?i=0');
 const scroll=page.locator('.sidebar-scroll'),toggle=page.locator('.sidebar-toggle');
 await scroll.evaluate(el=>{el.scrollTop=1800;});
 const offset=await scroll.evaluate(el=>el.scrollTop);expect(offset).toBeGreaterThan(1000);
 // The sidebar grid transition moves the toggle's hit target. A prior
 // settled state assertion does not imply the 150ms CSS transition has
 // finished: a pointer press can hit the moving button but release on the
 // branding area. Observe the actual transition instead of sleeping or
 // retrying a lost click; the rapid keyboard transition test below stays intact.
 const settled=()=>page.evaluate(async()=>{
  const shell=document.querySelector('.app-shell');
  // Force the transition's style computation, then observe its animation.
  getComputedStyle(shell).gridTemplateColumns;
  await new Promise(resolve=>requestAnimationFrame(resolve));
  await Promise.all(shell.getAnimations().map(animation=>animation.finished));
  await new Promise(resolve=>requestAnimationFrame(resolve));
  if(shell.getAnimations().some(animation=>animation.pending||animation.playState==='running'))
   throw new Error('Sidebar grid transition did not settle');
 });
 for(let i=0;i<10;i++){
  await settled();await toggle.click();await expect(scroll.locator('*')).toHaveCount(0);
  await settled();await toggle.click();await expect(page.locator('.request-nav')).toHaveCount(150);
  await expect.poll(()=>scroll.evaluate(el=>el.scrollTop)).toBe(offset);
 }
 await settled();await toggle.click();
 await settled();await page.getByRole('tab',{name:'History'}).click();
 await expect(scroll).toBeVisible();await expect(scroll).toContainText('Your recent requests will appear here.');
 await expect(page.locator('.request-nav')).toHaveCount(0);
 await settled();await page.getByRole('tab',{name:'Collections'}).click();await expect(page.locator('.request-nav')).toHaveCount(150);
 await settled();await toggle.click();await page.reload();
 await expect(toggle).toHaveAttribute('aria-expanded','false');await expect(scroll.locator('*')).toHaveCount(0);
 await settled();await toggle.click();await expect(page.locator('.request-nav')).toHaveCount(150);
});

test('sidebar scroll restoration survives width transition and reduced motion',async({page})=>{
 await page.setViewportSize({width:1280,height:850});await page.goto('/');
 await seedSidebarWorkspace(page,503,'Rail');
 await expect(page.locator('.request-nav')).toHaveCount(503);
 const scroll=page.locator('.sidebar-scroll'),toggle=page.locator('.sidebar-toggle'),splitter=page.getByRole('separator',{name:'Resize sidebar'});
 for(const motion of ['no-preference','reduce']){
  await page.emulateMedia({reducedMotion:motion});
  for(const key of ['Home','End']){
   await splitter.focus();await page.keyboard.press(key);
   await page.evaluate(async()=>{await Promise.all(document.querySelector('.app-shell').getAnimations().map(a=>a.finished.catch(()=>{})));});
   await expect(scroll).toHaveCSS('overflow-anchor','none');
   const offset=await scroll.evaluate(el=>{el.scrollTop=1800;return el.scrollTop;});
   expect(offset).toBe(1800);
   for(let i=0;i<3;i++){
    await toggle.focus();await page.keyboard.press('Enter');
    await expect(scroll.locator('*')).toHaveCount(0);
    await page.keyboard.press('Enter');
    await expect(page.locator('.request-nav')).toHaveCount(503);
    await page.evaluate(async()=>{await Promise.all(document.querySelector('.app-shell').getAnimations().map(a=>a.finished.catch(()=>{})));await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
    expect(await scroll.evaluate(el=>el.scrollTop)).toBe(offset);
    await expect(toggle).toBeFocused();
   }
   // Explicit user scrolling after reopening must remain possible.
   await scroll.evaluate(el=>{el.scrollTop=900;});
   await expect.poll(()=>scroll.evaluate(el=>el.scrollTop)).toBe(900);
  }
 }
});

for(const desktop of [true,false])test('production offscreen navigation preserves geometry and keyboard semantics '+(desktop?'desktop':'mobile'),async({page})=>{
 test.setTimeout(120000);
 await page.setViewportSize(desktop?{width:1280,height:850}:{width:390,height:844});await page.goto('/');
 await seedSidebarWorkspace(page,503,'Offscreen');
 await assertOffscreenNavigation(page,{size:503,prefix:'Offscreen',desktop});
});
