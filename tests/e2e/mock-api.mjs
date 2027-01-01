import http from 'node:http';

const host = '127.0.0.1';
const port = Number(process.env.API_STUDIO_TEST_PORT || '4311');
// Test-only barrier for installed desktop cancellation: count requests and
// hold the first response until explicit release. No wall-clock race.
let scenarioHold = false;
let scenarioHits = 0;
const curlHits = new Map();
const uploadHits=new Map();
const heldResponses = new Set();
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${host}:${port}`);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,HEAD,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Expose-Headers', 'X-Test-Server');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }
  // Test-only controls used by the disposable native acceptance process.
  if (url.pathname === '/qa/native-scenario-gate') {
    if (req.method === 'POST') {
      if (url.searchParams.get('action') === 'hold') {
        scenarioHits = 0;
        scenarioHold = true;
      } else if (url.searchParams.get('action') === 'release') {
        scenarioHold = false;
        for (const pending of heldResponses) {
          if (!pending.destroyed && !pending.writableEnded) {
            pending.writeHead(200, { 'Content-Type': 'application/json' });
            pending.end(JSON.stringify({ token: 'qa-private-fake-token' }));
          }
        }
        heldResponses.clear();
      } else {
        res.writeHead(400); res.end(); return;
      }
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ held: scenarioHold, hits: scenarioHits }));
    return;
  }
  // cURL test-only observation for real Tauri HTTP as well as browser HTTP.
  if(url.pathname==='/qa/curl-count'){
    res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({hits:curlHits.get(url.searchParams.get('case'))??0}));return;
  }
  if(url.pathname==='/qa/curl-echo'){
    const id=url.searchParams.get('case');
    if(id)curlHits.set(id,(curlHits.get(id)??0)+1);
  }

  // Byte-preserving observation of synthetic binary and multipart uploads.
  if(url.pathname==='/qa/upload-count'){
    res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({hits:uploadHits.get(url.searchParams.get('case'))??0}));return;
  }
  if(['/qa/upload','/qa/upload-redirect','/qa/upload-target'].includes(url.pathname)){
    const id=url.searchParams.get('case');
    if(id)uploadHits.set(id,(uploadHits.get(id)??0)+1);
    const chunks=[];let length=0;
    for await(const chunk of req){length+=chunk.length;if(length>1024*1024){res.writeHead(413);res.end();return;}chunks.push(chunk);}
    if(url.pathname==='/qa/upload-redirect'){res.writeHead(307,{Location:'/qa/upload-target?case='+encodeURIComponent(id+'-target')});res.end();return;}
    const bytes=Buffer.concat(chunks),type=req.headers['content-type']??'';
    const entryList=[];
    if(type.startsWith('multipart/form-data')){
      try{
        const form=await new Response(bytes,{headers:{'Content-Type':type}}).formData();
        for(const [name,value] of form)entryList.push(typeof value==='string'?{name,text:value}:{name,filename:value.name,type:value.type,base64:Buffer.from(await value.arrayBuffer()).toString('base64')});
      }catch{res.writeHead(400);res.end('Invalid test multipart');return;}
    }
    res.writeHead(200,{'Content-Type':'application/json'});
    res.end(JSON.stringify({method:req.method,type,base64:bytes.toString('base64'),entries:entryList}));return;
  }
  // v0.3.0: synthetic multi-step order flow, no real credentials.
  if (url.pathname === '/scenario/login' && req.method === 'POST') {
    if (url.searchParams.get('nativeGate') === '1') {
      scenarioHits++;
      if (scenarioHold) {
        heldResponses.add(res);
        res.on('close', () => heldResponses.delete(res));
        return;
      }
    }
    const ms = Math.min(5000, Math.max(0, Number(url.searchParams.get('ms')) || 0));
    if (ms) {
      const timer = setTimeout(() => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ token: 'qa-private-fake-token' })); }, ms);
      res.on('close', () => clearTimeout(timer));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ token: 'qa-private-fake-token' }));
    return;
  }
  if (url.pathname === '/scenario/orders' && req.method === 'POST') {
    if (req.headers.authorization !== 'Bearer qa-private-fake-token') {
      res.writeHead(401, { 'Content-Type': 'application/json' });res.end('{"error":"unauthorized"}');return;
    }
    res.writeHead(201, { 'Content-Type': 'application/json' });
    res.end('{"id":42}');return;
  }
  if (url.pathname === '/scenario/orders/42' && req.method === 'GET') {
    if (req.headers.authorization !== 'Bearer qa-private-fake-token') {
      res.writeHead(401, { 'Content-Type': 'application/json' });res.end('{"error":"unauthorized"}');return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json','X-Test-Server':'api-studio' });
    res.end('{"state":"placed"}');return;
  }
  if (url.pathname === '/scenario/orders/42' && req.method === 'PATCH') {
    if (req.headers.authorization !== 'Bearer qa-private-fake-token') {
      res.writeHead(401, { 'Content-Type': 'application/json' });res.end('{"error":"unauthorized"}');return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{"state":"shipped"}');return;
  }
  if (url.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('ready');
    return;
  }
  if (url.pathname === '/slow-body') {
    res.writeHead(200, { 'Content-Type': 'text/plain', 'X-Test-Server': 'api-studio' });
    res.flushHeaders();
    res.write('first-');
    const timer = setTimeout(() => res.end('last'), Number(url.searchParams.get('ms') || 700));
    res.on('close', () => clearTimeout(timer));
    return;
  }
  if (url.pathname === '/delay') {
    const timer = setTimeout(() => { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('delayed'); }, Number(url.searchParams.get('ms') || 2000));
    res.on('close', () => clearTimeout(timer));
    return;
  }
  if (url.pathname.startsWith('/status/')) {
    const status = Number(url.pathname.split('/').pop());
    res.writeHead(status, { 'Content-Type': 'text/plain' });
    res.end(status === 204 || status === 304 ? undefined : 'status-' + status);
    return;
  }
  if (url.pathname === '/redirect') {
    res.writeHead(302, { Location: '/echo?redirected=yes' }); res.end(); return;
  }
  if (url.pathname === '/payload') {
    const kind = url.searchParams.get('kind');
    const payloads = {
      json: ['application/json', '{"message":"سلام","ok":true}'],
      invalid: ['application/json', '{invalid'],
      xml: ['application/xml', '<root><item>hello</item></root>'],
      html: ['text/html', '<html><body><script>window.qaInjected=true</script><img src="/should-not-load" onerror="window.qaInjected=true"><p>Hello</p></body></html>'],
      text: ['text/plain', 'plain response'],
      binary: ['application/octet-stream', 'binary'],
      large: ['text/plain', 'x'.repeat(600_000)],
      oversized: ['text/plain', 'x'.repeat(5 * 1024 * 1024 + 1)],
    };
    const [type, value] = payloads[kind] || payloads.text;
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': Buffer.byteLength(value) });
    res.end(value); return;
  }
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 1024 * 1024) {
      res.writeHead(413);
      res.end('test payload too large');
      return;
    }
  }
  const result = {
    method: req.method,
    path: url.pathname,
    query: Object.fromEntries(url.searchParams.entries()),
    body,
    contentType: req.headers['content-type'] || null,
    headers: req.headers,
  };
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'X-Test-Server': 'api-studio' });
  res.end(JSON.stringify(result));
});
server.listen(port, host, () => console.log(`API Studio E2E fixture running on http://${host}:${port}`));
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => server.close());
