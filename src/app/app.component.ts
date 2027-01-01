import { CommonModule } from '@angular/common';
import { AfterViewChecked, Component, HostListener, OnDestroy, ViewChild, inject, ViewEncapsulation, signal, computed } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { isTauri, invoke } from '@tauri-apps/api/core';
import {PersistenceMode} from './core/bounded-persistence';
import {PersistenceCoordinator} from './core/persistence-coordinator';
import {UncertainCommitError,RECOVERY_REQUIRED} from './core/verified-write';
import {transitionProtection,cleanupPasswordlessCopy} from './core/protection-transition';
import { SecureWorkspace, describeVaultError } from './core/secure-workspace';
import { SystemWorkspace } from './core/system-workspace';
import { MAX_EDITOR_TABS, readTabPreferences, requestIsDirty, resolveSavedTabIds, writeTabPreferences } from './core/editor-tab-state';
import { COLLAPSED_SIDEBAR_WIDTH, DEFAULT_SIDEBAR_WIDTH, clampSidebarWidth, readSidebarPreferences, writeSidebarPreferences } from './core/sidebar-state';
import {OperationScope} from './core/operation-scope';
import {readOwnedFile} from './core/owned-file';
import { checkForUpdates, RELEASES_PAGE } from './core/update-check';
import {RequestTabStore,OpenRequestTab,createRequestTab} from './core/request-tab-store';
import { ResponseMode } from './core/response-viewer';
import { Folder } from './core/models';
import {indexWorkspace} from './core/workspace-index';
import { collectionNavigation, ensureFolderPath, folderBreadcrumb, NavigationItem } from './core/folder-utils';
import { CHANGELOG_URL, CLI_GUIDE_URL, DOCUMENTATION_URL, ISSUES_URL, LICENSE_URL, PERSIAN_GUIDE_URL, SOURCE_REPOSITORY, UpdateStatus } from './core/release-catalog';
import {DialogService} from './shared/dialog/dialog.service';
import {SharedDialogComponent} from './shared/dialog/shared-dialog.component';
import {PortableProjectComponent} from './features/portable-project/portable-project.component';
import {sessionAttachments} from './core/attachments';
import { executeRequest } from './core/http-transport';
import {ScenarioDefinition} from './core/scenario-runner';
import {newScenario,persistScenarioChange} from './core/scenario-editor';
import {ScenarioBuilderComponent} from './features/scenario-builder/scenario-builder.component';
import {RequestEditorComponent} from './features/request-editor/request-editor.component';
import {ResponseViewerComponent} from './features/response-viewer/response-viewer.component';
import { loadWorkspace, saveWorkspace } from './core/storage';
import { exportFile,jsonPayload,ExportPreparationError } from './core/download';
import { addHistory, parseWorkspace, MAX_COLLECTIONS, MAX_REQUESTS, MAX_ENVIRONMENTS } from './core/workspace-utils';
import { parseImportedJson } from './core/import-json';
import { addEditableRow, removeEditableRow, RequestValidationError } from './core/request-utils';
import { captureCurlSource, CurlConversionError, CurlImportResult, CurlSource, draftCurlSource, importCurl, MAX_CURL_CHARS, renderCurl } from './core/curl';
import { RequestTransportError } from './core/network-errors';
import { AuthMode, BodyMode, Collection, EditorTab, Environment, HistoryEntry, HttpMethod, HttpResult, KeyValue, RequestDraft, ResponseTab, Workspace, copyRequest, freshRequest, initialWorkspace, makeId, row } from './core/models';


