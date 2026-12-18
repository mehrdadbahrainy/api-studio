import {makeId,Workspace} from './models';
import {ScenarioAssertion,ScenarioDefinition,ScenarioExtraction,ScenarioStep} from './scenario-runner';
import {MAX_SCENARIOS,parseScenarios} from './scenario-storage';

export const SCENARIO_EDITOR_LIMITS=Object.freeze({steps:20,assertions:12,extractions:8});
export function newScenarioStep(requestId:string):ScenarioStep {
  return {id:makeId(),requestId,assertions:[defaultAssertion('status-equals')],extractions:[]};
}
export function newScenario(workspace:Workspace):ScenarioDefinition {
  if((workspace.scenarios?.length??0)>=MAX_SCENARIOS)throw new Error('Scenario limit reached (100).');
  const first=workspace.collections.flatMap(c=>c.requests)[0];
  if(!first)throw new Error('Save at least one request before creating a scenario.');
  return {id:makeId(),name:'New scenario',stopOnFailure:true,steps:[newScenarioStep(first.id)]};
}
export function defaultAssertion(kind:ScenarioAssertion['kind']):ScenarioAssertion {
  switch(kind){
    case 'status-equals':return {kind,expected:200};
    case 'json-equals':return {kind,path:'$.ok',expected:true};
    case 'json-exists':return {kind,path:'$.id'};
    case 'header-contains':return {kind,name:'content-type',expected:'application/json'};
    case 'duration-below':return {kind,milliseconds:30000};
  }
}
export function changeExtraction(source:ScenarioExtraction['source'],previous:ScenarioExtraction):ScenarioExtraction {
  const common={variable:previous.variable,secret:previous.secret??false};
  switch(source){
    case 'json':return {source,path:'$.token',...common};
    case 'header':return {source,name:'x-request-id',...common};
    case 'status':return {source,...common};
  }
}
export function parseExpected(raw:string):string|number|boolean|null {
  if(raw==='null'||raw==='true'||raw==='false'||/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(raw)){
    try{
      const parsed:unknown=JSON.parse(raw);
      if(parsed===null||typeof parsed==='boolean'||(typeof parsed==='number'&&Number.isFinite(parsed)))return parsed;
    }catch{/* free-form string */}
  }
  return raw;
}
export function scenarioDirty(draft:ScenarioDefinition,saved?:ScenarioDefinition):boolean {
  return !saved||JSON.stringify(saved)!==JSON.stringify(draft);
}
export function moveStep(steps:ScenarioStep[],index:number,delta:number):boolean {
  const next=index+delta;
  if(!Number.isInteger(index)||!Number.isInteger(delta)||index<0||index>=steps.length||next<0||next>=steps.length)return false;
  [steps[index],steps[next]]=[steps[next],steps[index]];return true;
}
export function removeStep(steps:ScenarioStep[],index:number):boolean {
  if(steps.length<=1||!Number.isInteger(index)||index<0||index>=steps.length)return false;
  steps.splice(index,1);return true;
}
export function validatedScenario(workspace:Workspace,draft:ScenarioDefinition):ScenarioDefinition {
  const clean=parseScenarios([draft])[0];
  const savedIds=new Set(workspace.collections.flatMap(c=>c.requests.map(r=>r.id)));
  if(clean.steps.some(step=>!savedIds.has(step.requestId)))throw new Error('A scenario step references a missing saved request.');
  return clean;
}
export function upsertScenario(workspace:Workspace,draft:ScenarioDefinition):ScenarioDefinition[] {
  const clean=validatedScenario(workspace,draft);
  return parseScenarios([...(workspace.scenarios??[]).filter(item=>item.id!==clean.id),clean]);
}

export async function persistScenarioChange(workspace:Workspace,next:ScenarioDefinition[],persist:()=>Promise<boolean>):Promise<boolean>{
  const original=workspace.scenarios;
  workspace.scenarios=next;
  try{if(await persist())return true;}catch{/* restore previous definitions */}
  workspace.scenarios=original;
  return false;
}
