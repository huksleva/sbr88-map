# Карта обхода: Приморский район

Трекер расклейки плакатов секции SBR 88: ЖК, управляющие компании, пункты выдачи и спортмагазины Приморского района. Статусы: «Не были», «Написали», «Отказ», «Расклеено».

Сайт: https://huksleva.github.io/sbr88-map/

## Как устроено

По образцу Герцен-навигатора: подложки города нет, только район на белом фоне.

- **Карта:** MapLibre GL JS, собственные слои из OpenStreetMap (здания, дороги, вода, зелень). Камера ограничена районом.
- **Данные OSM** (`public/data/*.json`) выгружает `scripts/import-osm.mjs` при каждой сборке в GitHub Actions и раз в неделю. Сайт не обращается к Overpass сам.
- **Отметки:** Supabase (читают все, пишет только владелец по правилам RLS). Если Supabase не настроен, отметки хранятся в браузере с экспортом и импортом.

Стек: Vite, React, TypeScript, MapLibre GL JS, Supabase. Границы округов: [Russia_geojson_OSM](https://github.com/timurkanaz/Russia_geojson_OSM). Данные © участники OpenStreetMap (ODbL).

## Запуск

```bash
npm i
npm run data    # выгрузить данные OSM (нужен доступ к Overpass)
npm run dev
```

## Supabase

1. Создать проект на supabase.com, в SQL Editor выполнить `docs/supabase.sql` (вписать свою почту).
2. Authentication → URL Configuration: Site URL `https://huksleva.github.io/sbr88-map/`.
3. Войти один раз через меню сайта, затем Authentication → Sign In / Providers: выключить «Allow new users to sign up».
4. В GitHub: Settings → Secrets and variables → Actions → Variables: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `OWNER_EMAIL`. Перезапустить деплой.

Для локального запуска те же значения кладутся в `.env.local` как `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_OWNER_EMAIL`.
