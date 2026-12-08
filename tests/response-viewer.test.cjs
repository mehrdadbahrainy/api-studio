const {test}=require('node:test');
const assert=require('node:assert/strict');
const {classifyResponse,responsePreview,responseFileName,MAX_RESPONSE_PREVIEW_CHARS}=require('../.test-dist/response-viewer.js');
const result=(body,contentType='application/json')=>({status:200,statusText:'OK',durationMs:15,sizeBytes:body.length,headers:[],body,contentType,binary:false});

test('unavailable response preserves the transport size-limit diagnostic',()=>{
  const response={...result('Response exceeds the 5 MB preview limit. Body not displayed.'),binary:true};
  assert.match(responsePreview(response,'formatted').text,/5 MB preview limit/);
  assert.doesNotMatch(responsePreview(response,'raw').text,/Save the response/);
});
test('classifies JSON, XML, HTML, text and binary payloads',()=>{
  assert.equal(classifyResponse('application/problem+json','{"message":"x"}'),'json');
  assert.equal(classifyResponse('application/soap+xml','<a/>'),'xml');
  assert.equal(classifyResponse('text/html','<html/>'),'html');
  assert.equal(classifyResponse('text/plain','ok'),'text');
  assert.equal(classifyResponse('text/plain','ignored',true),'binary');
});
test('pretty JSON view and raw view differ, with the exact source preserved',()=>{
  const input='{"key":[1,2],"active":true}',response=result(input);
  const pretty=responsePreview(response,'formatted'),raw=responsePreview(response,'raw');
  assert.equal(pretty.text,JSON.stringify(JSON.parse(input),null,2));
  assert.equal(raw.text,input);
  assert.equal(pretty.truncated,false);
});
test('HTML markup remains inert text: no script evaluation or DOM insertion',()=>{
  const response=result('<html><body><script>danger()</script><p>Safe</p></body></html>','text/html');
  const preview=responsePreview(response,'formatted');
  assert.equal(preview.kind,'html');
  assert.ok(preview.text.includes('<script>danger()</script>'));
  assert.equal(preview.text.includes('Safe'),true);
});
test('large responses are truncated only for the preview, never mutated',()=>{
  const text='x'.repeat(MAX_RESPONSE_PREVIEW_CHARS+250);
  const response=result(text,'text/plain'),preview=responsePreview(response,'formatted');
  assert.equal(preview.truncated,true);
  assert.equal(preview.text.length,MAX_RESPONSE_PREVIEW_CHARS);
  assert.equal(response.body.length,MAX_RESPONSE_PREVIEW_CHARS+250);
});
test('download filename uses the content type, not user-controlled path segments',()=>{
  const name=responseFileName(result('<a/>','application/xml'),new Date('2026-11-19T00:00:00Z'));
  assert.equal(name,'api-response-2026-11-19T00-00-00-000Z.xml');
});

const {responseClipboardText,responseStatusClass,canExportResponse}=require('../.test-dist/response-viewer.js');
test('copy uses original unformatted, untruncated text or full headers',()=>{
 const raw='{"x":1}'+ ' '.repeat(MAX_RESPONSE_PREVIEW_CHARS);
 const response={...result(raw),headers:[{id:'one',enabled:true,key:'X-Test',value:'a'},{id:'two',enabled:true,key:'Content-Type',value:'application/json'}]};
 assert.equal(responseClipboardText(response,'body'),raw);
 assert.equal(responseClipboardText(response,'headers'),'X-Test: a\nContent-Type: application/json');
});
test('response status classes and binary export policy',()=>{
 for(const [status,expected] of [[undefined,''],[100,'warning'],[200,'success'],[299,'success'],[300,'warning'],[400,'error'],[503,'error']])assert.equal(responseStatusClass(status),expected);
 assert.equal(canExportResponse(result('hello')),true);
 assert.equal(canExportResponse({...result('diagnostic'),binary:true}),false);
});

test('JSON indentation expansion is capped before full formatted string exists',()=>{
 const body='['.repeat(100)+'0,'+'1,'.repeat(6000)+'2'+']'.repeat(100);
 const response=result(body),p=responsePreview(response,'formatted');
 assert.ok(body.length<MAX_RESPONSE_PREVIEW_CHARS);
 assert.equal(p.truncated,true);assert.equal(p.formatted,true);
 assert.equal(p.text.length,MAX_RESPONSE_PREVIEW_CHARS);
 assert.equal(responseClipboardText(response,'body'),body);
});
test('extreme nesting falls back to exact raw without recursive stringify',()=>{
 const body='['.repeat(20000)+'0'+']'.repeat(20000);
 const p=responsePreview(result(body),'formatted');
 assert.equal(p.text,body);assert.equal(p.formatted,false);assert.equal(p.truncated,false);
});
test('markup indentation is bounded for many nested tags and preserves original',()=>{
 for(const type of ['application/xml','text/html']){
  const body='<a>'.repeat(25000)+'</a>'.repeat(25000);
  const response=result(body,type),p=responsePreview(response,'formatted');
  assert.equal(p.truncated,true);assert.equal(p.text.length,MAX_RESPONSE_PREVIEW_CHARS);
  assert.equal(response.body,body);assert.equal(responsePreview(response,'raw').text,body);
 }
});
test('bounded JSON pretty output matches native pretty formatting for ordinary data',()=>{
 for(const source of ['{"a":{},"b":[],"2":3,"1":4,"s":"a\\n\\\"b","n":null}','[true,false,-0,1e400,{"x":1,"x":2}]','42','"text"','null']){
  const p=responsePreview(result(source),'formatted');
  assert.equal(p.text,JSON.stringify(JSON.parse(source),null,2));assert.equal(p.formatted,true);assert.equal(p.truncated,false);
 }
});
test('invalid and oversized JSON remain raw, exact-limit raw is not marked truncated',()=>{
 const invalid='{"x":';assert.equal(responsePreview(result(invalid),'formatted').formatted,false);
 const exact='x'.repeat(MAX_RESPONSE_PREVIEW_CHARS);
 assert.equal(responsePreview(result(exact,'text/plain'),'raw').truncated,false);
 const huge='["'+exact+'"]';
 const p=responsePreview(result(huge),'formatted');assert.equal(p.text.length,MAX_RESPONSE_PREVIEW_CHARS);assert.equal(p.formatted,false);assert.equal(p.truncated,true);
});
