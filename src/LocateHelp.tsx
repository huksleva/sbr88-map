import { useLayer } from './layer'
import type { LocateFail } from './locate'

const ua = navigator.userAgent
const windows = /Windows/.test(ua)
const device = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'ios' : /Android/.test(ua) ? 'android' : 'pc'

const SITE: Record<typeof device, string[]> = {
  pc: ['Нажмите на значок слева от адреса сайта, вверху окна.', 'Включите «Геоданные» (или «Местоположение»).'],
  android: ['Нажмите на значок слева от адреса сайта.', 'Откройте «Разрешения» и включите «Местоположение».'],
  ios: ['Нажмите на значок слева в строке адреса и откройте настройки сайта.', 'У «Геопозиции» выберите «Разрешить».'],
}
const SYSTEM: Record<typeof device, string[]> = {
  pc: windows
    ? ['Откройте «Параметры» → «Конфиденциальность» → «Расположение».', 'Включите службу расположения и доступ для приложений, в том числе классических.']
    : ['Откройте настройки конфиденциальности компьютера и включите службы геолокации.', 'Там же разрешите доступ своему браузеру.'],
  android: ['Включите «Геолокацию» в шторке телефона.', 'В настройках телефона разрешите браузеру доступ к местоположению.'],
  ios: ['Откройте «Настройки» → «Конфиденциальность и безопасность» → «Службы геолокации» и включите их.', 'Там же выберите свой браузер и отметьте «При использовании».'],
}

/** Браузер после запрета сам больше не спрашивает: показываем, где его снять. При denied неизвестно, кто запретил, поэтому оба места */
export function LocateHelp({ why, onRetry, onClose }: { why: Extract<LocateFail, 'denied' | 'system'>; onRetry: () => void; onClose: () => void }) {
  useLayer(true, onClose)
  return (
    <div className="sheet-wrap modal" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="sheet card menu" role="dialog" aria-label="Как включить местоположение">
        <div className="grip" />
        <div className="head"><h2>Как включить местоположение</h2><button type="button" className="icon" aria-label="Закрыть" onClick={onClose}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button></div>
        <p className="tip">{why === 'denied' ? 'Доступ запрещён для сайта или на самом устройстве. Проверьте оба места.' : 'Сайту доступ разрешён, но браузеру его не даёт само устройство.'}</p>
        {why === 'denied' && <><h3>В браузере</h3><ol className="steps">{SITE[device].map(t => <li key={t}>{t}</li>)}</ol></>}
        <h3>{windows ? 'В Windows' : 'На устройстве'}</h3>
        <ol className="steps">{SYSTEM[device].map(t => <li key={t}>{t}</li>)}</ol>
        {windows && <button type="button" onClick={() => { location.href = 'ms-settings:privacy-location' }}>Открыть параметры Windows</button>}
        <p className="tip">Потом обновите страницу и снова нажмите кнопку местоположения.</p>
        <div className="row2">
          <button onClick={onRetry}>Попробовать ещё раз</button>
          <button className="primary" onClick={() => location.reload()}>Обновить страницу</button>
        </div>
      </div>
    </div>
  )
}
