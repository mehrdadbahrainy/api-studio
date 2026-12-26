const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createServer}=require('node:https');
const {mkdtemp,writeFile,rm,readFile}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join,resolve}=require('node:path');
const {spawn}=require('node:child_process');

test('CLI TLS opt-out requires explicit consent, is isolated, and preserves verified HTTPS',async t=>{
  const cert=resolve('tests/fixtures/tls/loopback-test-cert.pem');
  const server=createServer({cert:await readFile(cert),key:await readFile('tests/fixtures/tls/loopback-test-key.pem')},(req,res)=>{
    calls.push(req.url);
    if(req.url==='/redirect'){res.writeHead(302,{location:'/target'});return res.end();}
    res.end('ok');
  });
  const calls=[];
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok)});
  const dir=await mkdtemp(join(tmpdir(),'api-studio-tls-'));
  t.after(async()=>{server.closeAllConnections();await new Promise(ok=>server.close(ok));await rm(dir,{recursive:true,force:true});});
  const base='https://127.0.0.1:'+server.address().port;
  const request=(id,path,skip)=>({id,name:id,method:'GET',url:base+path,params:[],headers:[],bodyMode:'none',body:'',formData:[],authMode:'none',bearerToken:'',basicUsername:'',basicPassword:'',...(skip?{skipTlsVerification:true}:{})});
  const step=id=>({id:'step-'+id,requestId:id,assertions:[{kind:'status-equals',expected:200}],extractions:[]});
  const scenario=(id,ids)=>({id,name:id,stopOnFailure:false,steps:ids.map(step)});
  const project={format:'api-studio-project',version:1,folders:[],collections:[{id:'c',name:'TLS',requests:[request('strict','/strict',false),request('skip','/skip',true),request('redirect','/redirect',true)]}],environments:[{id:'e',name:'Local',variables:[]}],scenarios:[scenario('strict',['strict']),scenario('mixed',['skip','strict']),scenario('redirect',['redirect'])]};
  const file=join(dir,'project.json');await writeFile(file,JSON.stringify(project));
  const run=(id,flags=[],trusted=false)=>new Promise((ok,fail)=>{
    const env={...process.env};delete env.NODE_TLS_REJECT_UNAUTHORIZED;delete env.NODE_EXTRA_CA_CERTS;
    if(trusted)env.NODE_EXTRA_CA_CERTS=cert;
    const p=spawn(process.execPath,[resolve('cli/api-studio.cjs'),'run',file,'--scenario',id,'--env','e',...flags],{env,windowsHide:true});
    let out='',err='';p.stdout.on('data',x=>out+=x);p.stderr.on('data',x=>err+=x);p.on('error',fail);p.on('close',code=>ok({code,out,err}));
  });
  assert.equal((await run('strict')).code,1);
  assert.deepEqual(calls,[]);
  const declined=await run('mixed');assert.equal(declined.code,2);assert.match(declined.err,/--allow-insecure-tls/);assert.deepEqual(calls,[]);
  const mixed=await run('mixed',['--allow-insecure-tls']);assert.equal(mixed.code,1);assert.match(mixed.out,/1 Passed · 1 Failed/);assert.match(mixed.err,/WARNING/);
  assert.deepEqual(calls,['/skip']); // Secure request after insecure uses separate verified transport.
  assert.equal((await run('strict',[],true)).code,0);assert.deepEqual(calls,['/skip','/strict']);
  assert.equal((await run('redirect',['--allow-insecure-tls'])).code,1);assert.deepEqual(calls,['/skip','/strict','/redirect']);
});
