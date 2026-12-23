# Signal Lab

Monochrome tactical telemetry, visual forensics, acoustics, gaze tracking, and gyroscope-free navigation suite.

**Live Website:** [ais-pre-aix5d26qhtkxwnaubnhy62-1055692357623.europe-west2.run.app](https://ais-pre-aix5d26qhtkxwnaubnhy62-1055692357623.europe-west2.run.app)

## Modules

| Module | Description |
| :--- | :--- |
| **Window Trace** | Dual-view OSINT geolocation (full frame + ROI), Sobel contour blueprint, reasoning path, coordinate map, and UK/RU/EN PDF report export. |
| **Forensics** | Magnifying loupe, zoom, invert, mirror, grayscale, contrast/brightness, brightness histogram, OCR, and UK/RU/EN PDF report export. |
| **Lip Motion** | Muted video analysis with adjustable mouth ROI, motion energy readout, and articulation hypotheses. |
| **LAPLACE** | Coin flip and dice throw physics simulator with microphone impact detection and audio replay. |
| **Acoustic** | 60 FPS frequency spectrum, waterfall display, impact counter, active sonar ping, and 4s audio capture for AI classification. |
| **EagleEye** | Real-time tactical camera filters (Day, Low-light, Thermal, Outline) with on-demand object detection bounding boxes. |
| **Gaze Studio** | Embedded [Gaze Overlay Studio v2.0.0](https://github.com/HolyVibeCoding/gaze-overlay-studio): MediaPipe FaceLandmarker, 468-vertex 3D face/eye models, Heatmap, Scanpath, AOI, PERCLOS, video capture, and CSV/PNG/OBJ export. |
| **Beacon** | Integrated [ESP V2](https://github.com/HolyVibeCoding/espv2): Map, Beacon, and Route log with dead-reckoning and optical turn tracking for devices without a gyroscope, synced via Firebase. |

## GitHub Actions

- **GitHub Pages** (`.github/workflows/pages.yml`) — Builds `dist/` with the repository base path and deploys to GitHub Pages on every push to `main`. Enable once under **Settings → Pages → Build and deployment → Source: GitHub Actions**.
- **Android APK** (`.github/workflows/android-apk.yml`) — Packages the app with Capacitor 7 (Java 21), injects camera, microphone, location, and sensor permissions into `AndroidManifest.xml`, and uploads `app-debug.apk` as the `signal-lab-debug-apk` artifact (30-day retention).

## Local Development

```bash
npm install
cp .env.example .env
# Set GEMINI_API_KEY in .env
npm run dev
```

Open `http://localhost:3000`.

### Scripts

- `npm run dev` — Start Express + Vite dev server
- `npm run build` — Build static frontend to `dist/`
- `npm run lint` — Type-check with `tsc --noEmit`
- `npm start` — Run production server (`server.ts`)

## Deployment Notes

- All client-side modules work standalone on GitHub Pages and inside the Android APK. AI analysis routes (`/api/*`) require the Express server (`server.ts`) with `GEMINI_API_KEY`.
- To use Google Sign-In inside **Beacon** on a new domain, add that domain to **Firebase Console → Authentication → Settings → Authorized domains**.
