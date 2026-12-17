(() => {
  const form = document.getElementById('applicationForm');
  const fullNameInput = document.getElementById('fullName');
  const phoneInput = document.getElementById('phone');
  const passportSeriesInput = document.getElementById('passportSeries');
  const passportNumberInput = document.getElementById('passportNumber');
  const apiAlert = document.getElementById('apiAlert');

  const currentStatusBadge = document.getElementById('currentStatusBadge');
  const currentStatusText = document.getElementById('currentStatusText');
  const bankCardPreview = document.getElementById('bankCardPreview');
  const cardHolderPreview = document.getElementById('cardHolderPreview');
  const cardStateCaption = document.getElementById('cardStateCaption');

  const metaAppId = document.getElementById('metaAppId');
  const metaCreatedAt = document.getElementById('metaCreatedAt');
  const metaStageDesc = document.getElementById('metaStageDesc');

  const webhookControls = document.getElementById('webhookControls');
  const historyList = document.getElementById('historyList');
  const codeOutput = document.getElementById('codeOutput');

  const btnApprove = document.getElementById('btnApprove');
  const btnReject = document.getElementById('btnReject');
  const btnTimeout = document.getElementById('btnTimeout');

  const STAGE_DESCRIPTIONS = {
    DRAFT: 'Ожидание отправки формы',
    SUBMITTED: 'Принята сервером, отправка на скоринг',
    CHECKING: 'Ожидание решения внешнего скоринга',
    APPROVED: 'Одобрена, передача в CRM банка',
    REJECTED: 'Отклонена по результатам проверки',
    ISSUED: 'Карта выпущена в CRM банка',
  };

  const CARD_CAPTIONS = {
    DRAFT: 'Черновик',
    SUBMITTED: 'Принята',
    CHECKING: 'На проверке',
    APPROVED: 'Одобрена',
    REJECTED: 'Отклонена',
    ISSUED: 'Выпущена',
  };

  const CYR_TO_LAT = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh',
    з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o',
    п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts',
    ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
  };

  // Реестр активных заявок в памяти для эмуляции 409 Conflict
  const activeRegistry = [];
  let currentApp = null;
  let activeTab = 'apiPayload';
  const payloads = {
    apiPayload: null,
    scoringPayload: null,
    apiResponse: null,
  };

  function translitHolder(rawName) {
    const words = rawName.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) return 'CARD HOLDER';
    // Для эмбоссирования карты берём Имя и Фамилию (первые 2 слова в формате ИМЯ ФАМИЛИЯ)
    const displayWords = words.length >= 2 ? [words[1], words[0]] : [words[0]];
    return displayWords
      .join(' ')
      .toLowerCase()
      .split('')
      .map((ch) => (CYR_TO_LAT[ch] !== undefined ? CYR_TO_LAT[ch] : ch))
      .join('')
      .toUpperCase();
  }

  function updateCardHolder() {
    cardHolderPreview.textContent = translitHolder(fullNameInput.value);
  }

  fullNameInput.addEventListener('input', updateCardHolder);

  // Маска телефона +7 (XXX) XXX-XX-XX
  phoneInput.addEventListener('input', (e) => {
    let digits = e.target.value.replace(/\D/g, '');
    if (digits.startsWith('8')) digits = '7' + digits.slice(1);
    if (!digits.startsWith('7') && digits.length > 0) digits = '7' + digits;
    digits = digits.slice(0, 11);

    let formatted = '';
    if (digits.length > 0) formatted = '+7';
    if (digits.length > 1) formatted += ' (' + digits.slice(1, 4);
    if (digits.length >= 4) formatted += ') ' + digits.slice(4, 7);
    if (digits.length >= 7) formatted += '-' + digits.slice(7, 9);
    if (digits.length >= 9) formatted += '-' + digits.slice(9, 11);

    e.target.value = formatted;
  });

  // Только цифры для серии и номера паспорта
  [passportSeriesInput, passportNumberInput].forEach((el) => {
    el.addEventListener('input', (e) => {
      e.target.value = e.target.value.replace(/\D/g, '');
    });
  });

  function normalizePhone(maskedPhone) {
    const digits = maskedPhone.replace(/\D/g, '');
    return digits.length === 11 && digits.startsWith('7') ? '+' + digits : maskedPhone;
  }

  function calculateAge(birthDateStr) {
    const birth = new Date(birthDateStr + 'T00:00:00');
    if (Number.isNaN(birth.getTime())) return -1;
    const today = new Date();
    let age = today.getFullYear() - birth.getFullYear();
    const m = today.getMonth() - birth.getMonth();
    if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) {
      age--;
    }
    return age;
  }

  function clearErrors() {
    document.querySelectorAll('.error-text').forEach((el) => (el.textContent = ''));
    document.querySelectorAll('input').forEach((el) => el.classList.remove('invalid'));
    apiAlert.classList.add('hidden');
  }

  function setFieldError(field, message) {
    const errEl = document.getElementById(`err-${field}`);
    const inputEl = document.getElementById(field);
    if (errEl) errEl.textContent = message;
    if (inputEl && inputEl.type !== 'checkbox') inputEl.classList.add('invalid');
  }

  function validatePayload(data) {
    const errors = [];

    const fullName = data.fullName.trim();
    const words = fullName.split(/\s+/).filter(Boolean);
    if (fullName.length < 5 || fullName.length > 150 || !/^[А-ЯЁа-яё\s-]+$/.test(fullName) || words.length < 2) {
      errors.push({
        field: 'fullName',
        error: 'Укажите фамилию и имя кириллицей (от 5 до 150 символов)',
      });
    }

    if (!/^\+7\d{10}$/.test(data.phone)) {
      errors.push({
        field: 'phone',
        error: 'Введите корректный номер телефона в формате +7 (XXX) XXX-XX-XX',
      });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email) || data.email.length > 254) {
      errors.push({
        field: 'email',
        error: 'Введите корректный адрес электронной почты',
      });
    }

    const age = calculateAge(data.birthDate);
    if (!data.birthDate || age < 18 || age > 100) {
      errors.push({
        field: 'birthDate',
        error: 'Оформление карты доступно гражданам в возрасте от 18 до 100 лет',
      });
    }

    if (!/^\d{4}$/.test(data.passportSeries)) {
      errors.push({
        field: 'passportSeries',
        error: 'Серия паспорта должна состоять ровно из 4 цифр',
      });
    }

    if (!/^\d{6}$/.test(data.passportNumber)) {
      errors.push({
        field: 'passportNumber',
        error: 'Номер паспорта должен состоять ровно из 6 цифр',
      });
    }

    if (data.pdnConsent !== true) {
      errors.push({
        field: 'pdnConsent',
        error: 'Необходимо дать согласие на обработку персональных данных',
      });
    }

    return errors;
  }

  function generateUUID() {
    if (crypto && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function formatTimestamp(isoString) {
    const d = new Date(isoString);
    return d.toLocaleTimeString('ru-RU', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  }

  function renderCodeOutput() {
    const data = payloads[activeTab];
    codeOutput.textContent = data
      ? JSON.stringify(data, null, 2)
      : 'Отправьте анкету, чтобы увидеть данные для этой вкладки';
  }

  function updateStatusUI(status) {
    const lower = status.toLowerCase();
    currentStatusText.textContent = status;
    const dot = currentStatusBadge.querySelector('.status-dot');
    dot.className = 'status-dot dot-' + lower;

    bankCardPreview.className = 'bank-card is-' + lower;
    cardStateCaption.textContent = CARD_CAPTIONS[status] || status;
    metaStageDesc.textContent = STAGE_DESCRIPTIONS[status] || status;
  }

  function addHistoryEntry(previousStatus, newStatus, changedBy, comment) {
    const now = new Date().toISOString();
    currentApp.status = newStatus;
    currentApp.updatedAt = now;
    currentApp.statusHistory.push({
      previousStatus,
      newStatus,
      changedBy,
      comment,
      changedAt: now,
    });

    updateStatusUI(newStatus);
    renderHistory();
  }

  function renderHistory() {
    if (!currentApp || currentApp.statusHistory.length === 0) {
      historyList.innerHTML = '<li class="history-empty">Переходы появятся после отправки заявки</li>';
      return;
    }

    historyList.innerHTML = currentApp.statusHistory
      .map(
        (item) => `
      <li>
        <div class="history-transition">
          <span class="status-dot dot-${item.newStatus.toLowerCase()}" aria-hidden="true"></span>
          <span class="mono">${item.previousStatus ? item.previousStatus + ' → ' : ''}${item.newStatus}</span>
          <span class="history-actor mono">${item.changedBy}</span>
        </div>
        <div class="history-time mono">${formatTimestamp(item.changedAt)}</div>
        <div class="history-comment">${item.comment || ''}</div>
      </li>
    `
      )
      .join('');
  }

  function setWebhookButtonsEnabled(enabled) {
    btnApprove.disabled = !enabled;
    btnReject.disabled = !enabled;
    btnTimeout.disabled = !enabled;
  }

  // Переключение вкладок JSON
  document.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');
      activeTab = tab.dataset.tab;
      renderCodeOutput();
    });
  });

  // Отправка формы
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    clearErrors();

    const apiPayload = {
      fullName: fullNameInput.value.trim(),
      phone: normalizePhone(phoneInput.value),
      email: document.getElementById('email').value.trim().toLowerCase(),
      birthDate: document.getElementById('birthDate').value,
      passportSeries: passportSeriesInput.value.trim(),
      passportNumber: passportNumberInput.value.trim(),
      pdnConsent: document.getElementById('pdnConsent').checked,
    };

    payloads.apiPayload = apiPayload;

    // 1. Валидация (422 Unprocessable Entity)
    const validationErrors = validatePayload(apiPayload);
    if (validationErrors.length > 0) {
      validationErrors.forEach((err) => setFieldError(err.field, err.error));
      payloads.apiResponse = {
        httpStatus: 422,
        body: {
          code: 'VALIDATION_ERROR',
          message: 'Ошибка валидации входных данных',
          details: validationErrors,
        },
      };
      payloads.scoringPayload = null;
      renderCodeOutput();
      return;
    }

    // 2. Проверка дублей (409 Conflict)
    const duplicate = activeRegistry.find(
      (item) =>
        ['SUBMITTED', 'CHECKING', 'APPROVED'].includes(item.status) &&
        (item.phone === apiPayload.phone ||
          (item.passportSeries === apiPayload.passportSeries &&
            item.passportNumber === apiPayload.passportNumber))
    );

    if (duplicate) {
      apiAlert.textContent =
        '409 Conflict — активная заявка по указанному номеру телефона или паспорту уже находится в обработке';
      apiAlert.className = 'alert alert-error';
      payloads.apiResponse = {
        httpStatus: 409,
        body: {
          code: 'DUPLICATE_APPLICATION',
          message: 'Активная заявка по указанному номеру телефона или паспорту уже находится в обработке',
          details: [{ field: 'phone', error: `Существует активная заявка в статусе ${duplicate.status}` }],
        },
      };
      renderCodeOutput();
      return;
    }

    // 3. Создание заявки (201 Created -> SUBMITTED -> CHECKING)
    const now = new Date().toISOString();
    const applicationId = generateUUID();

    currentApp = {
      applicationId,
      status: 'SUBMITTED',
      ...apiPayload,
      rejectionReason: null,
      createdAt: now,
      updatedAt: now,
      statusHistory: [],
    };
    activeRegistry.push(currentApp);

    addHistoryEntry(null, 'SUBMITTED', 'CLIENT', 'Заявка подана через веб-форму');

    payloads.scoringPayload = {
      requestId: applicationId,
      clientFullName: apiPayload.fullName,
      mobilePhone: apiPayload.phone,
      emailAddress: apiPayload.email,
      dateOfBirth: apiPayload.birthDate,
      documentType: 'PASSPORT_RF',
      documentSeries: apiPayload.passportSeries,
      documentNumber: apiPayload.passportNumber,
      consentConfirmed: apiPayload.pdnConsent,
    };

    payloads.apiResponse = {
      httpStatus: 201,
      body: {
        applicationId: currentApp.applicationId,
        status: currentApp.status,
        ...apiPayload,
        rejectionReason: null,
        createdAt: currentApp.createdAt,
        updatedAt: currentApp.updatedAt,
      },
    };

    metaAppId.textContent = applicationId;
    metaCreatedAt.textContent = formatTimestamp(now);
    webhookControls.classList.remove('hidden');
    setWebhookButtonsEnabled(true);

    apiAlert.textContent = '201 Created — заявка принята и передана на скоринг';
    apiAlert.className = 'alert alert-success';
    renderCodeOutput();

    // Имитация передачи во внешний сервис скоринга (SUBMITTED -> CHECKING)
    setTimeout(() => {
      if (currentApp && currentApp.applicationId === applicationId && currentApp.status === 'SUBMITTED') {
        addHistoryEntry('SUBMITTED', 'CHECKING', 'BACKEND', 'Заявка передана во внешний сервис скоринга');
      }
    }, 600);
  });

  // Webhook: APPROVED -> ISSUED
  btnApprove.addEventListener('click', () => {
    if (!currentApp || currentApp.status !== 'CHECKING') return;
    setWebhookButtonsEnabled(false);

    const webhookBody = {
      decision: 'APPROVED',
      scoringReferenceId: 'SCR-' + Date.now(),
      reason: null,
      decidedAt: new Date().toISOString(),
    };
    addHistoryEntry('CHECKING', 'APPROVED', 'SCORING_WEBHOOK', 'Скоринг пройден успешно');

    payloads.apiResponse = {
      httpStatus: 200,
      endpoint: `POST /api/v1/applications/${currentApp.applicationId}/decision`,
      webhookRequest: webhookBody,
    };
    renderCodeOutput();

    setTimeout(() => {
      if (currentApp && currentApp.status === 'APPROVED') {
        addHistoryEntry('APPROVED', 'ISSUED', 'CRM_SYNC', 'Карта выпущена в CRM банка');
      }
    }, 700);
  });

  // Webhook: REJECTED
  btnReject.addEventListener('click', () => {
    if (!currentApp || currentApp.status !== 'CHECKING') return;
    setWebhookButtonsEnabled(false);

    const reason = 'Не пройдена проверка по стоп-листам СБ';
    currentApp.rejectionReason = reason;
    const webhookBody = {
      decision: 'REJECTED',
      scoringReferenceId: 'SCR-' + Date.now(),
      reason,
      decidedAt: new Date().toISOString(),
    };
    addHistoryEntry('CHECKING', 'REJECTED', 'SCORING_WEBHOOK', `Отказ: ${reason}`);

    payloads.apiResponse = {
      httpStatus: 200,
      endpoint: `POST /api/v1/applications/${currentApp.applicationId}/decision`,
      webhookRequest: webhookBody,
    };
    renderCodeOutput();
  });

  // Таймаут внешнего сервиса
  btnTimeout.addEventListener('click', () => {
    if (!currentApp || currentApp.status !== 'CHECKING') return;
    setWebhookButtonsEnabled(false);

    const reason = 'Таймаут внешнего сервиса скоринга (исчерпаны попытки ожидания)';
    currentApp.rejectionReason = reason;
    addHistoryEntry('CHECKING', 'REJECTED', 'BACKEND', reason);

    payloads.apiResponse = {
      httpStatus: 504,
      message: reason,
    };
    renderCodeOutput();
  });

  // Демо-данные
  document.getElementById('fillDemoBtn').addEventListener('click', () => {
    clearErrors();
    fullNameInput.value = 'Соколов Андрей Викторович';
    phoneInput.value = '+7 (916) 482-35-19';
    document.getElementById('email').value = 'a.sokolov@inbox.ru';
    document.getElementById('birthDate').value = '1991-08-22';
    passportSeriesInput.value = '4514';
    passportNumberInput.value = '783219';
    document.getElementById('pdnConsent').checked = true;
    updateCardHolder();
  });

  document.getElementById('resetFormBtn').addEventListener('click', () => {
    form.reset();
    clearErrors();
    updateCardHolder();
  });

  document.getElementById('clearDuplicatesBtn').addEventListener('click', () => {
    activeRegistry.length = 0;
    apiAlert.textContent = 'Реестр активных заявок очищен — можно повторно тестировать отправку';
    apiAlert.className = 'alert alert-success';
  });
})();
