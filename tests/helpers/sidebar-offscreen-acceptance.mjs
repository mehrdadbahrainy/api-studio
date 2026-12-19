import {expect} from '@playwright/test';
// Test the actual production stylesheet against a local CSS-only control.
// No new navigation state, event handlers or app-facing test hooks.
export async function assertOffscreenNavigation(page,{size,prefix,desktop=true}){
 const scroll=page.locator('.sidebar-scroll'),rows=scroll.locator('.request-nav'),toggle=page.locator('.sidebar-toggle');
 const splitter=page.getByRole('separator',{name:'Resize sidebar'});
 const settle=()=>page.evaluate(async()=>{await Promise.all(document.querySelector('.app-shell').getAnimations().map(a=>a.finished.catch(()=>{})));await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
 await expect(rows).toHaveCount(size);
 await expect(rows.first()).toHaveCSS('content-visibility','auto');
 const originalWidth=desktop?await splitter.getAttribute('aria-valuenow'):null;
 const geom=()=>scroll.evaluate(s=>{
  const top=s.getBoundingClientRect().top;
  return {scrollHeight:s.scrollHeight,clientHeight:s.clientHeight,clientWidth:s.clientWidth,top:s.scrollTop,rows:Array.from(s.querySelectorAll('.request-nav'),r=>{const b=r.getBoundingClientRect();return [Math.round((b.top-top+s.scrollTop)*1000)/1000,b.height];})};
 });
 for(const key of desktop?['Home','End']:['mobile']){
  if(desktop){await splitter.focus();await page.keyboard.press(key);await settle();}
  const control=await page.addStyleTag({content:'.collection-requests .request-nav{content-visibility:visible;contain-intrinsic-size:none}'});
  let reference;
  try{await settle();await scroll.evaluate(s=>{s.scrollTop=0;});reference=await geom();}
  finally{await control.evaluate(el=>el.remove());await control.dispose();}
  await settle();
  for(const requested of [0,1800,Math.floor((reference.scrollHeight-reference.clientHeight)/2),reference.scrollHeight-reference.clientHeight]){
   const offset=await scroll.evaluate((s,n)=>{s.scrollTop=n;return s.scrollTop;},requested);
   expect(offset).toBe(requested);
   await settle();const before=await geom();expect(before).toEqual({...reference,top:offset});
   await toggle.focus();await page.keyboard.press('Enter');await expect(rows).toHaveCount(0);
   await page.keyboard.press('Enter');await expect(rows).toHaveCount(size);await settle();
   expect(await geom()).toEqual(before);await expect(toggle).toBeFocused();
  }
 }
 // Accessible names and roles of offscreen rows must remain discoverable.
 // Actual screen-reader behavior is outside Playwright coverage.
 const lastName=prefix+' request '+(size-1);
 const last=scroll.getByRole('button',{name:'GET '+lastName,exact:true});
 await scroll.evaluate(s=>{s.scrollTop=0;});await settle();
 await expect(last).toHaveCount(1);
 await last.focus();await expect(last).toBeFocused();
 await expect(last).toBeInViewport();
 await page.keyboard.press('Enter');await expect(page.locator('.request-name-input')).toHaveValue(lastName);
 await rows.first().click();await expect(page.locator('.request-name-input')).toHaveValue(prefix+' request 0');
 await page.getByRole('button',{name:'Close tab '+lastName,exact:true}).click();
 await expect(page.locator('.open-request-tab')).toHaveCount(1);
 const filter=page.getByRole('textbox',{name:'Filter requests'});
 await filter.fill(lastName);await expect(rows).toHaveCount(1);await expect(rows.first()).toContainText(lastName);
 await filter.fill('');await expect(rows).toHaveCount(size);
 if(desktop&&originalWidth!==null){
  await splitter.focus();await page.keyboard.press('Home');
  // Home is 228 and End is 480. Restore the original preference using
  // keyboard steps where possible; callers can reload disposable fixtures.
  const goal=Number(originalWidth);
  if(goal===480)await page.keyboard.press('End');
  else for(let w=228;w+20<=goal;w+=20)await page.keyboard.press('ArrowRight');
  await settle();
 }
}
