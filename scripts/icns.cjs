const fs=require('node:fs');
function block(name,bytes){
 const header=Buffer.alloc(8);
 header.write(name,0,4,'ascii');header.writeUInt32BE(bytes.length+8,4);
 return Buffer.concat([header,bytes]);
}
const ids=['icp4','ic11','icp5','ic12','ic07','ic13','ic08','ic14','ic09','ic10'];
const chunks=[];
for(const n of [16,32,128,256,512])for(const scale of ['','@2x']){
  chunks.push(block(ids.shift(),fs.readFileSync('SpotRead.iconset/icon_'+n+'x'+n+scale+'.png')));
}
fs.writeFileSync('SpotRead.icns',block('icns',Buffer.concat(chunks)));
