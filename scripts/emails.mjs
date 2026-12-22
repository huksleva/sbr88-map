// Дописывает почты в выгруженные объекты: public/data/<район>/places.json. В OpenStreetMap их почти нет,
// поэтому они собраны отдельно по открытым реестрам и лежат в scripts/emails.json: { id: [почта, чья она] }.
// Делается при каждой сборке, поэтому ради новой почты карту заново выгружать не нужно
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/** Почта из реестра важнее той, что в OSM: реестр обновляют сами управляющие */
export const addEmails = (places, emails) => places.map(p => {
  const [email, by] = emails[p.id] ?? []
  return email ? { ...p, email, ...(by && { by }) } : p
})

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const json = f => JSON.parse(readFileSync(f))
  const emails = json(new URL('emails.json', import.meta.url))
  let all = 0, have = 0
  for (const { id } of json(new URL('../src/data/districts.json', import.meta.url))) {
    const file = new URL(`../public/data/${id}/places.json`, import.meta.url)
    if (!existsSync(file)) continue
    const data = json(file)
    data.places = addEmails(data.places, emails)
    writeFileSync(file, JSON.stringify(data))
    all += data.places.length; have += data.places.filter(p => p.email).length
  }
  console.log(`Почты: ${have} из ${all}`)
}
