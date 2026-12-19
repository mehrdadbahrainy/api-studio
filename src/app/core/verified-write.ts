/** Native write acknowledgement is not proof of durable contents. A lost
 * acknowledgement may follow a successful commit. Never repeat the write
 * automatically: reconcile by reading the actual persisted payload. */
export class UncertainCommitError extends Error {
  constructor(){super('Workspace commit could not be verified. Further writes are blocked until restart.');this.name='UncertainCommitError';}
}
export const RECOVERY_REQUIRED='Workspace storage state could not be verified. Further saves and protection changes are blocked until restart. Export a private backup of the current in-memory workspace before restarting; it may differ from the disk version.';
export async function verifiedWrite<T>(payload:T,read:()=>Promise<T>,write:()=>Promise<void>):Promise<void>{
  // Capture the actual prior state, not a guessed in-memory snapshot.
  const previous=await read();
  let failed=false;let failure:unknown;
  try{await write();}catch(error){failed=true;failure=error;}
  // Two read-only attempts, no second write or fallback to stale cached data.
  for(let i=0;i<2;i++){
    let actual:T;
    try{actual=await read();}catch{continue;}
    if(Object.is(actual,payload))return;
    if(failed&&Object.is(actual,previous))throw failure;
  }
  throw new UncertainCommitError();
}
