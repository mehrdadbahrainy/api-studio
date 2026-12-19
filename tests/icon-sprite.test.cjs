const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync,readdirSync}=require('node:fs');
const {join}=require('node:path');
const root=join(__dirname,'..');
const read=p=>readFileSync(join(root,p),'utf8');
const prefix='api-studio-icon-';
function files(dir){return readdirSync(join(root,dir),{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(dir+'/'+e.name):[dir+'/'+e.name]);}
function symbols(text){return [...text.matchAll(/<symbol\b[^>]*\bid="([^"]+)"[^>]*>[\s\S]*?<\/symbol>/g)].map(m=>({id:m[1],markup:m[0]}));}
test('production inline icon sprite matches the local Lucide source exactly',()=>{
 const asset=symbols(read('src/assets/lucide.svg')),inline=symbols(read('src/index.html'));
 assert.ok(asset.length>0);
 assert.equal(new Set(asset.map(s=>s.id)).size,asset.length);
 assert.deepEqual(inline,asset.map(s=>({id:prefix+s.id,markup:s.markup.replace('id="'+s.id+'"','id="'+prefix+s.id+'"')})));
});
test('all template icon references are local and resolve to unique symbols',()=>{
 const ids=new Set(symbols(read('src/index.html')).map(s=>s.id));
 let refs=0;
 for(const path of files('src/app').filter(p=>/\.(html|ts)$/.test(p))){
  const text=read(path);
  assert.ok(!text.includes('assets/lucide.svg#'),path+' uses an external sprite');
  for(const match of text.matchAll(/#api-studio-icon-([\w-]+)/g)){
   refs++;assert.ok(ids.has(prefix+match[1]),path+' missing '+match[1]);
  }
 }
 assert.ok(refs>0);
});
