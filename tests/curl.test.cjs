const {test}=require('node:test');
const assert=require('node:assert/strict');
const {importCurl,renderCurl,draftCurlSource,captureCurlSource,MAX_CURL_CHARS}=require('../.test-dist/curl.js');
const {freshRequest,row}=require('../.test-dist/models.js');
const {prepareRequest}=require('../.test-dist/request-utils.js');
const {RequestTabStore,createRequestTab}=require('../.test-dist/request-tab-store.js');
const {createServer}=require('node:http');
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const exec=promisify(execFile);
const expectFailure=(input,rx)=>assert.throws(()=>importCurl(input),rx);

test('GET import fills editable canonical query including duplicates, headers and Basic auth; no TLS downgrade',()=>{
 const {draft}=importCurl("curl -q -g -XGET --url 'https://example.test/a?q=hello+world&q=2' -H 'X-Key: QA-secret' -u 'user:pass:colon'");
 assert.equal(draft.method,'GET');assert.equal(draft.url,'https://example.test/a');
 assert.deepEqual(draft.params.map(x=>[x.key,x.value]),[['q','hello world'],['q','2']]);
 assert.equal(draft.authMode,'basic');assert.equal(draft.basicUsername,'user');assert.equal(draft.basicPassword,'pass:colon');
 assert.equal(draft.skipTlsVerification,undefined);assert.equal(draft.headers[0].value,'QA-secret');
 const prepared=prepareRequest(draft);assert.equal(prepared.url,'https://example.test/a?q=hello+world&q=2');
 assert.equal(prepared.init.headers.get('authorization'),'Basic '+Buffer.from('user:pass:colon').toString('base64'));
});
test('POST data, Bearer header, quote concatenation and line continuation retain literal JSON',()=>{
 const input="curl --url 'http://example.test/echo?x=1' \\\n -H 'Authorization: Bearer qa-token' -H 'Content-Type: application/json' --data-raw '{\"name\":\"O'"+'"\'"'+"'Reilly\"}'";
 const {draft}=importCurl(input);
 assert.equal(draft.method,'POST');assert.equal(draft.authMode,'bearer');assert.equal(draft.bearerToken,'qa-token');assert.equal(draft.bodyMode,'json');
 assert.deepEqual(JSON.parse(draft.body),{name:"O'Reilly"});
 const source=draftCurlSource(draft);const command=renderCurl(source,true);
 const next=importCurl(command).draft;assert.equal(next.body,draft.body);assert.equal(next.bearerToken,'qa-token');
 assert.equal(prepareRequest(next).url,prepareRequest(draft).url);
});
test('unusual query encodings and literal encoded template braces stay in URL to avoid rewriting or environment expansion',()=>{
 for(const encoded of ['x=a%20b&bare','x=%7B%7Btoken%7D%7D','x=%2f','x=1&=empty','x=one%0Atwo']){
  const {draft,warnings}=importCurl("curl 'http://example.test/?"+encoded+"'");
  assert.equal(draft.params.length,0);assert.equal(prepareRequest(draft).url,'http://example.test/?'+encoded);assert.ok(warnings.length>1);
 }
});
test('ambiguous target normalization and browser-controlled or non-ASCII headers are refused',()=>{
 for(const url of ['http://example.test/a\\b','http://example.test/a/%2e%2e/b','http://example.test/a/../b','http://EXAMPLE.test/a','http://example.test:80/a','http://example.test/path?','http://example.test/a b']){
  expectFailure("curl --globoff '"+url+"'",/URL/);
 }
 assert.equal(importCurl("curl 'http://example.test?q=1'").draft.url,'http://example.test/');
 for(const header of ['Cookie: a=b','Cookie2: a=b','User-Agent: synthetic','X-Name: \u00a0synthetic','X-Name: synthetic\u00a0']){
  expectFailure("curl 'http://example.test/' -H '"+header+"'",/header/);
 }
 const d=freshRequest();d.url='https://example.test/';d.headers=[row('Cookie','a=b')];
 assert.throws(()=>draftCurlSource(d),/Transport-controlled/);
 d.headers=[row('X-QA','caf\u00e9')];assert.throws(()=>draftCurlSource(d),/non-ASCII/);
});
test('literal @ body is supported only with --data-raw and defaults to curl form Content-Type',()=>{
 const {draft}=importCurl("curl 'http://example.test/' --data-raw '@literal'");
 const request=prepareRequest(draft);assert.equal(request.init.body,'@literal');assert.equal(request.init.headers.get('content-type'),'application/x-www-form-urlencoded');
 assert.equal(importCurl(renderCurl(draftCurlSource(draft),true)).draft.body,'@literal');
 expectFailure("curl 'http://example.test/' --data @local.txt",/File and stdin/);
 expectFailure("curl 'http://example.test/' --data-binary @-",/File and stdin/);
});
test('canonical urlencoded, invalid JSON kept as literal text, multipart string fields',()=>{
 const f=importCurl("curl 'https://example.test/' -d 'a=1' -d 'a=two+words'").draft;
 assert.equal(f.bodyMode,'urlencoded');assert.equal(prepareRequest(f).init.body,'a=1&a=two+words');
 const bad=importCurl("curl 'https://example.test/' -H 'Content-Type: application/json' -d 'not-json'");
 assert.equal(bad.draft.bodyMode,'text');assert.match(bad.warnings.join(' '),/non-JSON/);
 const m=importCurl("curl 'https://example.test/' --form-string 'one=@literal' --form-string 'one=x;y'").draft;
 assert.deepEqual([...prepareRequest(m).init.body.entries()],[['one','@literal'],['one','x;y']]);
 assert.deepEqual(importCurl(renderCurl(draftCurlSource(m),true)).draft.formData.map(x=>x.value),['@literal','x;y']);
 expectFailure("curl 'https://example.test/' --form-string 'bad name=x'",/Multipart/);
 expectFailure("curl 'https://example.test/' --form-string 'name=first\nsecond'",/Multipart/);
});
test('cURL imports unbound file slots in order without retaining source paths; send and export fail closed',()=>{
 const raw=importCurl("curl -X PUT 'https://example.test/' --data-binary '@/private/QA_SECRET.raw' -H 'Content-Type: application/octet-stream'");
 assert.equal(raw.draft.method,'PUT');assert.equal(raw.draft.bodyMode,'binary');assert.equal(raw.draft.body,'');
 assert.equal(raw.draft.headers[0].value,'application/octet-stream');
 assert.match(raw.warnings.join(' '),/Select each file/);
 assert.doesNotMatch(JSON.stringify(raw),/QA_SECRET|private/);
 assert.throws(()=>prepareRequest(raw.draft),/attachment is missing/i);
 assert.throws(()=>draftCurlSource(raw.draft),/File upload cURL export/);
 const def=importCurl("curl 'https://example.test/' --data-binary '@source.bin'").draft;
 assert.equal(def.method,'POST');assert.equal(def.headers[0].value,'application/x-www-form-urlencoded');

 const result=importCurl("curl 'https://example.test/' -F 'title=hello' -F 'file=@/private/QA_SECRET.bin' --form-string 'other=@literal' --form 'file=@C:\\QA_PRIVATE\\file.bin'");
 assert.equal(result.draft.bodyMode,'formdata');assert.equal(result.draft.method,'POST');
 assert.deepEqual(result.draft.formData.map(({key,value,file})=>[key,value,file===true]),[
  ['title','hello',false],['file','',true],['other','@literal',false],['file','',true]
 ]);
 assert.doesNotMatch(JSON.stringify(result),/QA_SECRET|QA_PRIVATE/);
 assert.throws(()=>prepareRequest(result.draft),/attachment is missing/i);
 assert.throws(()=>draftCurlSource(result.draft),/File upload cURL export/);
 const selected={blob:new Blob([Uint8Array.of(0,255,128)],{type:'application/octet-stream'}),filename:'synthetic.bin'};
 const prepared=prepareRequest(result.draft,undefined,()=>selected);
 assert.deepEqual([...prepared.init.body.keys()],['title','file','other','file']);
 assert.equal(prepared.init.body.get('file').name,'synthetic.bin');
 assert.throws(()=>captureCurlSource(prepared,result.draft.method,false),/File upload cURL export/);
 const binary=prepareRequest(raw.draft,undefined,()=>selected);
 assert.equal(binary.init.body,selected.blob);
 assert.throws(()=>captureCurlSource(binary,raw.draft.method,false),/File upload cURL export/);
});
test('cURL file conversion rejects stdin, multiple sources, unsupported per-part metadata and bodyless methods',()=>{
 const bad=[
  "-F 'file=@-'", "-F 'file=@a,b'", "-F 'file=@a;filename=QA_SECRET'", "-F 'file=<QA_SECRET'",
  "--data-binary '@a' --data-binary '@b'", "--data-binary '@a' --data-raw 'literal'",
  "--data-raw 'literal' --data-binary '@a'", "--data-binary '@a' -F 'file=@b'",
  "-X GET -F 'file=@a'", "--head --data-binary '@a'", "-F 'file=@a' -H 'Content-Type: multipart/form-data; boundary=custom'",
  "-F 'file=@a;type=text/plain'", "-F 'field=literal;type=text/plain'",
  Array.from({length:17},()=>"-F 'file=@a'").join(' ')
 ];
 for(const args of bad)assert.throws(()=>importCurl("curl 'https://example.test/' "+args),
  e=>e.name==='CurlConversionError'&&!e.message.includes('QA_SECRET'),args);
});
test('unsupported transports and syntax fail with generic errors; no credentials echoed',()=>{
 const invalid=[
 "curl https://example.test/; echo QA_SECRET",
 "curl https://example.test/\nwhoami",
 "curl \"https://example.test/$(id)\"",
 "curl \"https://example.test/`id`\"",
 "curl 'https://example.test/' --config /secret",
 "curl 'https://example.test/' --proxy 'QA_SECRET'",
 "curl 'https://example.test/' --form 'upload=@secret;type=text/plain'",
 "curl 'https://example.test/' --data-urlencode 'a=b'",
 "curl 'https://example.test/' -k",
 "curl 'https://example.test/' --insecure",
 "curl 'https://example.test/' -H 'X-Key: a' -H 'x-key: b'",
 "curl 'https://example.test/' -u user",
 "curl 'https://example.test/' -u u:p -H 'Authorization: Bearer token'",
 "curl 'https://example.test/' -H 'Host: replaced'",
 "curl 'https://example.test/' -H 'X: '",
 "curl 'https://example.test/' -G -d 'a=1'",
 "curl 'https://example.test/' -X GET -d 'a=1'",
 "curl 'http://u:p@example.test/'",
 "curl 'file:///tmp/no'",
 "curl 'https://example.test/' 'https://other.test/'",
 "curl 'https://example.test/' --request TRACE",
 "curl 'https://example.test/' --request",
 "curl 'https://example.test/{x,y}'",
 "curl 'https://example.test/' -H 'X: {{secret}}'",
 "curl 'https://example.test/",
 "curl "+'x'.repeat(MAX_CURL_CHARS),
 ];
 for(const raw of invalid){assert.throws(()=>importCurl(raw),e=>e.name==='CurlConversionError'&&!e.message.includes('QA_SECRET'),raw.slice(0,80));}
 assert.throws(()=>importCurl("curl 'https://example.test/?"+Array.from({length:201},(_,i)=>'p'+i+'=v').join('&')+"'"),/Too many query/);
});
test('workspace per-field limits and non-editable Basic auth values do not create corrupted form fields',()=>{
 expectFailure("curl 'https://example.test/"+'x'.repeat(16000)+"'",/field limit/);
 expectFailure("curl 'https://example.test/' -u '"+'x'.repeat(1001)+":p'",/field limit/);
 expectFailure("curl 'https://example.test/' -H '"+'x'.repeat(513)+": v'",/field limit/);
 expectFailure("curl 'https://example.test/' -u 'user:one\ntwo'",/Basic authentication/);
 expectFailure("curl 'https://example.test/' --proxy 'private-value'",/--proxy/);
 const auth='Basic '+Buffer.from('qa:line\n{{literal}}').toString('base64');
 const {draft}=importCurl("curl 'https://example.test/' -H 'Authorization: "+auth+"'");
 assert.equal(draft.authMode,'none');assert.equal(prepareRequest(draft).init.headers.get('authorization'),auth);
 const empty=freshRequest();empty.method='POST';empty.bodyMode='formdata';empty.formData=[];assert.throws(()=>draftCurlSource(empty),/Empty multipart/);
});
test('literal single-quoted metacharacters, empty header and explicit HEAD are parsed but never executed',()=>{
 const {draft}=importCurl("curl --head 'https://example.test/path?x=1' -H 'X-Name;' -H 'X-Value: $(id); & |'");
 assert.equal(draft.method,'HEAD');assert.equal(prepareRequest(draft).init.headers.get('x-name'),'');assert.equal(prepareRequest(draft).init.headers.get('x-value'),'$(id); & |');
});
test('default preview redacts URL, header names/values, body and all resolved environment secrets; exact only explicit',()=>{
 const d=freshRequest();d.method='POST';d.url='https://example.test/{{path}}';d.params=[row('secret-query','{{query}}')];d.headers=[row('x-secret-name','{{key}}')];d.authMode='bearer';d.bearerToken='{{token}}';d.bodyMode='json';d.body='{"secret":"{{body}}"}';
 const env={id:'env',name:'env',variables:[row('path','PATH_SECRET'),row('query','QUERY_SECRET'),row('key','HEADER_SECRET'),row('token','TOKEN_SECRET'),row('body','BODY_SECRET')]};
 const source=draftCurlSource(d,env);
 const redacted=renderCurl(source),exact=renderCurl(source,true);
 for(const x of ['PATH_SECRET','QUERY_SECRET','HEADER_SECRET','TOKEN_SECRET','BODY_SECRET','secret-query','x-secret-name','example.test']){
  assert.ok(!redacted.includes(x),x);assert.ok(exact.includes(x),x);
 }
 assert.ok(redacted.includes('example.invalid'));
 assert.ok(!exact.includes('--insecure'));
 d.skipTlsVerification=true;
 assert.match(renderCurl(draftCurlSource(d,env),true),/--insecure/);
 expectFailure(renderCurl(draftCurlSource(d,env),true),/not imported/);
});
test('preview rejects repeated environment expansion before invoking prepareRequest or constructing a giant value',()=>{
 const d=freshRequest();d.url='https://example.test/';d.method='POST';d.bodyMode='text';d.body='{{large}}'.repeat(1000);
 const environment={id:'e',name:'e',variables:[row('large','x'.repeat(60_000))]};
 const requestUtils=require('../.test-dist/request-utils.js');
 const original=requestUtils.prepareRequest;
 let calls=0;
 requestUtils.prepareRequest=(...args)=>{calls++;return original(...args);};
 try{
  assert.throws(()=>draftCurlSource(d,environment),/preview limit/);assert.equal(calls,0);
  d.body='{{large}}';const source=draftCurlSource(d,environment);
  assert.equal(calls,1);assert.equal(source.body,environment.variables[0].value);
  d.bodyMode='urlencoded';assert.throws(()=>draftCurlSource(d,environment),/preview limit/);assert.equal(calls,1);
  d.bodyMode='none';d.url='https://example.test/{{large}}';assert.throws(()=>draftCurlSource(d,environment),/preview limit/);assert.equal(calls,1);
 }finally{requestUtils.prepareRequest=original;}
});
test('preview caps aggregate raw scan even when many templates resolve to empty, and bounds field keys before trim',()=>{
 const d=freshRequest();d.url='https://example.test/';d.headers=[];d.bodyMode='none';
 const env={id:'e',name:'e',variables:[row('empty','')]};
 const raw='{{empty}}'.repeat(10_000);
 d.params=[row('a',raw),row('b',raw)];
 const requestUtils=require('../.test-dist/request-utils.js'),original=requestUtils.prepareRequest;
 let calls=0;requestUtils.prepareRequest=(...args)=>{calls++;return original(...args);};
 try{
  assert.throws(()=>draftCurlSource(d,env),/preview limit/);assert.equal(calls,0);
  d.params=[row('x'.repeat(513),'v')];assert.throws(()=>draftCurlSource(d,env),/preview limit/);assert.equal(calls,0);
  d.params=[row('a','{{empty}}')];
  assert.throws(()=>draftCurlSource(d,{...env,variables:[...env.variables,row('x'.repeat(513),'unused')]}),/preview limit/);assert.equal(calls,0);
  assert.equal(draftCurlSource(d,env).url,'https://example.test/?a=');assert.equal(calls,1);
 }finally{requestUtils.prepareRequest=original;}
});
test('oversize or unsupported export rejected without revealing data, snapshots clear with response or tab disposal',()=>{
 const d=freshRequest();d.url='https://example.test';d.method='POST';d.bodyMode='text';d.body='x'.repeat(MAX_CURL_CHARS+1);
 assert.throws(()=>draftCurlSource(d),/too large/);
 d.body='ok';d.headers=[row('Host','invalid')];assert.throws(()=>draftCurlSource(d),/Transport-controlled/);
 d.headers=[];const s=draftCurlSource(d);
 const store=new RequestTabStore();const a=createRequestTab(d,null,null);store.tabs=[a];store.select(a);
 a.lastCurl=s;store.clearResponse(a);assert.equal(a.lastCurl,null);a.lastCurl=s;store.dispose();assert.equal(a.lastCurl,null);
});
test('generated POSIX command and API Studio actual prepared GET/POST match local HTTP fixture', {skip:process.platform==='win32'?'POSIX shell integration runs on Linux; Windows installed UI has its own gate.':false},async()=>{
 const records=[];
 const server=createServer(async(req,res)=>{const chunks=[];for await(const chunk of req)chunks.push(chunk);records.push({method:req.method,url:req.url,auth:req.headers.authorization??null,header:req.headers['x-qa']??null,contentType:req.headers['content-type']??null,body:Buffer.concat(chunks).toString()});res.end('ok');});
 await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok)});
 try{
  const base='http://127.0.0.1:'+server.address().port;
  const samples=[
   "curl --disable --globoff '"+base+"/echo?x=1&x=2' -H 'X-QA:    synthetic   ' -u 'qa:password'",
   "curl --disable --globoff '"+base+"/echo?q=one+two' -H 'X-QA: synthetic' -H 'Authorization: Bearer synthetic-token' -H 'Content-Type: application/json' --data-raw '{\"name\":\"O'"+'"\'"'+"'Reilly; $(id)\"}'"
  ];
  for(const sample of samples){
   // Only invoke known synthetic commands controlled by this test fixture.
   // First verify the original cURL-origin request, not just normalized data.
   await exec('/bin/sh',['-c',sample],{timeout:10000});
   const original=records.at(-1);
   const {draft}=importCurl(sample);const p=prepareRequest(draft);
   await fetch(p.url,p.init);
   assert.deepEqual(records.at(-1),original);
   const command=renderCurl(captureCurlSource(p,draft.method,false),true);
   await exec('/bin/sh',['-c',command],{timeout:10000});
   assert.deepEqual(records.at(-1),original);
  }
  // Confirm the literal backslash target difference against this exact curl
  // engine, without sending the unsupported normalized request.
  const ambiguous="curl --disable --globoff '"+base+"/a\\b'";
  await exec('/bin/sh',['-c',ambiguous],{timeout:10000});
  assert.equal(records.at(-1).url,'/a\\b');
  assert.equal(new URL(base+'/a\\b').pathname,'/a/b');
  expectFailure(ambiguous,/Ambiguous URL/);
 }finally{await new Promise(ok=>server.close(ok));}
});
