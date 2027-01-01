import {sessionAttachments} from '../../core/attachments';
import {Component,Input,Output,EventEmitter,OnInit,OnDestroy,inject} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {Workspace,RequestDraft} from '../../core/models';
import {ScenarioAssertion,ScenarioDefinition,ScenarioExtraction,ScenarioStep,ScenarioRunResult,runScenario} from '../../core/scenario-runner';
import {parseScenarios} from '../../core/scenario-storage';
import {SCENARIO_EDITOR_LIMITS as limits,newScenarioStep,defaultAssertion,changeExtraction,parseExpected,scenarioDirty,moveStep,removeStep,validatedScenario,upsertScenario,persistScenarioChange} from '../../core/scenario-editor';
import {executeRequest} from '../../core/http-transport';
import {exportFile,jsonPayload,ExportPreparationError} from '../../core/download';
import {redactedScenarioReport} from '../../core/scenario-report';
import {OperationScope,ExclusiveOperation} from '../../core/operation-scope';
import {DialogService} from '../../shared/dialog/dialog.service';
import {ScenarioReportComponent} from '../../shared/scenario-report/scenario-report.component';

@Component({selector:'app-scenario-builder',standalone:true,imports:[FormsModule,ScenarioReportComponent],
templateUrl:'./scenario-builder.component.html'})
export class ScenarioBuilderComponent implements OnInit,OnDestroy {
  @Input({required:true}) workspace!:Workspace;
  @Input({required:true}) definition!:ScenarioDefinition;
  @Input({required:true}) scenarioSavedRequests:RequestDraft[]=[];
  @Input({required:true}) persist!:()=>Promise<boolean>;
  @Output() closed=new EventEmitter<void>();
  @Output() notice=new EventEmitter<string>();
  private readonly dialogs=inject(DialogService);
  private readonly scope=new OperationScope();
  private readonly runLease=new ExclusiveOperation(this.scope);
  private get destroyed():boolean{return this.scope.closed;}
  readonly limits=limits;
  scenarioDraft:ScenarioDefinition|null=null;
  scenarioReport:ScenarioRunResult|null=null;
  scenarioError='';
  scenarioBusy=false;
  scenarioSaving=false;
  private scenarioController:AbortController|null=null;
  ngOnInit():void {this.scenarioDraft=parseScenarios([this.definition])[0];}
  ngOnDestroy():void {this.scope.close();this.scenarioController=null;this.scenarioDraft=null;this.scenarioReport=null;this.scenarioError='';this.scenarioBusy=false;this.scenarioSaving=false;}
  get activeEnvironment(){return this.workspace.environments.find(e=>e.id===this.workspace.selectedEnvironmentId);}
  scenarioHasUnsavedChanges():boolean {
    if(!this.scenarioDraft)return false;
    const saved=this.workspace.scenarios?.find(item => item.id===this.scenarioDraft?.id);
    return scenarioDirty(this.scenarioDraft,saved);
  }
  async closeScenario():Promise<void> {
    if(this.runLease.busy || this.scenarioBusy || this.scenarioSaving || this.destroyed || this.dialogs.request)return;
    if(this.scenarioHasUnsavedChanges() && !await this.dialogs.confirm('Discard unsaved scenario edits?','Confirm action','Confirm','Cancel',this.scope.signal))return;
    this.scope.publish(()=>this.closed.emit());
  }
  addScenarioStep():void {
    if(!this.scenarioDraft || this.scenarioBusy || this.scenarioDraft.steps.length>=limits.steps)return;
    const first=this.scenarioSavedRequests[0];
    if(!first){this.scenarioError='Save a request first.';return;}
    this.scenarioDraft.steps.push(newScenarioStep(first.id));
  }
  moveScenarioStep(index:number,delta:number):void {
    if(!this.scenarioDraft || this.scenarioBusy)return;
    moveStep(this.scenarioDraft.steps,index,delta);
  }
  removeScenarioStep(index:number):void {
    if(!this.scenarioDraft || this.scenarioBusy || this.scenarioDraft.steps.length<=1)return;
    removeStep(this.scenarioDraft.steps,index);
  }
  addScenarioAssertion(step:ScenarioStep):void {
    if(!this.scenarioBusy && step.assertions.length<limits.assertions)step.assertions.push(defaultAssertion('status-equals'));
  }
  setScenarioAssertionKind(step:ScenarioStep,index:number,kind:ScenarioAssertion['kind']):void {
    if(this.scenarioBusy)return;
    if(index>=0 && index<step.assertions.length)step.assertions[index]=defaultAssertion(kind);
  }
  removeScenarioAssertion(step:ScenarioStep,index:number):void {
    if(!this.scenarioBusy)step.assertions.splice(index,1);
  }
  addScenarioExtraction(step:ScenarioStep):void {
    if(!this.scenarioBusy && step.extractions.length<limits.extractions)
      step.extractions.push({source:'json',path:'$.token',variable:'token',secret:true});
  }
  setScenarioExtractionSource(step:ScenarioStep,index:number,source:ScenarioExtraction['source']):void {
    if(this.scenarioBusy)return;
    const previous=step.extractions[index];
    if(previous)step.extractions[index]=changeExtraction(source,previous);
  }
  removeScenarioExtraction(step:ScenarioStep,index:number):void {
    if(!this.scenarioBusy)step.extractions.splice(index,1);
  }
  scenarioExpectedInput(value:unknown):string {
    return typeof value==='string'?value:JSON.stringify(value);
  }
  setScenarioJsonExpected(rule:Extract<ScenarioAssertion,{kind:'json-equals'}>,raw:string):void {
    rule.expected=parseExpected(raw);
  }
  async saveScenario():Promise<boolean> {
    if(!this.scenarioDraft || this.destroyed || this.scenarioSaving || this.scenarioBusy)return false;
    this.scenarioError='';
    let clean:ScenarioDefinition;
    try {
      clean=validatedScenario(this.workspace,this.scenarioDraft);
    }catch(error){
      this.scenarioError=error instanceof Error?error.message:'Invalid scenario.';
      return false;
    }
    let next:ScenarioDefinition[];
    try{next=upsertScenario(this.workspace,clean);}catch(error){this.scenarioError=error instanceof Error?error.message:'Invalid scenario.';return false;}
    this.scenarioSaving=true;
    try{
      const persisted=await persistScenarioChange(this.workspace,next,this.persist);
      if(this.destroyed)return false;
      if(!persisted){
        this.scenarioError='Scenario save failed. Your edits remain open; previous workspace preserved.';
        return false;
      }
      this.scenarioDraft=parseScenarios([clean])[0];
      this.notice.emit('Scenario saved');
      return true;
    }finally{this.scope.publish(()=>{this.scenarioSaving=false;});}
  }
  async runScenarioFromEditor():Promise<void> {
    if(this.scenarioBusy || this.scenarioSaving || !this.scenarioDraft || this.destroyed || this.dialogs.request)return;
    const releaseLease=this.runLease.acquire();if(!releaseLease)return;
    try{
    if(!await this.saveScenario() || this.destroyed)return;
    const definition=parseScenarios([this.scenarioDraft!])[0];
    const steps=definition.steps.length;
    const environment=this.activeEnvironment?.name??'No environment';
    const insecure=definition.steps.some(s=>this.workspace.collections.some(c=>c.requests.some(r=>r.id===s.requestId && r.skipTlsVerification===true)));
    if(!await this.dialogs.confirm('Execute '+steps+' API requests in sequence using '+environment+'? Requests can change server data. Use a safe test environment.'+(insecure?' Warning: at least one request disables SSL certificate verification. Server identity is not verified.':'' ),'Confirm action','Confirm','Cancel',this.scope.signal) || this.destroyed)return;
    this.scenarioError='';
    this.scenarioReport=null;
    this.scenarioBusy=true;
    const {controller,release}=this.scope.operation();
    this.scenarioController=controller;
    try{
      const report=await runScenario(definition,this.workspace,executeRequest,
        {signal:controller.signal,environment:this.activeEnvironment,timeoutMs:30_000,attachments:sessionAttachments.snapshot()});
      this.scope.publish(()=>{this.scenarioReport=report;});
    }catch{
      this.scope.publish(()=>{this.scenarioError='Scenario execution could not start. Check its saved steps and try again.';});
    }finally{
      release();
      this.scope.publish(()=>{this.scenarioBusy=false;this.scenarioController=null;});
    }
    }finally{releaseLease();}
  }
  cancelScenario():void {this.scenarioController?.abort();}
  exportScenarioReport():void {
    if(this.destroyed || this.scenarioBusy || !this.scenarioReport)return;
    const report=this.scenarioReport;
    try{exportFile(()=>jsonPayload(redactedScenarioReport(report),'api-studio-scenario-report.json'));}
    catch(error){this.scenarioError=error instanceof ExportPreparationError?'Could not prepare scenario report. Your scenario result remains available.':'Could not start report download. Your scenario result remains available.';}
  }


}
