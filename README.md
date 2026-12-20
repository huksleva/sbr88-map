# Карта обхода: Приморский район

Трекер расклейки плакатов секции SBR 88: ЖК, управляющие компании, пункты выдачи и спортмагазины Приморского района на карте OpenStreetMap.

- Статусы: серый «Не были», жёлтый «Написали», красный «Отказ», зелёный «Расклеено».
- Вид «Список» группирует объекты по муниципальным округам.
- Объекты загружаются из OpenStreetMap (Overpass API) кнопкой «Обновить данные карты»; свои точки добавляются кнопкой «+ Точка».
- Отметки хранятся в браузере (localStorage). Перенос между устройствами: «Ещё → Экспорт / Импорт отметок».

Стек: Vite, React, TypeScript, Leaflet. Границы округов: [Russia_geojson_OSM](https://github.com/timurkanaz/Russia_geojson_OSM), данные © участники OpenStreetMap (ODbL).

```bash
npm i
npm run dev     # локально
npm run build   # сборка в dist/
```

Публикация: push в `main` → GitHub Actions → GitHub Pages (Settings → Pages → Source: GitHub Actions).
