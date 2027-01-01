import {Component, EventEmitter, Input, Output, OnDestroy, inject} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {isTauri,invoke} from '@tauri-apps/api/core';
import {ProjectReview} from '../../core/project-review';
import {Workspace,RequestDraft,Environment} from '../../core/models';
import {AttachmentRegistry,BINARY_SLOT,uploadSlots} from '../../core/attachments';
import {MAX_PROJECT_BYTES,parseProject,serializeProject,projectRuntime,PortableProject} from '../../core/project-format';
import {scenarioProjectTemplate} from '../../core/project-template';
import {ScenarioRunResult,runScenario} from '../../core/scenario-runner';
import {executePortableRequest} from '../../core/http-transport';
import {redactedScenarioReport} from '../../core/scenario-report';
import {junitScenarioReport} from '../../core/junit-report';
import {exportFile,jsonPayload,ExportPreparationError} from '../../core/download';
import {OperationScope,ExclusiveOperation} from '../../core/operation-scope';
import {readOwnedFile} from '../../core/owned-file';
import {DialogService} from '../../shared/dialog/dialog.service';
import {ScenarioReportComponent} from '../../shared/scenario-report/scenario-report.component';
@Component({selector:'app-portable-project',standalone:true,imports:[FormsModule,ScenarioReportComponent],
 templateUrl:'./portable-project.component.html'})
export class PortableProjectComponent implements OnDestroy {
  @Input({required:true}) workspace!:Workspace;
  @Output() closed=new EventEmitter<void>();
  readonly isDesktop=isTauri();
  private readonly dialogs=inject(DialogService);
  private readonly scope=new OperationScope();
  private readonly operation=new ExclusiveOperation(this.scope);
  private get destroyed():boolean{return this.scope.closed;}
  projectText='';
  projectScenarioId='';
  private readonly review=new ProjectReview();
  get projectReviewed():boolean{return this.review.matches(this.projectText);}
  projectMessage='';
  projectError='';
  projectReading=false;
  projectRunDefinition:PortableProject|null=null;
  projectRunScenario='';
  projectRunEnvironment='';
  projectSecretValues:Record<string,string>=Object.create(null);
  projectRunBusy=false;
  projectRunResult:ScenarioRunResult|null=null;
  private projectRunController:AbortController|null=null;
  private readonly runAttachments=new AttachmentRegistry();
  get projectUploadSlots():{request:RequestDraft;slot:string;label:string;id:string}[]{
    const project=this.projectRunDefinition,scenario=project?.scenarios.find(s=>s.id===this.projectRunScenario);
    const requests=new Set(scenario?.steps.map(s=>s.requestId)??[]);
    return (project?.collections??[]).flatMap(c=>c.requests.filter(r=>requests.has(r.id)).flatMap(request=>uploadSlots(request).map(slot=>({
      request,slot,id:JSON.stringify([request.id,slot]),label:request.name+' — '+(slot===BINARY_SLOT?'Binary body':request.formData.find(r=>r.id===slot)?.key??'File')
    }))));
  }
  changeProjectRunScenario(value:string):void{
    if(this.destroyed||this.operation.busy)return;
    this.projectRunScenario=value;this.runAttachments.clear();this.projectRunResult=null;
  }
  private attachmentEnvironment():Environment|undefined{
    const selected=this.projectRunDefinition?.environments.find(e=>e.id===this.projectRunEnvironment);
    if(!selected)return undefined;
    // Resolve only user-entered values. Do not keep a duplicate runtime workspace.
    return {id:selected.id,name:selected.name,variables:selected.variables.flatMap(v=>{
      if(v.source==='public')return [{id:v.id,enabled:v.enabled,key:v.key,value:v.value}];
      const value=this.projectSecretValues[v.env];
      return typeof value==='string'&&value.length?[{id:v.id,enabled:v.enabled,key:v.key,value}]:[];
    })};
  }
  chooseProjectAttachment(event:Event,request:RequestDraft,slot:string):void{
    const input=event.target as HTMLInputElement,file=input.files?.[0];input.value='';
    if(!file||this.destroyed||this.operation.busy||this.projectRunBusy||!this.projectReviewed)return;
    this.runAttachments.remove(request,slot);
    this.projectError='';
    try{this.runAttachments.set(request,slot,file,file.name,this.attachmentEnvironment());}
    catch(error){this.projectError=error instanceof Error?error.message:'Could not select file.';}
  }
  projectAttachmentName(request:RequestDraft,slot:string):string{return this.runAttachments.resolve(request,slot,this.attachmentEnvironment())?.filename??'';}
  get projectAttachmentsReady():boolean{return this.projectUploadSlots.every(x=>!!this.runAttachments.resolve(x.request,x.slot,this.attachmentEnvironment()));}


