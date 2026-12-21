import type { LocateFail } from './locate'

const ua = navigator.userAgent
const device = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'ios' : /Android/.test(ua) ? 'android' : 'pc'

const SITE: Record<typeof device, string[]> = {
  pc: ['Нажмите на значок слева от адреса сайта, вверху окна.', 'Включите «Геоданные» (или «Местоположение»).', 'Нажмите «Обновить страницу» ниже и ещё раз кнопку местоположения.'],
  android: ['Нажмите на значок слева от адреса сайта.', 'Откройте «Разрешения» и включите «Местоположение».', 'Нажмите «Обновить страницу» ниже и ещё раз кнопку местоположения.'],
  ios: ['Нажмите на значок слева в строке адреса и откройте настройки сайта.', 'У «Геопозиции» выберите «Разрешить».', 'Нажмите «Обновить страницу» ниже и ещё раз кнопку местоположения.'],
}
const SYSTEM: Record<typeof device, string[]> = {
  pc: ['Откройте в Windows «Параметры» → «Конфиденциальность» → «Расположение».', 'Включите доступ к расположению, в том числе для классических приложений.', 'Вернитесь сюда и нажмите «Попробовать ещё раз».'],
  android: ['Включите «Геолокацию» в шторке телефона.', 'В настройках телефона разрешите браузеру доступ к местоположению.', 'Вернитесь сюда и нажмите «Попробовать ещё раз».'],
  ios: ['Откройте «Настройки» → «Конфиденциальность и безопасность» → «Службы геолокации» и включите их.', 'Там же выберите свой браузер и отметьте «При использовании».', 'Вернитесь сюда и нажмите «Попробовать ещё раз».'],
}

/** Браузер после запрета сам больше не спрашивает: показываем, где его снять */
export function LocateHelp({ why, onRetry, onClose }: { why: Extract<LocateFail, 'site' | 'system'>; onRetry: () => void; onClose: () => void }) {
  return (
    <div className="sheet-wrap modal" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="sheet card menu" role="dialog" aria-label="Как включить местоположение">
        <div className="grip" />
        <div className="head"><h2>Как включить местоположение</h2><button type="button" className="icon" aria-label="Закрыть" onClick={onClose}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button></div>
        <p className="tip">{why === 'site' ? 'Для этого сайта доступ запрещён, поэтому браузер больше не спрашивает сам.' : 'Сайту доступ разрешён, но браузеру его не даёт само устройство.'}</p>
        <ol className="steps">{(why === 'site' ? SITE : SYSTEM)[device].map(t => <li key={t}>{t}</li>)}</ol>
        <div className="row2">
          <button onClick={onRetry}>Попробовать ещё раз</button>
          <button className="primary" onClick={() => location.reload()}>Обновить страницу</button>
        </div>
      </div>
    </div>
  )
}
