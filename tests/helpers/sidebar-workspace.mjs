// Explicit deterministic fixture: initialWorkspace() can remain in memory
// without writing localStorage. Never depend on a prior save or another test.
export function sidebarWorkspace(size,prefix='Rail'){
 if(!Number.isInteger(size)||size<1||size>2000)throw Error('Invalid sidebar fixture size');
 const collectionId='qa-sidebar-collection';
 return {version:1,folders:[],collections:[{id:collectionId,name:'QA sidebar collection',requests:Array.from({length:size},(_,i)=>({id:'qa-sidebar-'+i,collectionId,name:prefix+' request '+i,method:'GET',url:'http://127.0.0.1:4311/echo?i='+i,params:[],headers:[],bodyMode:'none',body:'',formData:[],authMode:'none',bearerToken:'',basicUsername:'',basicPassword:''}))}],environments:[],selectedEnvironmentId:null,history:[],scenarios:[]};
}
export async function seedSidebarWorkspace(page,size,prefix){
 const value=sidebarWorkspace(size,prefix);
 await page.evaluate(value=>localStorage.setItem('api-studio.workspace.v1',JSON.stringify(value)),value);
 await page.reload();
}
