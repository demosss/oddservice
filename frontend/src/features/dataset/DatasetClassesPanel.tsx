import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { api, ApiError } from '@/lib/api'

import { SOTIF_LABELS, type DatasetObjectClass, type DatasetSpec } from './types'

export function DatasetClassesPanel({
  projectId,
  spec,
  canEdit,
}: {
  projectId: number
  spec: DatasetSpec
  canEdit: boolean
}) {
  const queryClient = useQueryClient()
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<DatasetObjectClass | null>(null)
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [geometry, setGeometry] = useState<'bbox' | 'polygon'>('bbox')
  const [sotifClass, setSotifClass] = useState<DatasetObjectClass['sotif_class']>('unknown')
  const [pStar, setPStar] = useState('')
  const [alpha, setAlpha] = useState('')
  const [sortOrder, setSortOrder] = useState('0')
  const [error, setError] = useState('')
  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'dataset', spec.function_id] })
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'workflow'] })
  }
  const fillForm = (item: DatasetObjectClass | null) => {
    setEditing(item)
    setCode(item?.code ?? '')
    setName(item?.name ?? '')
    setGeometry(item?.geometry ?? 'bbox')
    setSotifClass(item?.sotif_class ?? 'unknown')
    setPStar(item?.p_star !== null && item?.p_star !== undefined ? String(item.p_star) : '')
    setAlpha(item?.alpha !== null && item?.alpha !== undefined ? String(item.alpha) : '')
    setSortOrder(String(item?.sort_order ?? spec.object_classes.length + 1))
    setError('')
    setFormOpen(true)
  }
  const saveMutation = useMutation({
    mutationFn: () => {
      const body = {
        code,
        name,
        geometry,
        sotif_class: sotifClass,
        p_star: pStar.trim() ? Number(pStar) : null,
        alpha: alpha.trim() ? Number(alpha) : null,
        sort_order: Number(sortOrder),
      }
      return editing
        ? api.patch<DatasetObjectClass>(`/projects/${projectId}/workflow/functions/${spec.function_id}/dataset/classes/${editing.id}`, body)
        : api.post<DatasetObjectClass>(`/projects/${projectId}/workflow/functions/${spec.function_id}/dataset/classes`, body)
    },
    onSuccess: () => {
      invalidate()
      setFormOpen(false)
      setEditing(null)
      toast.success(editing ? 'Класс обновлён' : 'Класс добавлен')
    },
    onError: (requestError) => setError(requestError instanceof ApiError ? requestError.message : 'Не удалось сохранить класс'),
  })
  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/projects/${projectId}/workflow/functions/${spec.function_id}/dataset/classes/${id}`),
    onSuccess: invalidate,
    onError: (requestError) => toast.error(requestError instanceof ApiError ? requestError.message : 'Не удалось удалить класс'),
  })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!code.trim() || !name.trim()) {
      setError('Укажите код и название класса')
      return
    }
    if ([pStar, alpha].some((value) => value.trim() && (!Number.isFinite(Number(value)) || Number(value) <= 0 || Number(value) >= 1))) {
      setError('p* и α должны быть числами от 0 до 1 или пустыми')
      return
    }
    saveMutation.mutate()
  }

  return (
    <section className="w-full space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-medium">Классы объектов</h3>
        {canEdit ? <Button variant="outline" size="sm" onClick={() => fillForm(null)}><Plus className="h-4 w-4" />Добавить класс</Button> : null}
      </div>
      {formOpen ? (
        <form onSubmit={submit} className="space-y-3 rounded-lg border p-4">
          <div className="grid gap-3 md:grid-cols-4">
            <Input aria-label="Код класса" placeholder="object_class" value={code} onChange={(event) => setCode(event.target.value)} />
            <Input aria-label="Название класса" placeholder="Название" value={name} onChange={(event) => setName(event.target.value)} />
            <Select aria-label="Геометрия класса" value={geometry} onChange={(event) => setGeometry(event.target.value as 'bbox' | 'polygon')}>
              <option value="bbox">bbox</option><option value="polygon">polygon</option>
            </Select>
            <Select aria-label="SOTIF-класс" value={sotifClass} onChange={(event) => setSotifClass(event.target.value as DatasetObjectClass['sotif_class'])}>
              <option value="known_non_hazardous">known_non_hazardous</option>
              <option value="unknown">unknown</option>
              <option value="known_hazardous">known_hazardous</option>
            </Select>
            <Input aria-label="Допустимая доля пропусков p*" type="number" step="any" placeholder="p* (по умолчанию)" value={pStar} onChange={(event) => setPStar(event.target.value)} />
            <Input aria-label="Уровень значимости α" type="number" step="any" placeholder="α (по умолчанию)" value={alpha} onChange={(event) => setAlpha(event.target.value)} />
            <Input aria-label="Порядок класса" type="number" min={0} placeholder="Порядок" value={sortOrder} onChange={(event) => setSortOrder(event.target.value)} />
            <div className="flex gap-2">
              <Button type="submit" disabled={saveMutation.isPending}>{editing ? 'Сохранить изменения' : 'Сохранить класс'}</Button>
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>Отмена</Button>
            </div>
          </div>
          {error ? <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert> : null}
        </form>
      ) : null}
      <div className="w-full overflow-x-auto rounded-lg border">
        <table className="w-full min-w-[1100px] text-sm">
          <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">Код</th>
              <th className="px-3 py-2 font-medium">Название</th>
              <th className="px-3 py-2 font-medium">Геометрия</th>
              <th className="px-3 py-2 font-medium">SOTIF-критичность</th>
              <th className="px-3 py-2 font-medium">p*</th>
              <th className="px-3 py-2 font-medium">α</th>
              <th className="px-3 py-2 font-medium">Порядок</th>
              {canEdit ? <th className="px-3 py-2 font-medium">Действия</th> : null}
            </tr>
          </thead>
          <tbody>
            {spec.object_classes.map((item) => (
              <tr key={item.id} className="border-t">
                <td className="px-3 py-2 font-mono text-xs">{item.code}</td>
                <td className="px-3 py-2">{item.name}</td>
                <td className="px-3 py-2">{item.geometry}</td>
                <td className="px-3 py-2">{SOTIF_LABELS[item.sotif_class]}<span className="block text-xs text-muted-foreground">{item.sotif_class}</span></td>
                <td className="px-3 py-2">{item.p_star ?? 'по умолчанию'}</td>
                <td className="px-3 py-2">{item.alpha ?? 'по умолчанию'}</td>
                <td className="px-3 py-2">{item.sort_order}</td>
                {canEdit ? (
                  <td className="px-3 py-2">
                    <div className="flex gap-1">
                      <Button variant="ghost" size="icon" aria-label={`Редактировать класс ${item.code}`} onClick={() => fillForm(item)}><Pencil className="h-4 w-4" /></Button>
                      <Button variant="ghost" size="icon" aria-label={`Удалить класс ${item.code}`} onClick={() => deleteMutation.mutate(item.id)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
                    </div>
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
        {spec.object_classes.length === 0 ? <p className="p-4 text-sm text-muted-foreground">Классы объектов не добавлены.</p> : null}
      </div>
    </section>
  )
}
