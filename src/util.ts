export const errText = (e: unknown) => {
  const m = String((e as Error)?.message ?? e)
  if (/fetch|network|abort|timeout|timed out/i.test(m)) return 'нет связи, попробуйте ещё раз'
  if ((e as { code?: string })?.code === '42501' && !/[а-я]/i.test(m)) return 'нет прав на это действие'
  if (/signups? (is |are )?(not allowed|disabled)/i.test(m)) return 'регистрация новых пользователей сейчас закрыта'
  if (/not authorized/i.test(m)) return 'на эту почту ссылка не отправляется, войдите через Google'
  return m
}
export const fmt = (t: number) => new Date(t).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
