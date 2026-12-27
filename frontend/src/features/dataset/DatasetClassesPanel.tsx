import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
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
  const [adding, setAdding] = useState(false)
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [geometry, setGeometry] = useState<'bbox' | 'polygon'>('bbox')
  const [sotifClass, setSotifClass] = useState<DatasetObjectClass['sotif_class']>('unknown')
  const [error, setError] = useState('')
  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'dataset', spec.function_id] })
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'workflow'] })
  }
  const addMutation = useMutation({
    mutationFn: () =>
      api.post<DatasetObjectClass>(`/projects/${projectId}/workflow/functions/${spec.function_id}/dataset/classes`, {
        code,
        name,
        geometry,
        sotif_class: sotifClass,
        sort_order: spec.object_classes.length + 1,
      }),
    onSuccess: () => {
      invalidate()
      setAdding(false)
      setCode('')
      setName('')
      toast.success('Класс добавлен')
    },
    onError: (requestError) => setError(requestError instanceof ApiError ? requestError.message : 'Не удалось добавить класс'),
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
    addMutation.mutate()
  }

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="font-medium">Классы объектов</h3>
          <p className="text-sm text-muted-foreground">Геометрия и базовая SOTIF-критичность.</p>
        </div>
        {canEdit ? <Button variant="outline" size="sm" onClick={() => setAdding(!adding)}><Plus className="h-4 w-4" />Добавить класс</Button> : null}
      </div>
      {adding ? (
        <form onSubmit={submit} className="grid items-end gap-3 rounded-lg border p-4 md:grid-cols-5">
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
          <Button type="submit" disabled={addMutation.isPending}>Сохранить класс</Button>
          {error ? <div className="md:col-span-5"><Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert></div> : null}
        </form>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {spec.object_classes.map((item) => (
          <Badge key={item.id} variant="outline" className="gap-2 py-1.5">
            <span className="font-mono">{item.code}</span>
            <span className="text-xs text-muted-foreground">{item.geometry} · {SOTIF_LABELS[item.sotif_class]}</span>
            {canEdit ? (
              <button type="button" aria-label={`Удалить класс ${item.code}`} onClick={() => deleteMutation.mutate(item.id)}>
                <Trash2 className="h-3 w-3 text-destructive" />
              </button>
            ) : null}
          </Badge>
        ))}
      </div>
    </section>
  )
}
