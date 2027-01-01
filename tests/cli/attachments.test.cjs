const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {mkdtemp,mkdir,writeFile,readFile,rm,symlink,link,truncate}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join,resolve}=require('node:path');
const {spawn}=require('node:child_process');
const cli=resolve('cli/api-studio.cjs');
const FILE_BYTES=Buffer.from([0,1,2,255,13,10,128,65,0]);
const PRIVATE_FILENAME='synthetic-confidential-report.bin';
async function fixture(t){
  const calls=[];
  const server=createServer(async(req,res)=>{
    const chunks=[];
    for await(const chunk of req)chunks.push(chunk);
    calls.push({url:req.url,method:req.method,contentType:req.headers['content-type'],bytes:Buffer.concat(chunks)});
    if(req.url==='/redirect'){res.writeHead(307,{location:'/never'});res.end();return;}
    res.end('ok');
  });
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
  const dir=await mkdtemp(join(tmpdir(),'api-studio-upload-'));
  t.after(async()=>{server.closeAllConnections();await new Promise(ok=>server.close(ok));await rm(dir,{recursive:true,force:true});});
  const root=join(dir,'fixtures');
  await mkdir(root);await mkdir(join(root,'nested'));
  await writeFile(join(root,'nested',PRIVATE_FILENAME),FILE_BYTES);
  await writeFile(join(root,'empty.bin'),'');
  await writeFile(join(dir,'outside.bin'),'synthetic-outside-file-secret');
  const base='http://127.0.0.1:'+server.address().port;
  const request=(id,bodyMode,extra={})=>({id,name:id,method:'POST',url:base+'/'+id,params:[],headers:[],bodyMode,body:'',formData:[],authMode:'none',bearerToken:'',basicUsername:'',basicPassword:'',...extra});
  const field=(id,key,enabled=true)=>({id,key,enabled,value:'',file:true});
  const step=id=>({id:'step-'+id,requestId:id,assertions:[{kind:'status-equals',expected:200}],extractions:[]});
  const scenario=(id,ids)=>({id,name:id,stopOnFailure:true,steps:ids.map(step)});
  const project={format:'api-studio-project',version:1,folders:[],collections:[{id:'c',name:'Upload',requests:[
    request('multipart','formdata',{formData:[{id:'text',key:'description',value:'hello',enabled:true},field('first','file'),field('second','file'),field('disabled','ignored',false)]}),
    request('binary','binary',{method:'PUT',headers:[{id:'mime',key:'Content-Type',value:'application/x-custom-bytes',enabled:true}]}),
    request('unselected','binary'),request('redirect','binary'),request('insecure','binary',{skipTlsVerification:true}),
    request('text','text',{body:'unchanged text mode'})
  ]}],environments:[{id:'e',name:'Local',variables:[]}],scenarios:[
    scenario('flow',['multipart','binary']),scenario('raw',['binary']),scenario('redirect',['redirect']),scenario('insecure',['insecure']),scenario('text',['text'])
  ]};
  const file=join(dir,'project.json');
  await writeFile(file,JSON.stringify(project));
  const run=(...args)=>new Promise((ok,fail)=>{
    const child=spawn(process.execPath,[cli,...args],{windowsHide:true});
    let out='',err='';
    child.stdout.on('data',x=>out+=x);child.stderr.on('data',x=>err+=x);
    const guard=setTimeout(()=>{child.kill();fail(Error('CLI upload test timeout'));},20000);
    child.once('error',fail);child.once('close',code=>{clearTimeout(guard);ok({code,out,err});});
  });
  const args=(id,...extra)=>['run',file,'--scenario',id,'--env','e',...extra];
  return {calls,dir,root,file,run,args};
}
const binding=(id,path)=>['--attachment',id+'='+path];
const raw=(path,root='fixtures')=>['--attachments-root',root,...binding('binary:binary',path)];
test('explicit CLI attachments send real multipart bytes, repeated names, empty file and raw bytes',async t=>{
  const f=await fixture(t),json=join(f.dir,'result.json'),xml=join(f.dir,'result.xml');
  const result=await f.run(...f.args('flow','--attachments-root','fixtures',...binding('multipart:first','nested/'+PRIVATE_FILENAME),...binding('multipart:second','empty.bin'),...binding('binary:binary','nested/'+PRIVATE_FILENAME),'--json',json,'--junit',xml));
  assert.equal(result.code,0,result.err);
  assert.deepEqual(f.calls.map(c=>[c.url,c.method]),[['/multipart','POST'],['/binary','PUT']]);
  const form=await new Response(f.calls[0].bytes,{headers:{'content-type':f.calls[0].contentType}}).formData();
  assert.equal(form.get('description'),'hello');
  assert.equal(form.has('ignored'),false);
  const files=form.getAll('file');
  assert.equal(files.length,2);
  assert.equal(files[0].name,PRIVATE_FILENAME);assert.deepEqual(Buffer.from(await files[0].arrayBuffer()),FILE_BYTES);
  assert.equal(files[1].name,'empty.bin');assert.equal(files[1].size,0);
  assert.equal(f.calls[1].contentType,'application/x-custom-bytes');
  assert.deepEqual(f.calls[1].bytes,FILE_BYTES);
  const reports=await readFile(json,'utf8')+await readFile(xml,'utf8')+result.out+result.err;
  assert.equal(reports.includes(PRIVATE_FILENAME),false);
  assert.doesNotMatch(reports,/fixtures|outside-file-secret/);
  assert.equal(JSON.parse(await readFile(json,'utf8')).passed,2);
});
test('validate remains offline; exact selected scenario attachment bindings required before HTTP',async t=>{
  const f=await fixture(t);
  const result=await f.run('validate',f.file);
  assert.equal(result.code,0,result.err);assert.equal(f.calls.length,0);
  assert.equal((await f.run('validate',f.file,...raw('empty.bin'))).code,2);
  const badRuns=[
    f.args('flow'),f.args('raw',...binding('binary:binary','empty.bin')),
    f.args('raw','--attachments-root','fixtures'),
    f.args('raw',...raw('missing.bin')),
    f.args('raw',...raw('empty.bin'),...binding('binary:binary','empty.bin')),
    f.args('raw','--attachments-root','fixtures',...binding('unselected:binary','empty.bin')),
    f.args('text',...raw('empty.bin')),
    f.args('insecure','--allow-insecure-tls','--attachments-root','fixtures',...binding('insecure:binary','empty.bin')),
    f.args('flow','--attachments-root','fixtures',...binding('multipart:first','empty.bin'),...binding('multipart:disabled','empty.bin'),...binding('binary:binary','empty.bin'))
  ];
  for(const args of badRuns){const bad=await f.run(...args);assert.equal(bad.code,2,bad.err);assert.match(bad.err,/attachment/i);assert.doesNotMatch(bad.err,/missing\.bin|fixtures\/|synthetic/);}
  assert.equal(f.calls.length,0);
  assert.equal((await f.run(...f.args('text'))).code,0);
  assert.equal(f.calls[0].bytes.toString(),'unchanged text mode');
});
test('path confinement rejects traversal, absolute/device paths, directories, links and oversized files',async t=>{
  const f=await fixture(t);
  const big=join(f.root,'oversized.bin');await writeFile(big,'');await truncate(big,8*1024*1024+1);
  const attempts=[
    raw('../outside.bin'),raw(join(f.dir,'outside.bin')),raw('nested/../empty.bin'),
    raw('nested\\'+PRIVATE_FILENAME),raw('empty.bin:alternate'),raw('NUL'),raw('nested'),raw('oversized.bin'),
    raw('empty.bin','../fixtures'),raw('empty.bin',f.root)
  ];
  // A normal Windows account may lack symlink privilege. Junctions cover the
  // ancestor case on Windows; POSIX also verifies the final symlink.
  if(process.platform==='win32'){
    await symlink(f.root,join(f.dir,'alias'),'junction');
    attempts.push(raw('empty.bin','alias'));
  }else{
    await symlink(join(f.dir,'outside.bin'),join(f.root,'escape.bin'));
    await symlink(f.root,join(f.dir,'alias'));
    attempts.push(raw('escape.bin'),raw('empty.bin','alias'));
  }
  await link(join(f.dir,'outside.bin'),join(f.root,'hardlink.bin'));
  attempts.push(raw('hardlink.bin'));
  for(const flags of attempts){const result=await f.run(...f.args('raw',...flags));assert.equal(result.code,2,result.err);assert.match(result.err,/attachment/i);assert.equal(result.err.includes(f.dir),false);}
  assert.equal(f.calls.length,0);
});
test('redirects never forward an attached file; empty raw byte upload is supported',async t=>{
  const f=await fixture(t);
  const redirected=await f.run(...f.args('redirect','--attachments-root','fixtures',...binding('redirect:binary','nested/'+PRIVATE_FILENAME)));
  assert.equal(redirected.code,1,redirected.err);assert.deepEqual(f.calls.map(c=>c.url),['/redirect']);
  const empty=await f.run(...f.args('raw',...raw('empty.bin')));
  assert.equal(empty.code,0,empty.err);
  assert.deepEqual(f.calls.map(c=>c.url),['/redirect','/binary']);assert.equal(f.calls[1].bytes.length,0);
});