@Component({
  selector:'app-root',standalone:true,providers:[DialogService],imports:[CommonModule,FormsModule,SharedDialogComponent,PortableProjectComponent,ScenarioBuilderComponent,RequestEditorComponent,ResponseViewerComponent],
  templateUrl:'./app.component.html',styleUrl:'./app.component.scss',encapsulation:ViewEncapsulation.None
})
export class AppComponent implements OnDestroy, AfterViewChecked {
  readonly isDesktop=isTauri();
  readonly releasesPage=RELEASES_PAGE;
  readonly sourcePage=SOURCE_REPOSITORY;
  readonly docsPage=DOCUMENTATION_URL;
  readonly cliGuidePage=CLI_GUIDE_URL;
  readonly persianGuidePage=PERSIAN_GUIDE_URL;
  readonly changelogPage=CHANGELOG_URL;
  readonly issuesPage=ISSUES_URL;
  readonly licensePage=LICENSE_URL;
  readonly version='0.4.3';
  readonly collapsedSidebarWidth=COLLAPSED_SIDEBAR_WIDTH;
  vaultLocked=false;
  vaultStarting=false;
  vaultFatal=false;
  vaultMode:'system'|'password'='password';
  showSecurityDialog=false;
  securityWorking=false;
  securityError='';
  newVaultPassphrase='';
  vaultWorking=false;
  vaultPassphrase='';
  vaultError='';
  checkingUpdates=false;
  showHelp=false;
  updateStatus:UpdateStatus|null=null;
  updateInfo='';
  updateCheckError='';
  private secureWorkspace:SecureWorkspace|SystemWorkspace|null=null;
  private readonly workspaceState=signal<Workspace|null>(null);
  private readonly structureRevision=signal(0);
  private readonly folderRevision=signal(0);
  private readonly filterState=signal('');
  get workspace():Workspace{return this.workspaceState()!;}
  set workspace(value:Workspace){sessionAttachments.clear();this.workspaceState.set(value);}
  private structureChanged():void{this.structureRevision.update(v=>v+1);}
  private readonly savedIndex=computed(()=>{this.structureRevision();return indexWorkspace(this.workspace);});
  private readonly navigation=computed(()=>{this.structureRevision();this.folderRevision();return collectionNavigation(this.workspace,this.filterState(),this.collapsedFolderIds);});
  get savedRequestList():RequestDraft[]{return this.savedIndex().requestList;}
  get draft():RequestDraft{return this.tabStore.current.draft;}
  set draft(value:RequestDraft){this.tabStore.current.draft=value;}
  get activeRequestId():string|null{return this.tabStore.current.savedId;}
  set activeRequestId(value:string|null){this.tabStore.current.savedId=value;}
  get activeCollectionId():string|null{return this.tabStore.current.collectionId;}
  set activeCollectionId(value:string|null){this.tabStore.current.collectionId=value;}
  get editorTab():EditorTab{return this.tabStore.current.editorTab;}
  set editorTab(value:EditorTab){this.tabStore.current.editorTab=value;}
  get responseTab():ResponseTab{return this.tabStore.current.responseTab;}
  set responseTab(value:ResponseTab){this.tabStore.current.responseTab=value;}
  get responseMode():ResponseMode{return this.tabStore.current.responseMode;}
  set responseMode(value:ResponseMode){this.tabStore.current.responseMode=value;}
  sidebarTab:'collections'|'history'|'scenarios'='collections';
  private readonly tabStore=new RequestTabStore();
  get requestTabs():OpenRequestTab[]{return this.tabStore.tabs;}
  set requestTabs(value:OpenRequestTab[]){this.tabStore.tabs=value;}
  get activeTabKey():string{return this.tabStore.activeKey;}
  pendingCloseTabKey:string|null=null;
  sidebarWidth=DEFAULT_SIDEBAR_WIDTH;
  sidebarCollapsed=false;
  private sidebarScrollBeforeCollapse=0;
  private restoreSidebarScroll=false;
  isResizingSidebar=false;
  collapsedCollectionIds=new Set<string>();
  collapsedFolderIds=new Set<string>();
  get response():HttpResult|null{return this.tabStore.current.response;}
  get responseNotice():string{return this.tabStore.current.responseNotice;}
  get retainedResponseBytes():number{return this.tabStore.retainedResponseBytes;}
  get maxResponseBytes():number{return this.tabStore.maxResponseBytes;}
  clearCurrentResponse():void{if(!this.running&&!this.backgroundBlocked)this.tabStore.clearResponse(this.tabStore.current);}
  async clearAllResponses():Promise<void>{
    if(this.running||this.backgroundBlocked)return;
    if(await this.confirmOwned('Clear responses from all open tabs? Saved requests and drafts will not change.') && !this.scope.closed)this.tabStore.clearResponses();
  }
  curlDialog:'import'|'export'|null=null;
  curlInput='';
  curlParsed:CurlImportResult|null=null;
  curlError='';
  curlPreview='';
  curlIncludeValues=false;
  curlSourceChoice:'current'|'last'='current';
  private curlSource:CurlSource|null=null;
  curlCopying=false;
  get hasLastCurl():boolean{return this.tabStore.current.lastCurl!==null;}
  get curlInsecure():boolean{return this.curlSource?.skipTlsVerification===true;}
  get canCopyCurl():boolean{return !!this.curlSource&&this.curlIncludeValues&&!!this.curlPreview&&!this.curlCopying;}
  openCurlImport():void{
    if(this.scope.closed||this.backgroundBlocked||this.running)return;
    this.closeCurlDialog();this.curlDialog='import';
  }
  private rejectCurlOverflow(field:HTMLTextAreaElement):void{
    // Reject the whole edit, not a valid command prefix. Native maxlength
    // truncation would hide a forbidden suffix before the parser can see it.
    field.value='';this.curlInput='';this.curlParsed=null;
    this.curlError='cURL text exceeds the 100,000 character limit. Nothing was imported.';
  }
  editCurlInput(event:Event):void{
    if(this.curlDialog!=='import')return;
    const field=event.target as HTMLTextAreaElement;
    if(field.value.length>MAX_CURL_CHARS){this.rejectCurlOverflow(field);return;}
    this.curlInput=field.value;this.curlParsed=null;this.curlError='';
  }
  pasteCurlInput(event:ClipboardEvent):void{
    if(this.curlDialog!=='import'||!event.clipboardData)return;
    const field=event.target as HTMLTextAreaElement;
    const added=event.clipboardData.getData('text/plain').length;
    if(field.value.length-(field.selectionEnd-field.selectionStart)+added>MAX_CURL_CHARS){
      event.preventDefault();this.rejectCurlOverflow(field);
    }
  }
  dropCurlInput(event:DragEvent):void{
    if(this.curlDialog!=='import'||!event.dataTransfer)return;
    const field=event.target as HTMLTextAreaElement;
    if(event.dataTransfer.files.length){
      event.preventDefault();field.value='';this.curlInput='';this.curlParsed=null;
      this.curlError='Drop literal cURL text only; files are not read.';return;
    }
    // A native drop can insert at a different cursor location. Conservatively
    // bound the entire possible insertion; the input handler also checks the
    // actual resulting field without any browser truncation.
    const added=event.dataTransfer.getData('text/plain').length;
    if(field.value.length+added>MAX_CURL_CHARS){
      event.preventDefault();this.rejectCurlOverflow(field);
    }
  }
  parseCurlInput():void{
    if(this.curlDialog!=='import')return;
    this.curlParsed=null;this.curlError='';
    try{this.curlParsed=importCurl(this.curlInput);}
    catch(e){this.curlError=e instanceof CurlConversionError?e.message:'Could not parse the cURL text.';}
  }
  applyCurlImport():void{
    if(this.curlDialog!=='import'||!this.curlParsed||this.scope.closed||this.running||this.vaultLocked)return;
    if(this.requestTabs.length>=MAX_EDITOR_TABS){this.curlError='Close a request tab before importing (12 tab limit).';return;}
    const draft=this.curlParsed.draft;
    this.closeCurlDialog();
    this.openDraftTab(draft,null,this.workspace.collections[0]?.id??null);
    this.inform('Imported into a new unsaved request. Nothing was sent.');
  }
  openCurlExport():void{
    if(this.scope.closed||this.backgroundBlocked||this.running)return;
    this.closeCurlDialog();this.curlDialog='export';
    this.chooseCurlSource('current');
  }
  chooseCurlSource(choice:'current'|'last'):void{
    if(this.curlDialog!=='export'||this.curlCopying)return;
    this.curlSourceChoice=choice;this.curlError='';this.curlPreview='';this.curlIncludeValues=false;this.curlSource=null;
    try{
      this.curlSource=choice==='last'?this.tabStore.current.lastCurl:draftCurlSource(this.draft,this.activeEnvironment);
      if(!this.curlSource){this.curlError='No bounded completed HTTP request is available in this tab.';return;}
      this.curlPreview=renderCurl(this.curlSource);
    }catch(e){this.curlSource=null;this.curlError=e instanceof CurlConversionError?e.message:'Could not prepare cURL preview.';}
  }
  revealCurlValues(include:boolean):void{
    if(this.curlDialog!=='export'||!this.curlSource||this.curlCopying)return;
    this.curlError='';this.curlPreview='';this.curlIncludeValues=false;
    try{this.curlPreview=renderCurl(this.curlSource,include);this.curlIncludeValues=include;}
    catch(e){this.curlError=e instanceof CurlConversionError?e.message:'Could not prepare cURL preview.';}
  }
  async copyCurl():Promise<void>{
    if(this.curlDialog!=='export'||!this.canCopyCurl||this.scope.closed)return;
    this.curlCopying=true;this.curlError='';
    const preview=this.curlPreview;
    try{await navigator.clipboard.writeText(preview);if(!this.scope.closed){this.closeCurlDialog();this.inform('cURL command copied. Keep request values private.');}}
    catch{if(!this.scope.closed)this.curlError='Clipboard access failed. Review and copy the displayed command manually.';}
    finally{this.curlCopying=false;}
  }
  closeCurlDialog():void{
    this.curlDialog=null;this.curlInput='';this.curlParsed=null;this.curlError='';this.curlPreview='';this.curlSource=null;this.curlIncludeValues=false;this.curlSourceChoice='current';
  }
  running=false;
  savingRequest=false;
  closingTab=false;
  private mutationBusy=false;
  private async mutateWorkspace(action:()=>Promise<void>):Promise<void>{
    if(this.scope.closed || this.storageRecoveryRequired || this.workspaceBusy || this.running || this.vaultLocked || this.dialogs.request)return;
    this.mutationBusy=true;
    try{await action();}finally{this.scope.publish(()=>{this.mutationBusy=false;});}
  }
  get workspaceBusy():boolean{return this.mutationBusy || this.savingRequest || this.closingTab || this.importBusy || this.securityWorking || this.scenarioSaving || this.scenarioBusy;}
  get backgroundBlocked():boolean{return this.workspaceBusy || !!this.dialogs.request || !!this.pendingCloseTabKey || this.showHelp || this.showEnvironments || this.showSecurityDialog || this.showScenarioDialog || this.showProjectDialog || !!this.curlDialog || this.vaultLocked;}
  get error():string{return this.tabStore.current.error;}
  set error(value:string){this.tabStore.current.error=value;}
  warning='';
  storageRecoveryRequired=false;
  recoveryWarning=RECOVERY_REQUIRED;
  private requireStorageRecovery():void{
    this.persistence.close();
    this.scope.publish(()=>{this.storageRecoveryRequired=true;this.warning=RECOVERY_REQUIRED;});
  }
  notice='';
  showEnvironments=false;
  showScenarioDialog=false;
  scenarioDefinition:ScenarioDefinition|null=null;
  @ViewChild(ScenarioBuilderComponent) private scenarioBuilder?:ScenarioBuilderComponent;
  get scenarioBusy():boolean{return this.scenarioBuilder?.scenarioBusy??false;}
  get scenarioSaving():boolean{return this.scenarioBuilder?.scenarioSaving??false;}
  showCreateCollection=false;
  newCollectionName='';
  get filter():string{return this.filterState();}
  set filter(value:string){this.filterState.set(value);}
  showMenu=false;
  readonly dialogs=inject(DialogService);
  @ViewChild(PortableProjectComponent) private projectManager?:PortableProjectComponent;
  importBusy=false;
  showProjectDialog=false;
  private readonly scope=new OperationScope();
  private readonly persistence=new PersistenceCoordinator(()=>this.writeWorkspace('autosave'));
  private async confirmOwned(message:string,title='Confirm action',accept='Confirm',cancel='Cancel'):Promise<boolean>{
    return await this.dialogs.confirm(message,title,accept,cancel,this.scope.signal) && !this.scope.closed;
  }
  private async promptOwned(message:string,initial:string):Promise<string|null>{
    const value=await this.dialogs.prompt(message,initial,this.scope.signal);
    return this.scope.closed?null:value;
  }
  private controller:AbortController|null=null;
  private notificationTimer:ReturnType<typeof setTimeout>|null=null;
  private focusedDialog:WeakRef<HTMLElement>|null=null;
  private focusBeforeDialog:WeakRef<HTMLElement>|null=null;
  private lastBackgroundFocus:WeakRef<HTMLElement>|null=null;
  @HostListener('document:focusin',['$event'])
  rememberBackgroundFocus(event:FocusEvent):void{
    const target=event.target;
    if(target instanceof HTMLElement && target.closest('.app-shell'))this.lastBackgroundFocus=new WeakRef(target);
  }
  private readonly modalFocus=new WeakMap<HTMLElement,WeakRef<HTMLElement>>();
  private workspaceLoadBlocked=false;

