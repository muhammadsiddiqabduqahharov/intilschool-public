import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ExternalLink, Globe, Save, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/auth/auth-context'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { api, getErrorMessage } from '@/lib/api'
import { prepareImageUpload } from '@/lib/image-upload'
import type { PublicSiteSettings } from '../../../shared/public-site'
import { tr } from '../../../shared/text'

type Teacher={id:string;name:string;biography:string;isPublished:boolean;photo:string}
type Data={settings:PublicSiteSettings;teachers:Teacher[]}
export function PublicSiteEditor() {
  const { user } = useAuth()
  const client=useQueryClient()
  const [expanded,setExpanded]=useState(false)
  const query=useQuery({queryKey:['public-site-admin', user?.schoolId],queryFn:()=>api<Data>('/public-site'),enabled:expanded})
  const previewHref = user?.schoolId ? `/?school=${encodeURIComponent(user.schoolId)}` : '/'
  const [form,setForm]=useState<PublicSiteSettings|null>(null),[teacherId,setTeacherId]=useState(''),[draft,setDraft]=useState<Teacher|null>(null),[preparing,setPreparing]=useState(false)
  const profile=useQuery({queryKey:['public-teacher-admin',teacherId],queryFn:()=>api<Teacher>(`/public-site/teachers/${teacherId}`),enabled:Boolean(teacherId)&&expanded})
  useEffect(()=>{if(query.data)setForm(query.data.settings)},[query.data?.settings])
  useEffect(()=>{setDraft(profile.data??null)},[profile.data,teacherId])
  const saved=()=>{void client.invalidateQueries({queryKey:['public-site']});toast.success(tr('Ma’lumotlar saqlandi.'))}
  const save=useMutation({mutationFn:()=>api('/public-site',{method:'PUT',body:JSON.stringify(form)}),onSuccess:saved,onError:e=>toast.error(getErrorMessage(e,tr('Ma’lumotlarni saqlab bo‘lmadi.')))})
  const teacherSave=useMutation({mutationFn:()=>api(`/public-site/teachers/${teacherId}`,{method:'PUT',body:JSON.stringify(draft)}),onSuccess:()=>{saved();client.setQueryData<Data>(['public-site-admin'],previous=>previous?{...previous,teachers:previous.teachers.map(t=>t.id===teacherId?{...t,isPublished:Boolean(draft?.isPublished)}:t)}:previous);void client.invalidateQueries({queryKey:['public-teacher-admin',teacherId]})},onError:e=>toast.error(getErrorMessage(e,tr('Ma’lumotlarni saqlab bo‘lmadi.')))})
  async function upload(file:File|undefined,teacher=false) {
    if(!file)return
    setPreparing(true)
    try {const photo=await prepareImageUpload(file,{maxDimension:1600});if(teacher)setDraft(v=>v?{...v,photo}:v);else setForm(v=>v?{...v,heroImage:photo}:v)}
    catch(e){toast.error(getErrorMessage(e,tr('Rasm yuklanmadi.')))}finally{setPreparing(false)}
  }
  const field=(key:keyof PublicSiteSettings,label:string,large=false)=>form&&<label className="grid gap-2 text-sm" key={key}><span>{label}</span>{large?<Textarea value={form[key]} maxLength={key==='about'?3000:1000} onChange={e=>setForm({...form,[key]:e.target.value})}/>:<Input value={form[key]} maxLength={key==='address'?400:key==='phone'?40:160} onChange={e=>setForm({...form,[key]:e.target.value})}/>}</label>
  return <Card className="mt-6 border-emerald-700/25">
    <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3"><CardTitle className="flex items-center gap-2 text-lg"><Globe className="size-5"/>{tr('Mehmonlar sahifasi')}</CardTitle><div className="flex gap-2"><Button asChild variant="outline"><a href={previewHref} target="_blank" rel="noopener noreferrer">{tr('Ko‘rish')}<ExternalLink className="size-4"/></a></Button><Button variant="outline" onClick={()=>setExpanded(!expanded)}>{expanded?tr('Yopish'):tr('Sozlash')}</Button></div></CardHeader>
    {expanded&&<CardContent className="space-y-8">
      <p className="text-sm text-muted-foreground">{tr('Bu bo‘limdagi ma’lumotlar login qilmagan mehmonlarga ham ko‘rinadi. Yangiliklarni Yangiliklar bo‘limida alohida ochiq e’lon qiling.')}</p>
      {query.isPending?<p>{tr('Yuklanmoqda…')}</p>:query.isError?<Button onClick={()=>void query.refetch()}>{tr('Qayta urinish')}</Button>:form&&<>
        <div className="grid gap-4 md:grid-cols-2">{field('name',tr('Maktab nomi'))}{field('tagline',tr('Qisqa shior'))}<div className="md:col-span-2">{field('introduction',tr('Bosh sahifa tanishtiruvi'),true)}</div><div className="md:col-span-2">{field('about',tr('Maktab haqida'),true)}</div>{field('phone',tr('Telefon'))}{field('email',tr('Email'))}{field('address',tr('Manzil'))}{field('officeHours',tr('Qabul vaqti'))}</div>
        <div className="flex flex-wrap items-center gap-4">{form.heroImage&&<img src={form.heroImage} alt={tr('Maktab rasmi')} className="h-28 w-44 rounded-md object-cover"/>}<label className="inline-flex cursor-pointer items-center gap-2 rounded-md border px-4 py-3 text-sm"><Upload className="size-4"/>{tr('Maktab rasmini tanlash')}<input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" disabled={preparing} onChange={e=>void upload(e.target.files?.[0])}/></label>{form.heroImage&&<Button variant="ghost" onClick={()=>setForm({...form,heroImage:''})}>{tr('Rasmni olib tashlash')}</Button>}</div>
        <Button disabled={save.isPending||preparing} onClick={()=>save.mutate()}><Save className="size-4"/>{save.isPending?tr('Saqlanmoqda…'):tr('Ochiq sahifani saqlash')}</Button>
        <div className="space-y-4 border-t pt-6"><h3 className="font-semibold">{tr('Mehmonlarga ko‘rinadigan ustozlar')}</h3><p className="text-sm text-muted-foreground">{tr('Ustozning ismi, fanlari, tanishtiruvi va tanlangan rasmi chiqadi. Telefon, login va shaxsiy ma’lumotlar ochilmaydi.')}</p>
          <label className="grid max-w-lg gap-2 text-sm"><span>{tr('Ustozni tanlang')}</span><select className="h-10 rounded-md border bg-background px-3" value={teacherId} disabled={teacherSave.isPending||preparing} onChange={e=>setTeacherId(e.target.value)}><option value="">{tr('Tanlang')}</option>{query.data?.teachers.map(t=><option key={t.id} value={t.id}>{t.isPublished?'● ':''}{t.name}</option>)}</select></label>
          {profile.isError&&<Button variant="outline" onClick={()=>void profile.refetch()}>{tr('Qayta urinish')}</Button>}
          {teacherId&&profile.isPending&&<p>{tr('Yuklanmoqda…')}</p>}
          {draft&&<div className="space-y-4 rounded-lg border p-4"><div className="flex items-center justify-between gap-4"><Label htmlFor="public-teacher-visible">{tr('Mehmonlarga ko‘rsatish')}</Label><Switch id="public-teacher-visible" checked={draft.isPublished} onCheckedChange={isPublished=>setDraft({...draft,isPublished})}/></div><label className="grid gap-2 text-sm"><span>{tr('Qisqa tanishtiruv')}</span><Textarea value={draft.biography} maxLength={1200} onChange={e=>setDraft({...draft,biography:e.target.value})}/></label><div className="flex flex-wrap items-center gap-3">{draft.photo&&<img src={draft.photo} alt={draft.name} className="h-24 w-24 rounded-md object-cover"/>}<label className="cursor-pointer rounded-md border px-4 py-2 text-sm">{tr('Rasm tanlash')}<input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" disabled={preparing} onChange={e=>void upload(e.target.files?.[0],true)}/></label>{draft.photo&&<Button variant="ghost" onClick={()=>setDraft({...draft,photo:''})}>{tr('Rasmni olib tashlash')}</Button>}</div><Button disabled={teacherSave.isPending||preparing} onClick={()=>teacherSave.mutate()}>{teacherSave.isPending?tr('Saqlanmoqda…'):tr('Ustoz profilini saqlash')}</Button></div>}
        </div>
      </>}
    </CardContent>}
  </Card>
}
