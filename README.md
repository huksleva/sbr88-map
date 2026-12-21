# Карта обхода: Приморский район

Трекер расклейки плакатов секции SBR 88: ЖК, управляющие компании, пункты выдачи и спортмагазины Приморского района. Статусы: «Не были», «Написали», «Отказ», «Расклеено».

Сайт: https://huksleva.github.io/sbr88-map/

## Как устроено

По образцу Герцен-навигатора: подложки города нет, только район на белом фоне.

- **Карта:** MapLibre GL JS, собственные слои из OpenStreetMap (здания, дороги, вода, зелень). Камера ограничена районом.
- **Данные OSM** (`public/data/*.json`) выгружает `scripts/import-osm.mjs` при каждой сборке в GitHub Actions и раз в неделю. Сайт не обращается к Overpass сам.
- **Отметки:** Supabase (статусы читают все, правки проверяет база по ролям). Если Supabase не настроен, отметки хранятся в браузере с экспортом и импортом.

Стек: Vite, React, TypeScript, MapLibre GL JS, Supabase. Границы округов: [Russia_geojson_OSM](https://github.com/timurkanaz/Russia_geojson_OSM). Данные © участники OpenStreetMap (ODbL).

## Запуск

```bash
npm i
npm run data    # выгрузить данные OSM (нужен доступ к Overpass)
npm run dev
```

## Роли

- **Администратор:** всё, плюс раздел «Доступ» в меню: запросы, выдача и отзыв прав.
- **Редактор:** функции включаются каждому отдельно: статусы, свои точки, контакты и заметки.
- **Зритель:** только смотрит карту и статусы, вход не нужен. Войдя через Google, может запросить права.

Запреты стоят в базе (`docs/supabase.sql`), проверяет их `npm test`.

## Supabase

1. Создать проект на supabase.com. Authentication → URL Configuration: Site URL `https://huksleva.github.io/sbr88-map/`.
2. Authentication → Sign In / Providers → Google: включить, вставить Client ID и Client Secret из [Google Auth Platform](https://console.cloud.google.com/auth/clients). В Google указать Authorized redirect URI, который показывает эта страница Supabase (`https://<проект>.supabase.co/auth/v1/callback`).
3. Там же включить «Allow new users to sign up»: без выданных прав новый пользователь остаётся зрителем.
4. Владельцу один раз войти на сайт, затем в SQL Editor выполнить `docs/supabase.sql`, вписав свою почту.
5. URL проекта, публичный anon-ключ и почта владельца лежат в `.env.production`. Ключ service_role и Client Secret в репозиторий не кладутся.