  private dialogControls(dialog:HTMLElement):HTMLElement[] {
    return Array.from(dialog.querySelectorAll<HTMLElement>('button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]'))
      .filter(element=>element.tabIndex>=0 && element.getClientRects().length>0);
  }
  ngAfterViewChecked():void {
    if(this.restoreSidebarScroll&&!this.sidebarCollapsed){
      this.restoreSidebarScroll=false;
      const scroll=document.querySelector<HTMLElement>('.sidebar-scroll');
      if(scroll)scroll.scrollTop=this.sidebarScrollBeforeCollapse;
    }
    const dialog=(document.querySelector<HTMLElement>('.shared-dialog') ?? document.querySelector<HTMLElement>('section[aria-modal="true"]'));
    const previousDialog=this.focusedDialog?.deref()??null;
    const background=this.lastBackgroundFocus?.deref();
    if(!background?.isConnected)this.lastBackgroundFocus=null;
    if(dialog===previousDialog && (dialog!==null || !this.focusedDialog))return;
    if(dialog){
      const restore=this.modalFocus.get(dialog)?.deref();
      if(previousDialog?.isConnected && document.activeElement instanceof HTMLElement && previousDialog.contains(document.activeElement))this.modalFocus.set(previousDialog,new WeakRef(document.activeElement));
      if(!this.focusedDialog){
        const previous=background?.isConnected?background:document.activeElement instanceof HTMLElement?document.activeElement:null;
        this.focusBeforeDialog=previous?.isConnected?new WeakRef(previous):null;
      }
      this.focusedDialog=new WeakRef(dialog);
      dialog.tabIndex=-1;
      (restore?.isConnected && dialog.contains(restore)?restore:this.dialogControls(dialog)[0]??dialog).focus({preventScroll:true});
    }else{
      const previous=this.focusBeforeDialog?.deref();
      this.focusedDialog=null;this.focusBeforeDialog=null;
      // The originating tab/menu button may have been destroyed by the action.
      // Restore to a live, stable tab control rather than retaining the removed subtree.
      const fallback=document.querySelector<HTMLElement>('.open-tab-select[aria-selected="true"]');
      const target=previous?.isConnected?previous:fallback;
      if(target?.isConnected)target.focus({preventScroll:true});
    }
  }

