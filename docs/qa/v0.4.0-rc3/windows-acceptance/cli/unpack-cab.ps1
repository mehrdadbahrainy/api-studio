param([string]$Msi,[string]$Destination)
$ErrorActionPreference='Stop'
Add-Type @'
using System;
using System.IO;
using System.Runtime.InteropServices;
public static class QaMsiReader {
 [DllImport("msi.dll", CharSet=CharSet.Unicode)] static extern uint MsiOpenDatabase(string p, IntPtr mode, out uint db);
 [DllImport("msi.dll", CharSet=CharSet.Unicode)] static extern uint MsiDatabaseOpenView(uint db,string query,out uint view);
 [DllImport("msi.dll")] static extern uint MsiViewExecute(uint view,uint record);
 [DllImport("msi.dll")] static extern uint MsiViewFetch(uint view,out uint record);
 [DllImport("msi.dll")] static extern uint MsiRecordReadStream(uint rec,uint field,byte[] buffer,ref uint bytes);
 [DllImport("msi.dll")] static extern uint MsiCloseHandle(uint handle);
 static void Check(uint code) { if(code!=0) throw new Exception("MSI error "+code); }
 public static void Read(string path,string dest) {
  uint db=0,view=0,record=0;
  try {
   Check(MsiOpenDatabase(path,IntPtr.Zero,out db));
   Check(MsiDatabaseOpenView(db,"SELECT * FROM _Streams",out view));
   Check(MsiViewExecute(view,0));
   while(MsiViewFetch(view,out record)==0) {
    byte[] buffer=new byte[65536]; uint bytes=(uint)buffer.Length;
    Check(MsiRecordReadStream(record,2,buffer,ref bytes));
    if(bytes>=4 && buffer[0]==77 && buffer[1]==83 && buffer[2]==67 && buffer[3]==70) {
     using(var file=File.Create(Path.Combine(dest,"cab-"+record+".cab"))) {
      while(bytes>0) {
       file.Write(buffer,0,(int)bytes);
       bytes=(uint)buffer.Length;
       Check(MsiRecordReadStream(record,2,buffer,ref bytes));
      }
     }
    }
    MsiCloseHandle(record); record=0;
   }
  } finally { if(record!=0) MsiCloseHandle(record); if(view!=0) MsiCloseHandle(view); if(db!=0) MsiCloseHandle(db); }
 }
}
'@
$dir=New-Item $Destination -ItemType Directory -Force
[QaMsiReader]::Read((Resolve-Path -LiteralPath $Msi).Path,$dir.FullName)
Get-ChildItem $dir.FullName -Filter 'cab-*.cab' | ForEach-Object {
 $target=New-Item -Path (Join-Path $dir.FullName $_.BaseName) -ItemType Directory -Force
 & expand.exe $_.FullName -F:* $target.FullName
 if($LASTEXITCODE -ne 0){throw 'Cab extraction failed'}
}
