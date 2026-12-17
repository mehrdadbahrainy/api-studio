const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {spawn,execFileSync} = require('node:child_process');

const root = __dirname;
const cli = path.join(root,'packaged cli','api-studio.cmd');
const work = fs.mkdtempSync(path.join(root,'synthetic run '));
const artifact = path.join(work,'evidence');
fs.mkdirSync(artifact);
const secret = randomUUID();
const extracted = randomUUID();
const calls = [];
const rows = [];
const listen = server => new Promise((ok,fail) => {
  server.once('error',fail);
  server.listen(0,'127.0.0.1',() => ok(server.address().port));
});
const clean = s => s.replaceAll(secret,'[REDACTED]').replaceAll(extracted,'[REDACTED]').replaceAll(root,'[QA root]');
const add = (id, description, expected, actual, status, reproduction) => {
  rows.push({id,description,expected,actual,status,timestamp:new Date().toISOString(),reproduction,evidence:'CLI_OBSERVATIONS.json'});
};
const execute = (args,{withSecret=true,cwd=work,relative=false}={}) => new Promise((resolve,reject) => {
  const env = {...process.env};
  delete env.API_STUDIO_RC2_SECRET;
  if (withSecret) env.API_STUDIO_RC2_SECRET=secret;
  const command = [relative?'api-studio.cmd':cli,...args].map(s=>'"'+s+'"').join(' ');
  const child = spawn('cmd.exe',['/d','/s','/c','"'+command+'"'],{windowsVerbatimArguments:true,windowsHide:true,cwd,env});
  let stdout='',stderr='';
  child.stdout.on('data',v=>stdout+=v);
  child.stderr.on('data',v=>stderr+=v);
  child.once('error',reject);
  child.once('close',code=>resolve({code,stdout,stderr}));
});
const mock = http.createServer(async (req,res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = Buffer.concat(chunks).toString('utf8');
  const auth = req.headers.authorization;
  const url = new URL(req.url,'http://127.0.0.1');
  calls.push({method:req.method,route:url.pathname,queryOK:url.searchParams.get('label')==='qa value',headerOK:req.headers['x-qa']==='fixed',bodyKind:body==='{"item":"sample"}'?'json':body==='plain value'?'text':'none',auth:auth==='Bearer '+secret?'input':auth==='Bearer '+extracted?'extracted':auth?'unexpected':'none'});
  res.setHeader('content-type','application/json');
  if (url.pathname==='/login' && auth==='Bearer '+secret) return res.end(JSON.stringify({token:extracted}));
  if (url.pathname==='/orders' && auth==='Bearer '+extracted) {
    res.statusCode=201;
    return res.end(JSON.stringify({id:42}));
  }
  if (url.pathname==='/orders/42' && auth==='Bearer '+extracted) return res.end('{"state":"ok"}');
  if (url.pathname==='/slow') {
    res.write('{"x":');
    const timer=setTimeout(()=>res.end('1}'),2500);
    res.on('close',()=>clearTimeout(timer));
    return;
  }
  if (url.pathname==='/bad-json') return res.end('{malformed');
  if (url.pathname==='/text') {
    res.setHeader('content-type','text/plain');
    return res.end('plain value');
  }
  res.statusCode=Number(url.pathname.slice(8))||401;
  res.end('{}');
});
const request=(id,method,url,token='',options={})=>({id,name:id,method,url,params:[],headers:[],bodyMode:'none',body:'',formData:[],authMode:token?'bearer':'none',bearerToken:token,basicUsername:'',basicPassword:'',...options});
const step=(id,expected,extractions=[],extra=[])=>({id:'step-'+id,requestId:id,assertions:[{kind:'status-equals',expected},...extra],extractions});
const scenario=(id,steps)=>({id,name:id,stopOnFailure:true,steps});
const binding=(id,key,value)=>({id,key,enabled:true,source:'public',value});
const observations = [];
const safe = (file,result)=> {
  const text=fs.readFileSync(file,'utf8');
  result.leak ||= text.includes(secret)||text.includes(extracted);
  if (!result.leak) fs.copyFileSync(file,path.join(artifact,path.basename(file)));
  return text;
};
async function main() {
  const port=await listen(mock);
  const base='http://127.0.0.1:'+port;
  const unused=http.createServer();
  const closed=await listen(unused);
  await new Promise(resolve=>unused.close(resolve));
  let tls;
  let tlsPort;
  const tlsErrors=[];
  const certificate=path.join(root,'localhost certificate.pem');
  if(fs.existsSync(certificate)) {
    tls=https.createServer({cert:fs.readFileSync(certificate),key:fs.readFileSync(path.join(root,'localhost key.pem'))},(req,res)=>{calls.push({route:'/unexpected-tls-request'});res.end('{}');});
    tls.on('tlsClientError',error=>tlsErrors.push(error.code??'TLS handshake error'));
    tlsPort=await listen(tls);
  }
  const route=(id,method,suffix,token,options)=>request(id,method,'{{baseUrl}}'+suffix,token,options);
  const statuses=[200,201,400,401,403,404,500];
  const methods=['GET','POST','PUT','PATCH','DELETE','GET','GET'];
  const transport=statuses.map((status,i)=>route('status'+status,methods[i],'/status/'+status,'',i===1?{bodyMode:'json',body:'{"item":"sample"}'}:i===2?{bodyMode:'text',body:'plain value'}:i===0?{params:[{id:'p',key:'label',value:'qa value',enabled:true}],headers:[{id:'h',key:'X-QA',value:'fixed',enabled:true}]}:{}));
  const project={format:'api-studio-project',version:1,folders:[],collections:[{id:'c',name:'Orders',requests:[
    route('login','POST','/login','{{initialToken}}'),
    route('create','POST','/orders','{{token}}'),
    route('read','GET','/orders/{{orderId}}','{{token}}'),
    route('patch','PATCH','/orders/{{orderId}}','{{token}}'),
    route('slow','GET','/slow'),route('text','GET','/text'),route('bad','GET','/bad-json'),
    request('refused','GET','http://127.0.0.1:'+closed+'/'),
    ...(tlsPort?[request('tls','GET','https://127.0.0.1:'+tlsPort+'/')]:[]),...transport
  ]}],environments:[
    {id:'decoy',name:'Decoy',variables:[binding('wrong','baseUrl','http://127.0.0.1:'+closed)]},
    {id:'local',name:'Local',variables:[binding('base','baseUrl',base),{id:'auth',enabled:true,key:'initialToken',source:'env',env:'API_STUDIO_RC2_SECRET'}]}
  ],scenarios:[
    scenario('flow',[step('login',200,[{source:'json',path:'$.token',variable:'token',secret:true}]),step('create',201,[{source:'json',path:'$.id',variable:'orderId'}]),step('read',200,[],[{kind:'json-equals',path:'$.state',expected:'ok'}]),step('patch',200)]),
    scenario('fail',[step('login',201),step('text',200)]),
    scenario('slow',[step('slow',200),step('text',200)]),
    scenario('transport',[...statuses.map(n=>step('status'+n,n)),step('text',200)]),
    scenario('bad',[step('bad',200,[],[{kind:'json-exists',path:'$.missing'}])]),
    scenario('refused',[step('refused',200)]),
    ...(tlsPort?[scenario('tls',[step('tls',200)])]:[])
  ]};
  const source=path.join(work,'fixture repo');
  const clone=path.join(work,'cloned fixture with spaces');
  fs.mkdirSync(source);
  const file=path.join(source,'project.json');
  fs.writeFileSync(file,JSON.stringify(project,null,2)+'\n');
  const git=(dir,...args)=>execFileSync('git',['-C',dir,...args],{stdio:'pipe'}).toString();
  git(source,'init','-q');
  git(source,'add','project.json');
  git(source,'-c','user.name=Local QA','-c','user.email=qa@example.invalid','commit','-qm','Synthetic portable fixture');
  git(work,'clone','-q',source,clone);
  const snapshot=git(source,'log','-p','--all');
  const selected=path.join(clone,'project.json');
  fs.copyFileSync(selected,path.join(artifact,'synthetic-project.json'));
  const check=async(id,description,expected,args,predicate,opts={})=>{
    const from=calls.length;
    const start=Date.now();
    const result=await execute(args,opts);
    const jsonFile=opts.json, xmlFile=opts.xml;
    const data={exit:result.code,elapsedMs:Date.now()-start,requests:calls.slice(from),leak:[secret,extracted].some(s=>(result.stdout+result.stderr+snapshot+fs.readFileSync(selected,'utf8')).includes(s))};
    const json=jsonFile&&fs.existsSync(jsonFile)?safe(jsonFile,data):'';
    const xml=xmlFile&&fs.existsSync(xmlFile)?safe(xmlFile,data):'';
    if(json) { try { data.json=JSON.parse(json); } catch { data.invalidJSON=true; } }
    data.junit=xml.match(/<testsuite\s[^>]+>/)?.[0]??null;
    const pass=predicate(data,result,xml)&&!data.leak;
    observations.push({id,...data,json:data.leak?'[REDACTED]':data.json,stdout:clean(result.stdout),stderr:clean(result.stderr)});
    add(id,description,expected,'Exit '+data.exit+'; requests '+data.requests.map(r=>r.method+' '+r.route).join(', ')+'; canary leak '+data.leak+(data.junit?'; '+data.junit:''),pass?'PASS':'FAIL','api-studio.cmd '+args.map(clean).join(' '));
  };
  const reports=(id)=>({json:path.join(work,id+'.json'),xml:path.join(work,id+'.xml')});
  const run=(s,env='local')=>['run',selected,'--scenario',s,'--env',env];
  const full=(s,o)=>[...run(s),'--json',o.json,'--junit',o.xml];
  await check('CLI-01','Help from unpacked CLI directory','Exit 0 with usage', ['--help'],(d,r)=>d.exit===0&&/validate/.test(r.stdout+r.stderr),{cwd:path.dirname(cli),relative:true,withSecret:false});
  await check('CLI-02','Offline validation from absolute path with spaces','Exit 0 and zero fixture requests',['validate',selected],d=>d.exit===0&&!d.requests.length,{withSecret:false});
  let o=reports('flow');
  await check('CLI-03','Explicit selection and Git-cloned four-step scenario','Exit 0; four successful steps; matching extracted credentials',full('flow',o),d=>d.exit===0&&d.json?.passed===4&&d.requests.map(r=>r.auth).join()==='input,extracted,extracted,extracted'&&d.junit?.includes('tests="4"'),o);
  o=reports('assertion');
  await check('CLI-04','Failed assertion and stop on failure','Exit 1; one request; JSON and JUnit failure',full('fail',o),d=>d.exit===1&&d.requests.length===1&&d.json?.failed===1&&d.junit?.includes('failures="1"')&&d.junit?.includes('skipped="1"'),o);
  await check('CLI-05','Missing injected secret','Exit 2 and zero requests',run('flow'),d=>d.exit===2&&!d.requests.length,{withSecret:false});
  await check('CLI-06','Invalid scenario ID','Exit 2 and zero requests',run('absent'),d=>d.exit===2&&!d.requests.length);
  await check('CLI-07','Invalid environment ID','Exit 2 and zero requests',run('flow','absent'),d=>d.exit===2&&!d.requests.length);
  await check('CLI-08','Omitted explicit selection','Exit 2 and zero requests',['run',selected],d=>d.exit===2&&!d.requests.length);
  if(/--timeout/.test(observations[0].stdout+observations[0].stderr)) {
    o=reports('timeout');
    await check('CLI-09','Streamed body timeout','Exit 1 and no subsequent request',[...full('slow',o),'--timeout','500'],d=>d.exit===1&&d.requests.length===1&&d.requests[0].route==='/slow',o);
  } else add('CLI-09','Streamed body timeout','Documented timeout option','Help does not advertise --timeout','BLOCKED','Read packaged help.');
  o=reports('transport');
  await check('HTTP-01','HTTP methods, statuses, headers, query, JSON and text','Exit 0, eight requests, checked wire inputs',full('transport',o),d=>d.exit===0&&d.json?.passed===8&&d.requests[0]?.queryOK&&d.requests[0]?.headerOK&&d.requests[1]?.bodyKind==='json'&&d.requests[2]?.bodyKind==='text',o);
  for (const [id,s] of [['HTTP-02','bad'],['HTTP-03','refused']]) {
    o=reports(s);
    await check(id,'Safe controlled failure '+s,'Exit 1 and one failed step',full(s,o),d=>d.exit===1&&d.json?.failed===1,o);
  }
  if (tlsPort) {
    o=reports('tls');
    await check('SEC-01','Untrusted HTTPS certificate','Exit 1, rejected TLS handshake, zero HTTP requests',full('tls',o),d=>d.exit===1&&d.json?.failed===1&&!d.requests.length&&tlsErrors.length===1,o);
    observations.at(-1).fixtureTlsErrors=tlsErrors;
    rows.at(-1).actual+='; TLS server errors: '+tlsErrors.join(', ');
  } else add('SEC-01','Untrusted HTTPS certificate','Safe local HTTPS fixture','Local certificate unavailable','BLOCKED','Generate a disposable self-signed loopback certificate.');
  for(const [suffix,content] of [
    ['malformed','{'],
    ['unsupported',JSON.stringify({...project,version:99})],
    ['dangling',JSON.stringify({...project,scenarios:[scenario('dangling',[step('unknown',200)])]})],
    ['oversized',' '.repeat(11*1024*1024)]
  ]) {
    const name=path.join(work,suffix+'.json');
    fs.writeFileSync(name,content);
    await check('INPUT-'+suffix,suffix+' project','Exit 2 and no requests',['validate',name],d=>d.exit===2&&!d.requests.length);
  }
  const before=fs.readFileSync(selected,'utf8');
  await check('SEC-02','Refuse report overwrite of the project','Exit 2; no request; input unchanged',[...run('flow'),'--json',selected],d=>d.exit===2&&!d.requests.length&&before===fs.readFileSync(selected,'utf8'));
  o=reports('prior');
  fs.writeFileSync(o.json,'prior sentinel');
  await check('SEC-03','Refuse overwriting an existing report','Exit 2; no request; existing file unchanged',full('flow',o),d=>d.exit===2&&!d.requests.length&&fs.readFileSync(o.json,'utf8')==='prior sentinel');
  const leak=observations.some(x=>x.leak);
  add('SEC-04','Synthetic canary scan','No raw canaries in CLI output, CLI reports or project/Git history',leak?'Leak detected; affected reports withheld':'No canaries found in examined outputs',leak?'FAIL':'PASS','Use synthetic env injection and response extraction; scan project, git log -p, and outputs before publication.');
  fs.writeFileSync(path.join(artifact,'CLI_OBSERVATIONS.json'),JSON.stringify(observations,null,2)+'\n');
  fs.writeFileSync(path.join(artifact,'cli-cases.json'),JSON.stringify(rows,null,2)+'\n');
  console.log(artifact);
  console.table(rows.map(({id,status,actual})=>({id,status,actual:actual.slice(0,125)})));
  tls?.close();
}
main().catch(e=>{ console.error(clean(e.stack));process.exitCode=1; }).finally(()=>{mock.closeAllConnections();mock.close()});
