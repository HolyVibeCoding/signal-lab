import type { Language, ModuleId } from './types';

export interface Translations {
  appName: string;
  nav: Record<ModuleId, string>;
  settings: string;
  history: string;
  language: string;
  accent: string;
  close: string;
  clearHistory: string;
  exportAll: string;
  emptyHistory: string;
  upload: string;
  capture: string;
  analyze: string;
  analyzing: string;
  stop: string;
  reset: string;
  errorTitle: string;
  retry: string;
  copyCoords: string;
  copied: string;
  exportJson: string;
  savePng: string;
  pdfReport: string;
  common: {
    confidence: string;
    cameraStart: string;
    cameraStop: string;
    flipCamera: string;
    cameraError: string;
    micError: string;
    saved: string;
    noData: string;
    demoNote: string;
  };
  windowTrace: {
    title: string;
    subtitle: string;
    viewOriginal: string;
    viewBlueprint: string;
    viewSplit: string;
    edgeThreshold: string;
    contrast: string;
    brightness: string;
    cropHint: string;
    resetCrop: string;
    mapTitle: string;
    openCoords: string;
    cluesTitle: string;
    reasoningTitle: string;
    altRegions: string;
    envLabel: string;
    timeLabel: string;
    weatherLabel: string;
    radiusLabel: string;
    fileMeta: string;
    placeholder: string;
  };
  forensics: {
    title: string;
    subtitle: string;
    loupeToggle: string;
    zoomLabel: string;
    invert: string;
    mirror: string;
    grayscale: string;
    contrast: string;
    brightness: string;
    histogram: string;
    extractedText: string;
    detailsTitle: string;
    reasoningTitle: string;
    lightingNotes: string;
    placeholder: string;
    hint: string;
  };
  lipMotion: {
    title: string;
    subtitle: string;
    recordBtn: string;
    recording: string;
    uploadVideo: string;
    mouthZoom: string;
    roiHint: string;
    motionWave: string;
    hypotheses: string;
    segments: string;
    honestNote: string;
    noSpeech: string;
    frameCount: string;
    play: string;
    pause: string;
    placeholder: string;
  };
  laplace: {
    title: string;
    subtitle: string;
    modeCoin: string;
    modeDice: string;
    runSim: string;
    listenMic: string;
    listening: string;
    flightTime: string;
    peakHeight: string;
    launchSpeed: string;
    hits: string;
    outcome: string;
    heads: string;
    tails: string;
    audioTrack: string;
    heightCurve: string;
    aiCheck: string;
    uploadFrame: string;
  };
  acoustic: {
    title: string;
    subtitle: string;
    startMic: string;
    stopMic: string;
    pingBtn: string;
    recordAnalyze: string;
    recording5s: string;
    spectrum: string;
    waterfall: string;
    radar: string;
    threshold: string;
    tapCount: string;
    peakDb: string;
    dominantHz: string;
    echoMs: string;
    bpmLabel: string;
    causesTitle: string;
    intensity: string;
    placeholder: string;
  };
  eagleEye: {
    title: string;
    subtitle: string;
    scanBtn: string;
    resumeLive: string;
    modeDay: string;
    modeLowlight: string;
    modeThermal: string;
    modeOutline: string;
    radialMenu: string;
    heading: string;
    detectionsTitle: string;
    textDetected: string;
    lighting: string;
    distanceEst: string;
    uploadPhoto: string;
    placeholder: string;
  };
}

