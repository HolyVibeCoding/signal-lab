# Signal Lab

Монохромна чорно-біла платформа для тактильної телеметрії, OSINT-аналізу, криміналістики зображень, акустики, трекінгу погляду та навігації без гіроскопа (UK / RU / EN).

## Вебсайт і завантаження

- **Live Web App (із повним AI-бекендом):** https://ais-pre-aix5d26qhtkxwnaubnhy62-1055692357623.europe-west2.run.app
- **GitHub Pages (статична веб-версія):** `https://holyvibecoding.github.io/<repo-name>/` *(заміни `<repo-name>` на назву цього репозиторію після ввімкнення GitHub Pages)*
- **Android APK:** вкладка **Actions** → **Build Android APK** → **Artifacts** → `signal-lab-debug-apk`

---

## Модулі

1. **Window Trace** — OSINT-геолокація: dual-view (повний кадр + ROI), контурний скан Sobel, координатна карта, хід міркувань і експорт **PDF-звітів (UK / RU / EN)**.
2. **Forensics** — інспектор деталей: лупа, зум, інверсія, дзеркало, Ч/Б, контраст/яскравість, гістограма, OCR і **PDF-звіти (UK / RU / EN)**.
3. **Lip Motion** — аналіз відео без звуку: виділення зони губ, шкала енергії руху та гіпотези артикуляції.
4. **LAPLACE** — фізика підкидання монетки та кубика з аудіо-повтором і фіксацією ударів.
5. **Acoustic** — 60 FPS спектр частот, водопад, лічильник тапів, активний сонар-пінг і 4-секундний запис для AI-класифікації.
6. **EagleEye** — тактична live-камера з режимами День / Ніч / Тепло / Контур і скануванням кадрів із bounding boxes.
7. **Gaze Studio** — інтегрований **Gaze Overlay Studio v2.0.0** ([HolyVibeCoding/gaze-overlay-studio](https://github.com/HolyVibeCoding/gaze-overlay-studio)): MediaPipe FaceLandmarker, 3D-модель обличчя й ока (468 вершин), Heatmap, Scanpath, AOI, PERCLOS, запис відео та експорт CSV / PNG / OBJ.
8. **Beacon** — інтегрований **ESP V2** ([HolyVibeCoding/espv2](https://github.com/HolyVibeCoding/espv2)): Мапа, Маяк, Маршрут, dead-reckoning та оптичний поворот для смартфонів без гіроскопа (наприклад, Samsung A04) із синхронізацією через Firebase.

---

## Автоматична збірка (GitHub Actions)

У репозиторії налаштовані два workflow:

- **`.github/workflows/pages.yml`** — збирає статичний сайт (`dist/`) із правильним `VITE_BASE=/<repo-name>/` та публікує його на **GitHub Pages**.
  - Щоб увімкнути: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
- **`.github/workflows/android-apk.yml`** — пакує додаток через **Capacitor 7** (Java 21), автоматично додає дозволи камери, мікрофона, GPS і сенсорів в `AndroidManifest.xml` та збирає `app-debug.apk`.
  - Після пушу у `main` або ручного запуску (**Actions → Build Android APK → Run workflow**) APK доступний в артефактах 30 днів.

> **Важливо про AI та Firebase:**
> - На статичному **GitHub Pages** і в локальному **APK** автономно працюють усі клієнтські модулі: лупа, Sobel-контури, Acoustic-спектр/сонар, LAPLACE-фізика, Gaze Studio v2.0.0 і Beacon ESP V2.
> - Для AI-ендпоінтів (`/api/*`) потрібен запущений Node/Express сервер (`server.ts`) зі змінною середовища `GEMINI_API_KEY`. Повна версія з сервером доступна за посиланням **Live Web App** вище.
> - Для роботи Google Sign-In у модулі **Beacon** на новому домені (GitHub Pages або прев’ю) додайте цей домен у **Firebase Console → Authentication → Settings → Authorized domains**.

---

## Локальний запуск

```bash
npm install
cp .env.example .env
# Вкажіть GEMINI_API_KEY у .env
npm run dev
```

Додаток відкриється на `http://localhost:3000`.

### Команди

- `npm run dev` — запуск dev-сервера (Express + Vite)
- `npm run build` — продакшн-збірка у `dist/`
- `npm run lint` — перевірка типів TypeScript (`tsc --noEmit`)
- `npm start` — запуск зібраного сервера
