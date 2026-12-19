import {verifiedWrite,UncertainCommitError} from './verified-write';
export interface ProtectionTransition<T>{
  prepare:()=>Promise<T>;
  readMode:()=>Promise<boolean>;
  writeMode:(enabled:boolean)=>Promise<void>;
  committed:(vault:T)=>void;
  cleanup?:()=>Promise<void>;
}
export type ProtectionResult='committed'|'cleanup-required';
/** Destination is verified before mode commit. Once mode is committed,
 * cleanup failure cannot roll back to the old writer. */
export async function transitionProtection<T>(enabled:boolean,port:ProtectionTransition<T>):Promise<ProtectionResult>{
  const vault=await port.prepare();
  await verifiedWrite(enabled,port.readMode,()=>port.writeMode(enabled));
  port.committed(vault);
  if(port.cleanup){try{await port.cleanup();}catch{return 'cleanup-required';}}
  return 'committed';
}
/** Startup cleanup is safe only when password mode is verified and the
 * encrypted workspace has been successfully unlocked. */
export async function cleanupPasswordlessCopy(exists:()=>Promise<boolean>,remove:()=>Promise<void>):Promise<boolean>{
  try{if(await exists())await remove();return true;}catch{return false;}
}
