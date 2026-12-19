import {Injectable,OnDestroy} from '@angular/core';
import {DialogController} from '../../core/dialog-controller';
@Injectable()
export class DialogService extends DialogController implements OnDestroy {
  ngOnDestroy():void{this.dispose();}
}