  constructor() {
    const savedLayout=readSidebarPreferences(typeof localStorage==='undefined'?null:localStorage);
    this.sidebarWidth=clampSidebarWidth(savedLayout.width,typeof window==='undefined'?1440:window.innerWidth);
    this.sidebarCollapsed=savedLayout.collapsed;
    this.collapsedCollectionIds=new Set(savedLayout.collapsedCollectionIds);
    this.vaultLocked=this.isDesktop;
    this.vaultStarting=this.isDesktop;
    const state=this.isDesktop ? {workspace:initialWorkspace(),warning:'',blocked:false} : loadWorkspace();
    this.workspace=state.workspace;this.warning=state.warning;
    this.workspaceLoadBlocked=state.blocked===true;
    const first=this.workspace.collections.flatMap(c=>c.requests)[0];
    this.draft=first?copyRequest(first):freshRequest();
    this.activeRequestId=first?.id??null;
    this.activeCollectionId=first?.collectionId??null;
    if(!this.isDesktop)this.restoreRequestTabs();
    if(this.isDesktop){
      void this.initializeDesktop();
      void this.checkUpdates(true);
    }
  }
  ngOnDestroy():void {sessionAttachments.clear();this.closeCurlDialog();this.scope.close();this.persistence.close();this.dialogs.dispose();this.controller?.abort();this.controller=null;this.tabStore.dispose();if(this.notificationTimer)clearTimeout(this.notificationTimer);this.notificationTimer=null;this.isResizingSidebar=false;this.lastBackgroundFocus=null;this.focusBeforeDialog=null;this.focusedDialog=null;this.vaultPassphrase='';this.newVaultPassphrase='';this.secureWorkspace=null;}
  private openWorkspace(workspace:Workspace, vault:SecureWorkspace|SystemWorkspace, mode:'system'|'password'):void {
    if(this.scope.closed)return;
    this.secureWorkspace=vault;
    this.workspace=workspace;
    const first=workspace.collections.flatMap(c=>c.requests)[0];
    this.draft=first?copyRequest(first):freshRequest();
    this.activeRequestId=first?.id??null;
    this.activeCollectionId=first?.collectionId??null;
    this.vaultPassphrase='';
    this.vaultMode=mode;
    this.vaultLocked=false;
    this.vaultError='';
    this.restoreRequestTabs();
  }
  private async initializeDesktop():Promise<void> {
    try {
      const opened=await SystemWorkspace.openOrCreate();
      if(this.scope.closed)return;
      if(opened) {
        this.openWorkspace(opened.workspace,opened.vault,'system');
        if(opened.migrated)this.inform('Previous workspace was safely migrated to Windows-protected storage.');
      }
      // null means either non-Windows desktop or an existing v0.1.2 password vault.
      // Do not overwrite that vault: the user must enter the existing passphrase once.
    } catch(error:unknown) {
      if(!this.scope.closed){this.vaultFatal=true;this.vaultError=describeVaultError(error);}
    } finally { if(!this.scope.closed)this.vaultStarting=false; }
  }
  async unlockVault():Promise<void> {
    if (this.scope.closed || !this.isDesktop || this.vaultWorking || this.vaultStarting || this.vaultFatal)return;
    this.vaultError='';this.vaultWorking=true;
    try {
      const opened=await SecureWorkspace.unlock(this.vaultPassphrase);
      if(this.scope.closed)return;
      if(await SystemWorkspace.supported() && !await invoke<boolean>('password_mode_enabled')) {
        // Migration is additive and verified. The v0.1.2 encrypted file remains
        // untouched as a private recovery snapshot; Windows-protected storage
        // becomes canonical on the next launch.
        if(this.scope.closed)return;
        const system=await SystemWorkspace.create(opened.workspace);
        this.openWorkspace(opened.workspace,system,'system');
        this.inform('Workspace unlocked and migrated. Future Windows starts need no app password.');
      } else {
        // A crash after marker commit may leave the old DPAPI copy. Clean it only after successful unlock.
        const cleaned=!(await SystemWorkspace.supported()) || await cleanupPasswordlessCopy(()=>invoke<boolean>('protected_workspace_exists'),()=>invoke<void>('remove_protected_workspace'));
        this.openWorkspace(opened.workspace,opened.vault,'password');
        if(!cleaned)this.requireProtectionCleanup();
        else if(opened.migrated)this.inform('Previous workspace was securely migrated.');
      }
    }catch(error:unknown){if(!this.scope.closed)this.vaultError=describeVaultError(error);}
    finally{if(!this.scope.closed)this.vaultWorking=false;}
  }
  private requireProtectionCleanup():void{
    this.requireStorageRecovery();
    this.scope.publish(()=>{this.securityError='Passphrase mode is active, but the previous passwordless copy could not be removed. Close the app and check storage permissions before using sensitive data.';this.recoveryWarning=this.securityError+' Further saves are blocked until restart.';this.newVaultPassphrase='';});
  }
  async enablePassphrase():Promise<void> {
    if(this.scope.closed || this.storageRecoveryRequired || !this.isDesktop || this.vaultLocked || this.securityWorking || this.newVaultPassphrase.length<12)return;
    this.securityError='';this.securityWorking=true;
    try {
      if(!await this.persistence.flush())throw new Error('Workspace save failed before protection change.');
      await this.secureWorkspace?.flush();
      if(this.scope.closed)return;
      const result=await transitionProtection(true,{
        prepare:()=>SecureWorkspace.createWithPassphrase(this.newVaultPassphrase,this.workspace),
        readMode:()=>invoke<boolean>('password_mode_enabled'),
        writeMode:enabled=>invoke<void>('set_password_mode',{enabled}),
        committed:vault=>this.scope.publish(()=>{this.secureWorkspace=vault;this.vaultMode='password';}),
        cleanup:()=>invoke<void>('remove_protected_workspace')
      });
      if(result==='cleanup-required'){this.requireProtectionCleanup();return;}
      if(this.scope.closed)return;
      this.vaultMode='password';
      this.newVaultPassphrase='';
      this.showSecurityDialog=false;
      this.inform('Passphrase protection enabled. It will be required at the next start.');
    }catch(error:unknown){if(error instanceof UncertainCommitError)this.requireStorageRecovery();if(!this.scope.closed)this.securityError=describeVaultError(error);}
    finally{if(!this.scope.closed)this.securityWorking=false;}
  }
  async disablePassphrase():Promise<void> {
    if(this.scope.closed || this.storageRecoveryRequired || !this.isDesktop || this.vaultLocked || this.securityWorking)return;
    this.securityError='';this.securityWorking=true;
    try {
      if(!await this.persistence.flush())throw new Error('Workspace save failed before protection change.');
      await this.secureWorkspace?.flush();
      if(this.scope.closed)return;
      if(!await SystemWorkspace.supported())throw new Error('Windows protection unavailable.');
      if(this.scope.closed)return;
      // Keep password mode canonical until the new DPAPI copy is verified.
      await transitionProtection(false,{
        prepare:()=>SystemWorkspace.create(this.workspace),
        readMode:()=>invoke<boolean>('password_mode_enabled'),
        writeMode:enabled=>invoke<void>('set_password_mode',{enabled}),
        committed:vault=>this.scope.publish(()=>{this.secureWorkspace=vault;this.vaultMode='system';})
      });
      if(this.scope.closed)return;
      this.showSecurityDialog=false;
      this.inform('Passwordless Windows-protected storage enabled.');
    }catch(error:unknown){if(error instanceof UncertainCommitError)this.requireStorageRecovery();if(!this.scope.closed)this.securityError=describeVaultError(error);}
    finally{if(!this.scope.closed)this.securityWorking=false;}
  }
  openHelp():void { this.showMenu=false;this.showHelp=true; }
  async openProjectLink(event:MouseEvent,url:string):Promise<void> {
    if(!this.isDesktop)return;
    event.preventDefault();
    try{await invoke('open_project_link',{url});}
    catch{this.inform('Could not open your browser. Copy the GitHub URL from the Help page.');}
  }
  async checkUpdates(silent=false):Promise<void> {
    if(this.checkingUpdates||this.scope.closed)return;
    if(!silent)this.closePopup();this.checkingUpdates=true;this.updateCheckError='';
    try {
      const status=await checkForUpdates(this.version,this.scope.signal);
      if(this.scope.closed)return;
      this.updateStatus=status;
      this.updateInfo=this.updateStatus.updateAvailable
        ? 'Update available: '+this.updateStatus.latestVersion
        : this.updateStatus.latestVersion
          ? 'No newer stable version found. Latest stable: '+this.updateStatus.latestVersion
          : 'No stable release has been published yet.';
    }catch{
      if(this.scope.closed)return;
      this.updateCheckError='Could not reach GitHub Releases. Check your network and retry.';
      if(!silent)this.updateInfo=this.updateCheckError;
    }finally{this.scope.publish(()=>{this.checkingUpdates=false;});}
  }
  get activeEnvironment():Environment|undefined {return this.workspace.environments.find(x=>x.id===this.workspace.selectedEnvironmentId);}
  get activeCollection():Collection|undefined {return this.activeCollectionId?this.savedIndex().collections.get(this.activeCollectionId):undefined;}
  get totalRequests():number {return this.savedIndex().requestList.length;}
  get isSaved():boolean{return !!this.activeRequestId;}
  get requestTitle():string{return this.draft.name || 'Untitled request';}
  get navigationItems():NavigationItem[] {
    return this.navigation();
  }
  isFolderExpanded(id:string):boolean{return !!this.filter.trim() || !this.collapsedFolderIds.has(id);}
  toggleFolder(id:string):void {
    if(this.collapsedFolderIds.has(id))this.collapsedFolderIds.delete(id);
    else this.collapsedFolderIds.add(id);
    this.folderRevision.update(v=>v+1);
  }
  createFolder():Promise<void>{return this.mutateWorkspace(()=>this.createFolderInternal());}
  private async createFolderInternal():Promise<void> {
    if(this.vaultLocked)return;
    const raw=await this.promptOwned('Folder path (for example: Team / Orders)', '');
    if(raw===null||this.scope.closed)return;
    const path=raw.split('/').map(x=>x.trim()).filter(Boolean);
    if(!path.length){this.inform('Enter a folder name.');return;}
    const original=this.workspace.folders;
    try{
      const next=ensureFolderPath(original??[],path);
      if(next.folders.length===(original?.length??0)){this.inform('Folder already exists.');return;}
      this.workspace.folders=next.folders;this.structureChanged();
      if(!await this.persist()){this.workspace.folders=original;this.structureChanged();this.scope.publish(()=>{this.error='Could not save folder; workspace was kept unchanged.';});return;}
      this.inform('Folder created');
    }catch(e){this.scope.publish(()=>{this.error=e instanceof Error?e.message:'Invalid folder name.';});}
  }
  moveCollectionToFolder(collection:Collection):Promise<void>{return this.mutateWorkspace(()=>this.moveCollectionToFolderInternal(collection));}
  private async moveCollectionToFolderInternal(collection:Collection):Promise<void> {
    if(this.vaultLocked || this.running)return;
    const current=folderBreadcrumb(this.workspace.folders??[],collection.folderId);
    const raw=await this.promptOwned('Move Collection to folder path (blank = root)',current);
    if(raw===null||this.scope.closed)return;
    const path=raw.split('/').map(x=>x.trim()).filter(Boolean);
    const originalFolders=this.workspace.folders;
    const originalId=collection.folderId;
    try{
      const next=ensureFolderPath(originalFolders??[],path);
      collection.folderId=next.id;
      this.workspace.folders=next.folders;this.structureChanged();
      if(!await this.persist()){
        collection.folderId=originalId;this.workspace.folders=originalFolders;this.structureChanged();
        this.scope.publish(()=>{this.error='Could not move Collection. Original location was restored.';});return;
      }
      this.inform('Collection moved');
    }catch(e){this.scope.publish(()=>{this.error=e instanceof Error?e.message:'Invalid folder path.';});}
  }
  deleteFolder(folder:Folder):Promise<void>{return this.mutateWorkspace(()=>this.deleteFolderInternal(folder));}
  private async deleteFolderInternal(folder:Folder):Promise<void> {
    if(this.vaultLocked || this.running)return;
    if(!await this.confirmOwned('Remove folder "'+folder.name+'"? Collections and subfolders will move up one level; no requests will be deleted.') || this.scope.closed)return;
    const original=this.workspace.folders??[];
    const collectionIds=this.workspace.collections.map(c=>c.folderId);
    this.workspace.folders=original.filter(f=>f.id!==folder.id).map(f=>f.parentId===folder.id?{...f,parentId:folder.parentId}:f);
    for(const collection of this.workspace.collections)if(collection.folderId===folder.id)collection.folderId=folder.parentId;
    this.structureChanged();
    if(!await this.persist()){
      this.workspace.folders=original;
      this.workspace.collections.forEach((c,i)=>{c.folderId=collectionIds[i]});this.structureChanged();
      this.scope.publish(()=>{this.error='Could not remove folder; saved data was restored.';});return;
    }
    if(this.scope.closed)return;
    this.collapsedFolderIds.delete(folder.id);this.folderRevision.update(v=>v+1);
    this.inform('Folder removed, requests preserved');
  }

