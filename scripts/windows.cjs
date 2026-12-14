const fs=require('node:fs');
const images=[16,32,128,256].map(n=>fs.readFileSync('SpotRead.iconset/icon_'+n+'x'+n+'.png'));
const header=Buffer.alloc(6+16*images.length);
header.writeUInt16LE(1,2);
header.writeUInt16LE(images.length,4);
let offset=header.length;
images.forEach((b,i)=>{
 const start=6+i*16;
 header[start]=header[start+1]=b.readUInt32BE(16)%256;
 header.writeUInt16LE(1,start+4);header.writeUInt16LE(32,start+6);
 header.writeUInt32LE(b.length,start+8);header.writeUInt32LE(offset,start+12);offset+=b.length;
});
fs.writeFileSync('SpotRead.ico',Buffer.concat([header,...images]));
fs.copyFileSync('SpotRead.ico','payload/SpotRead.ico');
// Only remove installed files. Never recursively delete the installation directory.
const lines=[];
function walk(folder){
 for(const f of fs.readdirSync('payload/'+folder,{withFileTypes:true})){
  if(/["$\\]/.test(f.name)||f.isSymbolicLink())throw Error('Unsafe installer entry');
  const p=folder+f.name;
  if(f.isDirectory())walk(p+'/');
  lines.push((f.isDirectory()?'RMDir':'Delete')+' "$INSTDIR\\'+p.replaceAll('/','\\')+'"');
 }
}
walk('');fs.writeFileSync('remove.nsh',lines.join('\n')+'\n');
