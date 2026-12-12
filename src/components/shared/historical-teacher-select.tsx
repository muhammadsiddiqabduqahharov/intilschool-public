import { useQuery } from "@tanstack/react-query"
import { api } from "@/lib/api"
import type { References } from "@/types"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

import { tr } from "../../../shared/text"
export function HistoricalTeacherSelect({ value, onChange }: { value: string[]; onChange: (ids: string[]) => void }) {
  const refs = useQuery({ queryKey: ["references"], queryFn: () => api<References>("/references") })
  const teachers = refs.data?.historicalTeachers ?? []
  return <div className="space-y-3 rounded-xl border p-4 sm:col-span-2">
    <p className="text-sm text-muted-foreground">{tr("Oldingi sana uchun aynan o‘sha paytda shu fandan dars bergan ustozni tasdiqlang. Hozirgi jadval tarixdagi ustozni aniqlamaydi.")}</p>
    {[0, 1].map((index) => <div key={index} className="space-y-1.5">
      <Label>{index === 0 ? tr("O‘sha davrdagi fan ustozi *") : tr("Ikkinchi ustoz (ixtiyoriy)")}</Label>
      <Select value={value[index] ?? "NONE"} disabled={refs.isPending || refs.isError || (index === 1 && !value[0])} onValueChange={(id) => {
        if (index === 0) onChange(id === "NONE" ? [] : [id, ...value.slice(1).filter((other) => other !== id)])
        else onChange(id === "NONE" ? value.slice(0, 1) : [value[0], id])
      }}>
        <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value="NONE">{tr("Tanlanmagan")}</SelectItem>{teachers.filter((teacher) => !value.includes(teacher.id) || value[index] === teacher.id).map((teacher) => <SelectItem key={teacher.id} value={teacher.id}>{teacher.fullName}</SelectItem>)}</SelectContent>
      </Select>
    </div>)}
    {refs.isError && <p role="alert" className="text-sm text-destructive">{tr("Ustozlar yuklanmadi. Sahifani yangilang.")}</p>}
  </div>
}
