/** Review is bound to the exact document, never a reusable boolean permission. */
export class ProjectReview {
  private snapshot:string|null=null;
  approve(text:string):void {this.snapshot=text;}
  revoke():void {this.snapshot=null;}
  matches(text:string):boolean{return this.snapshot!==null && this.snapshot===text;}
}
