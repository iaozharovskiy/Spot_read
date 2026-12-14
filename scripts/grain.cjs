// A tiny deterministic tile. No real-time canvas, animation or GPU filters.
const fs=require('node:fs'),z=require('node:zlib');
const uint=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b;};
function chunk(name,data){
 const b=Buffer.concat([Buffer.from(name),data]);
 return Buffer.concat([uint(data.length),b,uint(z.crc32(b))]);
}
const size=160;
let seed=197;
const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
const rows=[];
for(let y=0;y<size;y++){
 const data=Buffer.alloc(size*2+1);
 for(let x=0;x<size;x++){
  data[2*x+1]=random()>.5?255:0;
  data[2*x+2]=Math.floor(random()*12);
 }
 rows.push(data);
}
fs.writeFileSync(process.argv[2],Buffer.concat([
 Buffer.from('89504e470d0a1a0a','hex'),
 chunk('IHDR',Buffer.concat([uint(size),uint(size),Buffer.from([8,4,0,0,0])])),
 chunk('IDAT',z.deflateSync(Buffer.concat(rows))),chunk('IEND',Buffer.alloc(0))
]));
