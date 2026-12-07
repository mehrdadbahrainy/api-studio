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
