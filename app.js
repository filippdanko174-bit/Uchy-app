(() => {
  "use strict";

  const DEFAULT_CSV_URL = "";
  const $ = id => document.getElementById(id);
  const LETTERS = ["А", "Б", "В", "Г"];

  function readJSON(key, fallback) {
    try {
      const value = localStorage.getItem(key);
      return value ? JSON.parse(value) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  const state = {
    terms: [],
    settings: { csvUrl: localStorage.getItem("uchy_csv_url") || DEFAULT_CSV_URL },
    stats: readJSON("uchy_stats", { points: 0, correct: 0, answered: 0, sessions: 0 }),
    session: null,
    installPrompt: null,
    toastTimer: null
  };

  function saveStats() {
    localStorage.setItem("uchy_stats", JSON.stringify(state.stats));
  }

  function escapeHTML(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, char => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[char]));
  }

  function normalize(value) {
    return String(value || "").toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim();
  }

  function shuffle(items) {
    const result = items.slice();
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  function setSync(text, kind) {
    $("syncText").textContent = text;
    $("syncState").className = "sync-pill" + (kind ? " " + kind : "");
  }

  function showToast(message) {
    const toast = $("toast");
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => toast.classList.remove("show"), 2600);
  }

  function accuracy() {
    return state.stats.answered
      ? Math.round(state.stats.correct / state.stats.answered * 100)
      : 0;
  }

  function renderHome() {
    const percent = accuracy();
    $("termCount").textContent = state.terms.length ? state.terms.length : "—";
    $("accuracyHome").textContent = percent + "%";
    $("pointsHome").textContent = state.stats.points;
    $("correctTotal").textContent = state.stats.correct;
    $("accuracyBadge").textContent = percent + "% верно";
    $("answeredTotal").textContent = state.stats.answered + " ответов";
    $("sessionsTotal").textContent = state.stats.sessions + " тренировок";
    $("homeProgressFill").style.width = percent + "%";

    if (state.terms.length) {
      $("dataNoteText").textContent = "Загружено " + state.terms.length + " терминов. Последняя база доступна на этом устройстве.";
    } else {
      $("dataNoteText").textContent = "Термины пока не загружены. Проверь доступ к таблице или импортируй CSV в настройках.";
    }
  }

  function renderStats() {
    const percent = accuracy();
    $("statsPoints").textContent = state.stats.points;
    $("statsAccuracy").textContent = percent + "%";
    $("statsCorrect").textContent = state.stats.correct;
    $("statsSessions").textContent = state.stats.sessions;
    $("statsRatio").textContent = state.stats.correct + " из " + state.stats.answered;
    $("statsPercent").textContent = percent + "%";
    $("statsProgressFill").style.width = percent + "%";
  }

  function renderLibrary() {
    const query = normalize($("librarySearch").value);
    const filtered = state.terms.filter(item =>
      normalize(item.term).includes(query) ||
      normalize(item.definition).includes(query) ||
      normalize(item.category).includes(query)
    );

    $("libraryCount").textContent = filtered.length + " из " + state.terms.length + " терминов";
    $("termList").innerHTML = filtered.map((item, index) =>
      '<article class="term-row">' +
        '<div class="term-row-head"><strong>' + escapeHTML(item.term) + '</strong><em>' + String(index + 1).padStart(2, "0") + '</em></div>' +
        '<p>' + escapeHTML(item.definition) + '</p>' +
        (item.category ? '<small class="term-category">' + escapeHTML(item.category) + '</small>' : '') +
      '</article>'
    ).join("");
    $("libraryEmpty").hidden = filtered.length !== 0;
  }

  function renderAll() {
    renderHome();
    renderStats();
    renderLibrary();
  }

  function setView(name) {
    const views = ["home", "study", "library", "stats"];
    views.forEach(view => $(view + "View").classList.toggle("active", view === name));
    document.querySelectorAll(".nav-item").forEach(button => {
      button.classList.toggle("active", button.dataset.view === name);
    });
    if (name === "library") renderLibrary();
    if (name === "stats") renderStats();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function parseCSV(text) {
    const clean = String(text || "").replace(/^\uFEFF/, "");
    const sample = clean.split(/\r?\n/).slice(0, 6).join("\n");
    const delimiters = [",", ";", "\t"];
    const delimiter = delimiters.map(char => ({
      char,
      count: sample.split(char).length - 1
    })).sort((a, b) => b.count - a.count)[0].char;

    const rows = [];
    let row = [];
    let field = "";
    let quoted = false;

    for (let i = 0; i < clean.length; i++) {
      const char = clean[i];
      if (char === '"') {
        if (quoted && clean[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = !quoted;
        }
      } else if (char === delimiter && !quoted) {
        row.push(field.trim());
        field = "";
      } else if ((char === "\n" || char === "\r") && !quoted) {
        if (char === "\r" && clean[i + 1] === "\n") i++;
        row.push(field.trim());
        if (row.some(cell => cell !== "")) rows.push(row);
        row = [];
        field = "";
      } else {
        field += char;
      }
    }

    row.push(field.trim());
    if (row.some(cell => cell !== "")) rows.push(row);
    return rows;
  }

  function buildTerms(csvText) {
    const rows = parseCSV(csvText);
    if (!rows.length) throw new Error("CSV-файл пустой.");

    const headers = rows[0].map(normalize);
    const termKeys = ["термин", "понятие", "слово", "название термина", "вопрос", "правило", "term", "title", "name"];
    const definitionKeys = ["определение", "значение", "описание", "объяснение", "ответ", "суть", "расшифровка", "definition", "meaning", "explanation", "description", "answer"];
    const termIndex = headers.findIndex(value => termKeys.some(key => value === key || value.includes(key)));
    const definitionIndex = headers.findIndex(value => definitionKeys.some(key => value === key || value.includes(key)));

    let start = 0;
    let left = 0;
    let right = 1;
    let categoryIndex = -1;

    if (termIndex >= 0 && definitionIndex >= 0 && termIndex !== definitionIndex) {
      start = 1;
      left = termIndex;
      right = definitionIndex;
      categoryIndex = headers.findIndex((value, index) =>
        index !== left && index !== right &&
        ["категория", "раздел", "тема", "category", "section", "topic"].some(key => value === key || value.includes(key))
      );
    }

    const unique = new Set();
    const result = [];
    for (let i = start; i < rows.length; i++) {
      const cells = rows[i];
      const term = String(cells[left] || "").trim();
      const definition = String(cells[right] || "").trim();
      if (!term || !definition) continue;
      const key = normalize(term);
      if (unique.has(key)) continue;
      unique.add(key);
      result.push({
        term,
        definition,
        category: categoryIndex >= 0 ? String(cells[categoryIndex] || "").trim() : ""
      });
    }

    if (!result.length) {
      throw new Error("Не нашёл пары «термин — определение». Нужны минимум два заполненных столбца.");
    }
    return result;
  }

  function saveTerms(terms) {
    state.terms = terms;
    try {
      localStorage.setItem("uchy_terms_cache", JSON.stringify(terms));
    } catch (_) {
      showToast("База слишком большая для кэша устройства");
    }
    renderAll();
  }

  async function loadBundledData() {
    const responses = await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        fetch("./terms-data-" + (index + 1) + ".b64", { cache: "no-store" })
      )
    );
    for (const response of responses) {
      if (!response.ok) throw new Error("Не удалось загрузить часть встроенной базы.");
    }

    const encoded = (await Promise.all(responses.map(response => response.text()))).join("").replace(/\s+/g, "");
    const binary = atob(encoded);
    const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
    if (typeof DecompressionStream === "undefined") {
      throw new Error("Браузер не поддерживает распаковку базы. Обнови Chrome.");
    }

    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    const packed = JSON.parse(await new Response(stream).text());
    if (!Array.isArray(packed) || !Array.isArray(packed[0]) || !Array.isArray(packed[1])) {
      throw new Error("Формат встроенной базы повреждён.");
    }

    const categories = packed[0];
    const kinds = ["rule", "term", "abbr", "fact", "note"];
    const terms = packed[1].map(entry => ({
      term: String(entry[0] || ""),
      definition: String(entry[1] || ""),
      category: String(categories[entry[2]] || ""),
      kind: kinds[entry[3]] || "rule"
    })).filter(entry => entry.term && entry.definition);

    if (terms.length !== 296) {
      throw new Error("Встроенная база неполная: получено " + terms.length + " карточек вместо 296.");
    }

    saveTerms(terms);
    setSync("База из Excel", "ok");
    $("dataNoteText").textContent = "Загружено " + terms.length + " карточек из Excel. База сохранена на устройстве.";
    return terms;
  }

  async function loadSheet() {
    setSync("Загружаем базу", "");
    const url = state.settings.csvUrl;
    if (url) {
      try {
        const response = await fetch(url, { cache: "no-store", mode: "cors" });
        if (!response.ok) throw new Error("Источник ответил кодом " + response.status);
        const csv = await response.text();
        if (/<html[\s>]|accounts\.google|ServiceLogin/i.test(csv.slice(0, 1200))) {
          throw new Error("Таблица недоступна для просмотра по ссылке.");
        }
        const terms = buildTerms(csv);
        saveTerms(terms);
        setSync("Таблица обновлена", "ok");
        $("dataNoteText").textContent = "Синхронизация завершена. Загружено " + terms.length + " карточек.";
        $("modalStatus").textContent = "Успешно загружено: " + terms.length + " карточек.";
        return;
      } catch (error) {
        $("modalStatus").textContent = "CSV не загрузился: " + error.message + " Используется база из Excel.";
      }
    }

    try {
      await loadBundledData();
    } catch (error) {
      const cached = readJSON("uchy_terms_cache", []);
      if (Array.isArray(cached) && cached.length) {
        state.terms = cached;
        setSync("Сохранённая база", "ok");
        $("dataNoteText").textContent = "Не удалось загрузить источники. Используется сохранённая база: " + cached.length + " карточек.";
        renderAll();
      } else {
        setSync("Ошибка загрузки базы", "error");
        $("dataNoteText").textContent = error.message || "Не удалось загрузить встроенную базу.";
        renderAll();
      }
    }
  }
  function openSettings() {
    $("csvUrlInput").value = state.settings.csvUrl || DEFAULT_CSV_URL;
    $("modalStatus").textContent = "";
    $("modalBackdrop").hidden = false;
  }

  function closeSettings() {
    $("modalBackdrop").hidden = true;
  }

  function startSession(mode) {
    if (state.terms.length < 2) {
      showToast("Сначала загрузи хотя бы два термина");
      openSettings();
      return;
    }
    const queue = shuffle(state.terms).slice(0, Math.min(10, state.terms.length));
    state.session = {
      mode,
      queue,
      index: 0,
      lives: 2,
      correct: 0,
      wrong: 0,
      points: 0,
      locked: false,
      failed: false
    };
    $("modeLabel").textContent = mode === "exam" ? "ЭКЗАМЕН" : "ТРЕНИРОВКА";
    $("questionTag").textContent = mode === "exam" ? "ЭКЗАМЕН • БЕЗ ПОДСКАЗОК" : "ВЫБЕРИ ПРАВИЛЬНОЕ ОПРЕДЕЛЕНИЕ";
    setView("study");
    renderQuestion();
  }

  function renderQuestion() {
    const session = state.session;
    if (!session) return;
    const question = session.queue[session.index];
    const otherDefinitions = shuffle(state.terms.filter(item =>
      normalize(item.definition) !== normalize(question.definition)
    ));
    const uniqueDefinitions = [];
    const seen = new Set([normalize(question.definition)]);
    for (const item of otherDefinitions) {
      const key = normalize(item.definition);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      uniqueDefinitions.push(item.definition);
      if (uniqueDefinitions.length >= 3) break;
    }
    const options = shuffle([question.definition].concat(uniqueDefinitions));
    session.currentOptions = options;

    $("questionCounter").textContent = "Вопрос " + (session.index + 1) + " из " + session.queue.length;
    $("questionProgressFill").style.width = (session.index / session.queue.length * 100) + "%";
    $("questionTerm").textContent = question.term;
    $("questionPrompt").textContent = question.prompt ||
      (question.kind === "rule" ? "Что устанавливает этот пункт?" :
       question.kind === "abbr" ? "Что означает это сокращение?" :
       question.kind === "term" ? "Что означает этот термин?" : "Что говорится в этом правиле?");
    $("questionTag").textContent = question.category || (session.mode === "exam" ? "ЭКЗАМЕН" : "ТРЕНИРОВКА");
    $("answerCountLabel").textContent = options.length + " варианта";
    $("livesDisplay").innerHTML = session.mode === "exam"
      ? "ЭКЗАМЕН"
      : '<span class="' + (session.lives < 1 ? "lost" : "") + '">♥</span> <span class="' + (session.lives < 2 ? "lost" : "") + '">♥</span>';
    $("answerList").innerHTML = options.map((answer, index) =>
      '<button class="answer-option" type="button" data-choice="' + index + '">' +
        '<span class="answer-letter">' + LETTERS[index] + '</span>' +
        '<span class="answer-text">' + escapeHTML(answer) + '</span>' +
      '</button>'
    ).join("");
    $("feedback").hidden = true;
    $("feedback").textContent = "";
    $("feedback").className = "feedback";
    $("nextQuestionBtn").hidden = true;
    $("nextQuestionBtn").innerHTML = "Дальше <span>→</span>";
    session.locked = false;
    session.failed = false;
  }

  function chooseAnswer(index) {
    const session = state.session;
    if (!session || session.locked) return;
    session.locked = true;

    const question = session.queue[session.index];
    const chosen = session.currentOptions[index];
    const isCorrect = normalize(chosen) === normalize(question.definition);
    const buttons = Array.from($("answerList").querySelectorAll(".answer-option"));

    buttons.forEach((button, buttonIndex) => {
      button.disabled = true;
      const value = session.currentOptions[buttonIndex];
      if (normalize(value) === normalize(question.definition)) button.classList.add("correct");
      if (buttonIndex === index && !isCorrect) button.classList.add("incorrect");
    });

    state.stats.answered += 1;
    if (isCorrect) {
      session.correct += 1;
      session.points += 10;
      state.stats.correct += 1;
      state.stats.points += 10;
      $("feedback").classList.add("good");
      $("feedback").textContent = "Верно! +10 баллов. Продолжай в том же темпе.";
    } else {
      session.wrong += 1;
      session.lives -= 1;
      $("feedback").classList.add("bad");
      $("feedback").textContent = "Не совсем. Правильный ответ: " + question.definition;
      if (session.mode === "exam") session.failed = true;
    }
    saveStats();
    renderHome();
    renderStats();

    $("feedback").hidden = false;
    $("nextQuestionBtn").hidden = false;
    if (session.failed || session.lives <= 0) {
      $("nextQuestionBtn").textContent = "Посмотреть результат";
    }
  }

  function finishSession() {
    const session = state.session;
    if (!session) return;
    state.stats.sessions += 1;
    saveStats();
    const total = session.queue.length;
    const result = session.mode === "exam" && session.failed
      ? "Экзамен завершён. Правильных ответов: " + session.correct + " из " + total + "."
      : "Готово! " + session.correct + " из " + total + " правильных, +" + session.points + " баллов.";
    state.session = null;
    renderAll();
    setView("home");
    showToast(result);
  }

  function nextQuestion() {
    const session = state.session;
    if (!session) return;
    if (session.failed || session.lives <= 0 || session.index + 1 >= session.queue.length) {
      finishSession();
      return;
    }
    session.index += 1;
    renderQuestion();
  }

  function importCSVFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const terms = buildTerms(reader.result);
        saveTerms(terms);
        setSync("CSV импортирован", "ok");
        $("dataNoteText").textContent = "Из файла загружено " + terms.length + " терминов. База сохранена на устройстве.";
        $("modalStatus").textContent = "Импортировано: " + terms.length + " терминов.";
        showToast("База терминов обновлена");
        closeSettings();
      } catch (error) {
        $("modalStatus").textContent = error.message;
      }
    };
    reader.onerror = () => {
      $("modalStatus").textContent = "Не удалось прочитать файл.";
    };
    reader.readAsText(file, "UTF-8");
  }

  document.querySelectorAll("[data-view]").forEach(button => {
    button.addEventListener("click", event => {
      event.preventDefault();
      setView(button.dataset.view);
    });
  });
  $("practiceBtn").addEventListener("click", () => startSession("practice"));
  $("examBtn").addEventListener("click", () => startSession("exam"));
  $("quitStudyBtn").addEventListener("click", () => {
    if (state.session && confirm("Завершить текущую попытку?")) {
      state.session = null;
      setView("home");
    }
  });
  $("nextQuestionBtn").addEventListener("click", nextQuestion);
  $("answerList").addEventListener("click", event => {
    const button = event.target.closest("[data-choice]");
    if (button) chooseAnswer(Number(button.dataset.choice));
  });
  $("librarySearch").addEventListener("input", renderLibrary);
  $("settingsBtn").addEventListener("click", openSettings);
  $("noteSettingsBtn").addEventListener("click", openSettings);
  $("closeModalBtn").addEventListener("click", closeSettings);
  $("modalBackdrop").addEventListener("click", event => {
    if (event.target === $("modalBackdrop")) closeSettings();
  });
  $("saveUrlBtn").addEventListener("click", () => {
    const url = $("csvUrlInput").value.trim();
    if (!url || !/^https:\/\/.+/i.test(url)) {
      $("modalStatus").textContent = "Вставь полную HTTPS-ссылку на CSV.";
      return;
    }
    state.settings.csvUrl = url;
    localStorage.setItem("uchy_csv_url", url);
    loadSheet();
  });
  $("importCsvBtn").addEventListener("click", () => $("csvFileInput").click());
  $("csvFileInput").addEventListener("change", event => {
    importCSVFile(event.target.files && event.target.files[0]);
    event.target.value = "";
  });
  $("resetStatsBtn").addEventListener("click", () => {
    if (!confirm("Сбросить баллы и статистику? База терминов останется.")) return;
    state.stats = { points: 0, correct: 0, answered: 0, sessions: 0 };
    saveStats();
    renderAll();
    showToast("Статистика сброшена");
  });

  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    state.installPrompt = event;
    $("installBtn").hidden = false;
  });
  $("installBtn").addEventListener("click", async () => {
    if (!state.installPrompt) return;
    state.installPrompt.prompt();
    await state.installPrompt.userChoice;
    state.installPrompt = null;
    $("installBtn").hidden = true;
  });

  const cachedTerms = readJSON("uchy_terms_cache", []);
  if (Array.isArray(cachedTerms) && cachedTerms.length) {
    state.terms = cachedTerms;
    setSync("Сохранённая база", "ok");
  }
  renderAll();
  loadSheet();

  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
  }
})();