(() => {
  "use strict";

  const STORAGE_KEYS = {
    mode: "online_test_mode_v1",
    history: "online_test_history_v1",
    customQuizzes: "online_test_custom_quizzes_v1",
    hiddenBuiltins: "online_test_hidden_builtins_v1",
    sessionPrefix: "online_test_session_v1:",
  };

  const JSON_PROMPT_TEXT = `Hãy đọc đề bài tiếng Anh từ VĂN BẢN hoặc HÌNH ẢNH tôi cung cấp (ảnh chụp đề, ảnh màn hình, nhiều trang) và chuyển thành đúng 1 file JSON hợp lệ (chỉ trả về JSON, không thêm giải thích bên ngoài).

Hướng dẫn đọc nội dung (đặc biệt khi gửi hình ảnh):
- Đọc chính xác toàn bộ đoạn văn đọc hiểu, câu hỏi, câu gốc/từ gợi ý và các đáp án theo đúng thứ tự (nếu có nhiều ảnh thì ghép liền mạch phần bị ngắt giữa 2 trang).
- Bỏ qua số trang, header/footer, watermark hoặc chữ viết tay/khoanh bút của người làm bài — KHÔNG coi vết khoanh tay hay câu viết tay của người làm bài là đáp án đúng (chỉ dùng đáp án chính thức nếu có key riêng).
- Nếu không có đáp án sẵn, hãy tự đưa ra đáp án đúng nhất và ghi chú ngắn gọn lý do trong "explanation". Nếu chữ trong ảnh bị mờ/không rõ, ghi chú lại trong "explanation".

Yêu cầu cấu trúc JSON:
- Các trường gốc: "id" (chuỗi slug không dấu), "title", "description", "level" (ví dụ "B1-B2"), "items" (mảng).
- Mỗi phần tử trong "items" thuộc 1 trong 3 dạng:
  1. Câu hỏi trắc nghiệm đơn:
     { "id": "q1", "type": "single", "question": "...", "options": ["A", "B", "C", "D"], "answer": 0, "explanation": "..." }
     (với "answer" là chỉ số bắt đầu từ 0: 0 = A, 1 = B, 2 = C, 3 = D)
  2. Bài đọc hiểu (nhiều câu hỏi dùng chung 1 đoạn văn):
     { "id": "p1", "type": "passage", "title": "Tiêu đề đoạn văn", "passage": ["Đoạn 1...", "Đoạn 2..."], "questions": [ { "id": "p1-q1", "question": "...", "options": ["A", "B", "C", "D"], "answer": 1, "explanation": "..." } ] }
  3. Viết lại câu / viết câu từ từ gợi ý (tự luận gõ câu):
     - Dạng viết lại câu nghĩa không đổi:
       { "id": "rw1", "type": "rewrite", "question": "Rewrite the sentence so that it has the same meaning:", "prompt": "She started learning English five years ago.", "starter": "She has", "answers": ["She has been learning English for five years.", "She has learned English for five years."], "explanation": "..." }
     - Dạng viết câu theo từ gợi ý:
       { "id": "rw2", "type": "rewrite", "question": "Write a complete sentence using the given words:", "prompt": "despite / heavy rain / they / went / out", "answers": ["Despite the heavy rain, they went out.", "They went out despite the heavy rain."], "explanation": "..." }
     (có thể bỏ "starter" nếu đề không cho sẵn từ mở đầu; luôn liệt kê các đáp án đúng phổ biến vào mảng "answers" — ví dụ có/không viết tắt, Anh-Anh/Anh-Mỹ, hoặc các cách đảo vế hợp lệ)
- Giữ nguyên câu chữ tiếng Anh, không bỏ sót câu hỏi nào.
- "explanation": viết ngắn gọn bằng tiếng Việt hoặc tiếng Anh.
- Đảm bảo JSON hợp lệ (dùng dấu ngoặc kép ", không có dấu phẩy thừa ở cuối).

--- GỬI ẢNH CHỤP ĐỀ HOẶC DÁN VĂN BẢN Ở ĐÂY ---`;

  const LETTERS = ["A", "B", "C", "D", "E", "F"];

  const state = {
    view: "home", // "home" | "quiz" | "results"
    selectedMode: loadMode(), // "practice" | "exam"
    quizzes: [],
    loadError: null,
    activeQuiz: null, // raw quiz meta + flattened questions
    session: null, // { quizId, mode, currentIndex, answers, flagged, elapsedSeconds, startedAt }
    reviewFilter: "all", // "all" | "wrong" | "flagged"
    timerId: null,
  };

  const elApp = document.getElementById("app");
  const elTopbarRight = document.getElementById("topbarRight");
  const elBrandBtn = document.getElementById("brandBtn");
  const elModalBackdrop = document.getElementById("modalBackdrop");
  const elModalTitle = document.getElementById("modalTitle");
  const elModalBody = document.getElementById("modalBody");
  const elModalActions = document.getElementById("modalActions");

  /* -------------------- Storage Helpers -------------------- */

  function loadMode() {
    try {
      const m = localStorage.getItem(STORAGE_KEYS.mode);
      return m === "exam" ? "exam" : "practice";
    } catch {
      return "practice";
    }
  }

  function saveMode(mode) {
    try {
      localStorage.setItem(STORAGE_KEYS.mode, mode);
    } catch {
      // ignore storage quota errors
    }
  }

  function loadHistory() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEYS.history) || "{}");
    } catch {
      return {};
    }
  }

  function saveQuizResult(quizId, summary) {
    const history = loadHistory();
    const prev = history[quizId];
    const bestPercent = prev ? Math.max(prev.bestPercent, summary.percent) : summary.percent;
    history[quizId] = {
      bestPercent,
      lastPercent: summary.percent,
      lastCorrect: summary.correct,
      total: summary.total,
      lastMode: summary.mode,
      updatedAt: new Date().toISOString(),
    };
    try {
      localStorage.setItem(STORAGE_KEYS.history, JSON.stringify(history));
    } catch {
      // ignore
    }
  }

  function getSavedSession(quizId) {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.sessionPrefix + quizId);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function persistSession() {
    if (!state.session) return;
    try {
      localStorage.setItem(
        STORAGE_KEYS.sessionPrefix + state.session.quizId,
        JSON.stringify(state.session)
      );
    } catch {
      // ignore
    }
  }

  function clearSavedSession(quizId) {
    try {
      localStorage.removeItem(STORAGE_KEYS.sessionPrefix + quizId);
    } catch {
      // ignore
    }
  }

  function loadCustomQuizzes() {
    try {
      const list = JSON.parse(localStorage.getItem(STORAGE_KEYS.customQuizzes) || "[]");
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }

  function saveCustomQuizzes(list) {
    try {
      localStorage.setItem(STORAGE_KEYS.customQuizzes, JSON.stringify(list));
    } catch {
      throw new Error("Could not save quiz to browser storage (storage may be full).");
    }
  }

  function getCustomQuizMetaList() {
    return loadCustomQuizzes().map((raw) => {
      const flat = flattenQuiz(raw);
      return {
        id: flat.id,
        title: flat.title,
        description: flat.description,
        level: flat.level,
        questionCount: flat.questions.length,
        passageCount: flat.passageCount,
        isCustom: true,
      };
    });
  }

  function loadHiddenBuiltins() {
    try {
      const list = JSON.parse(localStorage.getItem(STORAGE_KEYS.hiddenBuiltins) || "[]");
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }

  function hideBuiltinQuiz(quizId) {
    const set = new Set(loadHiddenBuiltins());
    set.add(quizId);
    try {
      localStorage.setItem(STORAGE_KEYS.hiddenBuiltins, JSON.stringify([...set]));
    } catch {
      // ignore
    }
    clearSavedSession(quizId);
    renderHome();
  }

  function restoreHiddenBuiltins() {
    try {
      localStorage.removeItem(STORAGE_KEYS.hiddenBuiltins);
    } catch {
      // ignore
    }
    renderHome();
  }

  function getAllQuizMetas() {
    const hidden = new Set(loadHiddenBuiltins());
    const visibleBuiltins = state.quizzes.filter((q) => !hidden.has(q.id));
    return [...getCustomQuizMetaList(), ...visibleBuiltins];
  }

  function validateRawQuiz(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new Error("JSON must be an object with an 'items' array.");
    }
    if (!Array.isArray(raw.items) || raw.items.length === 0) {
      throw new Error("Missing or empty 'items' array.");
    }
    const flat = flattenQuiz({ ...raw, id: raw.id || "tmp" });
    if (flat.questions.length === 0) {
      throw new Error("No valid questions found in 'items'.");
    }
    flat.questions.forEach((q, i) => {
      if (!q.question || typeof q.question !== "string") {
        throw new Error(`Question ${i + 1} is missing the 'question' text.`);
      }
      if (q.type === "rewrite") {
        if (!Array.isArray(q.answers) || q.answers.length === 0 || q.answers.some((a) => typeof a !== "string" || !a.trim())) {
          throw new Error(`Question ${i + 1} (rewrite) needs a non-empty 'answers' array of strings.`);
        }
      } else {
        if (!Array.isArray(q.options) || q.options.length < 2) {
          throw new Error(`Question ${i + 1} needs at least 2 options.`);
        }
        if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer >= q.options.length) {
          throw new Error(`Question ${i + 1} has invalid 'answer' index (must be 0 to ${q.options.length - 1}).`);
        }
      }
    });
    const cleanId =
      typeof raw.id === "string" && raw.id.trim()
        ? raw.id.trim()
        : `custom-${Date.now()}`;
    return {
      ...raw,
      id: cleanId,
      title: typeof raw.title === "string" && raw.title.trim() ? raw.title.trim() : "Imported Quiz",
    };
  }

  function importQuizFromText(text) {
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (err) {
      throw new Error(`Invalid JSON syntax: ${err.message}`);
    }
    const valid = validateRawQuiz(parsed);
    const list = loadCustomQuizzes();
    const existingIdx = list.findIndex((q) => q.id === valid.id);
    if (existingIdx >= 0) {
      list[existingIdx] = valid;
    } else {
      list.unshift(valid);
    }
    saveCustomQuizzes(list);
    return valid;
  }

  function deleteCustomQuiz(quizId) {
    const list = loadCustomQuizzes().filter((q) => q.id !== quizId);
    saveCustomQuizzes(list);
    clearSavedSession(quizId);
    renderHome();
  }

  /* -------------------- Utilities -------------------- */

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatTime(totalSeconds) {
    const s = Math.max(0, Math.floor(totalSeconds));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    const mm = String(m).padStart(2, "0");
    const ss = String(sec).padStart(2, "0");
    return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
  }

  function normalizeParagraphs(passage) {
    if (Array.isArray(passage)) {
      return passage.map((p) => String(p).trim()).filter(Boolean);
    }
    return String(passage || "")
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter(Boolean);
  }

  function normalizeSentence(str) {
    return String(str || "")
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/\s+/g, " ")
      .trim()
      .replace(/[.!?]+$/g, "")
      .trim()
      .toLowerCase();
  }

  function isAnsweredValue(q, val) {
    if (q.type === "rewrite") {
      return typeof val === "string" && val.trim().length > 0;
    }
    return val !== undefined && val !== null;
  }

  function isQuestionCorrect(q, val) {
    if (!isAnsweredValue(q, val)) return false;
    if (q.type === "rewrite") {
      const userNorm = normalizeSentence(val);
      const userWithStarter = q.starter ? normalizeSentence(`${q.starter} ${val}`) : "";
      return q.answers.some((ans) => {
        const ansNorm = normalizeSentence(ans);
        return ansNorm === userNorm || (userWithStarter && ansNorm === userWithStarter);
      });
    }
    return val === q.answer;
  }

  function normalizeQuestionItem(q, fallbackId, passageMeta) {
    const isRewrite =
      q.type === "rewrite" ||
      (!Array.isArray(q.options) && (Array.isArray(q.answers) || typeof q.answer === "string"));

    if (isRewrite) {
      const rawAnswers = Array.isArray(q.answers)
        ? q.answers
        : typeof q.answer === "string"
          ? [q.answer]
          : [];
      return {
        id: q.id || fallbackId,
        type: "rewrite",
        question: q.question,
        prompt: q.prompt ? String(q.prompt) : "",
        starter: q.starter ? String(q.starter) : "",
        answers: rawAnswers.map((a) => String(a).trim()).filter(Boolean),
        explanation: q.explanation || "",
        passage: passageMeta,
      };
    }

    return {
      id: q.id || fallbackId,
      type: "single",
      question: q.question,
      options: Array.isArray(q.options) ? q.options : [],
      answer: Number(q.answer),
      explanation: q.explanation || "",
      passage: passageMeta,
    };
  }

  function flattenQuiz(raw) {
    const items = Array.isArray(raw.items) ? raw.items : [];
    const questions = [];
    let passageCounter = 0;

    for (const item of items) {
      if (item.type === "passage" && Array.isArray(item.questions)) {
        passageCounter += 1;
        const paragraphs = normalizeParagraphs(item.passage);
        const totalInPassage = item.questions.length;
        item.questions.forEach((q, idx) => {
          questions.push(
            normalizeQuestionItem(q, `p${passageCounter}-q${idx + 1}`, {
              number: passageCounter,
              title: item.title || `Reading Passage ${passageCounter}`,
              paragraphs,
              indexInPassage: idx + 1,
              totalInPassage,
            })
          );
        });
      } else {
        questions.push(normalizeQuestionItem(item, `q${questions.length + 1}`, null));
      }
    }

    return {
      id: raw.id,
      title: raw.title || "Untitled Quiz",
      description: raw.description || "",
      level: raw.level || "",
      timeLimitMinutes: raw.timeLimitMinutes ? Number(raw.timeLimitMinutes) : null,
      questions,
      passageCount: passageCounter,
    };
  }

  function computeResults() {
    const questions = state.activeQuiz.questions;
    const answers = state.session.answers;
    let correct = 0;
    let answered = 0;

    questions.forEach((q) => {
      const val = answers[q.id];
      if (isAnsweredValue(q, val)) {
        answered += 1;
        if (isQuestionCorrect(q, val)) correct += 1;
      }
    });

    const total = questions.length;
    const percent = total > 0 ? Math.round((correct / total) * 100) : 0;

    return {
      correct,
      answered,
      skipped: total - answered,
      wrong: answered - correct,
      total,
      percent,
      mode: state.session.mode,
      elapsedSeconds: state.session.elapsedSeconds,
    };
  }

  /* -------------------- Timer -------------------- */

  function stopTimer() {
    if (state.timerId !== null) {
      clearInterval(state.timerId);
      state.timerId = null;
    }
  }

  function startTimer() {
    stopTimer();
    state.timerId = setInterval(() => {
      if (state.view !== "quiz" || !state.session) {
        stopTimer();
        return;
      }
      state.session.elapsedSeconds += 1;
      persistSession();
      const timerEl = document.getElementById("timerValue");
      if (timerEl) {
        timerEl.textContent = formatTime(state.session.elapsedSeconds);
      }
    }, 1000);
  }

  /* -------------------- Modal -------------------- */

  function showModal({ title, body, customContent, wide = false, actions }) {
    const modalEl = elModalBackdrop.querySelector(".modal");
    modalEl.classList.toggle("modal-wide", Boolean(wide));
    elModalTitle.textContent = title;

    const existingCustom = modalEl.querySelector(".modal-custom");
    if (existingCustom) existingCustom.remove();

    if (customContent) {
      elModalBody.classList.add("hidden");
      const wrap = document.createElement("div");
      wrap.className = "modal-custom";
      wrap.appendChild(customContent);
      modalEl.insertBefore(wrap, elModalActions);
    } else {
      elModalBody.classList.remove("hidden");
      elModalBody.textContent = body || "";
    }

    elModalActions.innerHTML = "";
    actions.forEach((act) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = act.className || "btn";
      btn.textContent = act.label;
      btn.addEventListener("click", () => {
        if (act.onClick) {
          const keepOpen = act.onClick(btn) === false;
          if (!keepOpen) hideModal();
        } else {
          hideModal();
        }
      });
      elModalActions.appendChild(btn);
    });
    elModalBackdrop.classList.remove("hidden");
  }

  function openPromptModal() {
    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <label class="field-label" for="jsonPromptArea">Dùng prompt này kèm ảnh chụp đề hoặc văn bản trên ChatGPT / Gemini / Claude rồi nhập JSON vào mục "Nhập đề":</label>
      <textarea id="jsonPromptArea" class="text-area prompt-box" readonly></textarea>
    `;
    const textarea = wrap.querySelector("#jsonPromptArea");
    textarea.value = JSON_PROMPT_TEXT;

    showModal({
      title: "Prompt tạo đề JSON",
      customContent: wrap,
      wide: true,
      actions: [
        { label: "Đóng", className: "btn" },
        {
          label: "Sao chép prompt",
          className: "btn btn-primary",
          onClick: (btn) => {
            const done = () => {
              btn.textContent = "Đã sao chép ✓";
              setTimeout(() => {
                btn.textContent = "Sao chép prompt";
              }, 1600);
            };
            if (navigator.clipboard && navigator.clipboard.writeText) {
              navigator.clipboard.writeText(JSON_PROMPT_TEXT).then(done).catch(() => {
                textarea.select();
                document.execCommand("copy");
                done();
              });
            } else {
              textarea.select();
              document.execCommand("copy");
              done();
            }
            return false;
          },
        },
      ],
    });
  }

  function openImportModal() {
    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <label class="field-label" for="importFileInput">Chọn file .json từ máy</label>
      <input id="importFileInput" class="file-input" type="file" accept=".json,application/json" />
      <div class="import-or">hoặc</div>
      <label class="field-label" for="importTextArea">Dán nội dung JSON vào đây</label>
      <textarea id="importTextArea" class="text-area" placeholder='{ "title": "My Quiz", "items": [...] }'></textarea>
      <div id="importError" class="form-error hidden"></div>
    `;

    const fileInput = wrap.querySelector("#importFileInput");
    const textarea = wrap.querySelector("#importTextArea");
    const errBox = wrap.querySelector("#importError");

    const showErr = (msg) => {
      errBox.textContent = msg;
      errBox.classList.remove("hidden");
    };

    fileInput.addEventListener("change", () => {
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;
      errBox.classList.add("hidden");
      const reader = new FileReader();
      reader.onload = () => {
        textarea.value = String(reader.result || "");
      };
      reader.onerror = () => showErr("Could not read the selected file.");
      reader.readAsText(file, "utf-8");
    });

    showModal({
      title: "Nhập đề (JSON)",
      customContent: wrap,
      wide: true,
      actions: [
        { label: "Hủy", className: "btn" },
        {
          label: "Nhập đề",
          className: "btn btn-primary",
          onClick: () => {
            errBox.classList.add("hidden");
            const rawText = textarea.value.trim();
            if (!rawText) {
              showErr("Vui lòng chọn file .json hoặc dán nội dung JSON.");
              return false;
            }
            try {
              importQuizFromText(rawText);
              renderHome();
              return true;
            } catch (err) {
              showErr(err.message || "Không thể nhập đề.");
              return false;
            }
          },
        },
      ],
    });
  }

  function hideModal() {
    elModalBackdrop.classList.add("hidden");
  }

  /* -------------------- Data Loading -------------------- */

  async function loadQuizList() {
    try {
      const res = await fetch("./data/index.json", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const list = await res.json();
      state.quizzes = Array.isArray(list) ? list : [];
      state.loadError = null;
    } catch (err) {
      state.loadError = err.message || "Failed to load data/index.json";
    }
    render();
  }

  async function startQuiz(meta, mode, resume = false) {
    try {
      let raw;
      if (meta.isCustom) {
        raw = loadCustomQuizzes().find((q) => q.id === meta.id);
        if (!raw) throw new Error("Imported quiz was not found in browser storage.");
      } else {
        const res = await fetch(`./data/${meta.file}`, { cache: "no-store" });
        if (!res.ok) throw new Error(`Cannot load data/${meta.file} (HTTP ${res.status})`);
        raw = await res.json();
      }
      const quiz = flattenQuiz(raw);
      if (!quiz.questions.length) {
        throw new Error("This quiz has no questions.");
      }
      state.activeQuiz = quiz;

      const saved = resume ? getSavedSession(quiz.id) : null;
      if (saved && saved.mode) {
        state.session = {
          quizId: quiz.id,
          mode: saved.mode,
          currentIndex: Math.min(saved.currentIndex || 0, quiz.questions.length - 1),
          answers: saved.answers || {},
          checked: saved.checked || {},
          flagged: saved.flagged || {},
          elapsedSeconds: saved.elapsedSeconds || 0,
        };
      } else {
        state.session = {
          quizId: quiz.id,
          mode,
          currentIndex: 0,
          answers: {},
          checked: {},
          flagged: {},
          elapsedSeconds: 0,
        };
        persistSession();
      }

      state.reviewFilter = "all";
      state.view = "quiz";
      startTimer();
      render();
      window.scrollTo({ top: 0, behavior: "instant" });
    } catch (err) {
      showModal({
        title: "Could not open quiz",
        body: err.message || "Please check the JSON file format.",
        actions: [{ label: "OK", className: "btn btn-primary" }],
      });
    }
  }

  /* -------------------- Actions -------------------- */

  function confirmExitToHome() {
    if (state.view !== "quiz") {
      goHome();
      return;
    }
    showModal({
      title: "Leave quiz?",
      body: "Your current progress is saved in this browser so you can continue later.",
      actions: [
        { label: "Stay", className: "btn" },
        {
          label: "Back to Home",
          className: "btn btn-primary",
          onClick: goHome,
        },
      ],
    });
  }

  function goHome() {
    stopTimer();
    state.view = "home";
    state.activeQuiz = null;
    state.session = null;
    render();
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function selectOption(optionIndex) {
    if (state.view !== "quiz" || !state.session || !state.activeQuiz) return;
    const q = state.activeQuiz.questions[state.session.currentIndex];
    if (!q || q.type === "rewrite") return;

    // In Practice mode, once answered it's locked so feedback stays clear
    if (state.session.mode === "practice" && state.session.answers[q.id] !== undefined) {
      return;
    }

    state.session.answers[q.id] = optionIndex;
    persistSession();
    render();
  }

  function checkRewriteAnswer() {
    if (state.view !== "quiz" || !state.session || !state.activeQuiz) return;
    const q = state.activeQuiz.questions[state.session.currentIndex];
    if (!q || q.type !== "rewrite") return;
    const val = state.session.answers[q.id];
    if (!isAnsweredValue(q, val)) {
      const inputEl = document.getElementById("rewriteInput");
      if (inputEl) inputEl.focus();
      return;
    }
    state.session.checked[q.id] = true;
    persistSession();
    render();
  }

  function countAnswered() {
    if (!state.activeQuiz || !state.session) return 0;
    return state.activeQuiz.questions.filter((q) => isAnsweredValue(q, state.session.answers[q.id])).length;
  }

  function toggleFlag() {
    if (state.view !== "quiz" || !state.session || !state.activeQuiz) return;
    const q = state.activeQuiz.questions[state.session.currentIndex];
    if (!q) return;
    if (state.session.flagged[q.id]) {
      delete state.session.flagged[q.id];
    } else {
      state.session.flagged[q.id] = true;
    }
    persistSession();
    render();
  }

  function goToQuestion(index) {
    if (!state.activeQuiz || !state.session) return;
    const clamped = Math.max(0, Math.min(index, state.activeQuiz.questions.length - 1));
    state.session.currentIndex = clamped;
    persistSession();
    render();
  }

  function requestSubmit() {
    if (!state.activeQuiz || !state.session) return;
    const total = state.activeQuiz.questions.length;
    const answered = countAnswered();
    const unanswered = total - answered;

    const finish = () => {
      stopTimer();
      const summary = computeResults();
      saveQuizResult(state.activeQuiz.id, summary);
      clearSavedSession(state.activeQuiz.id);
      state.view = "results";
      state.reviewFilter = "all";
      render();
      window.scrollTo({ top: 0, behavior: "instant" });
    };

    if (unanswered > 0) {
      showModal({
        title: state.session.mode === "exam" ? "Submit exam?" : "Finish practice?",
        body: `You still have ${unanswered} unanswered question${unanswered > 1 ? "s" : ""}. Do you want to finish and see your results?`,
        actions: [
          { label: "Keep going", className: "btn" },
          { label: "Finish now", className: "btn btn-primary", onClick: finish },
        ],
      });
    } else {
      finish();
    }
  }

  function retryQuiz(mode) {
    if (!state.activeQuiz) return;
    const meta = getAllQuizMetas().find((q) => q.id === state.activeQuiz.id);
    clearSavedSession(state.activeQuiz.id);
    if (meta) {
      startQuiz(meta, mode, false);
    } else {
      state.session = {
        quizId: state.activeQuiz.id,
        mode,
        currentIndex: 0,
        answers: {},
        checked: {},
        flagged: {},
        elapsedSeconds: 0,
      };
      persistSession();
      state.view = "quiz";
      startTimer();
      render();
    }
  }

  /* -------------------- Rendering -------------------- */

  function renderTopbar() {
    if (state.view === "quiz" && state.session && state.activeQuiz) {
      const modeLabel = state.session.mode === "practice" ? "Practice Mode" : "Exam Mode";
      const badgeClass = state.session.mode === "practice" ? "badge-practice" : "badge-exam";
      elTopbarRight.innerHTML = `
        <span class="badge ${badgeClass}">${modeLabel}</span>
        <span class="timer-pill" title="Elapsed time">⏱ <span id="timerValue">${formatTime(state.session.elapsedSeconds)}</span></span>
        <button type="button" class="btn btn-sm" id="exitQuizBtn">Exit</button>
      `;
      document.getElementById("exitQuizBtn").addEventListener("click", confirmExitToHome);
    } else if (state.view === "results") {
      elTopbarRight.innerHTML = `
        <button type="button" class="btn btn-sm" id="homeTopBtn">All Quizzes</button>
      `;
      document.getElementById("homeTopBtn").addEventListener("click", goHome);
    } else {
      elTopbarRight.innerHTML = "";
    }
  }

  function renderHome() {
    const history = loadHistory();
    const isPractice = state.selectedMode === "practice";
    const allQuizzes = getAllQuizMetas();
    const hiddenCount = loadHiddenBuiltins().length;

    let listHtml = "";
    if (state.loadError && !allQuizzes.length) {
      listHtml = `
        <div class="alert">
          <strong>Could not load quiz list.</strong> (${escapeHtml(state.loadError)})<br />
          If you opened <code>index.html</code> directly via <code>file://</code>, browsers block <code>fetch()</code>.
          You can still click <strong>Nhập đề (JSON)</strong> above, or run a local server / GitHub Pages.
        </div>
      `;
    } else if (!allQuizzes.length) {
      listHtml = `
        <div class="card">
          <p style="margin: 0 0 12px; color: var(--text-muted);">Chưa có bộ đề nào. Hãy bấm <strong>+ Nhập đề (JSON)</strong> để thêm đề mới.</p>
          ${hiddenCount > 0 ? `<button type="button" class="btn btn-sm" id="restoreBuiltinsBtn">Khôi phục đề mẫu (${hiddenCount})</button>` : ""}
        </div>
      `;
    } else {
      listHtml = `<div class="quiz-grid">${allQuizzes
        .map((q) => {
          const hist = history[q.id];
          const saved = getSavedSession(q.id);
          const hasSaved = saved && saved.answers && Object.keys(saved.answers).length > 0;
          return `
            <article class="quiz-card">
              <div class="quiz-card-top">
                <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                  ${q.level ? `<span class="badge">${escapeHtml(q.level)}</span>` : ""}
                  ${q.isCustom ? `<span class="badge badge-custom">Đã nhập</span>` : ""}
                </div>
                ${hist ? `<span class="badge badge-practice">Best: ${hist.bestPercent}%</span>` : ""}
              </div>
              <h2>${escapeHtml(q.title)}</h2>
              <p>${escapeHtml(q.description || "")}</p>
              <div class="quiz-meta">
                <span>${q.questionCount || "?"} questions</span>
                ${q.passageCount ? `<span>${q.passageCount} reading passage${q.passageCount > 1 ? "s" : ""}</span>` : ""}
                ${hasSaved ? `<span class="badge badge-flag">In progress (${Object.keys(saved.answers).length}/${q.questionCount || "?"})</span>` : ""}
              </div>
              <div class="quiz-card-actions">
                ${
                  hasSaved
                    ? `<button type="button" class="btn btn-primary" data-resume="${escapeHtml(q.id)}">Continue (${saved.mode === "practice" ? "Practice" : "Exam"})</button>
                       <button type="button" class="btn" data-start="${escapeHtml(q.id)}">Restart</button>`
                    : `<button type="button" class="btn btn-primary" data-start="${escapeHtml(q.id)}">Start ${isPractice ? "Practice" : "Exam"}</button>`
                }
                <button type="button" class="btn btn-danger-outline btn-sm" data-delete="${escapeHtml(q.id)}" data-custom="${q.isCustom ? "1" : "0"}" title="Xóa bộ đề">Xóa</button>
              </div>
            </article>
          `;
        })
        .join("")}</div>
        ${
          hiddenCount > 0
            ? `<div style="margin-top: 16px; text-align: right;">
                 <button type="button" class="btn btn-sm" id="restoreBuiltinsBtn">Khôi phục đề mẫu (${hiddenCount})</button>
               </div>`
            : ""
        }`;
    }

    elApp.innerHTML = `
      <section class="home-header">
        <div>
          <h1>English Practice</h1>
          <p>Multiple-choice, reading comprehension, and sentence rewriting — in Practice or Exam mode.</p>
        </div>
        <div class="home-header-actions">
          <button type="button" class="btn" id="promptJsonBtn">Prompt tạo đề</button>
          <button type="button" class="btn btn-primary" id="importJsonBtn">+ Nhập đề (JSON)</button>
        </div>
      </section>

      <section class="home-controls">
        <div class="mode-switch" role="group" aria-label="Quiz mode">
          <button type="button" class="mode-btn ${isPractice ? "active" : ""}" data-mode="practice">Practice Mode</button>
          <button type="button" class="mode-btn ${!isPractice ? "active" : ""}" data-mode="exam">Exam Mode</button>
        </div>
        <span class="mode-hint">
          ${
            isPractice
              ? "Instant feedback and explanation right after each answer."
              : "Answer all questions first, then submit to see your score and review."
          }
        </span>
      </section>

      ${listHtml}
    `;

    document.getElementById("promptJsonBtn").addEventListener("click", openPromptModal);
    document.getElementById("importJsonBtn").addEventListener("click", openImportModal);

    elApp.querySelectorAll("[data-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.selectedMode = btn.dataset.mode;
        saveMode(state.selectedMode);
        renderHome();
      });
    });

    elApp.querySelectorAll("[data-start]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const meta = getAllQuizMetas().find((q) => q.id === btn.dataset.start);
        if (!meta) return;
        clearSavedSession(meta.id);
        startQuiz(meta, state.selectedMode, false);
      });
    });

    elApp.querySelectorAll("[data-resume]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const meta = getAllQuizMetas().find((q) => q.id === btn.dataset.resume);
        if (!meta) return;
        startQuiz(meta, state.selectedMode, true);
      });
    });

    elApp.querySelectorAll("[data-delete]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.delete;
        const isCustom = btn.dataset.custom === "1";
        showModal({
          title: isCustom ? "Xóa bộ đề đã nhập?" : "Xóa bộ đề mẫu?",
          body: isCustom
            ? "Bộ đề này và tiến độ đang lưu sẽ bị xóa khỏi trình duyệt."
            : "Bộ đề mẫu sẽ bị ẩn khỏi danh sách (có thể khôi phục lại bất cứ lúc nào).",
          actions: [
            { label: "Hủy", className: "btn" },
            {
              label: "Xóa",
              className: "btn btn-danger-outline",
              onClick: () => (isCustom ? deleteCustomQuiz(id) : hideBuiltinQuiz(id)),
            },
          ],
        });
      });
    });

    const restoreBtn = document.getElementById("restoreBuiltinsBtn");
    if (restoreBtn) {
      restoreBtn.addEventListener("click", restoreHiddenBuiltins);
    }
  }

  function renderQuiz() {
    const quiz = state.activeQuiz;
    const session = state.session;
    const total = quiz.questions.length;
    const q = quiz.questions[session.currentIndex];
    const isRewrite = q.type === "rewrite";
    const selected = session.answers[q.id];
    const isAnswered = isAnsweredValue(q, selected);
    const isFlagged = Boolean(session.flagged[q.id]);
    const isPractice = session.mode === "practice";
    const showFeedback = isPractice && (isRewrite ? Boolean(session.checked[q.id]) : isAnswered);
    const answeredCount = countAnswered();
    const progressPct = Math.round((answeredCount / total) * 100);

    const passageHtml = q.passage
      ? `
        <aside class="card passage-pane" aria-label="Reading passage">
          <div class="passage-label">Passage ${q.passage.number} · Question ${q.passage.indexInPassage} of ${q.passage.totalInPassage}</div>
          <h2 class="passage-title">${escapeHtml(q.passage.title)}</h2>
          <div class="passage-text">
            ${q.passage.paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join("")}
          </div>
        </aside>
      `
      : "";

    let answerInputHtml = "";
    if (isRewrite) {
      const inputStateClass = showFeedback
        ? isQuestionCorrect(q, selected)
          ? "correct"
          : "wrong"
        : "";
      answerInputHtml = `
        ${q.prompt ? `<div class="rewrite-prompt-box">${escapeHtml(q.prompt)}</div>` : ""}
        ${q.starter ? `<div class="rewrite-starter">Gợi ý bắt đầu: <strong>${escapeHtml(q.starter)}</strong></div>` : ""}
        <textarea
          id="rewriteInput"
          class="rewrite-input ${inputStateClass}"
          placeholder="${q.starter ? `Nhập tiếp sau "${escapeHtml(q.starter)}" hoặc viết cả câu...` : "Nhập câu trả lời của bạn..."}"
          ${showFeedback ? "disabled" : ""}
        >${escapeHtml(typeof selected === "string" ? selected : "")}</textarea>
        ${
          isPractice && !showFeedback
            ? `<div class="rewrite-actions">
                 <button type="button" class="btn btn-primary btn-sm" id="checkRewriteBtn">Kiểm tra đáp án</button>
                 <span style="font-size: 12px; color: var(--text-muted);">hoặc nhấn <code>Ctrl + Enter</code></span>
               </div>`
            : ""
        }
      `;
    } else {
      answerInputHtml = `
        <div class="options-list">
          ${q.options
            .map((optText, idx) => {
              const classes = ["option-btn"];
              if (showFeedback) {
                if (idx === q.answer) classes.push("correct");
                else if (idx === selected) classes.push("wrong");
              } else if (idx === selected) {
                classes.push("selected");
              }
              return `
                <button
                  type="button"
                  class="${classes.join(" ")}"
                  data-opt="${idx}"
                  ${showFeedback ? "disabled" : ""}
                >
                  <span class="option-letter">${LETTERS[idx] || idx + 1}</span>
                  <span>${escapeHtml(optText)}</span>
                </button>
              `;
            })
            .join("")}
        </div>
      `;
    }

    let explanationHtml = "";
    if (showFeedback) {
      const isRight = isQuestionCorrect(q, selected);
      if (isRewrite) {
        const refList = q.answers.map((a) => `<li>${escapeHtml(a)}</li>`).join("");
        explanationHtml = `
          <div class="explanation-box ${isRight ? "is-correct" : "is-wrong"}">
            <div class="explanation-title">
              ${isRight ? "Correct!" : "Not an exact match — Compare with reference answer(s):"}
            </div>
            <ul class="answer-list">${refList}</ul>
            ${q.explanation ? `<div style="margin-top: 8px;">${escapeHtml(q.explanation)}</div>` : ""}
          </div>
        `;
      } else {
        explanationHtml = `
          <div class="explanation-box ${isRight ? "is-correct" : "is-wrong"}">
            <div class="explanation-title">
              ${isRight ? "Correct!" : `Incorrect — Correct answer: ${LETTERS[q.answer] || q.answer + 1}`}
            </div>
            ${q.explanation ? `<div>${escapeHtml(q.explanation)}</div>` : ""}
          </div>
        `;
      }
    }

    const paletteHtml = quiz.questions
      .map((item, idx) => {
        const ans = session.answers[item.id];
        const cls = ["palette-btn"];
        if (idx === session.currentIndex) cls.push("current");
        if (session.flagged[item.id]) cls.push("flagged");
        const itemAnswered = isAnsweredValue(item, ans);
        if (itemAnswered) {
          if (isPractice) {
            const itemChecked = item.type === "rewrite" ? Boolean(session.checked[item.id]) : true;
            if (itemChecked) {
              cls.push(isQuestionCorrect(item, ans) ? "correct" : "wrong");
            } else {
              cls.push("answered");
            }
          } else {
            cls.push("answered");
          }
        }
        return `<button type="button" class="${cls.join(" ")}" data-jump="${idx}" aria-label="Question ${idx + 1}">${idx + 1}</button>`;
      })
      .join("");

    elApp.innerHTML = `
      <div class="quiz-header-meta">
        <span class="quiz-title-inline">${escapeHtml(quiz.title)}</span>
        <span class="badge" id="answeredCountBadge">${answeredCount} / ${total} answered</span>
      </div>
      <div class="progress-track" aria-label="Progress">
        <div class="progress-fill" id="progressFill" style="width: ${progressPct}%"></div>
      </div>

      <div class="quiz-workspace">
        <div class="question-area ${q.passage ? "has-passage" : ""}">
          ${passageHtml}

          <section class="card">
            <div class="q-header">
              <span class="q-number">
                Question ${session.currentIndex + 1} of ${total}
                ${q.passage ? ` <span class="badge badge-passage">Reading</span>` : ""}
                ${isRewrite ? ` <span class="badge badge-rewrite">Writing</span>` : ""}
              </span>
              <button type="button" class="btn btn-sm btn-flag ${isFlagged ? "active" : ""}" id="flagBtn">
                ${isFlagged ? "★ Flagged" : "☆ Flag"}
              </button>
            </div>

            <h2 class="q-prompt">${escapeHtml(q.question)}</h2>

            ${answerInputHtml}

            ${explanationHtml}

            <div class="q-nav-footer">
              <button type="button" class="btn" id="prevBtn" ${session.currentIndex === 0 ? "disabled" : ""}>← Previous</button>
              ${
                session.currentIndex < total - 1
                  ? `<button type="button" class="btn btn-primary" id="nextBtn">Next →</button>`
                  : `<button type="button" class="btn btn-primary" id="submitInlineBtn">${isPractice ? "Finish Practice" : "Submit Exam"}</button>`
              }
            </div>

            <div class="shortcut-hint">
              ${
                isRewrite
                  ? `Shortcuts: <code>Ctrl + Enter</code> check (Practice) · press outside text box for <code>← / →</code> navigate, <code>F</code> flag`
                  : `Shortcuts: <code>A–D</code> or <code>1–4</code> select · <code>← / →</code> navigate · <code>F</code> flag`
              }
            </div>
          </section>
        </div>

        <aside class="card palette-card" aria-label="Question navigator">
          <h3 class="palette-title">Questions</h3>
          <div class="palette-grid">
            ${paletteHtml}
          </div>
          <div class="palette-legend">
            ${
              isPractice
                ? `<span class="legend-item"><span class="legend-dot correct"></span>Correct</span>
                   <span class="legend-item"><span class="legend-dot wrong"></span>Wrong</span>`
                : `<span class="legend-item"><span class="legend-dot answered"></span>Answered</span>`
            }
            <span class="legend-item"><span class="legend-dot"></span>Unanswered</span>
            <span class="legend-item"><span class="legend-dot flagged"></span>Flagged</span>
          </div>
          <div class="palette-actions">
            <button type="button" class="btn btn-primary" id="submitSideBtn">
              ${isPractice ? "Finish & Review" : "Submit Exam"}
            </button>
          </div>
        </aside>
      </div>
    `;

    elApp.querySelectorAll("[data-opt]").forEach((btn) => {
      btn.addEventListener("click", () => selectOption(Number(btn.dataset.opt)));
    });
    elApp.querySelectorAll("[data-jump]").forEach((btn) => {
      btn.addEventListener("click", () => goToQuestion(Number(btn.dataset.jump)));
    });

    const rewriteInput = document.getElementById("rewriteInput");
    if (rewriteInput) {
      rewriteInput.addEventListener("input", () => {
        state.session.answers[q.id] = rewriteInput.value;
        persistSession();
        const cnt = countAnswered();
        const badgeEl = document.getElementById("answeredCountBadge");
        if (badgeEl) badgeEl.textContent = `${cnt} / ${total} answered`;
        const fillEl = document.getElementById("progressFill");
        if (fillEl) fillEl.style.width = `${Math.round((cnt / total) * 100)}%`;
        const palBtn = elApp.querySelector(`[data-jump="${session.currentIndex}"]`);
        if (palBtn && !state.session.checked[q.id]) {
          palBtn.classList.toggle("answered", rewriteInput.value.trim().length > 0);
        }
      });
      rewriteInput.addEventListener("keydown", (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && isPractice && !showFeedback) {
          e.preventDefault();
          checkRewriteAnswer();
        }
      });
    }

    const checkBtn = document.getElementById("checkRewriteBtn");
    if (checkBtn) checkBtn.addEventListener("click", checkRewriteAnswer);

    document.getElementById("flagBtn").addEventListener("click", toggleFlag);
    document.getElementById("prevBtn").addEventListener("click", () => goToQuestion(session.currentIndex - 1));
    const nextBtn = document.getElementById("nextBtn");
    if (nextBtn) nextBtn.addEventListener("click", () => goToQuestion(session.currentIndex + 1));
    const submitInlineBtn = document.getElementById("submitInlineBtn");
    if (submitInlineBtn) submitInlineBtn.addEventListener("click", requestSubmit);
    document.getElementById("submitSideBtn").addEventListener("click", requestSubmit);
  }

  function renderResults() {
    const quiz = state.activeQuiz;
    const session = state.session;
    const res = computeResults();
    const otherMode = res.mode === "exam" ? "practice" : "exam";

    const filtered = quiz.questions
      .map((q, idx) => ({ q, idx, chosen: session.answers[q.id], flagged: Boolean(session.flagged[q.id]) }))
      .filter(({ q, chosen, flagged }) => {
        if (state.reviewFilter === "wrong") return !isQuestionCorrect(q, chosen);
        if (state.reviewFilter === "flagged") return flagged;
        return true;
      });

    const reviewHtml = filtered.length
      ? filtered
          .map(({ q, idx, chosen, flagged }) => {
            const isRewrite = q.type === "rewrite";
            const isSkipped = !isAnsweredValue(q, chosen);
            const isCorrect = isQuestionCorrect(q, chosen);
            const statusClass = isSkipped ? "is-skipped" : isCorrect ? "is-correct" : "is-wrong";
            const statusText = isSkipped ? "Skipped" : isCorrect ? "Correct" : "Wrong";

            const bodyHtml = isRewrite
              ? `
                ${q.prompt ? `<div class="rewrite-prompt-box" style="margin-top: 8px; margin-bottom: 10px;">${escapeHtml(q.prompt)}</div>` : ""}
                <div class="review-rewrite-block">
                  <div class="review-rewrite-row ${isSkipped ? "" : isCorrect ? "correct" : "wrong"}">
                    <strong>Your answer:</strong> ${isSkipped ? "<em>(Skipped)</em>" : escapeHtml(chosen)}
                  </div>
                  <div class="review-rewrite-row correct">
                    <strong>Reference answer${q.answers.length > 1 ? "s" : ""}:</strong>
                    <ul class="answer-list">${q.answers.map((a) => `<li>${escapeHtml(a)}</li>`).join("")}</ul>
                  </div>
                </div>
              `
              : `
                <div class="review-options">
                  ${q.options
                    .map((opt, oIdx) => {
                      const cls = ["review-option"];
                      if (oIdx === q.answer) cls.push("correct");
                      else if (oIdx === chosen) cls.push("wrong");
                      const tag =
                        oIdx === q.answer && oIdx === chosen
                          ? " (Your answer ✓)"
                          : oIdx === q.answer
                            ? " (Correct answer)"
                            : oIdx === chosen
                              ? " (Your answer)"
                              : "";
                      return `<div class="${cls.join(" ")}"><strong>${LETTERS[oIdx] || oIdx + 1}.</strong><span>${escapeHtml(opt)}${tag}</span></div>`;
                    })
                    .join("")}
                </div>
              `;

            return `
              <article class="card review-item ${statusClass}">
                <div class="q-header">
                  <span class="q-number">
                    Question ${idx + 1}
                    ${q.passage ? `<span class="badge badge-passage">Passage ${q.passage.number}</span>` : ""}
                    ${isRewrite ? `<span class="badge badge-rewrite">Writing</span>` : ""}
                    ${flagged ? `<span class="badge badge-flag">★ Flagged</span>` : ""}
                  </span>
                  <span class="badge ${isCorrect ? "badge-practice" : ""}">${statusText}</span>
                </div>

                ${
                  q.passage
                    ? `<details class="review-passage-details">
                         <summary>Show passage: ${escapeHtml(q.passage.title)}</summary>
                         <div class="passage-text">
                           ${q.passage.paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join("")}
                         </div>
                       </details>`
                    : ""
                }

                <h3 class="q-prompt" style="font-size: 16px; margin-bottom: 10px;">${escapeHtml(q.question)}</h3>

                ${bodyHtml}

                ${
                  q.explanation
                    ? `<div class="explanation-box ${isCorrect ? "is-correct" : "is-wrong"}" style="margin-top: 12px;">
                         <div class="explanation-title">Explanation</div>
                         <div>${escapeHtml(q.explanation)}</div>
                       </div>`
                    : ""
                }
              </article>
            `;
          })
          .join("")
      : `<div class="card"><p style="margin: 0; color: var(--text-muted);">No questions match this filter.</p></div>`;

    elApp.innerHTML = `
      <section class="card result-summary">
        <div class="score-circle">
          <div class="score-percent">${res.percent}%</div>
          <div class="score-sub">${res.correct} / ${res.total}</div>
        </div>
        <div class="result-details">
          <h1>${escapeHtml(quiz.title)}</h1>
          <div class="result-stats">
            <span>Mode: <strong>${res.mode === "practice" ? "Practice" : "Exam"}</strong></span>
            <span>Correct: <strong>${res.correct}</strong></span>
            <span>Wrong: <strong>${res.wrong}</strong></span>
            <span>Skipped: <strong>${res.skipped}</strong></span>
            <span>Time: <strong>${formatTime(res.elapsedSeconds)}</strong></span>
          </div>
          <div class="result-actions">
            <button type="button" class="btn btn-primary" id="retrySameBtn">Retry (${res.mode === "practice" ? "Practice" : "Exam"})</button>
            <button type="button" class="btn" id="retryOtherBtn">Try in ${otherMode === "practice" ? "Practice" : "Exam"} Mode</button>
            <button type="button" class="btn" id="backHomeBtn">All Quizzes</button>
          </div>
        </div>
      </section>

      <section class="review-toolbar">
        <h2 style="margin: 0; font-size: 18px;">Answer Review</h2>
        <div class="mode-switch" role="group" aria-label="Filter review">
          <button type="button" class="mode-btn ${state.reviewFilter === "all" ? "active" : ""}" data-filter="all">All (${res.total})</button>
          <button type="button" class="mode-btn ${state.reviewFilter === "wrong" ? "active" : ""}" data-filter="wrong">Wrong / Skipped (${res.wrong + res.skipped})</button>
          <button type="button" class="mode-btn ${state.reviewFilter === "flagged" ? "active" : ""}" data-filter="flagged">Flagged (${Object.keys(session.flagged).length})</button>
        </div>
      </section>

      <section class="review-list">
        ${reviewHtml}
      </section>
    `;

    document.getElementById("retrySameBtn").addEventListener("click", () => retryQuiz(res.mode));
    document.getElementById("retryOtherBtn").addEventListener("click", () => retryQuiz(otherMode));
    document.getElementById("backHomeBtn").addEventListener("click", goHome);

    elApp.querySelectorAll("[data-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.reviewFilter = btn.dataset.filter;
        renderResults();
      });
    });
  }

  function render() {
    renderTopbar();
    if (state.view === "home") renderHome();
    else if (state.view === "quiz") renderQuiz();
    else if (state.view === "results") renderResults();
  }

  /* -------------------- Events -------------------- */

  elBrandBtn.addEventListener("click", confirmExitToHome);
  elModalBackdrop.addEventListener("click", (e) => {
    if (e.target === elModalBackdrop) hideModal();
  });

  document.addEventListener("keydown", (e) => {
    if (state.view !== "quiz" || !elModalBackdrop.classList.contains("hidden")) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : "";
    if (tag === "input" || tag === "textarea" || tag === "select") return;
    const key = e.key.toLowerCase();

    if (key === "arrowleft") {
      e.preventDefault();
      goToQuestion(state.session.currentIndex - 1);
    } else if (key === "arrowright") {
      e.preventDefault();
      goToQuestion(state.session.currentIndex + 1);
    } else if (key === "f") {
      e.preventDefault();
      toggleFlag();
    } else if (["1", "2", "3", "4"].includes(key)) {
      selectOption(Number(key) - 1);
    } else if (["a", "b", "c", "d"].includes(key)) {
      selectOption(key.charCodeAt(0) - 97);
    }
  });

  loadQuizList();
})();
