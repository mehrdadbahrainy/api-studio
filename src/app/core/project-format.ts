import type { Collection, Environment, Folder, KeyValue, RequestDraft, Workspace } from './models';
import type { ScenarioDefinition } from './scenario-runner';
import { parseScenarios } from './scenario-storage';

export const MAX_PROJECT_BYTES = 10 * 1024 * 1024;
type Obj = Record<string, unknown>;
type ProjectVariable = { id: string; enabled: boolean; key: string } &
  ({ source: 'public'; value: string } | { source: 'env'; env: string });
export interface ProjectEnvironment { id: string; name: string; variables: ProjectVariable[]; }
export interface PortableProject {
  format: 'api-studio-project'; version: 1;
  collections: Collection[]; folders: Folder[];
  environments: ProjectEnvironment[]; scenarios: ScenarioDefinition[];
}
const ID = /^[A-Za-z0-9_-]{1,128}$/;
const VAR = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const RESERVED = new Set(['__proto__', 'constructor', 'prototype']);
const PRIVATE = /auth|bearer|token|secret|pass(?:word)?|api[-_]?key|cookie|session|credential|access[-_]?key|signature|jwt/i;
const REF = /^\{\{\s*([A-Za-z_][A-Za-z0-9_]{0,63})\s*\}\}$/;
function invalid(): never { throw new Error('Invalid portable project structure or reference.'); }
function object(v: unknown, keys: string[], optional: string[] = []): Obj {
  if (!v || typeof v !== 'object' || Array.isArray(v)) invalid();
  const o = v as Obj;
  if (Object.keys(o).some(k => !keys.includes(k) && !optional.includes(k)) ||
      keys.some(k => !Object.prototype.hasOwnProperty.call(o, k))) invalid();
  return o;
}
function list(v: unknown, limit: number): unknown[] {
  if (!Array.isArray(v) || v.length > limit) invalid();
  return v;
}
function str(v: unknown, limit: number, nonempty = false): string {
  if (typeof v !== 'string' || v.length > limit || (nonempty && !v.trim())) invalid();
  return v;
}
function id(v: unknown): string {
  const s = str(v, 128); if (!ID.test(s) || RESERVED.has(s)) invalid(); return s;
}
function variable(v: unknown): string {
  const s = str(v, 64); if (!VAR.test(s) || RESERVED.has(s)) invalid(); return s;
}
function bool(v: unknown): boolean { if (typeof v !== 'boolean') invalid(); return v; }
function choice<T extends string>(v: unknown, values: readonly T[]): T {
  if (typeof v !== 'string' || !values.includes(v as T)) invalid(); return v as T;
}
function unique<T>(items: T[], key: (v: T) => string): T[] {
  if (new Set(items.map(key)).size !== items.length) invalid(); return items;
}
function credential(value: string, allowBearer = false): void {
  if (!value) return;
  const text = allowBearer ? value.replace(/^(?:Bearer|Basic) /i, '') : value;
  const m = REF.exec(text);
  if (!m) throw new Error('Portable credentials must use variable references.');
  variable(m[1]);
}
function rows(v: unknown, checkPrivate = true,multipart=false): KeyValue[] {
  return unique(list(v, 200).map(raw => {
    const o = object(raw, ['id','enabled','key','value'],multipart?['file']:[]);
    const key = str(o.key, 512), value = str(o.value, 100000);
    if('file' in o && (o.file!==true||value!==''||o.id==='binary'))invalid();
    if (checkPrivate && PRIVATE.test(key)) credential(value, /^authorization$/i.test(key.trim()));
    return { id: id(o.id), enabled: bool(o.enabled), key, value,...(o.file===true?{file:true as const}:{}) };
  }), x => x.id);
}
function request(raw: unknown, collectionId: string): RequestDraft {
  const o = object(raw, ['id','name','method','url','params','headers','bodyMode','body','formData',
    'authMode','bearerToken','basicUsername','basicPassword'], ['collectionId','skipTlsVerification']);
  if ('collectionId' in o && o.collectionId !== collectionId) invalid();
  const url = str(o.url, 16000, true);
  // Reject literal URL userinfo, including in templated hosts. Other arbitrary
  // text still requires human review; no heuristic can prove it secret-free.
  if (/^[^/]*\/\/[^/?#]*@/.test(url)) invalid();
  const bearerToken = str(o.bearerToken, 10000), basicUsername = str(o.basicUsername, 1000),
    basicPassword = str(o.basicPassword, 10000);
  credential(bearerToken); credential(basicUsername); credential(basicPassword);
  const authMode = choice(o.authMode, ['none','bearer','basic'] as const);
  if (authMode === 'bearer' && !bearerToken || authMode === 'basic' && (!basicUsername || !basicPassword)) invalid();
  const skipTlsVerification = 'skipTlsVerification' in o && bool(o.skipTlsVerification);
  return { ...(skipTlsVerification?{skipTlsVerification:true}:{}), id: id(o.id), collectionId, name: str(o.name,160,true),
    method: choice(o.method,['GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS'] as const),
    url, params: rows(o.params), headers: rows(o.headers),
    bodyMode: choice(o.bodyMode,['none','json','text','urlencoded','formdata','binary'] as const),
    body: o.bodyMode==='binary' ? (str(o.body,0)) : str(o.body,2000000), formData: rows(o.formData,true,true), authMode, bearerToken, basicUsername, basicPassword };
}
function projectVariable(raw: unknown): ProjectVariable {
  const o = object(raw, ['id','enabled','key','source'], ['value','env']);
  const base = {id:id(o.id),enabled:bool(o.enabled),key:variable(o.key)};
  if (o.source === 'public' && !('env' in o)) {
    if (PRIVATE.test(base.key) && o.value !== '') throw new Error('Sensitive variables must reference external secrets.');
    return {...base,source:'public',value:str(o.value,100000)};
  }
  if (o.source === 'env' && !('value' in o)) {
    return {...base,source:'env',env:variable(o.env)};
  }
  return invalid();
}
function scenarios(raw: unknown, requestIds: Set<string>): ScenarioDefinition[] {
  const input = list(raw,100);
  for (const value of input) {
    const s = object(value,['id','name','stopOnFailure','steps']);
    id(s.id);
    for (const item of list(s.steps,20)) {
      const step = object(item,['id','requestId','assertions','extractions']);
      id(step.id); if (!requestIds.has(id(step.requestId))) invalid();
      for (const rule of list(step.assertions,12)) {
        const a = object(rule,['kind'],['expected','path','name','milliseconds']);
        switch (a.kind) {
          case 'status-equals': object(a,['kind','expected']); break;
          case 'json-equals': object(a,['kind','path','expected']); break;
          case 'json-exists': object(a,['kind','path']); break;
          case 'header-contains': object(a,['kind','name','expected']);
            if (PRIVATE.test(str(a.name,100)) && a.expected !== '') invalid(); break;
          case 'duration-below': object(a,['kind','milliseconds']); break;
          default: invalid();
        }
      }
      for (const rule of list(step.extractions,8)) {
        const e = object(rule,['source','variable'],['path','name','secret']);
        variable(e.variable);
        switch (e.source) {
          case 'json': object(e,['source','variable','path'],['secret']); break;
          case 'header': object(e,['source','variable','name'],['secret']); break;
          case 'status': object(e,['source','variable'],['secret']); break;
          default: invalid();
        }
      }
    }
  }
  return parseScenarios(input);
}
/** Only explicit project templates are accepted. Never parse a workspace backup here. */
export function parseProject(text: string): PortableProject {
  if (typeof text !== 'string' || text.length > MAX_PROJECT_BYTES ||
      new TextEncoder().encode(text).length > MAX_PROJECT_BYTES) throw new Error('Portable project exceeds size limit.');
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new Error('Invalid portable project JSON.'); }
  const o = object(raw,['format','version','collections','folders','environments','scenarios']);
  if (o.format !== 'api-studio-project' || o.version !== 1) invalid();
  const folders = unique(list(o.folders,150).map(value => {
    const f = object(value,['id','name','parentId']);
    return {id:id(f.id),name:str(f.name,120,true),parentId:f.parentId === null ? null : id(f.parentId)};
  }),f=>f.id);
  const folderMap = new Map(folders.map(f=>[f.id,f]));
  for (const f of folders) {
    const seen = new Set([f.id]); let parent = f.parentId;
    while (parent !== null) {
      const target = folderMap.get(parent);
      if (!target || seen.has(parent) || seen.size >= 21) invalid();
      seen.add(parent); parent = target.parentId;
    }
  }
  const requestIds = new Set<string>();
  const collections = unique(list(o.collections,150).map(value => {
    const c = object(value,['id','name','requests'],['folderId']);
    const cid = id(c.id), folderId = c.folderId === undefined || c.folderId === null ? null : id(c.folderId);
    if (folderId !== null && !folderMap.has(folderId)) invalid();
    const requests = list(c.requests,2000).map(value => {
      const r = request(value,cid);
      if (requestIds.has(r.id) || requestIds.size >= 2000) invalid();
      requestIds.add(r.id); return r;
    });
    return {id:cid,name:str(c.name,120,true),requests,folderId};
  }),c=>c.id);
  const environments = unique(list(o.environments,80).map(value => {
    const e = object(value,['id','name','variables']);
    const variables = unique(unique(list(e.variables,200).map(projectVariable),v=>v.id),v=>v.key);
    return {id:id(e.id),name:str(e.name,120,true),variables};
  }),e=>e.id);
  return {format:'api-studio-project',version:1,collections,folders,environments,scenarios:scenarios(o.scenarios,requestIds)};
}
export function serializeProject(project: PortableProject): string {
  const canonical = parseProject(JSON.stringify(project));
  const result = JSON.stringify(canonical,null,2) + '\n';
  if (new TextEncoder().encode(result).length > MAX_PROJECT_BYTES) throw new Error('Portable project exceeds size limit.');
  return result;
}
/** Resolve only an explicitly selected environment. The returned runtime
 * workspace contains secrets and must never be serialized or persisted.
 */
export function projectRuntime(project: PortableProject, environmentId: string,
  lookup: (name: string) => string | undefined): Workspace {
  const safe = parseProject(serializeProject(project));
  const selected = safe.environments.find(e=>e.id===environmentId);
  if (!selected) throw new Error('Select a valid project environment.');
  const environment: Environment = {id:selected.id,name:selected.name,variables:selected.variables.map(v=>{
    let value = '';
    if (v.enabled) {
      if (v.source === 'public') value = v.value;
      else {
        const secret = lookup(v.env);
        if (typeof secret !== 'string' || !secret.length || secret.length > 100000)
          throw new Error('Required external project secret is missing or invalid.');
        value = secret;
      }
    }
    return {id:v.id,enabled:v.enabled,key:v.key,value};
  })};
  return {version:1,collections:safe.collections,folders:safe.folders,scenarios:safe.scenarios,
    environments:[environment],selectedEnvironmentId:environment.id,history:[]};
}
