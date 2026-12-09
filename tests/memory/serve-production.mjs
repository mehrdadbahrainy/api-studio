import http from 'node:http';
import {createReadStream} from 'node:fs';
import {stat,readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
const root=resolve('dist/api-studio/browser');
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.json':'application/json','.png':'image/png','.woff2':'font/woff2'};
await stat(resolve(root,'index.html'));
// Test server only; select variants by separate ports to keep cache/origin isolated.
const variants=[{port:4200,inline:false,cache:false},{port:4201,inline:false,cache:true},{port:4202,inline:true,cache:false}];
const rawSprite=await readFile(resolve(root,'assets/lucide.svg'),'utf8');
const symbols=rawSprite.match(/<symbol\b[\s\S]*?<\/symbol>/g);
if(!symbols?.length)throw Error('Missing local SVG symbols');
const sprite='<svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" style="position:absolute;width:0;height:0;overflow:hidden">'+symbols.join('')+'</svg>';
const stats=new Map();
function counters(port){if(!stats.has(port))stats.set(port,{requests:0,bodyBytes:0});return stats.get(port);}
for(const variant of variants){
http.createServer(async(req,res)=>{
  try{
    const pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);
    if(pathname==='/__memory_sprite_stats'){res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(counters(variant.port)));return;}
    const file=resolve(root,'.'+(pathname==='/'?'/index.html':pathname));
    if(!file.startsWith(root+sep)||(await stat(file)).isFile()===false){res.writeHead(404);res.end();return;}
    const isSprite=pathname==='/assets/lucide.svg';
    const cache=variant.cache&&isSprite?'public, max-age=3600':'no-store';
    const headers={'Content-Type':types[extname(file)]||'application/octet-stream','Cache-Control':cache};
    if(isSprite){const count=counters(variant.port);count.requests++;count.bodyBytes+=(await stat(file)).size;}
    if(variant.inline&&(extname(file)==='.js'||extname(file)==='.html')){
      let text=await readFile(file,'utf8');
      // Rewrite the compiled templates before the browser parses or creates any use element.
      text=text.replaceAll('assets/lucide.svg#','#');
      if(extname(file)==='.html'){
        if(!/<app-root\b/.test(text))throw Error('Missing app root');
        text=text.replace(/<app-root\b/,sprite+'<app-root');
        // Angular may emit SRI; modified test bundles cannot use original digests.
        text=text.replace(/\s+integrity="[^"]*"/g,'');
      }
      res.writeHead(200,headers);res.end(text);return;
    }
    res.writeHead(200,headers);
    const stream=createReadStream(file);stream.on('error',()=>res.destroy());stream.pipe(res);
  }catch{res.writeHead(404);res.end();}
}).listen(variant.port,'127.0.0.1');
}