  get activeRequestTab():OpenRequestTab|undefined { return this.tabStore.active; }
  isTabDirty(tab:OpenRequestTab):boolean {
    const saved=tab.savedId?this.savedIndex().requests.get(tab.savedId)??null:null;
    const destination=tab.key===this.activeTabKey?this.activeCollectionId:tab.collectionId;
    return requestIsDirty(tab.draft,saved,destination);
  }
  private newTab(draft:RequestDraft,savedId:string|null,collectionId:string|null):OpenRequestTab {
    return createRequestTab(draft,savedId,collectionId);
  }
  private savedTabPreferences():{requestIds:string[];activeRequestId:string|null} {
    // The active editor may have just been saved before its tab.savedId was
    // synchronized; use the current activeRequestId to avoid losing that tab.
    const ids=this.requestTabs.map(t=>t.key===this.activeTabKey?this.activeRequestId:t.savedId)
      .filter((id):id is string=>!!id && this.savedIndex().requests.has(id));
    const distinct=[...new Set(ids)].slice(0,MAX_EDITOR_TABS);
    const active=this.activeRequestId && distinct.includes(this.activeRequestId)?this.activeRequestId:null;
    return {requestIds:distinct,activeRequestId:active};
  }
  private rememberOpenRequestTabs():void {
    const preferences=this.savedTabPreferences();
    if(this.isDesktop){
      // localStorage is not reliably flushed by WebView2 during native shutdown.
      // Persist IDs only inside the Windows-protected workspace instead.
      if(this.vaultLocked || !this.secureWorkspace)return;
      this.workspace.openTabState=preferences;
      this.requestAutosave();
    } else {
      writeTabPreferences(typeof localStorage==='undefined'?null:localStorage,preferences);
    }
  }
  private showRequestTab(tab:OpenRequestTab):void {this.tabStore.select(tab);}
  private restoreRequestTabs():void {
    const prefs=this.isDesktop && this.workspace.openTabState
      ? this.workspace.openTabState
      : readTabPreferences(typeof localStorage==='undefined'?null:localStorage);
    const ids=resolveSavedTabIds(this.workspace,prefs);
    this.tabStore.clearResponses();
    this.requestTabs=ids.map(id=>{
      const saved=this.savedIndex().requests.get(id)!;
      return this.newTab(saved,id,saved.collectionId);
    });
    if(!this.requestTabs.length){
      const first=this.workspace.collections.flatMap(c=>c.requests)[0];
      this.requestTabs.push(first?this.newTab(first,first.id,first.collectionId):
        this.newTab(freshRequest(),null,this.workspace.collections[0]?.id??null));
    }
    const selected=this.requestTabs.find(t=>t.savedId===prefs.activeRequestId)??this.requestTabs[0];
    this.showRequestTab(selected);
    this.rememberOpenRequestTabs();
  }
  switchRequestTab(key:string):void {
    if(this.activeTabKey===key)return;
    if(this.running){this.inform('Cancel or finish the current request before switching tabs.');return;}
    if(this.workspaceBusy || this.dialogs.request || this.pendingCloseTabKey){this.inform('Finish the current operation before switching tabs.');return;}
    const tab=this.requestTabs.find(t=>t.key===key);
    if(!tab)return;
    this.showRequestTab(tab);
    this.rememberOpenRequestTabs();
  }
  private openDraftTab(draft:RequestDraft,savedId:string|null,collectionId:string|null):void {
    if(this.running || this.workspaceBusy || this.dialogs.request || this.pendingCloseTabKey){this.inform('Finish the current operation before opening another tab.');return;}
    if(this.requestTabs.length>=MAX_EDITOR_TABS){this.inform('Close a tab before opening another (12 tab limit).');return;}
    const tab=this.newTab(draft,savedId,collectionId);
    this.requestTabs.push(tab);
    this.showRequestTab(tab);
    this.sidebarTab='collections';
    this.showMenu=false;
    this.rememberOpenRequestTabs();
  }
  requestCloseTab(key:string):void {
    if(this.running || this.workspaceBusy || this.dialogs.request || this.pendingCloseTabKey){this.inform('Finish the current operation before closing a tab.');return;}
    const tab=this.requestTabs.find(t=>t.key===key);
    if(!tab)return;
    if(this.isTabDirty(tab)){this.pendingCloseTabKey=key;return;}
    this.removeRequestTab(key);
  }
  private removeRequestTab(key:string):void {
    const index=this.requestTabs.findIndex(t=>t.key===key);
    if(index<0)return;
    const wasActive=this.activeTabKey===key;
    if(!this.requestTabs[index].savedId)sessionAttachments.removeRequest(this.requestTabs[index].draft.id);
    this.tabStore.clearResponse(this.requestTabs[index]);
    this.requestTabs.splice(index,1);
    if(!this.requestTabs.length){
      const first=this.workspace.collections.flatMap(c=>c.requests)[0];
      this.requestTabs.push(first?this.newTab(first,first.id,first.collectionId):
        this.newTab(freshRequest(),null,this.workspace.collections[0]?.id??null));
    }
    if(wasActive)this.showRequestTab(this.requestTabs[Math.min(index,this.requestTabs.length-1)]);
    this.pendingCloseTabKey=null;
    this.rememberOpenRequestTabs();
  }
  async resolveCloseTab(choice:'save'|'discard'|'cancel'):Promise<void> {
    if(this.closingTab || this.savingRequest)return;
    const key=this.pendingCloseTabKey;
    if(!key || choice==='cancel'){this.pendingCloseTabKey=null;return;}
    if(choice==='discard'){this.removeRequestTab(key);return;}
    const tab=this.requestTabs.find(t=>t.key===key);
    if(!tab || this.running || this.workspaceBusy)return;
    this.closingTab=true;
    try{
      this.showRequestTab(tab);
      if(await this.saveTab(tab) && !this.scope.closed && !this.isTabDirty(tab))this.removeRequestTab(key);
    }finally{this.scope.publish(()=>{this.closingTab=false;});}
  }
  onCollectionSelection(id:string|null):void {
    if(!this.savingRequest && !this.closingTab)this.activeCollectionId=id;
  }
  async renameCurrentRequest():Promise<void> {
    if(this.backgroundBlocked || this.running)return;
    const tab=this.tabStore.current;
    const name=await this.promptOwned('Request name',tab.draft.name);
    if(name===null || this.scope.closed || !this.requestTabs.includes(tab))return;
    const trimmed=name.trim();
    if(!trimmed){this.inform('Request name cannot be empty.');return;}
    tab.draft.name=trimmed.slice(0,160);
  }
  @HostListener('window:beforeunload',['$event'])
  protectUnsavedTabs(event:BeforeUnloadEvent):void {
    if(this.storageRecoveryRequired || this.persistence.pending || this.securityWorking || this.requestTabs.some(t=>this.isTabDirty(t)) || (this.showScenarioDialog && this.scenarioBuilder?.scenarioHasUnsavedChanges())){
      event.preventDefault();
      event.returnValue='';
    }
  }

