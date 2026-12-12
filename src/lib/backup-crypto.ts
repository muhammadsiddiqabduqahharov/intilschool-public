import { tr } from "../../shared/text"
const magic=new TextEncoder().encode('INTILENC1')
async function key(password:string,salt:Uint8Array){
  if(password.length<12)throw new Error(tr("Backup paroli kamida 12 belgidan iborat bo‘lsin."))
  const material=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveKey'])
  return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',iterations:600000,salt:salt as BufferSource},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
}
export async function encryptBackup(bytes:Uint8Array,password:string){
  const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12))
  const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:magic},await key(password,salt),bytes as BufferSource)
  return new Blob([magic,salt,iv,encrypted],{type:'application/octet-stream'})
}
export async function decryptBackup(file:File,password:string){
  const bytes=new Uint8Array(await file.arrayBuffer())
  if(!magic.every((b,i)=>bytes[i]===b))return file // Explicit compatibility with existing recovery files.
  try {
    const data=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(25,37),additionalData:magic},await key(password,bytes.slice(9,25)),bytes.slice(37))
    return new File([data],'recovery.json.gz',{type:'application/gzip'})
  }catch{throw new Error(tr("Backup paroli noto‘g‘ri yoki fayl buzilgan."))}
}
