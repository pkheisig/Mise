import {BrowserMultiFormatReader} from '@zxing/browser'
let scanner
export async function start(video,callback){
 scanner=new BrowserMultiFormatReader()
 return scanner.decodeFromConstraints({video:{facingMode:{ideal:'environment'}},audio:false},video,(r,err,controls)=>{
  if(r&&/^([0-9]{8}|[0-9]{12,14})$/.test(r.getText())){controls.stop();callback(r.getText())}
 })
}
export async function fromImage(file){
 const url=URL.createObjectURL(file)
 try{return (await new BrowserMultiFormatReader().decodeFromImageUrl(url)).getText()}finally{URL.revokeObjectURL(url)}
}