  /** UI state never enters encrypted Workspace JSON or its backups. */
  private rememberLayout():void {
    writeSidebarPreferences(typeof localStorage==='undefined'?null:localStorage,{
      width:this.sidebarWidth,collapsed:this.sidebarCollapsed,
      collapsedCollectionIds:[...this.collapsedCollectionIds]
    });
  }
  private setSidebarCollapsed(collapsed:boolean):void {
    if(this.sidebarCollapsed===collapsed)return;
    if(collapsed){
      const scroll=document.querySelector<HTMLElement>('.sidebar-scroll');
      this.sidebarScrollBeforeCollapse=scroll?.scrollTop??0;
      this.restoreSidebarScroll=false;
      // A focused descendant is about to be destroyed. Keep keyboard focus on
      // the persistent rail control, not on a detached navigation element.
      if(scroll?.contains(document.activeElement))
        document.querySelector<HTMLElement>('.sidebar-toggle')?.focus({preventScroll:true});
    }else this.restoreSidebarScroll=true;
    this.sidebarCollapsed=collapsed;
  }
  toggleSidebar():void { this.setSidebarCollapsed(!this.sidebarCollapsed);this.rememberLayout(); }
  setSidebarTab(tab:'collections'|'history'|'scenarios'):void {
    if(this.sidebarCollapsed&&this.sidebarTab!==tab)this.sidebarScrollBeforeCollapse=0;
    this.sidebarTab=tab;
    this.setSidebarCollapsed(false);
    this.rememberLayout();
  }
  isCollectionExpanded(id:string):boolean { return !!this.filter.trim() || !this.collapsedCollectionIds.has(id); }
  toggleCollection(id:string):void {
    if(this.collapsedCollectionIds.has(id))this.collapsedCollectionIds.delete(id);
    else this.collapsedCollectionIds.add(id);
    this.rememberLayout();
  }
  setAllCollectionsExpanded(expanded:boolean):void {
    this.collapsedCollectionIds=expanded?new Set<string>():new Set(this.workspace.collections.map(c=>c.id));
    this.rememberLayout();
  }
  beginSidebarResize(event:PointerEvent):void {
    if(event.button!==0 || this.sidebarCollapsed || (typeof window!=='undefined' && window.innerWidth<=760))return;
    this.isResizingSidebar=true;
    event.preventDefault();
  }
  @HostListener('document:pointermove',['$event'])
  onSidebarPointerMove(event:PointerEvent):void {
    if(!this.isResizingSidebar)return;
    this.sidebarWidth=clampSidebarWidth(event.clientX,window.innerWidth);
    event.preventDefault();
  }
  @HostListener('document:pointerup')
  @HostListener('document:pointercancel')
  endSidebarResize():void { if(!this.isResizingSidebar)return;this.isResizingSidebar=false;this.rememberLayout(); }
  resizeSidebarFromKeyboard(event:KeyboardEvent):void {
    const keys=['ArrowLeft','ArrowRight','Home','End'];
    if(!keys.includes(event.key))return;
    event.preventDefault();
    this.setSidebarCollapsed(false);
    if(event.key==='Home')this.sidebarWidth=228;
    else if(event.key==='End')this.sidebarWidth=480;
    else this.sidebarWidth+=event.key==='ArrowRight'?20:-20;
    this.sidebarWidth=clampSidebarWidth(this.sidebarWidth,window.innerWidth);
    this.rememberLayout();
  }
  @HostListener('window:resize')
  onWindowResize():void { if(typeof window!=='undefined')this.sidebarWidth=clampSidebarWidth(this.sidebarWidth,window.innerWidth); }
  trackId(_index:number,item:{id:string}):string{return item.id;}
  toggleWorkspaceMenu():void{if(!this.backgroundBlocked)this.showMenu=!this.showMenu;}
  closePopup():void{this.showMenu=false;}
  inform(text:string):void {if(this.scope.closed)return;this.notice=text;if(this.notificationTimer)clearTimeout(this.notificationTimer);this.notificationTimer=setTimeout(()=>{this.notificationTimer=null;if(!this.scope.closed)this.notice='';},2800);}
  private requestAutosave():void{
    if(this.storageRecoveryRequired)return;
    if(this.isDesktop)this.persistence.request();else void this.writeWorkspace('autosave');
  }
  persist():Promise<boolean>{if(this.storageRecoveryRequired)return Promise.resolve(false);return this.isDesktop?this.persistence.commit(()=>this.writeWorkspace('exact')):this.writeWorkspace('exact');}
  private async writeWorkspace(mode:PersistenceMode):Promise<boolean> {
    if(this.scope.closed||this.storageRecoveryRequired)return false;
    if(this.workspaceLoadBlocked){
      this.warning='Previous workspace could not be read and was preserved. Restore a valid API Studio backup explicitly before saving.';
      return false;
    }
    try{parseWorkspace(this.workspace);}
    catch(error){
      this.warning='Workspace validation failed. Nothing was saved. '+(error instanceof Error?error.message:'Invalid workspace.');
      return false;
    }
    if (this.isDesktop) {
      if (this.vaultLocked || !this.secureWorkspace) return false;
      // Snapshot active editor IDs at every committed write, including Save
      // Request, before the tab.savedId catches up. No drafts are stored here.
      this.workspace.openTabState=this.savedTabPreferences();
      try {
        await this.secureWorkspace.save(this.workspace,mode);
        this.scope.publish(()=>{this.warning='';});
        return true;
      } catch(error) {
        if(error instanceof UncertainCommitError){this.requireStorageRecovery();return false;}
        this.scope.publish(()=>{this.warning='Encrypted workspace save failed. Your latest changes may not be stored. Export a private backup before closing.';});
        return false;
      }
    }
    const err=saveWorkspace(this.workspace);
    this.warning=err;
    return !err;
  }

  createScenario():void {
    if(this.vaultLocked || this.running || this.showScenarioDialog || this.dialogs.request)return;
    try{this.openScenario(newScenario(this.workspace));}catch(error){this.inform(error instanceof Error?error.message:'Cannot create scenario.');}
  }
  openScenario(definition:ScenarioDefinition):void {
    if(this.vaultLocked || this.running || this.showScenarioDialog || this.dialogs.request)return;
    this.scenarioDefinition=definition;
    this.showScenarioDialog=true;this.showMenu=false;this.setSidebarTab('scenarios');
  }
  closeScenarioEditor():void {this.showScenarioDialog=false;this.scenarioDefinition=null;}
  readonly persistScenarioWorkspace=()=>this.persist();
  deleteScenario(definition:ScenarioDefinition):Promise<void>{return this.mutateWorkspace(()=>this.deleteScenarioInternal(definition));}
  private async deleteScenarioInternal(definition:ScenarioDefinition):Promise<void> {
    if(this.showScenarioDialog || this.running || this.vaultLocked)return;
    if(!await this.confirmOwned('Delete scenario "'+definition.name+'"? Saved requests are preserved.') || this.scope.closed)return;
    const next=(this.workspace.scenarios??[]).filter(item=>item.id!==definition.id);
    if(!await persistScenarioChange(this.workspace,next,this.persistScenarioWorkspace)){
      this.inform('Could not delete scenario. Previous workspace preserved.');
      return;
    }
    this.inform('Scenario removed');
  }