export const TEXT: Record<Language, Translations> = {
  uk: {
    appName: 'Signal Lab',
    nav: {
      'window-trace': 'Window Trace',
      forensics: 'Forensics',
      'lip-motion': 'Lip Motion',
      laplace: 'LAPLACE',
      acoustic: 'Acoustic',
      'eagle-eye': 'EagleEye',
      'gaze-studio': 'Gaze Studio',
      'beacon-esp': 'Beacon',
    },
    settings: 'Налаштування',
    history: 'Історія',
    language: 'Мова',
    accent: 'Акцент',
    close: 'Закрити',
    clearHistory: 'Очистити',
    exportAll: 'Експорт JSON',
    emptyHistory: 'Історія сканів поки порожня.',
    upload: 'Завантажити',
    capture: 'Знімок',
    analyze: 'Аналізувати',
    analyzing: 'Аналіз...',
    stop: 'Стоп',
    reset: 'Скинути',
    errorTitle: 'Помилка',
    retry: 'Повторити',
    copyCoords: 'Копіювати',
    copied: 'Скопійовано',
    exportJson: 'JSON',
    savePng: 'PNG',
    pdfReport: 'PDF звіт',
    common: {
      confidence: 'Впевненість',
      cameraStart: 'Увімкнути камеру',
      cameraStop: 'Вимкнути камеру',
      flipCamera: 'Змінити камеру',
      cameraError: 'Немає доступу до камери. Дозволь доступ у браузері або завантаж файл.',
      micError: 'Немає доступу до мікрофона. Дозволь доступ у браузері.',
      saved: 'Збережено в історію',
      noData: 'Немає даних',
      demoNote: 'Оцінка на основі кадрів і фізики',
    },
    windowTrace: {
      title: 'Window Trace — OSINT локатор',
      subtitle: 'Виділи вікно чи фасад, порівняй оригінал і контурний скан та отримай оцінку локації.',
      viewOriginal: 'Оригінал',
      viewBlueprint: 'Контури',
      viewSplit: 'Порівняння',
      edgeThreshold: 'Грані',
      contrast: 'Контраст',
      brightness: 'Яскравість',
      cropHint: 'Потягни рамку, щоб сфокусувати вікно, номер або будівлю (або залиш весь кадр).',
      resetCrop: 'Весь кадр',
      mapTitle: 'Координатна карта',
      openCoords: 'Відкрити на карті',
      cluesTitle: 'Візуальні докази',
      reasoningTitle: 'Шлях розвʼязання',
      altRegions: 'Альтернативні регіони',
      envLabel: 'Середовище',
      timeLabel: 'Час доби',
      weatherLabel: 'Погода',
      radiusLabel: 'Радіус пошуку',
      fileMeta: 'Файл',
      placeholder: 'Завантаж фото вулиці, вікна або зроби кадр з камери.',
    },
    forensics: {
      title: 'Forensics — Лупа та інспектор деталей',
      subtitle: 'Збільшуй номери, знаки, відбиття й дрібний текст. Інверсія, дзеркало, контраст, гістограма та AI-розбір.',
      loupeToggle: 'Лупа',
      zoomLabel: 'Зум',
      invert: 'Інверсія',
      mirror: 'Дзеркало',
      grayscale: 'Ч/Б',
      contrast: 'Контраст',
      brightness: 'Яскравість',
      histogram: 'Гістограма яскравості',
      extractedText: 'Прочитаний текст і цифри',
      detailsTitle: 'Знайдені мікродеталі',
      reasoningTitle: 'Шлях розвʼязання',
      lightingNotes: 'Освітлення та відбиття',
      placeholder: 'Завантаж фото або зроби знімок для детальної інспекції.',
      hint: 'Проведи пальцем або курсором по фото, щоб роздивитись фрагмент під лупою.',
    },
    lipMotion: {
      title: 'Lip Motion — Студія губ',
      subtitle: 'Запиши 3–6 сек відео без звуку або завантаж кліп. Витягнемо кадри, зум на рот і гіпотези фрази.',
      recordBtn: 'Записати 5с',
      recording: 'Запис...',
      uploadVideo: 'Завантажити відео',
      mouthZoom: 'Зум зони губ',
      roiHint: 'Налаштуй рамку на рот — аналіз отримає крупніший план.',
      motionWave: 'Енергія руху губ',
      hypotheses: 'Ймовірні фрази',
      segments: 'Сегменти артикуляції',
      honestNote: 'Без звуку подібні звуки (п/б/м) складно розрізнити, тому дивись на % впевненості.',
      noSpeech: 'Чіткого руху губ не виявлено',
      frameCount: 'Кадри',
      play: 'Грати',
      pause: 'Пауза',
      placeholder: 'Запиши короткий кліп або вибери відео з галереї.',
    },
    laplace: {
      title: 'LAPLACE — Фізика та аудіо-повторення',
      subtitle: 'Злови клац монетки чи удари кубика мікрофоном і переглянь 3D-параболу, висоту та шанси граней.',
      modeCoin: 'Монетка',
      modeDice: 'Кубик',
      runSim: 'Новий кидок',
      listenMic: 'Ловити звук',
      listening: 'Слухаю...',
      flightTime: 'Час польоту',
      peakHeight: 'Макс. висота',
      launchSpeed: 'Швидкість старту',
      hits: 'Удари',
      outcome: 'Результат',
      heads: 'Орел',
      tails: 'Решка',
      audioTrack: 'Аудіо-доріжка та піки',
      heightCurve: 'Висота (см)',
      aiCheck: 'AI перевірка кадру',
      uploadFrame: 'Фото кидка',
    },
    acoustic: {
      title: 'Acoustic — Радар звуку та ударів',
      subtitle: '60 FPS спектр, водоспад частот, лічильник тапів, активний сонар-пінг та AI-класифікація аудіо.',
      startMic: 'Запустити мікрофон',
      stopMic: 'Зупинити',
      pingBtn: 'Сонар пінг',
      recordAnalyze: 'Записати 4с → AI',
      recording5s: 'Запис звуку...',
      spectrum: 'Спектр частот',
      waterfall: 'Водоспад',
      radar: 'Радар',
      threshold: 'Поріг удару',
      tapCount: 'Удари',
      peakDb: 'Пік',
      dominantHz: 'Домінант',
      echoMs: 'Затухання ехо',
      bpmLabel: 'Темп',
      causesTitle: 'Можливі джерела',
      intensity: 'Інтенсивність',
      placeholder: 'Увімкни мікрофон, щоб побачити живий спектр і сонар.',
    },
    eagleEye: {
      title: 'EagleEye — Тактична камера',
      subtitle: 'Плавні live-фільтри без лагів + кнопка Scan для AI-розмітки рамок, дистанції та тексту.',
      scanBtn: 'Сканувати кадр',
      resumeLive: 'Повернути live',
      modeDay: 'День',
      modeLowlight: 'Ніч',
      modeThermal: 'Тепло',
      modeOutline: 'Контур',
      radialMenu: 'Меню режимів',
      heading: 'Азимут (ручний)',
      detectionsTitle: 'Виявлені обʼєкти',
      textDetected: 'Знайдений текст',
      lighting: 'Освітлення',
      distanceEst: 'Орієнт. дистанція',
      uploadPhoto: 'Фото з галереї',
      placeholder: 'Увімкни камеру або завантаж фото для тактичного сканування.',
    },
  },
  ru: {
    appName: 'Signal Lab',
    nav: {
      'window-trace': 'Window Trace',
      forensics: 'Forensics',
      'lip-motion': 'Lip Motion',
      laplace: 'LAPLACE',
      acoustic: 'Acoustic',
      'eagle-eye': 'EagleEye',
      'gaze-studio': 'Gaze Studio',
      'beacon-esp': 'Beacon',
    },
    settings: 'Настройки',
    history: 'История',
    language: 'Язык',
    accent: 'Акцент',
    close: 'Закрыть',
    clearHistory: 'Очистить',
    exportAll: 'Экспорт JSON',
    emptyHistory: 'История сканов пока пуста.',
    upload: 'Загрузить',
    capture: 'Снимок',
    analyze: 'Анализировать',
    analyzing: 'Анализ...',
    stop: 'Стоп',
    reset: 'Сброс',
    errorTitle: 'Ошибка',
    retry: 'Повторить',
    copyCoords: 'Копировать',
    copied: 'Скопировано',
    exportJson: 'JSON',
    savePng: 'PNG',
    pdfReport: 'PDF отчёт',
    common: {
      confidence: 'Уверенность',
      cameraStart: 'Включить камеру',
      cameraStop: 'Выключить камеру',
      flipCamera: 'Сменить камеру',
      cameraError: 'Нет доступа к камере. Разреши доступ в браузере или загрузи файл.',
      micError: 'Нет доступа к микрофону. Разреши доступ в браузере.',
      saved: 'Сохранено в историю',
      noData: 'Нет данных',
      demoNote: 'Оценка по кадрам и физике',
    },
    windowTrace: {
      title: 'Window Trace — OSINT локатор',
      subtitle: 'Выдели окно или фасад, сравни оригинал и контурный скан и получи оценку локации.',
      viewOriginal: 'Оригинал',
      viewBlueprint: 'Контуры',
      viewSplit: 'Сравнение',
      edgeThreshold: 'Грани',
      contrast: 'Контраст',
      brightness: 'Яркость',
      cropHint: 'Двигай рамку, чтобы выделить окно, номер или здание (или оставь весь кадр).',
      resetCrop: 'Весь кадр',
      mapTitle: 'Координатная карта',
      openCoords: 'Открыть на карте',
      cluesTitle: 'Визуальные улики',
      reasoningTitle: 'Путь решения',
      altRegions: 'Альтернативные регионы',
      envLabel: 'Среда',
      timeLabel: 'Время суток',
      weatherLabel: 'Погода',
      radiusLabel: 'Радиус поиска',
      fileMeta: 'Файл',
      placeholder: 'Загрузи фото улицы, окна или сделай кадр с камеры.',
    },
    forensics: {
      title: 'Forensics — Лупа и инспектор деталей',
      subtitle: 'Увеличивай номера, знаки, отражения и мелкий текст. Инверсия, зеркало, контраст, гистограмма и AI-разбор.',
      loupeToggle: 'Лупа',
      zoomLabel: 'Зум',
      invert: 'Инверсия',
      mirror: 'Зеркало',
      grayscale: 'Ч/Б',
      contrast: 'Контраст',
      brightness: 'Яркость',
      histogram: 'Гистограмма яркости',
      extractedText: 'Прочитанный текст и цифры',
      detailsTitle: 'Найденные микродетали',
      reasoningTitle: 'Путь решения',
      lightingNotes: 'Освещение и отражения',
      placeholder: 'Загрузи фото или сделай снимок для детальной инспекции.',
      hint: 'Проведи пальцем или курсором по фото, чтобы рассмотреть фрагмент под лупой.',
    },
    lipMotion: {
      title: 'Lip Motion — Студия губ',
      subtitle: 'Запиши 3–6 сек видео без звука или загрузи клип. Вытащим кадры, зум на губы и гипотезы фразы.',
      recordBtn: 'Записать 5с',
      recording: 'Запись...',
      uploadVideo: 'Загрузить видео',
      mouthZoom: 'Зум зоны губ',
      roiHint: 'Настрой рамку на рот — анализ получит крупный план.',
      motionWave: 'Энергия движения губ',
      hypotheses: 'Вероятные фразы',
      segments: 'Сегменты артикуляции',
      honestNote: 'Без звука похожие звуки (п/б/м) трудно различить, смотри на % уверенности.',
      noSpeech: 'Чёткого движения губ не обнаружено',
      frameCount: 'Кадры',
      play: 'Играть',
      pause: 'Пауза',
      placeholder: 'Запиши короткий клип или выбери видео из галереи.',
    },
    laplace: {
      title: 'LAPLACE — Физика и аудио-повтор',
      subtitle: 'Поймай щелчок монетки или удары кубика микрофоном и смотри 3D-параболу, высоту и шансы граней.',
      modeCoin: 'Монетка',
      modeDice: 'Кубик',
      runSim: 'Новый бросок',
      listenMic: 'Ловить звук',
      listening: 'Слушаю...',
      flightTime: 'Время полёта',
      peakHeight: 'Макс. высота',
      launchSpeed: 'Скорость старта',
      hits: 'Удары',
      outcome: 'Результат',
      heads: 'Орёл',
      tails: 'Решка',
      audioTrack: 'Аудиодорожка и пики',
      heightCurve: 'Высота (см)',
      aiCheck: 'AI проверка кадра',
      uploadFrame: 'Фото броска',
    },
    acoustic: {
      title: 'Acoustic — Радар звука и ударов',
      subtitle: '60 FPS спектр, водопад частот, счётчик тапов, активный сонар-пинг и AI-классификация аудио.',
      startMic: 'Запустить микрофон',
      stopMic: 'Остановить',
      pingBtn: 'Сонар пинг',
      recordAnalyze: 'Записать 4с → AI',
      recording5s: 'Запись звука...',
      spectrum: 'Спектр частот',
      waterfall: 'Водопад',
      radar: 'Радар',
      threshold: 'Порог удара',
      tapCount: 'Удары',
      peakDb: 'Пик',
      dominantHz: 'Доминанта',
      echoMs: 'Затухание эхо',
      bpmLabel: 'Темп',
      causesTitle: 'Возможные источники',
      intensity: 'Интенсивность',
      placeholder: 'Включи микрофон, чтобы увидеть живой спектр и сонар.',
    },
    eagleEye: {
      title: 'EagleEye — Тактическая камера',
      subtitle: 'Плавные live-фильтры без лагов + кнопка Scan для AI-разметки рамок, дистанции и текста.',
      scanBtn: 'Сканировать кадр',
      resumeLive: 'Вернуть live',
      modeDay: 'День',
      modeLowlight: 'Ночь',
      modeThermal: 'Тепло',
      modeOutline: 'Контур',
      radialMenu: 'Меню режимов',
      heading: 'Азимут (ручной)',
      detectionsTitle: 'Обнаруженные объекты',
      textDetected: 'Найденный текст',
      lighting: 'Освещение',
      distanceEst: 'Ориент. дистанция',
      uploadPhoto: 'Фото из галереи',
      placeholder: 'Включи камеру или загрузи фото для тактического сканирования.',
    },
  },
  en: {
    appName: 'Signal Lab',
    nav: {
      'window-trace': 'Window Trace',
      forensics: 'Forensics',
      'lip-motion': 'Lip Motion',
      laplace: 'LAPLACE',
      acoustic: 'Acoustic',
      'eagle-eye': 'EagleEye',
      'gaze-studio': 'Gaze Studio',
      'beacon-esp': 'Beacon',
    },
    settings: 'Settings',
    history: 'History',
    language: 'Language',
    accent: 'Accent',
    close: 'Close',
    clearHistory: 'Clear',
    exportAll: 'Export JSON',
    emptyHistory: 'No saved scans yet.',
    upload: 'Upload',
    capture: 'Capture',
    analyze: 'Analyze',
    analyzing: 'Analyzing...',
    stop: 'Stop',
    reset: 'Reset',
    errorTitle: 'Error',
    retry: 'Retry',
    copyCoords: 'Copy',
    copied: 'Copied',
    exportJson: 'JSON',
    savePng: 'PNG',
    pdfReport: 'PDF Report',
    common: {
      confidence: 'Confidence',
      cameraStart: 'Start camera',
      cameraStop: 'Stop camera',
      flipCamera: 'Switch camera',
      cameraError: 'Camera access unavailable. Allow permissions or upload a file.',
      micError: 'Microphone access unavailable. Allow permissions in your browser.',
      saved: 'Saved to history',
      noData: 'No data',
      demoNote: 'Estimated from frames and physics',
    },
    windowTrace: {
      title: 'Window Trace — OSINT Locator',
      subtitle: 'Select a window or facade, compare original vs edge scan, and estimate probable location.',
      viewOriginal: 'Original',
      viewBlueprint: 'Edges',
      viewSplit: 'Compare',
      edgeThreshold: 'Edges',
      contrast: 'Contrast',
      brightness: 'Brightness',
      cropHint: 'Drag or adjust the crop frame around the window, plate, or building (or scan full frame).',
      resetCrop: 'Full frame',
      mapTitle: 'Coordinate Map',
      openCoords: 'Open on map',
      cluesTitle: 'Visual clues',
      reasoningTitle: 'Reasoning path',
      altRegions: 'Alternative regions',
      envLabel: 'Environment',
      timeLabel: 'Time of day',
      weatherLabel: 'Weather',
      radiusLabel: 'Search radius',
      fileMeta: 'File',
      placeholder: 'Upload a street or window photo, or snap one from your camera.',
    },
    forensics: {
      title: 'Forensics — Loupe & Detail Inspector',
      subtitle: 'Zoom into plates, signs, reflections, and fine print with invert, mirror, contrast, histogram, and AI read.',
      loupeToggle: 'Loupe',
      zoomLabel: 'Zoom',
      invert: 'Invert',
      mirror: 'Mirror',
      grayscale: 'B&W',
      contrast: 'Contrast',
      brightness: 'Brightness',
      histogram: 'Luminance histogram',
      extractedText: 'Extracted text & digits',
      detailsTitle: 'Micro-detail findings',
      reasoningTitle: 'Reasoning path',
      lightingNotes: 'Lighting & reflections',
      placeholder: 'Upload a photo or capture from camera for close inspection.',
      hint: 'Move your finger or cursor across the image to magnify any region.',
    },
    lipMotion: {
      title: 'Lip Motion — Silent Speech Studio',
      subtitle: 'Record 3–6s muted video or upload a clip to extract lip zoom frames, motion energy, and ranked phrase hypotheses.',
      recordBtn: 'Record 5s',
      recording: 'Recording...',
      uploadVideo: 'Upload video',
      mouthZoom: 'Mouth zoom',
      roiHint: 'Position the frame over the mouth so analysis receives a crisp crop.',
      motionWave: 'Lip motion energy',
      hypotheses: 'Ranked phrases',
      segments: 'Articulation cues',
      honestNote: 'Without audio, similar shapes (p/b/m) are ambiguous — rely on calibrated confidence scores.',
      noSpeech: 'No clear lip speech motion detected',
      frameCount: 'Frames',
      play: 'Play',
      pause: 'Pause',
      placeholder: 'Record a short clip or pick a video from your device.',
    },
    laplace: {
      title: 'LAPLACE — Physics & Audio Replay',
      subtitle: 'Capture real coin flicks or dice hits via microphone and inspect a 3D arc simulation, height, and probabilities.',
      modeCoin: 'Coin flip',
      modeDice: 'Dice shake',
      runSim: 'New toss',
      listenMic: 'Listen mic',
      listening: 'Listening...',
      flightTime: 'Flight time',
      peakHeight: 'Peak height',
      launchSpeed: 'Launch speed',
      hits: 'Impacts',
      outcome: 'Outcome',
      heads: 'Heads',
      tails: 'Tails',
      audioTrack: 'Audio waveform & peaks',
      heightCurve: 'Height (cm)',
      aiCheck: 'AI frame check',
      uploadFrame: 'Toss photo',
    },
    acoustic: {
      title: 'Acoustic — Sound Radar & Forensics',
      subtitle: '60 FPS spectrum, waterfall spectrogram, impact counter, active sonar ping, and AI sound classification.',
      startMic: 'Start mic',
      stopMic: 'Stop mic',
      pingBtn: 'Sonar ping',
      recordAnalyze: 'Record 4s → AI',
      recording5s: 'Recording...',
      spectrum: 'Frequency spectrum',
      waterfall: 'Waterfall',
      radar: 'Radar',
      threshold: 'Hit threshold',
      tapCount: 'Impacts',
      peakDb: 'Peak',
      dominantHz: 'Dominant',
      echoMs: 'Echo decay',
      bpmLabel: 'Cadence',
      causesTitle: 'Likely sources',
      intensity: 'Intensity',
      placeholder: 'Start the microphone to see live spectrum, radar, and hit detection.',
    },
    eagleEye: {
      title: 'EagleEye — Recon Camera',
      subtitle: 'Smooth live vision filters plus on-demand Scan for object boxes, estimated distance, and OCR text.',
      scanBtn: 'Scan frame',
      resumeLive: 'Resume live',
      modeDay: 'Day',
      modeLowlight: 'Night',
      modeThermal: 'Thermal',
      modeOutline: 'Outline',
      radialMenu: 'Mode ring',
      heading: 'Manual heading',
      detectionsTitle: 'Detected objects',
      textDetected: 'Detected text',
      lighting: 'Lighting',
      distanceEst: 'Est. distance',
      uploadPhoto: 'Upload photo',
      placeholder: 'Enable camera or upload a photo for tactical analysis.',
    },
  },
};
