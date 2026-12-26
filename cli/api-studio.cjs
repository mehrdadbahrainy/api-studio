#!/usr/bin/env node
'use strict';
const fs = require('node:fs/promises');
const {Agent} = require('undici');
const { constants } = require('node:fs');
const {parseProject,projectRuntime,MAX_PROJECT_BYTES} = require('../.cli-dist/project-format.js');
const {runScenario} = require('../.cli-dist/scenario-runner.js');
const {executeHeadlessRequest} = require('../.cli-dist/headless-http.js');
const {redactedScenarioReport} = require('../.cli-dist/scenario-report.js');
const {junitScenarioReport} = require('../.cli-dist/junit-report.js');

const help = 'Usage: api-studio validate PROJECT | api-studio run PROJECT --scenario ID --env ID [--timeout MS] [--allow-insecure-tls] [--json FILE] [--junit FILE]';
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
  const opts=Object.create(null);
  for(let i=0;i<rest.length;i++) {
    const flag=rest[i];
    if(flag==='--allow-insecure-tls'){
      if(flag in opts)throw Error('Duplicate option.');
      opts[flag]=true;continue;
    }
    const val=rest[++i];
    if(!['--scenario','--env','--timeout','--json','--junit'].includes(flag) || !val || val.startsWith('--') || flag in opts)
      throw Error('Invalid option.');
    opts[flag]=val;
  }
  if(command==='run' && (!opts['--scenario'] || !opts['--env'])) throw Error('Select scenario and environment.');
  const timeout=opts['--timeout']===undefined?30000:Number(opts['--timeout']);
  if(!Number.isInteger(timeout)||timeout<1||timeout>600000) throw Error('Invalid timeout.');
  return {command,path,opts,timeout};
}
async function main(args) {
  if(args.length===1 && ['--help','-h'].includes(args[0])) {console.log(help);return 0;}
  const controller=new AbortController();
  const onSignal=()=>controller.abort();
  process.on('SIGINT',onSignal);process.on('SIGTERM',onSignal);
  const outputs=[];
  try {
    const {command,path,opts,timeout}=parseArgs(args);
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
    const result=await runScenario(scenario,workspace,send,{signal:controller.signal,timeoutMs:timeout});
    const report=redactedScenarioReport(result);
    for(const {file,format} of outputs) {
      await file.writeFile(format==='json'?JSON.stringify(report,null,2)+'\n':junitScenarioReport(result),'utf8');
    }
    console.log(report.passed+' Passed · '+report.failed+' Failed · '+report.skipped+' Skipped · '+report.cancelled+' Cancelled');
    return controller.signal.aborted||report.cancelled?130:report.failed||report.skipped?1:0;
  } catch {
    // Never print exception details: paths, variable names and HTTP errors can be sensitive.
    console.error('API Studio: invalid configuration, input or report destination.');
    return controller.signal.aborted?130:2;
  } finally {
    for(const {file} of outputs) await file.close().catch(()=>{});
    process.off('SIGINT',onSignal);process.off('SIGTERM',onSignal);
  }
}
main(process.argv.slice(2)).then(code=>{process.exitCode=code;},()=>{process.exitCode=2;});
