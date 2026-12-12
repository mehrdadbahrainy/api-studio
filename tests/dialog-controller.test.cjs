const {test}=require('node:test');
const assert=require('node:assert/strict');
const {DialogController}=require('../.test-dist/dialog-controller.js');
test('confirmation defaults to cancel and resolves exactly once',async()=>{
 const d=new DialogController();const p=d.confirm('Delete?');d.cancel();d.accept();assert.equal(await p,false);assert.equal(d.request,null);
});
test('prompt preserves blank, edited input and cancellation distinctly',async()=>{
 const d=new DialogController();let p=d.prompt('Path','old');d.value='';d.accept();assert.equal(await p,'');
 p=d.prompt('Path','old');d.value='new';d.accept();assert.equal(await p,'new');
 p=d.prompt('Path','old');d.cancel();assert.equal(await p,null);assert.equal(d.value,'');
});
test('overlapping requests fail closed and disposal cancels pending action',async()=>{
 const d=new DialogController();const p=d.confirm('First');assert.equal(await d.confirm('Second'),false);assert.equal(d.request.message,'First');d.dispose();assert.equal(await p,false);assert.equal(await d.confirm('Later'),false);
});
test('confirm returns true only after explicit acceptance',async()=>{
 const d=new DialogController();const p=d.confirm('Run?','Run','Execute','Stop');assert.equal(d.request.acceptLabel,'Execute');d.accept();assert.equal(await p,true);
});

test('aborting owner settles only its dialog and removes ownership before next request',async()=>{
 const d=new DialogController(),a=new AbortController(),b=new AbortController();
 const first=d.confirm('First','Confirm','Yes','No',a.signal);
 assert.equal(await d.confirm('Other','Confirm','Yes','No',b.signal),false);
 b.abort();assert.equal(d.request.message,'First');a.abort();assert.equal(await first,false);
 const next=new AbortController();const p=d.confirm('Next','Confirm','Yes','No',next.signal);
 d.accept();assert.equal(await p,true);const later=d.confirm('Later');next.abort();
 assert.equal(d.request.message,'Later');d.cancel();assert.equal(await later,false);
});
test('already aborted owner cannot open dialog or disturb another owner',async()=>{
 const d=new DialogController(),c=new AbortController();c.abort();
 const first=d.confirm('Existing');assert.equal(await d.ask({title:'T',message:'M',acceptLabel:'Y',cancelLabel:'N'},c.signal),null);
 assert.equal(d.request.message,'Existing');d.cancel();assert.equal(await first,false);
});

test('accept then destroy in same turn cannot authorize scoped confirmation or prompt',async()=>{
 const d=new DialogController(),a=new AbortController(),b=new AbortController();
 const confirm=d.confirm('Run','Confirm','Yes','No',a.signal);d.accept();a.abort();assert.equal(await confirm,false);
 const prompt=d.prompt('Name','old',b.signal);d.value='new';d.accept();b.abort();assert.equal(await prompt,null);
 const next=d.confirm('Next');d.accept();d.dispose();assert.equal(await next,false);
});
