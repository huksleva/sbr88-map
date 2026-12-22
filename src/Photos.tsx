import { useCallback, useEffect, useRef, useState } from 'react'
import { addPhoto, listPhotos, removePhoto, type Photo } from './backend'
import { confirmBox } from './confirm'
import { errText } from './util'

/** Уменьшаем до 1600 px. Заодно из снимка пропадают координаты и модель телефона */
async function shrink(f: File): Promise<Blob> {
  const img = await createImageBitmap(f, { imageOrientation: 'from-image' }).catch(() => { throw new Error('не удалось открыть снимок') })
  const k = Math.min(1, 1600 / Math.max(img.width, img.height))
  const c = document.createElement('canvas')
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k)
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  img.close()
  return new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('не удалось сжать снимок'))), 'image/jpeg', 0.8))
}

/** Снимки расклеенных плакатов в карточке объекта */
export function Photos({ id, canAdd, say }: { id: string; canAdd: boolean; say: (t: string) => void }) {
  const [list, setList] = useState<Photo[]>([])
  const [busy, setBusy] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const live = useRef(true)
  const load = useCallback(() => listPhotos(id).then(l => { if (live.current) setList(l) }, e => { if (live.current) say('Фото не загрузились: ' + errText(e)) }), [id]) // eslint-disable-line
  useEffect(() => { live.current = true; load(); return () => { live.current = false } }, [load])
  async function add(f: File) {
    setBusy(true)
    try { await addPhoto(id, await shrink(f)); await load(); say('Фото добавлено') } catch (e) { say('Фото не сохранилось: ' + errText(e)) }
    if (live.current) setBusy(false)
  }
  async function drop(p: Photo) {
    if (!await confirmBox({ title: 'Удалить фото?', text: 'Вернуть его не получится.', yes: 'Удалить', danger: true })) return
    try { await removePhoto(p.path); await load(); say('Фото удалено') } catch (e) { say('Не удалилось: ' + errText(e)) }
  }
  if (!list.length && !canAdd) return null
  return (
    <div className="photos">
      {list.map(p => (
        <figure key={p.path}>
          <a href={p.url} target="_blank" rel="noopener"><img src={p.url} alt={'Фото от ' + new Date(p.at).toLocaleDateString('ru-RU')} loading="lazy" /></a>
          <figcaption>{new Date(p.at).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })}</figcaption>
          {canAdd && <button type="button" aria-label="Удалить фото" onClick={() => drop(p)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>}
        </figure>
      ))}
      {canAdd && <button type="button" className="shot" disabled={busy} onClick={() => file.current?.click()}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>{busy ? 'Загружаю…' : 'Фото'}
      </button>}
      <input ref={file} type="file" accept="image/*" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) add(f) }} />
    </div>
  )
}
