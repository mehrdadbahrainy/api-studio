import { HttpResult, ResponseTab } from './models';
export type ResponseMode='raw'|'formatted';
export type ResponseKind='json'|'xml'|'html'|'text'|'binary';
export interface ResponsePreview { kind:ResponseKind; text:string; truncated:boolean; formatted:boolean; originalBytes:number; }
export const MAX_RESPONSE_PREVIEW_CHARS=500_000;
export function classifyResponse(contentType:string,body:string,binary=false):ResponseKind {
  if(binary)return 'binary';
  const mime=(contentType||'').split(';',1)[0].trim().toLowerCase();
  if(mime.includes('json')||mime.endsWith('+json'))return 'json';
  if(mime.includes('xml')||mime.endsWith('+xml'))return 'xml';
  if(mime==='text/html'||mime==='application/xhtml+xml')return 'html';
  if(mime==='text/plain' || !mime){
    const first=body.search(/\S/);
    const trimmed=first<0?'':body.slice(first,first+1024);
    if(trimmed.startsWith('{')||trimmed.startsWith('['))return 'json';
    if(/^<(?:!doctype html|html\b)/i.test(trimmed))return 'html';
    if(trimmed.startsWith('<?xml')||/^<[\w:-]+(?:\s|>|\/)/.test(trimmed))return 'xml';
  }
  return 'text';
}
/** The writer never accumulates more than the preview budget, including whitespace. */
class PreviewWriter {
  private chunks:string[]=[];
  private length=0;
  truncated=false;
  get full():boolean{return this.truncated;}
  append(value:string):void{
    if(this.truncated||!value)return;
    const remaining=MAX_RESPONSE_PREVIEW_CHARS-this.length;
    const take=Math.min(remaining,value.length);
    if(take){this.chunks.push(take===value.length?value:value.slice(0,take));this.length+=take;}
    if(take<value.length)this.truncated=true;
  }
  finish():{text:string;truncated:boolean}{
    return {text:this.chunks.join(''),truncated:this.truncated};
  }
}
const MAX_JSON_FORMAT_DEPTH=128;
/** Parsed JSON contains only data. Bound indentation and avoid recursive native stringify
 * of the entire object. A depth limit falls back to exact raw text, not misleading JSON. */
function formatJson(source:string):{text:string;truncated:boolean;formatted:boolean}{
  try{
    const root:unknown=JSON.parse(source);
    const writer=new PreviewWriter();
    const write=(value:unknown,depth:number):void=>{
      if(writer.full)return;
      if(depth>MAX_JSON_FORMAT_DEPTH)throw new Error('Preview depth');
      if(value===null||typeof value!=='object'){
        writer.append(JSON.stringify(value));return;
      }
      const array=Array.isArray(value);
      const keys=array?null:Object.keys(value);
      const count=array?value.length:keys!.length;
      writer.append(array?'[':'{');
      for(let i=0;i<count&&!writer.full;i++){
        writer.append(i?',\n':'\n');
        writer.append('  '.repeat(depth+1));
        if(array)write(value[i],depth+1);
        else{
          const key=keys![i];
          writer.append(JSON.stringify(key));writer.append(': ');
          write((value as Record<string,unknown>)[key],depth+1);
        }
      }
      if(count){writer.append('\n');writer.append('  '.repeat(depth));}
      writer.append(array?']':'}');
    };
    write(root,0);
    return {...writer.finish(),formatted:true};
  }catch{return {text:source,truncated:false,formatted:false};}
}
/** Formats markup as inert text, with bounded output and without a normalized
 * copy or a split/map/join array proportional to the number of source lines. */
function boundedMarkup(source:string):{text:string;truncated:boolean}{
  const writer=new PreviewWriter();
  let indentation=0,first=true,start=0;
  const boundary= />(\s*)(?=<)|\n/g;
  const line=(raw:string):void=>{
    const text=raw.trim();if(!text||writer.full)return;
    if(/^<\/[^>]+>/.test(text))indentation=Math.max(0,indentation-1);
    if(!first)writer.append('\n');first=false;
    writer.append('  '.repeat(Math.min(indentation,30)));writer.append(text);
    if(/^<[^!?/][^>]*>/.test(text)&&!/^<(?:area|base|br|hr|img|input|link|meta|source|wbr)\b/i.test(text)&&!text.startsWith('<!')&&!/\/>$/.test(text)&&!/^<([^\s>]+)[^>]*>.*<\/\1>$/.test(text))indentation++;
  };
  let match:RegExpExecArray|null;
  while(!writer.full&&(match=boundary.exec(source))!==null){
    const end=match.index+(match[0][0]==='>'?1:0);
    line(source.slice(start,end));start=boundary.lastIndex;
  }
  if(!writer.full)line(source.slice(start));
  return writer.finish();
}
export function formatMarkup(source:string):string {
  return boundedMarkup(source.slice(0,MAX_RESPONSE_PREVIEW_CHARS)).text;
}
export function responsePreview(response:HttpResult,mode:ResponseMode):ResponsePreview {
  const kind=classifyResponse(response.contentType,response.body,response.binary);
  const truncated=response.body.length>MAX_RESPONSE_PREVIEW_CHARS;
  const raw=truncated?response.body.slice(0,MAX_RESPONSE_PREVIEW_CHARS):response.body;
  let text=raw,limited=truncated,formatted=false;
  if(kind==='binary')text=raw || 'Binary response received. Body preview is not available in this version.';
  else if(mode==='formatted'&&!truncated){
    if(kind==='json'){
      const preview=formatJson(raw);text=preview.text;limited=preview.truncated;formatted=preview.formatted;
    }
    if(kind==='xml'||kind==='html'){
      const preview=boundedMarkup(raw);text=preview.text;limited=preview.truncated;formatted=true;
    }
  }
  return {kind,text,truncated:limited,formatted,originalBytes:response.sizeBytes};
}
export function responseFileName(response:HttpResult,at=new Date()):string {
  const kind=classifyResponse(response.contentType,response.body,response.binary);
  const ext=kind==='json'?'json':kind==='xml'?'xml':kind==='html'?'html':'txt';
  const date=at.toISOString().replace(/[:.]/g,'-');
  return 'api-response-'+date+'.'+ext;
}

export function responseClipboardText(response:HttpResult,tab:ResponseTab):string{
  return tab==='body'?response.body:response.headers.map(header=>header.key+': '+header.value).join('\n');
}
export function responseStatusClass(status:number|undefined):string{
  return !status?'':status>=200&&status<300?'success':status>=400?'error':'warning';
}
export function canExportResponse(response:HttpResult):boolean{return !response.binary;}
