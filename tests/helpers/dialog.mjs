export async function answerDialog(page,accept=true,value){
  const dialog=page.getByRole('dialog',{name:value===undefined?'Confirm action':'Enter value',exact:true});
  await dialog.waitFor({state:'visible'});
  if(value!==undefined)await dialog.getByRole('textbox',{name:'Dialog value'}).fill(value);
  await dialog.getByRole('button',{name:accept?'Confirm':'Cancel',exact:true}).click();
  await dialog.waitFor({state:'hidden'});
}
