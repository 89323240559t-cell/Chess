# Gemini Chess Vision

Шахматный помощник: камера распознаёт доску и фигуры на телефоне, Stockfish предлагает ход.

Открыть: https://89323240559t-cell.github.io/Chess/

## Компоненты и лицензии
Проект распространяется по AGPL-3.0 (файл LICENSE).

- Модели распознавания фигур и углов: ChessCam, © Pbatch, AGPL-3.0, https://github.com/Pbatch/CameraChessWeb (версия перед коммитом 40df7d5)
- Stockfish.js 19, GPLv3, https://github.com/nmrugg/stockfish.js
- TensorFlow.js 4.22.0, Apache-2.0
- chess.js 1.4.0, BSD-2-Clause

Исходный код приложения лежит в `src/`, готовая страница — `index.html` и файлы в `assets/` (собираются скриптом `src/build_web.py`).
