import {Component,Input} from '@angular/core';
import {ScenarioRunResult} from '../../core/scenario-runner';
@Component({selector:'app-scenario-report',standalone:true,templateUrl:'./scenario-report.component.html'})
export class ScenarioReportComponent {
 @Input({required:true}) report!:ScenarioRunResult;
 @Input({required:true}) label!:string;
 @Input() compact=false;
}
