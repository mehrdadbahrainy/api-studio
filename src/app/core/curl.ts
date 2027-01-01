import { BodyMode, Environment, HttpMethod, RequestDraft, row, freshRequest } from './models';
import {parseWorkspace} from './workspace-utils';
import {MAX_REQUEST_ATTACHMENTS} from './attachments';
import { MAX_EDITABLE_ROWS, PreparedRequest, canSendBody, prepareRequest } from './request-utils';

/** Bound parsing, previews and one last-completed snapshot per editor tab. */
export const MAX_CURL_CHARS = 100_000;
const MAX_TOKENS = 1_000;
const METHODS = new Set<HttpMethod>(['GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS']);
export class CurlConversionError extends Error { override name = 'CurlConversionError'; }
const fail = (message: string): never => { throw new CurlConversionError(message); };
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const PLACEHOLDER = /\{\{\s*[^{}]+?\s*\}\}/;

/** POSIX shell literal subset, never a shell or subprocess. */
function tokenize(input: string): string[] {
  if (input.length > MAX_CURL_CHARS || CONTROL.test(input)) fail('cURL text is too large or contains unsupported control characters.');
  const inputText = input.trim();
  const tokens: string[] = [];
  let i = 0, token = '', started = false, quote: "'" | '"' | null = null;
  const finish = () => {
    if (!started) return;
    if (tokens.length >= MAX_TOKENS) fail('Too many cURL arguments.');
    tokens.push(token); token = ''; started = false;
  };
  while (i < inputText.length) {
    const ch = inputText[i++];
    if (quote === "'") {
      if (ch === "'") quote = null;
      else token += ch;
      continue;
    }
    if (ch === '\\') {
      if (i === inputText.length) fail('Incomplete cURL escape.');
      const next = inputText[i++];
      if (next === '\n' || (next === '\r' && inputText[i] === '\n')) {
        if (next === '\r') i++;
        continue;
      }
      started = true;
      if (quote === '"' && !['\\','"','$','`'].includes(next)) token += '\\';
      token += next; continue;
    }
    if (quote === '"') {
      if (ch === '"') quote = null;
      else if (ch === '$' || ch === '`') fail('Shell substitutions are not supported. Use literal text or single quotes.');
      else token += ch;
      continue;
    }
    if (ch === "'" || ch === '"') { quote = ch; started = true; continue; }
    if (ch === '\n' || ch === '\r') fail('Only one cURL command is supported; use backslash line continuation.');
    if (ch === ' ' || ch === '\t') { finish(); continue; }
    if (';&|<>()$`!#*?[]{}~'.includes(ch)) fail('Shell operators, expansion or unquoted special characters are not supported. Quote literal values.');
    started = true; token += ch;
  }
  if (quote) fail('Unclosed quote in cURL text.');
  finish();
  return tokens;
}

const shortOptions: Record<string,string> = {
  X:'request', H:'header', d:'data', u:'user', I:'head', G:'get',
  q:'disable', g:'globoff', L:'location', k:'insecure', s:'silent', S:'show-error',
  F:'form',b:'cookie',c:'cookie-jar',K:'config',x:'proxy',o:'output',A:'user-agent',
};
const valueOptions = new Set(['url','request','header','data','data-raw','data-binary','user','form-string','form']);
const unsupportedNames=new Set(['data-urlencode','cookie','cookie-jar','config','proxy','output','user-agent','cert','key','cacert','capath','compressed','request-target','connect-timeout','max-time','retry','location-trusted','oauth2-bearer','digest','ntlm','aws-sigv4','netrc','resolve','connect-to']);
const flagOptions = new Set(['head','get','disable','globoff','location','basic','silent','show-error']);
const controlledHeaders = /^(?:host|content-length|transfer-encoding|connection|proxy-connection|expect|upgrade|trailer|te|accept-charset|accept-encoding|access-control-request-headers|access-control-request-method|cookie2?|date|dnt|keep-alive|origin|referer|set-cookie|user-agent|via|permissions-policy|x-http-method|x-http-method-override|x-method-override|sec-.*|proxy-.*)$/i;
const ASCII_HEADER_VALUE=/^[\t\x20-\x7e]*$/;
const trimOws=(value:string)=>value.replace(/^[ \t]+|[ \t]+$/g,'');
const validHeader = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const warnRedirect = 'API Studio follows redirects for TLS-verified requests; cURL redirect and transport-generated headers may differ. The conversion targets the initial HTTP request.';
export interface CurlImportResult { draft: RequestDraft; warnings: string[]; }

