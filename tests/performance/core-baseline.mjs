import {createRequire} from 'node:module';
import {performance} from 'node:perf_hooks';
import assert from 'node:assert/strict';
import {writePerformance} from './report.mjs';
const require=createRequire(import.meta.url);
const {parseWorkspace}=require('../../.test-dist/workspace-utils.js');
const {indexWorkspace}=require('../../.test-dist/workspace-index.js');
const {collectionNavigation}=require('../../.test-dist/folder-utils.js');
const {requestIsDirty,resolveSavedTabIds,writeTabPreferences}=require('../../.test-dist/editor-tab-state.js');
const {createRequestTab}=require('../../.test-dist/request-tab-store.js');
const {copyRequest}=require('../../.test-dist/models.js');
let sink;
function sample(fn,iterations){
 const start=performance.now();for(let i=0;i<iterations;i++)sink=fn();
 return (performance.now()-start)/iterations;
}
for(const size of [13,503,2000]){
 const ws={version:1,collections:[{id:'c',name:'Benchmark',requests:Array.from({length:size},(_,i)=>({id:'r'+i,collectionId:'c',name:'Request '+i,method:'GET',url:'http://127.0.0.1:4311/echo?i='+i,params:[],headers:[],bodyMode:'none',body:'',formData:[],authMode:'none',bearerToken:'',basicUsername:'',basicPassword:''}))}],environments:[],selectedEnvironmentId:null,history:[]};
 const parsed=parseWorkspace(ws),raw=JSON.stringify(parsed),first=parsed.collections[0].requests[0],draft=copyRequest(first),prefs={requestIds:['r0','r'+(size-1)],activeRequestId:'r0'};
 assert.equal(indexWorkspace(parsed).requestList.length,size);
 assert.equal(collectionNavigation(parsed,'Request '+(size-1),new Set())[0].requests.length,1);
 assert.equal(requestIsDirty(draft,first,'c'),false);
 const ops={
  validate:[()=>parseWorkspace(parsed),20],
  serialize:[()=>JSON.stringify(parsed),20],
  deserializeValidate:[()=>parseWorkspace(JSON.parse(raw)),20],
  index:[()=>indexWorkspace(parsed),100],
  filter:[()=>collectionNavigation(parsed,'Request '+(size-1),new Set()),100],
  unfilteredNavigation:[()=>collectionNavigation(parsed,'',new Set()),100],
  restoreTabIds:[()=>resolveSavedTabIds(parsed,prefs),100],
  createTab:[()=>createRequestTab(first,first.id,'c'),100],
  dirtyCheck:[()=>requestIsDirty(draft,first,'c'),1000],
  tabPreferencesSerialize:[()=>writeTabPreferences({getItem:()=>null,setItem:(_,v)=>{sink=v;}},prefs),100]
 };
 const values={};
 for(const [name,[fn,n]] of Object.entries(ops)){
  for(let i=0;i<5;i++)sample(fn,n);
  values[name]=Array.from({length:20},()=>sample(fn,n));
 }
 await writePerformance('core-'+size,values,{savedRequestCount:size,serializedBytes:Buffer.byteLength(raw),clock:'Node monotonic time per operation, averaged over batches; pure production core modules, no browser/Angular/DPAPI/disk latency',iterationsPerSample:Object.fromEntries(Object.entries(ops).map(([k,v])=>[k,v[1]]))});
}