  newRequest():void {this.openDraftTab(freshRequest(),null,this.workspace.collections[0]?.id??null);}
  selectRequest(item:RequestDraft):void {
    const existing=this.requestTabs.find(t=>t.savedId===item.id);
    if(existing){this.switchRequestTab(existing.key);this.sidebarTab='collections';this.closePopup();return;}
    this.openDraftTab(item,item.id,item.collectionId);
  }
  selectHistory(item:HistoryEntry):void {
    const draft=copyRequest(item.request);
    draft.id=makeId();draft.collectionId=null;
    this.openDraftTab(draft,null,this.workspace.collections[0]?.id??null);
    this.inform('History request loaded. Save it to a collection if needed.');
  }
  createCollection():Promise<void>{return this.mutateWorkspace(()=>this.createCollectionInternal());}
  private async createCollectionInternal():Promise<void> {
    const name=this.newCollectionName.trim();if(!name)return;
    if(this.workspace.collections.length>=MAX_COLLECTIONS){this.inform('Workspace limit reached (150 collections).');return;}
    const collection:Collection={id:makeId(),name,requests:[]};
    const previous=this.workspace.collections;const tab=this.tabStore.current;const previousDestination=tab.collectionId;
    this.workspace.collections=[...previous,collection];this.structureChanged();tab.collectionId=collection.id;
    if(!await this.persist()){this.workspace.collections=previous;this.structureChanged();tab.collectionId=previousDestination;return;}
    if(this.scope.closed)return;
    this.collapsedCollectionIds.delete(collection.id);this.newCollectionName='';this.showCreateCollection=false;this.inform('Collection created');
  }
  private async commitCollectionChange(next:Collection[],keepTab:(tab:OpenRequestTab)=>boolean):Promise<boolean>{
    const previous=this.workspace.collections,previousTabs=this.requestTabs,previousActive=this.tabStore.current;
    const previousPreferences=this.workspace.openTabState;
    this.workspace.collections=next;this.structureChanged();
    this.requestTabs=previousTabs.filter(keepTab);
    if(!this.requestTabs.length){
      const first=next.flatMap(c=>c.requests)[0];
      this.requestTabs.push(first?this.newTab(first,first.id,first.collectionId):this.newTab(freshRequest(),null,next[0]?.id??null));
    }
    if(!this.requestTabs.some(t=>t.key===this.activeTabKey))this.showRequestTab(this.requestTabs[0]);
    const persisted=await this.persist();
    if(this.scope.closed){
      for(const tab of previousTabs){tab.response=null;tab.responseNotice='';}
      if(!persisted){this.workspace.collections=previous;this.structureChanged();if(previousPreferences===undefined)delete this.workspace.openTabState;else this.workspace.openTabState=previousPreferences;}
      return false;
    }
    if(!persisted){
      this.workspace.collections=previous;this.structureChanged();this.requestTabs=previousTabs;this.showRequestTab(previousActive);
      if(previousPreferences===undefined)delete this.workspace.openTabState;else this.workspace.openTabState=previousPreferences;
      return false;
    }
    for(const tab of previousTabs)if(!this.requestTabs.includes(tab)){sessionAttachments.removeRequest(tab.draft.id);tab.response=null;tab.responseNotice='';}
    const remaining=new Set(next.flatMap(c=>c.requests.map(r=>r.id)));
    for(const c of previous)for(const r of c.requests)if(!remaining.has(r.id))sessionAttachments.removeRequest(r.id);
    if(!this.isDesktop)this.rememberOpenRequestTabs();
    return true;
  }
  deleteCollection(collection:Collection):Promise<void>{return this.mutateWorkspace(()=>this.deleteCollectionInternal(collection));}
  private async deleteCollectionInternal(collection:Collection):Promise<void> {
    if(this.running){this.inform('Finish the running request first.');return;}
    if(!await this.confirmOwned(`Delete "${collection.name}" and all ${collection.requests.length} saved requests? Unsaved tabs in this Collection will also be discarded.`) || this.scope.closed)return;
    const removedIds=new Set(collection.requests.map(r=>r.id));
    if(!await this.commitCollectionChange(this.workspace.collections.filter(c=>c.id!==collection.id),
      t=>t.collectionId!==collection.id && (!t.savedId || !removedIds.has(t.savedId))))return;
    if(this.scope.closed)return;
    this.collapsedCollectionIds.delete(collection.id);this.rememberLayout();
    this.inform('Collection removed');
  }
  async saveRequest():Promise<void> {
    if(this.storageRecoveryRequired || this.backgroundBlocked || this.running)return;
    await this.saveTab(this.tabStore.current);
  }
  private async saveTab(tab:OpenRequestTab):Promise<boolean>{
    if(this.storageRecoveryRequired || this.savingRequest || this.running || this.vaultLocked || !this.requestTabs.includes(tab))return false;
    this.savingRequest=true;
    try{return await this.commitRequest(tab);}finally{this.scope.publish(()=>{this.savingRequest=false;});}
  }
  private async commitRequest(tab:OpenRequestTab):Promise<boolean> {
    if(!tab.draft.url.trim()){tab.error='Enter a request URL before saving.';return false;}
    const destination=this.workspace.collections.find(c=>c.id===tab.collectionId)??this.workspace.collections[0];
    if(!destination){this.showCreateCollection=true;this.inform('Create a collection before saving.');return false;}
    const previousCollections=this.workspace.collections.map(c=>({id:c.id,requests:c.requests.slice()}));
    const previousDraft=tab.draft;
    const previousRequestId=tab.savedId;
    const previousDestinationId=tab.collectionId;
    const copy=copyRequest(tab.draft);copy.collectionId=destination.id;
    const previouslySaved=tab.savedId?this.savedIndex().requests.get(tab.savedId):undefined;
    if(!previouslySaved && this.totalRequests>=MAX_REQUESTS){tab.error='Workspace limit reached (2,000 saved requests).';return false;}
    if(previouslySaved){
      this.workspace.collections.forEach(c=>c.requests=c.requests.filter(r=>r.id!==previouslySaved.id));
      copy.id=previouslySaved.id;
    }else copy.id=makeId();
    destination.requests.push(copy);this.structureChanged();tab.draft=copyRequest(copy);
    tab.savedId=copy.id;tab.collectionId=destination.id;
    if(!await this.persist()){
      for(const previous of previousCollections){
        const collection=this.workspace.collections.find(c=>c.id===previous.id);
        if(collection)collection.requests=previous.requests;
      }
      this.structureChanged();
      tab.draft=previousDraft;tab.savedId=previousRequestId;tab.collectionId=previousDestinationId;
      this.scope.publish(()=>{tab.error='Could not save the request. Your unsaved edits remain open; check the workspace warning and retry.';});
      return false;
    }
    if(this.scope.closed)return false;
    if(previousDraft.id!==copy.id)sessionAttachments.rekeyRequest(previousDraft.id,copy.id);
    if(!this.isDesktop)this.rememberOpenRequestTabs();
    tab.error='';this.inform('Request saved');return true;
  }
  duplicateRequest():void {
    const copy=copyRequest(this.draft);
    delete copy.skipTlsVerification; // A new request must explicitly opt out.
    copy.id=makeId();copy.name=`${copy.name} copy`;
    this.openDraftTab(copy,null,this.activeCollectionId);
    this.inform('Save this copy to a collection');
  }
  deleteRequest():Promise<void>{return this.mutateWorkspace(()=>this.deleteRequestInternal());}
  private async deleteRequestInternal():Promise<void> {
    if(this.running){this.inform('Finish the running request first.');return;}
    if(!this.activeRequestId || !await this.confirmOwned('Delete this saved request? Unsaved edits to this request will also be discarded.') || this.scope.closed)return;
    const deleted=this.activeRequestId;
    if(await this.commitCollectionChange(this.workspace.collections.map(c=>({...c,requests:c.requests.filter(r=>r.id!==deleted)})),
      t=>t.savedId!==deleted))this.inform('Request deleted');
  }
  createRow(items:KeyValue[]):void {if(!addEditableRow(items))this.inform('Row limit reached (200).');}
  removeRow(items:KeyValue[],id:string):void {removeEditableRow(items,id);}
  createEnvironment():Promise<void>{return this.mutateWorkspace(()=>this.createEnvironmentInternal());}
  private async createEnvironmentInternal():Promise<void> {
    if(this.workspace.environments.length>=MAX_ENVIRONMENTS){this.inform('Workspace limit reached (80 environments).');return;}
    const environment:Environment={id:makeId(),name:'New environment',variables:[row('baseUrl','http://localhost:3000')]};
    const previous=this.workspace.environments,selected=this.workspace.selectedEnvironmentId;
    this.workspace.environments=[...previous,environment];this.workspace.selectedEnvironmentId=environment.id;
    if(!await this.persist()){this.workspace.environments=previous;this.workspace.selectedEnvironmentId=selected;}
  }
  removeEnvironment(id:string):Promise<void>{return this.mutateWorkspace(()=>this.removeEnvironmentInternal(id));}
  private async removeEnvironmentInternal(id:string):Promise<void> {
    if(!await this.confirmOwned('Delete this environment?') || this.scope.closed)return;
    const previous=this.workspace.environments,selected=this.workspace.selectedEnvironmentId;
    this.workspace.environments=previous.filter(e=>e.id!==id);if(selected===id)this.workspace.selectedEnvironmentId=null;
    if(!await this.persist()){this.workspace.environments=previous;this.workspace.selectedEnvironmentId=selected;}
  }
  changeEnvironment(id:string):void {if(this.storageRecoveryRequired||this.workspaceBusy||this.dialogs.request)return;this.workspace.selectedEnvironmentId=id||null;this.requestAutosave();}
  updateEnvironmentField<T extends object,K extends keyof T>(target:T,key:K,value:T[K]):void {
    if(this.storageRecoveryRequired||this.workspaceBusy||this.dialogs.request)return;
    target[key]=value;this.requestAutosave();
  }
  editEnvironmentRows(items:KeyValue[],id?:string):void {
    if(this.storageRecoveryRequired||this.workspaceBusy||this.dialogs.request)return;
    if(id)this.removeRow(items,id);else this.createRow(items);
    this.requestAutosave();
  }
  async finishEnvironmentEditing():Promise<void>{
    if(this.storageRecoveryRequired||this.workspaceBusy||this.dialogs.request)return;
    await this.mutateWorkspace(async()=>{if(await this.persist())this.scope.publish(()=>{this.showEnvironments=false;});});
  }
  toggleEnvironmentDialog():void{this.showEnvironments=!this.showEnvironments;this.showMenu=false;}
  async send():Promise<void> {
    if(this.scope.closed || this.backgroundBlocked || this.running)return;
    const sentDraft=copyRequest(this.draft);
    const origin=this.tabStore.current;
    this.error='';this.tabStore.clearResponse(origin);this.responseTab='body';this.responseMode='formatted';this.running=true;
    const {controller,release}=this.scope.operation();this.controller=controller;
    let sentCurl:CurlSource|null=null;
    try {
      const result=await executeRequest(sentDraft,this.activeEnvironment,{signal:controller.signal,attachments:sessionAttachments.snapshot(),onPrepared:(prepared,skipTls)=>{
        // Capture is optional, bounded and never changes send behavior.
        try{sentCurl=captureCurlSource(prepared,sentDraft.method,skipTls);}catch{sentCurl=null;}
      }});
      if(this.scope.closed)return;
      this.tabStore.setResponse(origin,result);
      origin.lastCurl=sentCurl;
      this.workspace.history=addHistory(this.workspace.history,sentDraft,result.status,result.durationMs);
      this.requestAutosave();
    }catch(err:unknown){
      if(this.scope.closed)return;
      const message=err instanceof Error?err.message:String(err);
      origin.error=controller.signal.aborted
        ? 'Request cancelled.'
        : (err instanceof RequestValidationError || err instanceof RequestTransportError)
          ? message : 'Request failed unexpectedly. Please check the request and try again.';
      this.workspace.history=addHistory(this.workspace.history,sentDraft,null,null);this.requestAutosave();
    }finally{release();this.scope.publish(()=>{this.running=false;this.controller=null;});}
  }
  cancelRequest():void {this.controller?.abort();}
  openProjectManager():void {
    if(this.vaultLocked || this.running || this.scenarioBusy || this.scenarioSaving || this.dialogs.request)return;
    this.showProjectDialog=true;this.closePopup();
  }
  async exportWorkspace():Promise<void> {
    if(this.backgroundBlocked)return;
    this.closePopup();
    const insecure=this.workspace.collections.some(c=>c.requests.some(r=>r.skipTlsVerification===true));
    if(!await this.confirmOwned('The backup may include passwords, tokens and API keys in saved requests and environments. Export to a private location?'+(insecure?' Warning: this private backup also preserves requests with SSL certificate verification disabled.':'')) || this.scope.closed)return;
    if(this.scope.closed)return;
    try{exportFile(()=>jsonPayload(this.workspace,'api-studio-workspace.json'));}
    catch(error){this.inform(error instanceof ExportPreparationError?'Could not prepare workspace backup. No workspace data changed.':'Could not start workspace download. No workspace data changed.');}
  }
  async importWorkspace(event:Event):Promise<void> {
    if(this.scope.closed || this.storageRecoveryRequired || this.running || this.workspaceBusy || this.vaultLocked || this.dialogs.request){this.inform('Finish the current operation before importing a workspace.');return;}
    const input=event.target as HTMLInputElement;
    const file=input.files?.[0];input.value='';
    if(!file)return;
    this.closePopup();
    if(file.size>8_000_000){this.error='Import file is too large (8 MB limit).';return;}
    this.importBusy=true;
    let importedRequest:RequestDraft|undefined;
    let restore=false;
    try {
      let json:unknown;
      try { const bytes=await readOwnedFile(file,8_000_000,this.scope.signal);if(this.scope.closed)return;json=JSON.parse(new TextDecoder().decode(bytes)); }
      catch { throw new Error('Invalid JSON file. Export a valid JSON collection from Postman or API Studio.'); }
      const result=parseImportedJson(json,this.workspace);
      const native=result.kind==='native';
      if(this.workspaceLoadBlocked && !native)throw new Error('Previous workspace could not be read and was preserved. Restore a valid API Studio backup before additive imports.');
      const prompt=native
        ? 'Replace ALL current collections, environments and history with this API Studio backup? Make an export first if needed.'
        : result.kind==='postman-collection'
          ? 'Add '+result.importedRequests+' Postman requests in '+result.importedCollections+' collections to your existing workspace? No existing collections or history will be removed. Imported JSON may contain secrets.'
          : 'Add this Postman environment to your existing workspace? The imported environment will become active. Imported JSON may contain secrets.';
      const original=this.workspace;
      const snapshot=JSON.stringify(original);
      const tlsWarning=native && result.workspace.collections.some(c=>c.requests.some(r=>r.skipTlsVerification===true))?' Warning: this backup contains requests with SSL certificate verification disabled. Continue only if you trust those test endpoints.':'';
      if(!await this.confirmOwned(prompt+tlsWarning,'Confirm workspace import','Confirm import','Cancel import') || this.scope.closed)return;
      if(this.vaultLocked || this.running || this.scenarioBusy || this.scenarioSaving || original!==this.workspace || snapshot!==JSON.stringify(this.workspace)){
        this.error='Workspace changed during import. Select the file again.';return;
      }
      const originallyBlocked=this.workspaceLoadBlocked;
      this.workspace=result.workspace;
      if(native)this.workspaceLoadBlocked=false;
      if(!(await this.persist())){
        this.workspace=original;
        this.workspaceLoadBlocked=originallyBlocked;
        this.scope.publish(()=>{this.error='Import was not saved. Existing workspace remains open; check storage permissions and retry.';});
        return;
      }
      if(this.scope.closed)return;
      importedRequest=this.workspace.collections.flatMap(c=>c.requests).find(x=>x.id===result.firstRequestId);
      restore=native;
      this.error='';
      this.warning=result.warnings.length ? 'Postman import limitations: '+result.warnings.join(' ') : '';
      this.inform(native?'Workspace restored':result.kind==='postman-environment'
        ? 'Postman environment added':'Postman collection imported ('+result.importedRequests+' requests)');
    }catch(err:unknown){
      this.scope.publish(()=>{this.error='Import failed: '+(err instanceof Error?err.message:'Unknown file format.');});
    }finally{this.scope.publish(()=>{this.importBusy=false;});}
    if(this.scope.closed)return;
    if(restore)this.restoreRequestTabs();
    if(importedRequest)this.selectRequest(importedRequest);
    else if(restore)this.newRequest();
  }
  clearHistory():Promise<void>{return this.mutateWorkspace(()=>this.clearHistoryInternal());}
  private async clearHistoryInternal():Promise<void> {
    if(!await this.confirmOwned('Clear request history? Saved collections will not be changed.') || this.scope.closed)return;
    const previous=this.workspace.history;this.workspace.history=[];
    if(!await this.persist())this.workspace.history=previous;
  }
  @HostListener('document:keydown',['$event']) onShortcut(event:KeyboardEvent):void {
    const dialog=(document.querySelector<HTMLElement>('.shared-dialog') ?? document.querySelector<HTMLElement>('section[aria-modal="true"]'));
    if(dialog || this.dialogs.request || this.workspaceBusy || this.showHelp || this.showEnvironments || this.showSecurityDialog || this.showScenarioDialog || this.showProjectDialog || this.curlDialog || this.pendingCloseTabKey){
      if(event.key==='Escape'){
        event.preventDefault();
        if(this.closingTab || this.savingRequest || this.securityWorking)return;
        if(this.dialogs.request){this.dialogs.cancel();return;}
        if(this.curlDialog){if(!this.curlCopying)this.closeCurlDialog();return;}
        this.showHelp=false;this.showEnvironments=false;this.pendingCloseTabKey=null;
        if(!this.securityWorking)this.showSecurityDialog=false;
        if(this.showScenarioDialog)void this.scenarioBuilder?.closeScenario();
        if(this.showProjectDialog)this.projectManager?.closeProjectManager();
        
      }else if(event.key==='Tab'){
        event.preventDefault();
        if(dialog){
          const controls=this.dialogControls(dialog);
          const index=controls.indexOf(document.activeElement as HTMLElement);
          const next=index<0?(event.shiftKey?controls.length-1:0):(index+(event.shiftKey?-1:1)+controls.length)%controls.length;
          (controls[next]??dialog).focus();
        }
      }else if((event.ctrlKey||event.metaKey) && ['enter','s','n','w'].includes(event.key.toLowerCase()))event.preventDefault();
      return;
    }
    if(this.vaultLocked || !(event.ctrlKey||event.metaKey))return;
    if(event.key==='Enter'){event.preventDefault();void this.send();}
    if(event.key.toLowerCase()==='s'){event.preventDefault();this.saveRequest();}
    if(event.key.toLowerCase()==='n'){event.preventDefault();this.newRequest();}
    if(event.key.toLowerCase()==='w'){event.preventDefault();this.requestCloseTab(this.activeTabKey);}
    if(event.key==='Tab'){
      event.preventDefault();
      const index=this.requestTabs.findIndex(t=>t.key===this.activeTabKey);
      const delta=event.shiftKey?-1:1;
      const next=(index+delta+this.requestTabs.length)%this.requestTabs.length;
      this.switchRequestTab(this.requestTabs[next].key);
    }
  }
  formatDate(value:string):string {const d=new Date(value);return Number.isNaN(d.getTime())?'':d.toLocaleString();}
  methodStyle(method:HttpMethod):string{return method.toLowerCase();}
}
