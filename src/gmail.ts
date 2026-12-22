// Отправка письма из Gmail вошедшего человека. Право только одно: отправлять. Читать почту сайт не может
import { rawMessage, type Letter } from './letter'

const CLIENT = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined
const SCOPE = 'https://www.googleapis.com/auth/gmail.send'
export const gmailReady = Boolean(CLIENT)

interface Token { access_token: string; expires_in: number | string; error?: string; error_description?: string }
interface OAuth {
  initTokenClient(c: { client_id: string; scope: string; prompt: string; login_hint: string; callback: (t: Token) => void; error_callback: (e: { type: string }) => void }): { requestAccessToken(): void }
  hasGrantedAllScopes(t: Token, scope: string): boolean
}
const oauth = () => (window as { google?: { accounts?: { oauth2?: OAuth } } }).google?.accounts?.oauth2

let script: Promise<void> | null = null
/** Код входа Google. Загружаем, когда открыли форму: окно Google должно появиться сразу по нажатию, иначе браузер его заблокирует */
export function loadGoogle() {
  script ??= new Promise<void>((ok, no) => {
    const s = document.createElement('script')
    s.src = 'https://accounts.google.com/gsi/client'
    s.onload = () => ok()
    s.onerror = () => { script = null; s.remove(); no(new Error('нет связи с Google, попробуйте ещё раз')) }
    document.head.append(s)
  })
  return script
}

let saved: { email: string; token: string; till: number } | null = null
async function tokenFor(email: string): Promise<string> {
  if (saved?.email === email && saved.till > Date.now()) return saved.token
  await loadGoogle()
  const api = oauth()
  if (!api) throw new Error('вход Google не загрузился, обновите страницу')
  return new Promise((ok, no) => {
    api.initTokenClient({
      client_id: CLIENT!, scope: SCOPE, prompt: '', login_hint: email,
      callback: t => {
        if (t.error) no(new Error(t.error === 'access_denied' ? 'Google не дал разрешение на отправку' : t.error_description || t.error))
        else if (!api.hasGrantedAllScopes(t, SCOPE)) no(new Error('в окне Google не отмечено разрешение отправлять письма'))
        else {
          saved = { email, token: t.access_token, till: Date.now() + (Number(t.expires_in) - 120) * 1000 }
          ok(t.access_token)
        }
      },
      error_callback: e => no(new Error(e.type === 'popup_failed_to_open' ? 'браузер заблокировал окно Google, разрешите всплывающие окна для этого сайта'
        : e.type === 'popup_closed' ? 'окно Google закрыто без разрешения. Если Google написал, что доступ закрыт, попросите владельца сайта добавить вашу почту в список' : 'вход Google не сработал, попробуйте ещё раз')),
    }).requestAccessToken()
  })
}

/** Отправляет письмо. email: аккаунт на сайте, туда же придёт ответ */
export async function sendLetter(l: Letter, email: string) {
  const token = await tokenFor(email)
  let r: Response
  try {
    r = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ raw: rawMessage(l, email) }),
      signal: AbortSignal.timeout(30_000),
    })
  } catch { throw new Error('Gmail не ответил. Письмо могло уйти: перед повтором проверьте «Отправленные»') }
  if (r.ok) return
  if (r.status === 401) saved = null
  const e = (await r.json().catch(() => null))?.error as { message?: string; errors?: { reason?: string }[] } | undefined
  const why = e?.errors?.[0]?.reason ?? ''
  throw new Error(r.status === 401 ? 'разрешение Google устарело, нажмите «Отправить» ещё раз'
    : r.status === 429 || /limit/i.test(why) ? 'Gmail временно ограничил отправку, попробуйте позже'
    : why === 'accessNotConfigured' ? 'в проекте Google не включён Gmail API'
    : r.status >= 500 ? 'Gmail сейчас не работает, попробуйте позже'
    : e?.message ?? `Gmail ответил ошибкой ${r.status}`)
}
