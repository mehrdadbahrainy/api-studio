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
