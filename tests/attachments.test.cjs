const {test}=require('node:test');
const assert=require('node:assert/strict');
const {AttachmentRegistry,BINARY_SLOT,MAX_ATTACHMENT_BYTES,uploadSlots,validAttachmentName}=require('../.test-dist/attachments.js');
const {freshRequest,row,copyRequest}=require('../.test-dist/models.js');
const {prepareRequest}=require('../.test-dist/request-utils.js');
const {parseWorkspace,redactHistoryRequest}=require('../.test-dist/workspace-utils.js');
const {parseProject,serializeProject}=require('../.test-dist/project-format.js');
const {requestIsDirty}=require('../.test-dist/editor-tab-state.js');
const file=(key='file',id='part')=>({...row(key,''),id,file:true});
const draft=(mode='formdata')=>({...freshRequest(),id:'r',collectionId:'c',url:'http://127.0.0.1:4311/upload',method:'POST',bodyMode:mode,body:'',formData:mode==='formdata'?[file()]:[]});
const enc=Buffer.from([255,0,1,2,128,13,10]);
const blob=()=>new Blob([enc],{type:'application/octet-stream'});
const sourceName='private-fixture.bin';
test('multipart repeated keys preserve text, UTF-8 filename and exact bytes',async()=>{
 const r=draft();r.formData.push({...file('file','other')},row('file','text'),{...file('disabled','off'),enabled:false});
 const registry=new AttachmentRegistry();registry.set(r,'part',blob(),'فایل.bin');registry.set(r,'other',new Blob([]),sourceName);
 const prepared=prepareRequest(r,undefined,registry.snapshot());
 assert.equal(prepared.fileUpload,true);assert.equal(prepared.init.redirect,'error');assert.equal(prepared.init.headers.has('content-type'),false);
 const parts=prepared.init.body.getAll('file');assert.equal(parts.length,3);assert.equal(parts[0].name,'فایل.bin');
 assert.deepEqual(Buffer.from(await parts[0].arrayBuffer()),enc);
 assert.equal(parts[1].size,0);assert.equal(parts[2],'text');assert.equal(prepared.init.body.has('disabled'),false);
});
test('raw binary preserves exact MIME and bytes; explicit Content-Type wins',async()=>{
 const r=draft('binary'),registry=new AttachmentRegistry();registry.set(r,BINARY_SLOT,blob(),sourceName);
 let result=prepareRequest(r,undefined,registry.snapshot());
 assert.equal(result.init.headers.get('Content-Type'),'application/octet-stream');
 assert.deepEqual(Buffer.from(await result.init.body.arrayBuffer()),enc);
 r.headers.push(row('Content-Type','image/jpeg'),row('Content-Length','900'),row('Transfer-Encoding','chunked'));
 result=prepareRequest(r,undefined,registry.snapshot());
 assert.equal(result.init.headers.get('Content-Type'),'image/jpeg');assert.equal(result.init.headers.has('Content-Length'),false);assert.equal(result.init.headers.has('Transfer-Encoding'),false);
});
test('file slots fail closed without file, no GET/HEAD body, TLS verified and count/size bounded',()=>{
 const r=draft(),registry=new AttachmentRegistry();
 assert.throws(()=>prepareRequest(r),/attachment is missing/);
 registry.set(r,'part',blob(),sourceName);
 assert.throws(()=>registry.set(r,'part',new Blob([Buffer.alloc(MAX_ATTACHMENT_BYTES+1)]),sourceName),/limit/);
 assert.equal(prepareRequest({...r,method:'GET'}).init.body,undefined);
 assert.equal(prepareRequest({...r,method:'HEAD'}).init.body,undefined);
 const insecure={...r,url:'https://127.0.0.1/upload',skipTlsVerification:true};registry.set(insecure,'part',blob(),sourceName);
 assert.throws(()=>prepareRequest(insecure,undefined,registry.snapshot()),/verified HTTPS/);
 const tooMany=draft();tooMany.formData=Array.from({length:17},(_,i)=>file('multi','id'+i));
 const tooLarge=new Blob([Buffer.alloc(MAX_ATTACHMENT_BYTES)]);
 assert.throws(()=>prepareRequest(tooMany,undefined,()=>({blob:new Blob([]),filename:'empty'})),/16 files/);
 assert.throws(()=>prepareRequest({...tooMany,formData:tooMany.formData.slice(0,3)},undefined,()=>({blob:tooLarge,filename:'x.bin'})),/limits/);
 assert.equal(validAttachmentName('C:\\private\\file.bin'),false);
 assert.equal(validAttachmentName('bad\r\nheader'),false);
});
test('bindings invalidate on resolved destination, field, duplicate identity or session clearing',()=>{
 const r=draft();r.url='{{base}}/upload';r.formData[0].key='{{field}}';
 const env={id:'e',name:'Test',variables:[row('base','http://127.0.0.1'),row('field','file')]};
 const changed={...env,variables:[row('base','http://example.test'),row('field','file')]};
 const registry=new AttachmentRegistry();
 assert.throws(()=>registry.set(r,'part',blob(),sourceName),/resolve all target/);
 registry.set(r,'part',blob(),sourceName,env);
 assert.equal(prepareRequest(r,env,registry.snapshot()).fileUpload,true);
 assert.throws(()=>prepareRequest(r,changed,registry.snapshot()),/missing/);
 const newIdentity={...r,id:'copy'};
 assert.throws(()=>prepareRequest(newIdentity,env,registry.snapshot()),/missing/);
 const snapshot=registry.snapshot();
 registry.clear();assert.throws(()=>prepareRequest(r,env,registry.snapshot()),/missing/);
 assert.equal(prepareRequest(r,env,snapshot).fileUpload,true);
});
test('workspace and portable exports preserve only empty file slots, history drops the upload body',()=>{
 const r=draft(),registry=new AttachmentRegistry();registry.set(r,'part',blob(),sourceName);
 const w={version:1,collections:[{id:'c',name:'Collection',requests:[r]}],environments:[],selectedEnvironmentId:null,history:[]};
 const restored=parseWorkspace(JSON.parse(JSON.stringify(w)));
 assert.equal(restored.collections[0].requests[0].formData[0].file,true);
 assert.equal(restored.collections[0].requests[0].formData[0].value,'');
 assert(!JSON.stringify(restored).includes(sourceName));
 const p={format:'api-studio-project',version:1,collections:w.collections,folders:[],environments:[],scenarios:[]};
 const text=serializeProject(p);assert(!text.includes(sourceName));assert.equal(parseProject(text).collections[0].requests[0].formData[0].file,true);
 const dirty=copyRequest(r);delete dirty.formData[0].file;assert.equal(requestIsDirty(dirty,r,'c'),true);
 const history=redactHistoryRequest(r);assert.equal(history.bodyMode,'none');assert.equal(history.formData[0].file,undefined);
 const bad=structuredClone(p);bad.collections[0].requests[0].formData[0].value='C:\\private\\secret.bin';
 assert.throws(()=>serializeProject(bad),/Invalid portable project/);
 assert.deepEqual(uploadSlots(draft('binary')),[BINARY_SLOT]);
});
test('upload slots reject virtual-host and proxy routing overrides independently of browser header stripping',()=>{
 const r=draft(),registry=new AttachmentRegistry();registry.set(r,'part',blob(),sourceName);
 const resolver=registry.snapshot();
 for(const name of ['Host','Forwarded','X-Forwarded-Host','Proxy-Authorization','X-Original-URL','X-Rewrite-URL']){
   const changed={...r,headers:[row(name,'other.example.test')]};
   assert.throws(()=>prepareRequest(changed,undefined,resolver),/cannot override Host/);
 }
 const env={id:'e',name:'Local',variables:[row('virtual','Host'),row('domain','other.example.test')]};
 assert.throws(()=>prepareRequest({...r,headers:[row('{{virtual}}','{{domain}}')]},env,resolver),/cannot override Host/);
 // Text-only still permits existing native-header functionality.
 assert.equal(prepareRequest({...r,bodyMode:'text',headers:[row('Host','other.example.test')]}).init.headers.get('host'),'other.example.test');
});
test('file selection bounds expanded target and rejects missing runtime field values',()=>{
 const r=draft();r.url='http://127.0.0.1/{{large}}{{large}}';
 const env={id:'e',name:'Local',variables:[row('large','x'.repeat(40_000))]},registry=new AttachmentRegistry();
 assert.throws(()=>registry.set(r,'part',blob(),sourceName,env),/resolve all target/);
 assert.throws(()=>prepareRequest(r,env,registry.snapshot()),/attachment is missing/);
});
test('legacy duplicate text-only multipart rows remain restorable; file-bearing duplicates fail closed',()=>{
 const r=draft();r.formData=[row('a','one'),row('a','two')].map(x=>({...x,id:'legacy'}));
 const w={version:1,collections:[{id:'c',name:'Collection',requests:[r]}],environments:[],selectedEnvironmentId:null,history:[]};
 assert.equal(parseWorkspace(w).collections[0].requests[0].formData.length,2);
 r.formData[1].file=true;r.formData[1].value='';
 assert.throws(()=>parseWorkspace(w),/Invalid or duplicate/);
});
