#!/usr/bin/env node
'use strict';
const fs = require('node:fs/promises');
const {Agent} = require('undici');
const { constants } = require('node:fs');
const paths = require('node:path');
const {AttachmentRegistry,BINARY_SLOT,MAX_ATTACHMENT_BYTES,MAX_REQUEST_ATTACHMENT_BYTES,MAX_REQUEST_ATTACHMENTS,validAttachmentName} = require('../.cli-dist/attachments.js');
const {parseProject,projectRuntime,MAX_PROJECT_BYTES} = require('../.cli-dist/project-format.js');
const {runScenario} = require('../.cli-dist/scenario-runner.js');
const {executeHeadlessRequest} = require('../.cli-dist/headless-http.js');
const {redactedScenarioReport} = require('../.cli-dist/scenario-report.js');
const {junitScenarioReport} = require('../.cli-dist/junit-report.js');

const help = 'Usage: api-studio validate PROJECT | api-studio run PROJECT --scenario ID --env ID [--timeout MS] [--allow-insecure-tls] [--attachments-root PROJECT_RELATIVE_DIR --attachment REQUEST_ID:ROW_ID=RELATIVE_FILE ...] [--json FILE] [--junit FILE]';
async function readProject(path) {
  const f = await fs.open(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const stat = await f.stat();
    if (!stat.isFile() || stat.size > MAX_PROJECT_BYTES) throw Error('Invalid project file.');
    const data = Buffer.alloc(MAX_PROJECT_BYTES+1);
    let offset=0;
    while(offset<data.length) {
      const {bytesRead}=await f.read(data,offset,data.length-offset,null);
      if (!bytesRead) break;
      offset+=bytesRead;
    }
    if(offset>MAX_PROJECT_BYTES) throw Error('Invalid project size.');
    return parseProject(new TextDecoder('utf-8',{fatal:true}).decode(data.subarray(0,offset)));
  } finally {await f.close();}
}
function parseArgs(args) {
  const [command,path,...rest]=args;
  if (!['validate','run'].includes(command) || !path || path.startsWith('--')) throw Error('Invalid command.');
  if(command==='validate' && rest.length) throw Error('Unexpected options.');
  const opts=Object.create(null), bindings=[];
  for(let i=0;i<rest.length;i++) {
    const flag=rest[i];
    if(flag==='--allow-insecure-tls'){
      if(flag in opts)throw Error('Duplicate option.');
      opts[flag]=true;continue;
    }
    const val=rest[++i];
    if(flag==='--attachment'){
      if(!val || val.startsWith('--') || bindings.length>=64)throw Error('Invalid attachment binding.');
      bindings.push(val);continue;
    }
    if(!['--scenario','--env','--timeout','--json','--junit','--attachments-root'].includes(flag) || !val || val.startsWith('--') || flag in opts)
      throw Error('Invalid option.');
    opts[flag]=val;
  }
  if(command==='run' && (!opts['--scenario'] || !opts['--env'])) throw Error('Select scenario and environment.');
  const timeout=opts['--timeout']===undefined?30000:Number(opts['--timeout']);
  if(!Number.isInteger(timeout)||timeout<1||timeout>600000) throw Error('Invalid timeout.');
  return {command,path,opts,timeout,bindings};
}
// Explicit command-line opt-in only. Projects contain attachment slots, never paths.
class AttachmentConfigurationError extends Error {}
const attachmentFail=()=>{throw new AttachmentConfigurationError('Invalid attachment configuration.');};
const portablePathParts=value=>{
  // A deliberately portable subset: no drive/UNC paths, alternate data
  // streams, dot segments, backslashes, Windows devices or disguised suffixes.
  if(typeof value!=='string'||!value.length||value.length>1024)return attachmentFail();
  const parts=value.split('/');
  if(parts.some(part=>!part||part==='.'||part==='..'||part.length>255||
    /[\\:<>"|?*\x00-\x1f\x7f]|[. ]$/.test(part)||
    /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(part)))attachmentFail();
  return parts;
};
const samePath=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
const identity=(a,b)=>a.dev===b.dev&&a.ino===b.ino;
const unchanged=(a,b)=>identity(a,b)&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs&&a.nlink===b.nlink;
const lstat=path=>fs.lstat(path,{bigint:true});
// Inspect every descendant (not merely the final file) and reject symlink /
// junction traversal. Record canonical identities to recheck before and after
// the read, and compare the opened handle with the inspected file.
async function inspectPath(base,parts,file=false){
  const chain=[];
  let candidate=base;
  for(let i=0;i<parts.length;i++){
    candidate=paths.join(candidate,parts[i]);
    const stat=await lstat(candidate);
    if(stat.isSymbolicLink()||!samePath(await fs.realpath(candidate),candidate))attachmentFail();
    if(file&&i===parts.length-1){
      if(!stat.isFile()||stat.nlink!==1n||stat.size>BigInt(MAX_ATTACHMENT_BYTES))attachmentFail();
    }else if(!stat.isDirectory())attachmentFail();
    chain.push({path:candidate,stat});
  }
  return chain;
}
async function verifyChain(chain,finalFile=false){
  for(let i=0;i<chain.length;i++){
    const {path,stat}=chain[i],current=await lstat(path);
    if(current.isSymbolicLink()||!samePath(await fs.realpath(path),path)||!identity(stat,current))attachmentFail();
    if(finalFile&&i===chain.length-1&&(!current.isFile()||!unchanged(stat,current)))attachmentFail();
  }
}
async function readAttachment(chain,signal){
  if(signal.aborted)attachmentFail();
  const {path,stat}=chain[chain.length-1];
  await verifyChain(chain,true);
  const handle=await fs.open(path,constants.O_RDONLY|(constants.O_NONBLOCK||0)|(constants.O_NOFOLLOW||0));
  try{
    const opened=await handle.stat({bigint:true});
    if(!opened.isFile()||!unchanged(stat,opened))attachmentFail();
    await verifyChain(chain,true);
    const bytes=Buffer.alloc(Number(stat.size));
    let offset=0;
    while(offset<bytes.length){
      if(signal.aborted)attachmentFail();
      const {bytesRead}=await handle.read(bytes,offset,Math.min(64*1024,bytes.length-offset),offset);
      if(!bytesRead)attachmentFail();
      offset+=bytesRead;
    }
    const extra=await handle.read(Buffer.alloc(1),0,1,offset);
    if(extra.bytesRead||signal.aborted||!unchanged(stat,await handle.stat({bigint:true})))attachmentFail();
    await verifyChain(chain,true);
    return new Blob([bytes],{type:'application/octet-stream'});
  }finally{await handle.close();}
}
async function bindAttachments(projectPath,workspace,scenario,root,bindings,registry,signal){
  const required=new Map(),requests=new Map(workspace.collections.flatMap(c=>c.requests.map(r=>[r.id,r])));
  for(const requestId of new Set(scenario.steps.map(s=>s.requestId))){
    const draft=requests.get(requestId);
    if(!draft||draft.method==='GET'||draft.method==='HEAD')continue;
    const slots=draft.bodyMode==='binary'?[BINARY_SLOT]:draft.bodyMode==='formdata'?
      draft.formData.filter(r=>r.enabled&&r.file===true).map(r=>r.id):[];
    if(slots.length>MAX_REQUEST_ATTACHMENTS||new Set(slots).size!==slots.length)attachmentFail();
    if(slots.length&&draft.skipTlsVerification===true)attachmentFail();
    if(slots.length&&draft.headers.some(h=>h.enabled&&/^(?:host|forwarded|x-forwarded(?:-.*)?|proxy-.*|x-original-(?:url|host)|x-rewrite-url)$/i.test(h.key.trim())))attachmentFail();
    for(const slot of slots)required.set(requestId+':'+slot,{draft,slot});
  }
  if(required.size===0){if(root!==undefined||bindings.length)attachmentFail();return;}
  if(!root||bindings.length!==required.size||required.size>64)attachmentFail();
  const parsed=new Map();
  for(const binding of bindings){
    const equals=binding.indexOf('='),key=binding.slice(0,equals);
    if(equals<=0||!required.has(key)||parsed.has(key))attachmentFail();
    parsed.set(key,portablePathParts(binding.slice(equals+1)));
  }
  const base=await fs.realpath(paths.dirname(paths.resolve(projectPath)));
  const rootChain=await inspectPath(base,portablePathParts(root));
  const attachmentRoot=rootChain[rootChain.length-1].path;
  const pathsToRead=[];
  let total=0;
  const requestBytes=new Map();
  // Preflight all required files and aggregate budgets before reading any.
  for(const [key,{draft,slot}] of required){
    if(signal.aborted||!parsed.has(key))attachmentFail();
    const parts=parsed.get(key),filename=parts[parts.length-1];
    if(!validAttachmentName(filename))attachmentFail();
    const chain=[...rootChain,...await inspectPath(attachmentRoot,parts,true)];
    const size=Number(chain[chain.length-1].stat.size);
    total+=size;
    const bytes=(requestBytes.get(draft.id)||0)+size;
    if(bytes>MAX_REQUEST_ATTACHMENT_BYTES||total>32*1024*1024)attachmentFail();
    requestBytes.set(draft.id,bytes);
    pathsToRead.push({draft,slot,filename,chain});
  }
  // Create immutable in-memory snapshots only after explicit binding. The core
  // never resolves paths, and every send uses this exact scenario snapshot.
  for(const entry of pathsToRead){
    const blob=await readAttachment(entry.chain,signal);
    registry.set(entry.draft,entry.slot,blob,entry.filename,workspace.environments.find(e=>e.id===workspace.selectedEnvironmentId));
  }
}
async function main(args) {
  if(args.length===1 && ['--help','-h'].includes(args[0])) {console.log(help);return 0;}
  const controller=new AbortController();
  const onSignal=()=>controller.abort();
  process.on('SIGINT',onSignal);process.on('SIGTERM',onSignal);
  const outputs=[], registry=new AttachmentRegistry();
  try {
    const {command,path,opts,timeout,bindings}=parseArgs(args);
    const project=await readProject(path);
    if(command==='validate') {console.log('Project structure is valid. No HTTP requests sent.');return 0;}
    const scenario=project.scenarios.find(s=>s.id===opts['--scenario']);
    if(!scenario) throw Error('Unknown scenario.');
    const workspace=projectRuntime(project,opts['--env'],name=>Object.hasOwn(process.env,name)?process.env[name]:undefined);
    const insecure=scenario.steps.some(step=>workspace.collections.some(c=>c.requests.some(r=>r.id===step.requestId && r.skipTlsVerification===true)));
    if(insecure && !opts['--allow-insecure-tls']){
      console.error('SSL verification is disabled in a selected request. Explicit --allow-insecure-tls is required.');
      return 2;
    }
    try{await bindAttachments(path,workspace,scenario,opts['--attachments-root'],bindings,registry,controller.signal);}
    catch{throw new AttachmentConfigurationError('Invalid attachment configuration.');}
    if(insecure)console.error('WARNING: SSL certificate verification disabled for explicitly configured requests only. Server identity is not verified.');
    const send=async(draft,environment,options)=>{
      if(draft.skipTlsVerification!==true)return executeHeadlessRequest(draft,environment,options);
      // A private, short-lived connection pool prevents insecure sockets from being reused by verified requests.
      const dispatcher=new Agent({connect:{rejectUnauthorized:false}});
      try{
        return await executeHeadlessRequest(draft,environment,options,(input,init)=>
          globalThis.fetch(input,{...init,dispatcher}),true);
      }finally{await dispatcher.destroy();}
    };
    // Exclusive create: never overwrite project files, previous reports or symlinks.
    for(const [flag,format] of [['--json','json'],['--junit','junit']]) {
      if(opts[flag]) outputs.push({file:await fs.open(opts[flag],'wx',0o600),format});
    }
    const result=await runScenario(scenario,workspace,send,{signal:controller.signal,timeoutMs:timeout,attachments:registry.snapshot()});
    const report=redactedScenarioReport(result);
    for(const {file,format} of outputs) {
      await file.writeFile(format==='json'?JSON.stringify(report,null,2)+'\n':junitScenarioReport(result),'utf8');
    }
    console.log(report.passed+' Passed · '+report.failed+' Failed · '+report.skipped+' Skipped · '+report.cancelled+' Cancelled');
    return controller.signal.aborted||report.cancelled?130:report.failed||report.skipped?1:0;
  } catch (error) {
    // Never print exception details: paths, variable names and HTTP errors can be sensitive.
    console.error(error instanceof AttachmentConfigurationError
      ?'API Studio: invalid attachment configuration. Bind every required file slot explicitly under --attachments-root; only regular, unchanged files within upload limits and verified TLS are allowed.'
      :'API Studio: invalid configuration, input or report destination.');
    return controller.signal.aborted?130:2;
  } finally {
    registry.clear();
    for(const {file} of outputs) await file.close().catch(()=>{});
    process.off('SIGINT',onSignal);process.off('SIGTERM',onSignal);
  }
}
main(process.argv.slice(2)).then(code=>{process.exitCode=code;},()=>{process.exitCode=2;});