/** Decode canonical URL parameters into editable rows only when wire query is unchanged. */
function setUrl(draft: RequestDraft, raw: string, globoff: boolean, warnings: string[]): void {
  if ((!globoff && /[{}\[\]]/.test(raw.replace(/^https?:\/\/\[[^\]]+\]/i,''))) || PLACEHOLDER.test(raw)) {
    fail('URL globbing or environment-template syntax is unsupported. Use a single literal URL.');
  }
  if(/\s/.test(raw)||!/^https?:\/\//i.test(raw))fail('Use one absolute HTTP(S) URL without literal whitespace/control characters.');
  const hashAt=raw.indexOf('#'), rawTarget=hashAt<0?raw:raw.slice(0,hashAt);
  const targetPath=rawTarget.replace(/^https?:\/\/[^/?#]+/i,'').split('?',1)[0];
  if(rawTarget.includes('\\') || rawTarget.endsWith('?')&&rawTarget.indexOf('?')===rawTarget.length-1 || /%2e/i.test(targetPath))
    fail('Ambiguous URL target (backslash, empty query or encoded dot). Use an explicit canonical URL.');
  let url: URL;
  try { url = new URL(rawTarget); } catch { return fail('Enter one valid absolute HTTP or HTTPS URL.'); }
  if (!['http:','https:'].includes(url.protocol) || url.username || url.password) fail('Use an HTTP(S) URL without embedded credentials.');
  // Both HTTP stacks send '/' for an authority-only URL. Otherwise refuse
  // WHATWG rewriting rather than silently importing a different target.
  const authorityOnly=/^(https?:\/\/[^/?#]+)(\?.*)?$/i.exec(rawTarget);
  const authoritySlash=authorityOnly?authorityOnly[1]+'/'+(authorityOnly[2]??''):null;
  if(url.toString()!==rawTarget&&url.toString()!==authoritySlash)
    fail('URL normalization would change the literal target. Use its explicit canonical HTTP(S) form.');
  if(hashAt>=0)warnings.push('The URL fragment is not sent by HTTP and was omitted.');
  const query = url.search.slice(1);
  const pairs = [...url.searchParams.entries()];
  if (pairs.length > MAX_EDITABLE_ROWS) fail('Too many query parameters (200 maximum).');
  // URLSearchParams would rewrite percent encodings, empty names or bare keys.
  // Keep the original URL in those cases instead of silently changing the wire data.
  if (query && pairs.every(([k,v])=>k.trim()===k && !!k && !PLACEHOLDER.test(k) && !PLACEHOLDER.test(v) && !CONTROL.test(k) && !CONTROL.test(v) && !/[\r\n]/.test(k+v)) && url.searchParams.toString() === query) {
    url.search=''; draft.params=pairs.map(([k,v])=>row(k,v));
  } else if (query) {
    warnings.push('Query encoding cannot be represented losslessly as editable rows; the original query remains in the URL.');
  }
  draft.url=url.toString();
}
function setAuthorization(draft: RequestDraft, authorization: string): boolean {
  const bearer = /^Bearer (\S(?:.*\S)?)$/i.exec(authorization);
  if (bearer) { draft.authMode='bearer'; draft.bearerToken=bearer[1]; return true; }
  const basic = /^Basic ([A-Za-z0-9+/]+={0,2})$/i.exec(authorization);
  if (basic) {
    try {
      const decoded = new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(atob(basic[1]), c=>c.charCodeAt(0)));
      const colon=decoded.indexOf(':');
      if (colon<0 || CONTROL.test(decoded) || /[\r\n]/.test(decoded) || PLACEHOLDER.test(decoded)) return false;
      const bytes=new TextEncoder().encode(decoded);
      let binary=''; for (const byte of bytes) binary+=String.fromCharCode(byte);
      if (btoa(binary)!==basic[1]) return false;
      draft.authMode='basic'; draft.basicUsername=decoded.slice(0,colon);draft.basicPassword=decoded.slice(colon+1);
      return true;
    } catch { return false; }
  }
  return false;
}

export function importCurl(input: string): CurlImportResult {
  const tokens=tokenize(input);
  if (tokens.shift() !== 'curl') fail('Paste one literal POSIX cURL command beginning with curl.');
  if (tokens.some(t=>PLACEHOLDER.test(t))) fail('Environment-template syntax in a literal cURL command is unsupported.');
  const draft=freshRequest();
  draft.name='Imported cURL request'; draft.params=[];draft.headers=[];draft.formData=[];draft.body='';draft.bodyMode='none';
  let rawUrl: string|undefined, method: HttpMethod|undefined, user: string|undefined;
  let head=false, get=false, globoff=false;
  const warnings=[warnRedirect];
  const data: string[]=[];
  let binaryFile=false;
  const fields: RequestDraft['formData']=[];
  // Import describes one unbound slot, never accesses or retains a path.
  // Multipart modifiers, multiple files in one option and stdin are not lossless.
  const validFileReference=(value:string,multipart=false):boolean=>
    value.length>1 && value[0]==='@' && value.slice(1).trim()===value.slice(1) &&
    value!=='@-' && !/[\r\n]/.test(value) &&
    (!multipart || !/[;,\"']/.test(value.slice(1)));

  const headers=new Map<string,[string,string]>();
  const saveUrl=(value:string)=>{if(rawUrl!==undefined)fail('Only one URL is supported.');rawUrl=value;};
  for(let i=0;i<tokens.length;i++){
    const token=tokens[i];
    if (!token.startsWith('-')) { saveUrl(token); continue; }
    if (token==='-sS') continue;
    let option: string, value: string|undefined;
    if(token.startsWith('--')){
      const eq=token.indexOf('=');
      option=eq<0?token.slice(2):token.slice(2,eq);
      if(eq>=0)value=token.slice(eq+1);
    }else{
      option=shortOptions[token[1]]??'';
      if(token.length>2)value=token.slice(2);
    }
    if (option==='insecure') fail('The -k / --insecure option is not imported. Remove it, import securely, then use the explicit desktop TLS checkbox if appropriate.');
    if (valueOptions.has(option)){
      if(value===undefined){
        if(i+1>=tokens.length)fail('A cURL option is missing its value.');
        value=tokens[++i];
      }
    }else if(!flagOptions.has(option) || value!==undefined) fail('Unsupported cURL option'+(unsupportedNames.has(option)?' --'+option:'')+' at argument '+(i+1)+'. Only literal HTTP request options are supported; file paths are never read, and scripts, proxy or transport configuration are unsupported.');
    switch(option){
      case 'url':saveUrl(value!);break;
      case 'request': {
        const m=value! as HttpMethod;
        if(!METHODS.has(m)||method!==undefined)fail('Unsupported or repeated HTTP method.');
        method=m;break;
      }
      case 'head':head=true;break;
      case 'get':get=true;break;
      case 'globoff':globoff=true;break;
      case 'disable':if(i!==0)fail('--disable / -q must be the first cURL argument.');break;
      case 'location':case 'silent':case 'show-error':case 'basic':break;
      case 'user':
        if(user!==undefined||!value!.includes(':')||/[\r\n]/.test(value!))fail('Basic authentication requires one literal username:password pair (no prompts).');
        user=value;break;
      case 'header': {
        const colon=value!.indexOf(':');
        const empty=colon<0&&value!.endsWith(';');
        if(colon<1&&!empty)fail('Headers must be literal Name: value or Name; for an empty value.');
        const key=empty?value!.slice(0,-1):value!.slice(0,colon);
        const val=empty?'':trimOws(value!.slice(colon+1));
        if(!validHeader.test(key)||controlledHeaders.test(key)||!ASCII_HEADER_VALUE.test(val)||(!empty&&!val))fail('Unsupported, transport-controlled, invalid or removed header. Use Name; for a deliberate empty value.');
        const lower=key.toLowerCase();
        if(headers.has(lower))fail('Duplicate headers cannot be represented without changing the request.');
        if(headers.size>=MAX_EDITABLE_ROWS)fail('Too many request headers (200 maximum).');
        headers.set(lower,[key,val]);break;
      }
      case 'data':case 'data-raw':case 'data-binary':
        if(option!=='data-raw'&&value!.startsWith('@')){
          if(option!=='data-binary'||!validFileReference(value!))
            fail('File and stdin references for this option are unsupported. Use one --data-binary @file reference, then select the file in API Studio.');
          if(binaryFile||data.length)fail('Multiple raw file references or mixed literal/file data cannot be represented.');
          binaryFile=true;
        }else{
          if(binaryFile)fail('Multiple raw file references or mixed literal/file data cannot be represented.');
          data.push(value!);
        }
        break;
      case 'form':case 'form-string': {
        const eq=value!.indexOf('=');
        if(eq<1||!/^[A-Za-z0-9._-]+$/.test(value!.slice(0,eq))||/[\r\n]/.test(value!.slice(eq+1)))fail('Multipart text fields must be literal non-empty name=value.');
        if(fields.length>=MAX_EDITABLE_ROWS)fail('Too many form fields (200 maximum).');
        const key=value!.slice(0,eq),content=value!.slice(eq+1);
        if(option==='form'&&content.startsWith('@')){
          if(!validFileReference(content,true))fail('Multipart file references must describe one file per field, without stdin or modifiers. Select the file after import.');
          fields.push({...row(key,''),file:true});
        }else{
          if(option==='form'&&(content.startsWith('<')||/[;,"']/.test(content)))
            fail('Multipart text-from-file, option modifiers and ambiguous form values are unsupported. Use literal --form-string fields instead.');
          fields.push(row(key,content));
        }
        break;
      }
    }
  }
  if(rawUrl===undefined)fail('The cURL command must include one URL.');
  if(fields.filter(field=>field.file===true).length>MAX_REQUEST_ATTACHMENTS)fail('Too many file-upload fields (16 enabled files per request).');
  if((head&&method&&method!=='HEAD')||(get&&method&&method!=='GET')||(get&&head))fail('Conflicting request methods.');
  if((data.length||binaryFile)&&fields.length)fail('Mixed multipart and raw data cannot be represented.');
  if((get||head||method==='GET'||method==='HEAD')&&(data.length||binaryFile||fields.length))fail('GET and HEAD body or cURL --get data conversion is unsupported; put query parameters in the URL.');
  draft.method=method??(head?'HEAD':get?'GET':data.length||binaryFile||fields.length?'POST':'GET');
  setUrl(draft,rawUrl!,globoff,warnings);
  const auth=headers.get('authorization');
  if(user!==undefined&&auth)fail('Conflicting Authorization header and Basic authentication option.');
  if(user!==undefined){
    const colon=user.indexOf(':');draft.authMode='basic';draft.basicUsername=user.slice(0,colon);draft.basicPassword=user.slice(colon+1);
  }else if(auth&&setAuthorization(draft,auth[1])){
    // Preserve literal values and scheme casing: the transport emits canonical
    // Bearer/Basic, so noncanonical casing is kept in the Header table instead.
    if(!/^Bearer |^Basic /.test(auth[1])){
      draft.authMode='none';draft.bearerToken='';draft.basicUsername='';draft.basicPassword='';
    }else headers.delete('authorization');
  }
  if(fields.length){
    if(headers.has('content-type'))fail('A custom multipart Content-Type/boundary is unsupported.');
    draft.bodyMode='formdata';draft.formData=fields;
  }else if(binaryFile){
    draft.bodyMode='binary';
    // cURL's default is urlencoded even when --data-binary references a file.
    if(!headers.has('content-type')){
      if(headers.size>=MAX_EDITABLE_ROWS)fail('Too many headers including the implicit Content-Type.');
      headers.set('content-type',['Content-Type','application/x-www-form-urlencoded']);
    }
  }else if(data.length){
    draft.body=data.join('&');
    const contentType=headers.get('content-type')?.[1]??'application/x-www-form-urlencoded';
    if(!headers.has('content-type')){
      if(headers.size>=MAX_EDITABLE_ROWS)fail('Too many headers including the implicit Content-Type.');
      headers.set('content-type',['Content-Type',contentType]);
    }
    let bodyMode: BodyMode='text';
    if(contentType.toLowerCase().includes('json')){
      try{JSON.parse(draft.body);bodyMode='json';}catch{warnings.push('JSON Content-Type has a non-JSON literal payload; kept as text.');}
    }else if(contentType.toLowerCase().startsWith('application/x-www-form-urlencoded')&&new URLSearchParams(draft.body).toString()===draft.body)bodyMode='urlencoded';
    draft.bodyMode=bodyMode;
  }
  const containsFile=binaryFile||fields.some(field=>field.file===true);
  if(containsFile){
    warnings[0]='File uploads never follow redirects. The conversion targets the initial HTTP request.';
    warnings.push('File upload slots imported without paths or contents. Select each file in the Body editor before sending; review filenames and MIME types.');
  }
  draft.headers=[...headers.values()].map(([key,value])=>row(key,value));
  // Validate through the same HTTP preparation contract. Never expose raw values
  // or exceptions from URL, Headers or variable interpolation in import errors.
  try {
    // Validate URL, headers, key names and literals without resolving or creating
    // a live attachment. The imported draft remains unbound and cannot send.
    prepareRequest(containsFile ? {...draft,bodyMode:binaryFile?'text':draft.bodyMode,
      formData:draft.formData.map(({file: _file,...field})=>field)} : draft);
    // Reuse the workspace validator to enforce existing per-field limits.
    // Validate a disposable one-request shape; never read/write workspace data.
    parseWorkspace({version:1,collections:[{id:'curl-import',name:'Import',requests:[draft]}],environments:[],selectedEnvironmentId:null,history:[]});
  } catch { fail('The parsed request cannot be represented by API Studio or exceeds a workspace field limit. Check the URL, headers, authentication and payload.'); }
  return {draft,warnings};
}

export interface CurlSource {
  method: HttpMethod;
  url: string;
  headers: [string,string][];
  body: string | null;
  fields: [string,string][] | null;
  skipTlsVerification: boolean;
}
/** Capture the actual prepared initial request, without retaining RequestInit/FormData. */
const FILE_EXPORT_UNAVAILABLE='File upload cURL export is unavailable: local file references and contents are never copied. Configure the file explicitly in your cURL command.';
export function captureCurlSource(prepared: PreparedRequest, method: HttpMethod, skipTlsVerification: boolean): CurlSource {
  if(prepared.fileUpload)fail(FILE_EXPORT_UNAVAILABLE);
  const entries=[...(prepared.init.headers as Headers).entries()].map(([k,v]):[string,string]=>[k,v]);
  if(entries.some(([key,value])=>controlledHeaders.test(key)||!ASCII_HEADER_VALUE.test(value)))fail('Transport-controlled or non-ASCII headers cannot be exported faithfully.');
  const body=prepared.init.body;
  let fields: [string,string][]|null=null, text: string|null=null;
  if (typeof body==='string') text=body;
  else if (body instanceof FormData) {
    fields=[];
    for(const [key,value] of body.entries()){
      if(typeof value!=='string')return fail(FILE_EXPORT_UNAVAILABLE);
      if(!/^[A-Za-z0-9._-]+$/.test(key)||/[\r\n]/.test(value)) return fail('Only multipart text fields with simple literal names are supported for cURL export.');
      fields.push([key,value]);
    }
    if(!fields.length)fail('Empty multipart bodies cannot be exported faithfully.');
  }else if(body instanceof Blob)fail(FILE_EXPORT_UNAVAILABLE);
  else if(body!==undefined&&body!==null)fail('Unsupported body format for cURL conversion.');
  const source={method,url:prepared.url,headers:entries,body:text,fields,skipTlsVerification};
  const all=[prepared.url,...entries.flat(),...(fields??[]).flat(),text??''];
  let size=0;
  for(const value of all){
    size+=value.length;
    if(size>MAX_CURL_CHARS||CONTROL.test(value)||value.includes('\r'))fail('Request is too large or contains unsupported control characters for cURL export.');
  }
  if(entries.length>MAX_EDITABLE_ROWS||(fields?.length??0)>MAX_EDITABLE_ROWS)fail('Too many request fields for cURL export.');
  return source;
}
/** Bound preview preparation *before* request-utils expands environment values.
 * Use conservative upper bounds for URL/form percent-encoding and Basic Base64;
 * no interpolated copy is constructed until this preflight succeeds. Sending
 * continues to use the unchanged transport preparation contract. */
function preflightCurlDraft(draft: RequestDraft, environment?:Environment): void {
  const tooLarge=()=>fail('Request or resolved environment values are too large for the conservative cURL preview limit.');
  let remaining=MAX_CURL_CHARS,rawRemaining=MAX_CURL_CHARS;
  const charge=(size:number,multiplier=1)=>{
    if(size<0 || size>Math.floor(remaining/multiplier))tooLarge();
    remaining-=size*multiplier;
  };
  const consumeRaw=(raw:string,fieldLimit=MAX_CURL_CHARS):string=>{
    if(typeof raw!=='string'||raw.length>fieldLimit||raw.length>rawRemaining)tooLarge();
    rawRemaining-=raw.length;
    return raw;
  };
  const vars=new Map<string,string>();
  const variables=environment?.variables??[];
  if(variables.length>MAX_EDITABLE_ROWS)tooLarge();
  for(const entry of variables){
    if(!entry.enabled)continue;
    const key=consumeRaw(entry.key,512).trim();
    if(key)vars.set(key,entry.value);
  }
  function expandedLength(raw:string):number{
    // The caller has already charged the full raw string before trimming.
    let pos=0, size=0;
    const pattern=/\{\{\s*([^{}]+?)\s*\}\}/g;
    let match:RegExpExecArray|null;
    while((match=pattern.exec(raw))!==null){
      const value=vars.get(match[1].trim());
      if(value===undefined||typeof value!=='string')fail('Complete a valid request and resolve its environment variables before copying cURL.');
      const literal=match.index-pos;
      // Refuse the aggregate as soon as the next replacement exceeds it.
      if(literal>MAX_CURL_CHARS-size || value!.length>MAX_CURL_CHARS-size-literal)tooLarge();
      size+=literal+value!.length;pos=pattern.lastIndex;
    }
    const tail=raw.length-pos;if(tail>MAX_CURL_CHARS-size)tooLarge();
    return size+tail;
  }
  const expanded=(raw:string,n=1)=>charge(expandedLength(consumeRaw(raw)),n);
  // Up to 3 UTF-8 bytes (%XX each) per UTF-16 code unit. Include separators.
  charge(expandedLength(consumeRaw(draft.url).trim()),9);charge(32);
  const rows=(items:RequestDraft['params'],factor=1)=>{
    if(items.length>MAX_EDITABLE_ROWS)tooLarge();
    for(const entry of items){
      if(!entry.enabled)continue;
      const key=consumeRaw(entry.key,512).trim();
      if(!key)continue;
      charge(expandedLength(key),factor);expanded(entry.value,factor);charge(4);
    }
  };
  rows(draft.params,9);rows(draft.headers);
  if(draft.authMode==='bearer'){expanded(draft.bearerToken);charge(8);}
  if(draft.authMode==='basic'){expanded(draft.basicUsername,4);expanded(draft.basicPassword,4);charge(12);}
  if(canSendBody(draft.method)){
    if(draft.bodyMode==='json'||draft.bodyMode==='text')expanded(draft.body);
    else if(draft.bodyMode==='urlencoded')expanded(draft.body,9);
    else if(draft.bodyMode==='formdata')rows(draft.formData);
  }
}
export function draftCurlSource(draft: RequestDraft, environment?:Environment): CurlSource {
  if(canSendBody(draft.method) && (draft.bodyMode==='binary' || draft.bodyMode==='formdata'&&draft.formData.some(field=>field.enabled&&field.file===true)))
    fail(FILE_EXPORT_UNAVAILABLE);
  preflightCurlDraft(draft,environment);
  let prepared: PreparedRequest;
  try{prepared=prepareRequest(draft,environment);}catch{return fail('Complete a valid request and resolve its environment variables before copying cURL.');}
  return captureCurlSource(prepared,draft.method,draft.skipTlsVerification===true&&new URL(prepared.url).protocol==='https:');
}
const quote=(value:string)=>"'"+value.replace(/'/g,"'\"'\"'")+"'";
/** Redacted template hides ALL values (including URL/body/header names). Exact text requires explicit UI consent. */
export function renderCurl(source:CurlSource, includeValues=false):string{
  const args=['curl','--disable','--globoff'];
  if(source.method==='HEAD')args.push('--head');else args.push('--request',quote(source.method));
  if(source.skipTlsVerification)args.push('--insecure');
  args.push('--url',quote(includeValues?source.url:'https://example.invalid/REDACTED'));
  for(const [key,value] of source.headers)args.push('--header',quote(includeValues?(value?key+': '+value:key+';'):'REDACTED-HEADER: REDACTED'));
  if(source.body!==null&&canSendBody(source.method))args.push('--data-raw',quote(includeValues?source.body:'REDACTED'));
  for(const [key,value] of source.fields??[])args.push('--form-string',quote(includeValues?key+'='+value:'REDACTED=REDACTED'));
  const command=args.join(' ');
  if(command.length>MAX_CURL_CHARS*5)fail('Quoted cURL output exceeds the size limit.');
  return includeValues?command:'# Redacted template - not executable\n# '+command;
}
