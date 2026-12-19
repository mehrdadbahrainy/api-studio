import http from 'node:http';
import {createReadStream} from 'node:fs';
import {stat,readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
const root=resolve('dist/api-studio/browser');
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.json':'application/json','.png':'image/png','.woff2':'font/woff2'};
await stat(resolve(root,'index.html'));
// Test server only; select variants by separate ports to keep cache/origin isolated.
const variants=[{port:4200,external:false,cache:false},{port:4201,external:true,cache:true},{port:4202,external:true,cache:false}];
const stats=new Map();
function counters(port){if(!stats.has(port))stats.set(port,{requests:0,bodyBytes:0});return stats.get(port);}
for(const variant of variants){
http.createServer(async(req,res)=>{
  try{
    const pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);
    if(pathname==='/__memory_download_control'){
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
      res.end('<!doctype html><html lang="en"><title>Download control</title><body><button id="download">Download fixture</button></body></html>');return;
    }
    if(pathname==='/__memory_sprite_stats'){res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(counters(variant.port)));return;}
    const file=resolve(root,'.'+(pathname==='/'?'/index.html':pathname));
    if(!file.startsWith(root+sep)||(await stat(file)).isFile()===false){res.writeHead(404);res.end();return;}
    const isSprite=pathname==='/assets/lucide.svg';
    const cache=variant.cache&&isSprite?'public, max-age=3600':'no-store';
    const headers={'Content-Type':types[extname(file)]||'application/octet-stream','Cache-Control':cache};
    if(isSprite){const count=counters(variant.port);count.requests++;count.bodyBytes+=(await stat(file)).size;}
    if(variant.external&&(extname(file)==='.js'||extname(file)==='.html')){
      let text=await readFile(file,'utf8');
      // Reconstruct the external-resource control from the current production bundle.
      // Port 4200 always serves the unmodified production build.
      text=text.replaceAll('#api-studio-icon-','assets/lucide.svg#');
      if(extname(file)==='.html'){
        const pattern=/<svg\b[^>]*\bid=["']api-studio-icon-sprite["'][^>]*>[\s\S]*?<\/svg>/;
        if(!pattern.test(text))throw Error('Missing inline icon sprite');
        text=text.replace(pattern,'');
        text=text.replace(/\s+integrity=["'][^"']*["']/g,'');
      }
      res.writeHead(200,headers);res.end(text);return;
    }
    res.writeHead(200,headers);
    const stream=createReadStream(file);stream.on('error',()=>res.destroy());stream.pipe(res);
  }catch{res.writeHead(404);res.end();}
}).listen(variant.port,'127.0.0.1');
}
