import type { Workspace } from './models';
import { parseProject, PortableProject } from './project-format';

/** Explicitly select a saved scenario; never copy history, tab state or
 * environment values. Free-form request text still needs human review.
 * Literal credentials are rejected by the strict portable parser.
 */
export function scenarioProjectTemplate(workspace: Workspace, scenarioId: string): PortableProject {
  const scenario = workspace.scenarios?.find(s => s.id === scenarioId);
  if (!scenario) throw new Error('Select a saved scenario.');
  const ids = new Set(scenario.steps.map(s => s.requestId));
  const collections = workspace.collections
    .map(c => ({id:c.id,name:c.name,requests:c.requests.filter(r=>ids.has(r.id)).map(r=>{const safe={...r};delete safe.skipTlsVerification;return safe;})}))
    .filter(c => c.requests.length > 0);
  const selected = workspace.environments.find(e=>e.id===workspace.selectedEnvironmentId);
  const variables = (selected?.variables ?? []).filter(v=>v.key.trim()).map((v,index)=>({
    id:v.id,enabled:v.enabled,key:v.key,source:'env',env:'API_STUDIO_VAR_'+(index+1)
  }));
  return parseProject(JSON.stringify({
    format:'api-studio-project',version:1,collections,folders:[],
    environments:[{id:'local',name:'Local',variables}],scenarios:[scenario]
  }));
}
