import {Component,inject} from '@angular/core';
import {DialogService} from './dialog.service';
@Component({selector:'app-shared-dialog',standalone:true,templateUrl:'./shared-dialog.component.html'})
export class SharedDialogComponent {
  readonly service=inject(DialogService);
}