  private reviewedProject():PortableProject {
    if(!this.projectReviewed)throw new Error('Review current project first.');
    return parseProject(this.projectText);
  }
  private async allowReplacement():Promise<boolean>{
    const text=this.projectText;
    const allowed=!text || await this.dialogs.confirm('Replace the current unsaved project text?','Confirm action','Confirm','Cancel',this.scope.signal);
    return allowed && !this.destroyed && !this.projectReading && !this.projectRunBusy && text===this.projectText;
  }
  closeProjectManager():void {
    if(!this.destroyed && !this.operation.busy && !this.projectRunBusy && !this.projectReading && !this.dialogs.request)this.closed.emit();
  }
  ngOnDestroy():void {
    this.scope.close();this.projectRunController=null;
    this.clearProjectRun();this.projectText='';this.review.revoke();
    this.projectError='';this.projectMessage='';this.projectReading=false;this.projectRunBusy=false;
  }
  projectEdited():void {this.clearProjectRun();this.review.revoke();this.projectMessage='';this.projectError='';}
  changeProjectText(value:string):void {
    if(this.destroyed || this.operation.busy || this.projectReading || this.projectRunBusy || value===this.projectText)return;
    this.projectText=value;this.projectEdited();
  }
  changeProjectReview(checked:boolean):void {
    if(this.destroyed || this.operation.busy || this.projectReading || this.projectRunBusy)return;
    if(checked)this.review.approve(this.projectText);else this.review.revoke();this.clearProjectRun();
  }
  async buildProjectTemplate():Promise<void> {
    if(this.destroyed || this.projectReading)return;
    const releaseLease=this.operation.acquire();if(!releaseLease)return;
    try{
    if(!await this.allowReplacement()||this.destroyed)return;
    try {
      const canonical=serializeProject(scenarioProjectTemplate(this.workspace,this.projectScenarioId));
      this.projectEdited();this.projectText=canonical;
      this.projectMessage='Template created. Review all request text and configure external variable references before saving.';
    }catch{this.projectError='Cannot create template. Select a saved scenario and replace literal credentials with variable references in its requests.';}
    }finally{releaseLease();}
  }
  async openPortableProject(event:Event):Promise<void> {
    const input=event.target as HTMLInputElement;const file=input.files?.[0];input.value='';
    if(!file || this.projectReading || this.destroyed)return;
    const releaseLease=this.operation.acquire();if(!releaseLease)return;
    try{
    if(!await this.allowReplacement()||this.destroyed)return;
    this.projectReading=true;
    try {
      if(file.size>MAX_PROJECT_BYTES)throw new Error('Size limit');
      const bytes=await readOwnedFile(file,MAX_PROJECT_BYTES,this.scope.signal);
      if(this.destroyed)return;
      const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
      const canonical=serializeProject(parseProject(text));
      this.scope.publish(()=>{this.projectEdited();this.projectText=canonical;this.projectMessage='Project opened. No workspace data changed and no requests sent.';});
    }catch{this.scope.publish(()=>{this.projectError='Invalid portable project file. Existing text and workspace were preserved.';});}
    finally{this.scope.publish(()=>{this.projectReading=false;});}
    }finally{releaseLease();}
  }
  async openNativeProjectFolder():Promise<void> {
    if(!this.isDesktop || this.destroyed || this.projectReading || this.projectRunBusy)return;
    const releaseLease=this.operation.acquire();if(!releaseLease)return;
    try{
    if(!await this.allowReplacement()||this.destroyed)return;
    this.projectReading=true;
    this.projectError='';this.projectMessage='';
    try {
      const text=await invoke<string|null>('open_project_folder');
      if(text===null || this.destroyed)return;
      const canonical=serializeProject(parseProject(text));
      this.scope.publish(()=>{this.projectEdited();this.projectText=canonical;this.projectMessage='Project folder opened. No workspace data changed and no requests sent.';});
    }catch{this.scope.publish(()=>{this.projectError='Could not open a valid project from the selected folder. Existing text was preserved.';});}
    finally{this.scope.publish(()=>{this.projectReading=false;});}
    }finally{releaseLease();}
  }
  async createNativeProjectFile():Promise<void> {
    if(!this.isDesktop || this.destroyed || !this.projectReviewed || this.projectReading || this.projectRunBusy)return;
    const releaseLease=this.operation.acquire();if(!releaseLease)return;
    try{
    this.projectError='';this.projectMessage='';
    try {
      const payload=serializeProject(this.reviewedProject());
      this.projectReading=true;
      try {
        const created=await invoke<boolean>('create_project_in_folder',{payload});
        if(created)this.scope.publish(()=>{this.projectMessage='Project created in selected folder. Existing files were not overwritten.';});
      }catch{this.scope.publish(()=>{this.projectError='Could not create project. Existing files are protected; select another folder or download a copy.';});}
      finally{this.scope.publish(()=>{this.projectReading=false;});}
    }catch{this.projectError='Invalid portable project. Nothing was saved.';}
    }finally{releaseLease();}
  }
  validatePortableProject():void {
    if(this.destroyed || this.operation.busy)return;
    this.projectError='';this.projectMessage='';
    try{parseProject(this.projectText);this.projectMessage='Project structure is valid. No HTTP requests sent.';}
    catch{this.projectError='Invalid portable project. Check the format, references and credential placeholders.';}
  }
  clearProjectRun():void {
    this.runAttachments.clear();
    this.projectRunDefinition=null;this.projectRunScenario='';this.projectRunEnvironment='';
    this.projectSecretValues=Object.create(null);this.projectRunResult=null;
  }
  prepareProjectRun():void {
    if(this.operation.busy || this.projectReading || this.projectRunBusy || this.destroyed || !this.projectReviewed)return;
    this.clearProjectRun();this.projectError='';this.projectMessage='';
    try {
      this.projectRunDefinition=this.reviewedProject();
      this.projectMessage='Select a scenario and environment. Enter external values for this run only.';
    }catch{this.projectError='Invalid portable project. No requests sent.';}
  }
  changeProjectRunEnvironment(value:string):void {
    if(this.destroyed || this.operation.busy)return;
    this.projectRunEnvironment=value;this.runAttachments.clear();this.projectSecretValues=Object.create(null);this.projectRunResult=null;
  }
  get projectSecretNames():string[] {
    const env=this.projectRunDefinition?.environments.find(e=>e.id===this.projectRunEnvironment);
    return [...new Set((env?.variables??[]).flatMap(v=>v.enabled && v.source==='env'?[v.env]:[]))];
  }
  async runPortableProject():Promise<void> {
    if(this.projectRunBusy || this.projectReading || this.destroyed || this.dialogs.request || !this.projectReviewed || !this.projectRunDefinition)return;
    const releaseLease=this.operation.acquire();if(!releaseLease)return;
    try{
    this.projectError='';this.projectMessage='';this.projectRunResult=null;
    try {
      const project=this.reviewedProject();
      const scenario=project.scenarios.find(s=>s.id===this.projectRunScenario);
      if(!scenario)throw new Error('Invalid scenario');
      if(!this.projectAttachmentsReady){this.projectError='Select all required attachment files before running the scenario.';return;}
      const reviewedText=this.projectText;
      const environmentId=this.projectRunEnvironment;
      const scenarioId=this.projectRunScenario;
      // Validate required external values before asking for execution approval.
      // Do not retain a second runtime workspace while the dialog is open.
      projectRuntime(project,environmentId,name=>this.projectSecretValues[name]);
      const insecure=scenario.steps.some(s=>project.collections.some(c=>c.requests.some(r=>r.id===s.requestId && r.skipTlsVerification===true)));
      if(!await this.dialogs.confirm('Execute the selected project scenario? Review every endpoint and request first. Requests may modify remote data.'+(insecure?' Warning: at least one request disables SSL certificate verification. Server identity is not verified.':'' ),'Confirm action','Confirm','Cancel',this.scope.signal) || this.destroyed || !this.projectReviewed || this.projectText!==reviewedText || this.projectRunEnvironment!==environmentId || this.projectRunScenario!==scenarioId)return;
      const workspace=projectRuntime(project,environmentId,name=>this.projectSecretValues[name]);
      const attachments=this.runAttachments.snapshot();
      this.runAttachments.clear();
      this.projectRunBusy=true;
      const {controller,release}=this.scope.operation();this.projectRunController=controller;
      this.projectSecretValues=Object.create(null);
      try{
        const result=await runScenario(scenario,workspace,executePortableRequest,{signal:controller.signal,attachments});
        this.scope.publish(()=>{this.projectRunResult=result;});
      }finally{release();}
    }catch{this.scope.publish(()=>{this.projectError='Project run could not start or complete. Check the scenario, environment and required values.';});}
    finally{this.scope.publish(()=>{this.projectRunBusy=false;this.projectRunController=null;this.projectSecretValues=Object.create(null);});}
    }finally{releaseLease();}
  }
  cancelPortableRun():void {this.projectRunController?.abort();}
  exportPortableReport(format:'json'|'junit'):void {
    if(this.destroyed || this.operation.busy || this.projectRunBusy || !this.projectRunResult)return;
    const report=this.projectRunResult;
    try{
      exportFile(()=>format==='json'?jsonPayload(redactedScenarioReport(report),'api-studio-project-report.json'):
        {text:junitScenarioReport(report),filename:'api-studio-project-report.xml',mime:'application/xml'});
    }catch(error){this.projectError=error instanceof ExportPreparationError?'Could not prepare project report. Your project result remains available.':'Could not start report download. Your project result remains available.';}
  }
  savePortableProject():void {
    if(!this.projectReviewed || this.destroyed || this.operation.busy || this.projectReading || this.projectRunBusy)return;
    this.projectError='';this.projectMessage='';
    try {
      exportFile(()=>({text:serializeProject(this.reviewedProject()),filename:'api-studio.project.json',mime:'application/json'}));
      this.projectMessage='Project download requested. Keep only reviewed templates in Git.';
    }catch(error){this.projectError=error instanceof ExportPreparationError?'Invalid portable project. Nothing was downloaded.':'Could not start project download. Your reviewed project remains available.';}
  }

}
