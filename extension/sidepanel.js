// Bộ điều khiển giao diện Side Panel cho AI Product Converter → WooCommerce
// Bước 1 (Quét tab + Kéo thả sắp xếp ảnh), Bước 2 (Form + Thuộc tính Nam/Nữ/Color/Price + Prompt Gemini),
// Bước 3 (Xem trước & SEO ảnh), Bước 4 (WooCommerce Variable Product REST API + Auto-Paste WP Admin).

(() => {
  const {
    TEMPLATES_VERSION,
    GENDER_SIZE_PRESETS,
    DEFAULT_TEMPLATES,
    parseListValues,
    slugify,
    makeRandomImageFilename,
    buildGeminiPrompt,
    parseGeminiResponse,
    processImageDataUrl,
    ensureExtension
  } = window.ConverterLib;

  const DEFAULT_SETTINGS = {
    siteUrl: '',
    wpUser: '',
    wpAppPass: '',
    wcKey: '',
    wcSecret: '',
    imgFormat: 'webp',
    imgQuality: 0.85,
    imgMaxWidth: 1200,
    minCapturePx: 300,
    outputLanguage: 'en',
    removeBrand: true,
    defaultPrice: '',
    lastGender: 'women'
  };

  const state = {
    step: 1,
    settings: { ...DEFAULT_SETTINGS },
    templates: [...DEFAULT_TEMPLATES],
    selectedTemplateId: DEFAULT_TEMPLATES[0].id,
    editingTemplateId: null,
    captured: {
      url: '',
      title: '',
      price: '',
      color: '',
      rawText: ''
    },
    images: [],
    parsed: {
      title: '',
      slug: '',
      regularPrice: '',
      color: '',
      gender: 'women', // 'women' | 'men' | 'onesize' | 'simple'
      sizes: GENDER_SIZE_PRESETS.women.join(', '),
      contentHtml: ''
    },
    userEditedColor: false,
    userEditedPrice: false,
    draggingImgId: null,
    previewMode: 'visual'
  };

  const $ = (id) => document.getElementById(id);

  // ---------- Thông báo & Nhật ký ----------
  let toastTimer = null;
  function showToast(msg, duration = 2800) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), duration);
  }

  function appendLog(line) {
    const box = $('activityLog');
    const ts = new Date().toLocaleTimeString('vi-VN');
    const prefix = box.textContent === 'Sẵn sàng.' ? '' : box.textContent + '\n';
    box.textContent = `${prefix}[${ts}] ${line}`;
    box.scrollTop = box.scrollHeight;
  }

  // ---------- Lưu trữ cục bộ ----------
  async function loadStorage() {
    const data = await chrome.storage.local.get(['settings', 'templates', 'selectedTemplateId', 'templatesVersion']);
    if (data.settings) {
      state.settings = { ...DEFAULT_SETTINGS, ...data.settings };
    }
    if (Array.isArray(data.templates) && data.templates.length > 0) {
      if ((data.templatesVersion || 1) < TEMPLATES_VERSION) {
        const customOnly = data.templates.filter(
          (t) => !DEFAULT_TEMPLATES.some((def) => def.id === t.id)
        );
        state.templates = [...DEFAULT_TEMPLATES, ...customOnly];
        await chrome.storage.local.set({
          templates: state.templates,
          templatesVersion: TEMPLATES_VERSION
        });
      } else {
        state.templates = data.templates;
      }
    } else {
      await chrome.storage.local.set({ templatesVersion: TEMPLATES_VERSION });
    }
    if (data.selectedTemplateId && state.templates.some((t) => t.id === data.selectedTemplateId)) {
      state.selectedTemplateId = data.selectedTemplateId;
    }

    $('outputLanguageSelect').value = state.settings.outputLanguage || 'en';
    $('chkRemoveBrand').checked = state.settings.removeBrand !== false;

    const savedGender = state.settings.lastGender || 'women';
    applyGenderPreset(savedGender, false);
    if (state.settings.defaultPrice && !state.parsed.regularPrice) {
      state.parsed.regularPrice = state.settings.defaultPrice;
    }
    syncVariantInputsToDom();
  }

  async function saveSettingsToStorage() {
    await chrome.storage.local.set({ settings: state.settings });
  }

  async function saveTemplatesToStorage() {
    await chrome.storage.local.set({
      templates: state.templates,
      selectedTemplateId: state.selectedTemplateId,
      templatesVersion: TEMPLATES_VERSION
    });
  }

  // ---------- Giao tiếp Background ----------
  function sendBg(type, payload) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ type, payload }, (resp) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        if (!resp?.ok) {
          reject(new Error(resp?.error || 'Yêu cầu xử lý nền thất bại'));
          return;
        }
        resolve(resp.data);
      });
    });
  }

  async function getActiveTab() {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tabs || !tabs[0]?.id) {
      throw new Error('Không tìm thấy tab trình duyệt đang mở.');
    }
    return tabs[0];
  }

  // ---------- Đồng bộ thuộc tính Variable Product (Nam/Nữ, Size, Color, Price) ----------
  function applyGenderPreset(gender, persist = true) {
    const valid = ['women', 'men', 'onesize', 'simple'].includes(gender) ? gender : 'women';
    state.parsed.gender = valid;
    const preset = GENDER_SIZE_PRESETS[valid] || [];
    state.parsed.sizes = preset.join(', ');

    if (persist) {
      state.settings.lastGender = valid;
      saveSettingsToStorage();
    }
    syncVariantInputsToDom();
    updatePromptPreview();
  }

  function syncVariantInputsToDom() {
    const gender = state.parsed.gender;
    document.querySelectorAll('.gender-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.gender === gender);
    });

    const isSimple = gender === 'simple';
    $('step2SizesWrap').classList.toggle('hidden', isSimple);
    $('previewSizesWrap').classList.toggle('hidden', isSimple);

    if ($('step2Price').value !== state.parsed.regularPrice) {
      $('step2Price').value = state.parsed.regularPrice || '';
    }
    if ($('previewPrice').value !== state.parsed.regularPrice) {
      $('previewPrice').value = state.parsed.regularPrice || '';
    }

    if ($('step2Color').value !== state.parsed.color) {
      $('step2Color').value = state.parsed.color || '';
    }
    if ($('previewColor').value !== state.parsed.color) {
      $('previewColor').value = state.parsed.color || '';
    }

    if ($('step2Sizes').value !== state.parsed.sizes) {
      $('step2Sizes').value = state.parsed.sizes || '';
    }
    if ($('previewSizes').value !== state.parsed.sizes) {
      $('previewSizes').value = state.parsed.sizes || '';
    }

    const badge = $('step2VarBadge');
    if (badge) {
      if (isSimple) {
        badge.textContent = 'Sản phẩm đơn (Simple)';
      } else {
        const gLabel = gender === 'men' ? 'Nam' : gender === 'onesize' ? 'One Size' : 'Nữ';
        badge.textContent = `Variable: Color + Size (${gLabel})`;
      }
    }
  }

  function getVariantSpec() {
    const colors = parseListValues(state.parsed.color);
    const sizes = state.parsed.gender === 'simple' ? [] : parseListValues(state.parsed.sizes);
    const isVariable = state.parsed.gender !== 'simple' && (colors.length > 0 || sizes.length > 0);
    return {
      productType: isVariable ? 'variable' : 'simple',
      colors: isVariable && colors.length === 0 ? ['Default'] : colors,
      sizes
    };
  }

  function buildWooCommerceVariations(colors, sizes, regularPrice) {
    const variations = [];
    const priceStr = String(regularPrice || '').trim();

    if (colors.length > 0 && sizes.length > 0) {
      for (const c of colors) {
        for (const s of sizes) {
          const v = {
            attributes: [
              { name: 'Color', option: c },
              { name: 'Size', option: s }
            ]
          };
          if (priceStr) v.regular_price = priceStr;
          variations.push(v);
        }
      }
    } else if (colors.length > 0) {
      for (const c of colors) {
        const v = { attributes: [{ name: 'Color', option: c }] };
        if (priceStr) v.regular_price = priceStr;
        variations.push(v);
      }
    } else if (sizes.length > 0) {
      for (const s of sizes) {
        const v = { attributes: [{ name: 'Size', option: s }] };
        if (priceStr) v.regular_price = priceStr;
        variations.push(v);
      }
    }
    return variations;
  }

  // ---------- Điều hướng 4 bước ----------
  function goToStep(stepNum) {
    state.step = stepNum;
    document.querySelectorAll('.step-btn').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.step) === stepNum);
    });
    document.querySelectorAll('.step-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === `step-${stepNum}`);
    });
    if (stepNum === 2) {
      syncVariantInputsToDom();
      updatePromptPreview();
    }
    if (stepNum === 3) renderStep3();
    if (stepNum === 4) renderStep4();
  }

  // ---------- Hỗ trợ danh sách ảnh đã chọn & Kéo thả sắp xếp ----------
  function getSelectedImages() {
    return state.images
      .filter((img) => img.selected)
      .sort((a, b) => {
        if (a.isFeatured !== b.isFeatured) return a.isFeatured ? -1 : 1;
        return a.order - b.order;
      });
  }

  function normalizeSelectedOrder() {
    const sel = getSelectedImages();
    if (sel.length > 0 && !sel.some((i) => i.isFeatured)) {
      sel[0].isFeatured = true;
    }
    sel.forEach((img, idx) => {
      img.order = idx + 1;
    });
  }

  function reorderSelectedByIds(sourceId, targetId) {
    if (!sourceId || !targetId || sourceId === targetId) return;
    const sel = getSelectedImages();
    const fromIdx = sel.findIndex((i) => i.id === sourceId);
    const toIdx = sel.findIndex((i) => i.id === targetId);
    if (fromIdx < 0 || toIdx < 0) return;

    const [moved] = sel.splice(fromIdx, 1);
    sel.splice(toIdx, 0, moved);
    sel.forEach((item, i) => {
      item.order = i + 1;
      item.isFeatured = i === 0;
    });
  }

  function moveSelectedImage(imgId, delta) {
    const sel = getSelectedImages();
    const idx = sel.findIndex((i) => i.id === imgId);
    const target = idx + delta;
    if (idx < 0 || target < 0 || target >= sel.length) return;
    const temp = sel[idx];
    sel[idx] = sel[target];
    sel[target] = temp;
    sel.forEach((item, i) => {
      item.order = i + 1;
      item.isFeatured = i === 0;
    });
  }

  function syncDefaultImageSeoNames() {
    const baseTitle = state.parsed.title || state.captured.title || 'Product';
    const sel = getSelectedImages();
    const used = new Set();
    sel.forEach((img, idx) => {
      if (!img.filename) {
        let candidate = makeRandomImageFilename(state.settings.imgFormat);
        while (used.has(candidate)) {
          candidate = makeRandomImageFilename(state.settings.imgFormat);
        }
        img.filename = candidate;
      } else {
        img.filename = ensureExtension(img.filename, state.settings.imgFormat);
      }
      used.add(img.filename);
      if (!img.seoAlt) {
        img.seoAlt = idx === 0 ? baseTitle : `${baseTitle} - ${idx + 1}`;
      }
    });
  }

  // ---------- Bước 1: Quét tab & Image Picker (có Kéo thả sắp xếp) ----------
  async function captureActiveTab(onlySelection = false) {
    try {
      const tab = await getActiveTab();
      if (!tab.url || /^(chrome|edge|about|chrome-extension):/i.test(tab.url)) {
        showToast('Không thể quét trang hệ thống của trình duyệt. Hãy mở một trang sản phẩm trước.');
        return;
      }

      let results;
      try {
        results = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          world: 'MAIN',
          func: window.TabActions.extractProductFromTab,
          args: [{ onlySelection }]
        });
      } catch (_) {
        results = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: window.TabActions.extractProductFromTab,
          args: [{ onlySelection }]
        });
      }

      const data = results?.[0]?.result;
      if (!data) throw new Error('Không trích xuất được dữ liệu từ tab này.');
      if (data.__error) throw new Error(data.__error);

      state.captured = {
        url: data.url || tab.url,
        title: data.title || tab.title || '',
        price: data.price || '',
        color: data.color || '',
        rawText: data.rawText || ''
      };

      // Tự động điền Giá & Màu mặc định từ tab mới quét (reset cờ chỉnh tay)
      state.userEditedColor = false;
      state.userEditedPrice = false;
      state.parsed.regularPrice = state.captured.price || state.settings.defaultPrice || '';
      state.parsed.color = state.captured.color || '';
      syncVariantInputsToDom();

      $('rawInputText').value = state.captured.rawText;
      try {
        $('sourceUrlBadge').textContent = new URL(state.captured.url).hostname;
      } catch (_) {
        $('sourceUrlBadge').textContent = 'Đã quét';
      }
      $('sourceUrlBadge').classList.remove('muted');

      const minPx = Number(state.settings.minCapturePx) || 300;
      let autoCount = 0;
      state.images = (data.images || []).map((img, i) => {
        const tooSmall = img.width > 0 && img.height > 0 && Math.max(img.width, img.height) < minPx;
        const junk = Boolean(img.isJunk || tooSmall);
        const autoSelect = !junk && autoCount < 5;
        if (autoSelect) autoCount += 1;
        return {
          id: `img_${Date.now()}_${i}`,
          url: img.url,
          alt: img.alt || '',
          width: img.width || 0,
          height: img.height || 0,
          isJunk: junk,
          selected: autoSelect,
          isFeatured: autoSelect && autoCount === 1,
          order: autoSelect ? autoCount : 999,
          filename: '',
          seoAlt: ''
        };
      });

      normalizeSelectedOrder();
      renderImageGrid();
      showToast(`Đã lấy nội dung & ${state.images.length} ảnh (tự chọn sẵn ${getSelectedImages().length} ảnh).`);
    } catch (err) {
      showToast(`Lỗi khi quét tab: ${err.message}`, 4000);
    }
  }

  function renderImageGrid() {
    const grid = $('imageGrid');
    const hideJunk = $('chkHideJunk').checked;
    const selectedList = getSelectedImages();
    $('imageCountBadge').textContent = `Đã chọn ${selectedList.length} ảnh`;

    const visible = hideJunk ? state.images.filter((img) => !img.isJunk || img.selected) : state.images;

    if (visible.length === 0) {
      grid.innerHTML = `<div class="empty-state">${
        state.images.length > 0
          ? 'Tất cả ảnh quét được đều nhỏ/icon. Hãy bỏ tick "Ẩn ảnh nhỏ / icon" để xem toàn bộ.'
          : 'Bấm "Quét tab đang mở" để lấy danh sách ảnh và chọn ảnh cần lấy.'
      }</div>`;
      return;
    }

    const ordered = [
      ...visible.filter((i) => i.selected).sort((a, b) => a.order - b.order),
      ...visible.filter((i) => !i.selected)
    ];

    grid.innerHTML = '';
    for (const img of ordered) {
      const card = document.createElement('div');
      card.className = `img-card${img.selected ? ' selected' : ''}`;
      card.dataset.imgId = img.id;

      const dimText = img.width && img.height ? `${img.width}×${img.height}` : 'HD';
      const orderLabel = img.selected ? (img.isFeatured ? '#1 ★' : `#${img.order}`) : '+';

      card.innerHTML = `
        <div class="img-thumb-wrap">
          <img class="img-thumb" src="${img.url}" referrerpolicy="no-referrer" loading="lazy" alt="" draggable="false" />
          <span class="img-check">${orderLabel}</span>
          ${
            img.selected
              ? `<button class="img-star${img.isFeatured ? ' featured' : ''}" title="Đặt làm Ảnh đại diện (Featured)">★</button>`
              : ''
          }
          <span class="img-dim">${dimText}</span>
        </div>
        ${
          img.selected
            ? `<div class="img-bar">
                <button class="img-move-btn move-left" title="Đưa lên trước">◀</button>
                <span>${img.isFeatured ? 'Ảnh chính' : 'Thư viện'}</span>
                <button class="img-move-btn move-right" title="Đưa ra sau">▶</button>
              </div>`
            : ''
        }
      `;

      // Kéo thả sắp xếp thứ tự cho các ảnh đã chọn
      if (img.selected) {
        card.draggable = true;

        card.addEventListener('dragstart', (e) => {
          state.draggingImgId = img.id;
          card.classList.add('dragging');
          if (e.dataTransfer) {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', img.id);
          }
        });

        card.addEventListener('dragover', (e) => {
          if (!state.draggingImgId || state.draggingImgId === img.id) return;
          e.preventDefault();
          if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
          card.classList.add('drag-over');
        });

        card.addEventListener('dragleave', () => {
          card.classList.remove('drag-over');
        });

        card.addEventListener('drop', (e) => {
          e.preventDefault();
          card.classList.remove('drag-over');
          const sourceId = state.draggingImgId || (e.dataTransfer && e.dataTransfer.getData('text/plain'));
          if (sourceId && sourceId !== img.id) {
            reorderSelectedByIds(sourceId, img.id);
            renderImageGrid();
          }
        });

        card.addEventListener('dragend', () => {
          state.draggingImgId = null;
          card.classList.remove('dragging');
          grid.querySelectorAll('.drag-over').forEach((n) => n.classList.remove('drag-over'));
        });
      }

      card.querySelector('.img-thumb-wrap').addEventListener('click', (e) => {
        if (e.target.closest('.img-star')) return;
        img.selected = !img.selected;
        if (img.selected) {
          img.order = getSelectedImages().length + 1;
        } else {
          img.isFeatured = false;
          img.order = 999;
        }
        normalizeSelectedOrder();
        renderImageGrid();
      });

      const starBtn = card.querySelector('.img-star');
      if (starBtn) {
        starBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          state.images.forEach((x) => (x.isFeatured = false));
          img.selected = true;
          img.isFeatured = true;
          normalizeSelectedOrder();
          renderImageGrid();
        });
      }

      const leftBtn = card.querySelector('.move-left');
      if (leftBtn) {
        leftBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          moveSelectedImage(img.id, -1);
          renderImageGrid();
        });
      }

      const rightBtn = card.querySelector('.move-right');
      if (rightBtn) {
        rightBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          moveSelectedImage(img.id, 1);
          renderImageGrid();
        });
      }

      grid.appendChild(card);
    }
  }

  // ---------- Bước 2: Form & Prompt Gemini ----------
  function getCurrentTemplate() {
    return state.templates.find((t) => t.id === state.selectedTemplateId) || state.templates[0];
  }

  function renderTemplateSelect() {
    const select = $('templateSelect');
    select.innerHTML = '';
    for (const tpl of state.templates) {
      const opt = document.createElement('option');
      opt.value = tpl.id;
      opt.textContent = tpl.name;
      select.appendChild(opt);
    }
    select.value = state.selectedTemplateId;
  }

  function loadTemplateIntoEditor(tpl) {
    state.editingTemplateId = tpl.id;
    $('tplNameInput').value = tpl.name;
    $('tplStructureInput').value = tpl.structure;
    $('tplInstructionsInput').value = tpl.instructions;
  }

  function getGeneratedPrompt() {
    const tpl = getCurrentTemplate();
    const rawText = $('rawInputText').value.trim() || state.captured.rawText;
    return buildGeminiPrompt({
      template: tpl,
      rawText: rawText || '(Chưa có nội dung sản phẩm thô)',
      selectedImages: getSelectedImages(),
      removeBrand: $('chkRemoveBrand').checked,
      overrideColor: state.userEditedColor ? state.parsed.color : '',
      imageFormat: state.settings.imgFormat,
      outputLanguage: state.settings.outputLanguage || 'en'
    });
  }

  function updatePromptPreview() {
    $('promptPreviewCode').textContent = getGeneratedPrompt();
  }

  // ---------- Bước 3: Xem trước & SEO Ảnh (có Kéo thả sắp xếp) ----------
  function renderStep3() {
    $('previewTitle').value = state.parsed.title || state.captured.title || '';
    $('previewSlug').value = state.parsed.slug || slugify($('previewTitle').value);
    if (!state.parsed.regularPrice) {
      state.parsed.regularPrice = state.captured.price || state.settings.defaultPrice || '';
    }
    if (!state.parsed.color && state.captured.color) {
      state.parsed.color = state.captured.color;
    }
    syncVariantInputsToDom();

    $('htmlPreviewEditor').value = state.parsed.contentHtml || '';
    $('visualPreviewBox').innerHTML =
      state.parsed.contentHtml || '<div class="empty-state">Chưa có nội dung chuyển đổi. Hãy dán kết quả Gemini ở Bước 2.</div>';

    syncDefaultImageSeoNames();
    renderPreviewImagesList();
  }

  function renderPreviewImagesList() {
    const list = $('previewImagesList');
    const sel = getSelectedImages();
    $('previewImgCount').textContent = `${sel.length} ảnh`;

    if (sel.length === 0) {
      list.innerHTML = '<div class="empty-state">Chưa chọn ảnh nào. Quay lại Bước 1 để chọn ảnh cần lấy.</div>';
      return;
    }

    list.innerHTML = '';
    sel.forEach((img, idx) => {
      const row = document.createElement('div');
      row.className = 'preview-img-row';
      row.draggable = true;
      row.innerHTML = `
        <span class="drag-handle" title="Kéo thả để sắp xếp">⠿</span>
        <img src="${img.url}" referrerpolicy="no-referrer" alt="" draggable="false" />
        <div class="preview-img-fields">
          <div class="preview-img-head">
            <span class="badge ${img.isFeatured ? 'success' : ''}">${img.isFeatured ? '★ Ảnh đại diện' : `Thư viện #${idx}`}</span>
            <div class="btn-row">
              <button class="btn xs ghost btn-up" title="Lên trên">▲</button>
              <button class="btn xs ghost btn-down" title="Xuống dưới">▼</button>
              <button class="btn xs danger btn-rm" title="Bỏ ảnh này">✕</button>
            </div>
          </div>
          <input type="text" class="inp-filename" value="${escapeAttr(img.filename)}" placeholder="image-a7k92m.webp" />
          <input type="text" class="inp-alt" value="${escapeAttr(img.seoAlt)}" placeholder="Thẻ Alt chuẩn SEO" />
        </div>
      `;

      row.addEventListener('dragstart', (e) => {
        if (e.target.tagName === 'INPUT') {
          e.preventDefault();
          return;
        }
        state.draggingImgId = img.id;
        row.classList.add('dragging');
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', img.id);
        }
      });

      row.addEventListener('dragover', (e) => {
        if (!state.draggingImgId || state.draggingImgId === img.id) return;
        e.preventDefault();
        row.classList.add('drag-over');
      });

      row.addEventListener('dragleave', () => {
        row.classList.remove('drag-over');
      });

      row.addEventListener('drop', (e) => {
        e.preventDefault();
        row.classList.remove('drag-over');
        const sourceId = state.draggingImgId || (e.dataTransfer && e.dataTransfer.getData('text/plain'));
        if (sourceId && sourceId !== img.id) {
          reorderSelectedByIds(sourceId, img.id);
          renderPreviewImagesList();
          renderImageGrid();
        }
      });

      row.addEventListener('dragend', () => {
        state.draggingImgId = null;
        row.classList.remove('dragging');
        list.querySelectorAll('.drag-over').forEach((n) => n.classList.remove('drag-over'));
      });

      row.querySelector('.inp-filename').addEventListener('input', (e) => {
        img.filename = e.target.value;
      });
      row.querySelector('.inp-alt').addEventListener('input', (e) => {
        img.seoAlt = e.target.value;
      });
      row.querySelector('.btn-up').addEventListener('click', () => {
        moveSelectedImage(img.id, -1);
        renderPreviewImagesList();
        renderImageGrid();
      });
      row.querySelector('.btn-down').addEventListener('click', () => {
        moveSelectedImage(img.id, 1);
        renderPreviewImagesList();
        renderImageGrid();
      });
      row.querySelector('.btn-rm').addEventListener('click', () => {
        img.selected = false;
        img.isFeatured = false;
        normalizeSelectedOrder();
        renderPreviewImagesList();
        renderImageGrid();
      });

      list.appendChild(row);
    });
  }

  function escapeAttr(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function syncStateFromStep3Inputs() {
    state.parsed.title = $('previewTitle').value.trim();
    state.parsed.slug = slugify($('previewSlug').value.trim() || state.parsed.title);
    state.parsed.regularPrice = $('previewPrice').value.trim();
    state.parsed.color = $('previewColor').value.trim();
    state.parsed.sizes = $('previewSizes').value.trim();
    state.parsed.contentHtml = $('htmlPreviewEditor').value.trim();
  }

  // ---------- Bước 4: Đẩy sang WooCommerce (Variable Product: Color & Size) ----------
  function renderStep4() {
    syncStateFromStep3Inputs();
    const sel = getSelectedImages();
    const spec = getVariantSpec();
    const varCount = spec.productType === 'variable' ? buildWooCommerceVariations(spec.colors, spec.sizes, state.parsed.regularPrice).length : 0;

    $('pushSummaryTitle').textContent = state.parsed.title || 'Chưa có tên sản phẩm (hãy hoàn thành Bước 2 & 3)';
    const varSummary =
      spec.productType === 'variable'
        ? `Variable (${varCount} biến thể) • Color: ${spec.colors.join(', ')} • Size: ${spec.sizes.join(', ')}`
        : 'Simple Product';
    $('pushSummaryMeta').textContent = `${varSummary} • Giá: ${state.parsed.regularPrice || 'chưa nhập'} • Ảnh: ${sel.length} (${state.settings.imgFormat.toUpperCase()})`;

    const hasApi = Boolean(state.settings.siteUrl && ((state.settings.wcKey && state.settings.wcSecret) || (state.settings.wpUser && state.settings.wpAppPass)));
    $('apiConfigWarning').classList.toggle('hidden', hasApi);
  }

  async function prepareSelectedImagesForUpload() {
    syncDefaultImageSeoNames();
    const sel = getSelectedImages();
    const prepared = [];

    for (let i = 0; i < sel.length; i++) {
      const img = sel[i];
      const targetFilename = ensureExtension(img.filename, state.settings.imgFormat);
      appendLog(`Đang xử lý ảnh ${i + 1}/${sel.length}: ${targetFilename}...`);
      const fetched = await sendBg('FETCH_IMAGE_DATA_URL', { url: img.url });
      const processed = await processImageDataUrl(fetched.dataUrl, {
        format: state.settings.imgFormat,
        quality: state.settings.imgQuality,
        maxWidth: state.settings.imgMaxWidth
      });
      prepared.push({
        id: img.id,
        filename: targetFilename,
        altText: img.seoAlt || state.parsed.title,
        isFeatured: Boolean(img.isFeatured),
        mimeType: processed.mimeType,
        base64Data: processed.base64Data,
        dataUrl: processed.dataUrl
      });
    }
    return prepared;
  }

  async function handlePushWooCommerceApi() {
    syncStateFromStep3Inputs();
    if (!state.parsed.title) {
      showToast('Vui lòng nhập hoặc phân tích Tên sản phẩm trước.');
      return;
    }
    if (!state.settings.siteUrl) {
      showToast('Vui lòng nhập URL website WordPress trong Cài đặt trước.');
      openSettingsModal();
      return;
    }

    const btn = $('btnPushWcApi');
    btn.disabled = true;
    $('apiSuccessBox').classList.add('hidden');

    try {
      const sel = getSelectedImages();
      const uploadedImagePayload = [];

      if (sel.length > 0) {
        if (!state.settings.wpUser || !state.settings.wpAppPass) {
          appendLog('Lưu ý: Chưa nhập WP Username / Application Password. Sẽ gửi link ảnh gốc cho WooCommerce tự tải...');
          sel.forEach((img) => {
            uploadedImagePayload.push({
              src: img.url,
              name: img.filename || state.parsed.title,
              alt: img.seoAlt || state.parsed.title
            });
          });
        } else {
          const prepared = await prepareSelectedImagesForUpload();
          for (let i = 0; i < prepared.length; i++) {
            const p = prepared[i];
            appendLog(`Đang upload ảnh ${i + 1}/${prepared.length} lên WP Media: ${p.filename}...`);
            const media = await sendBg('WP_UPLOAD_MEDIA', {
              siteUrl: state.settings.siteUrl,
              wpUser: state.settings.wpUser,
              wpAppPass: state.settings.wpAppPass,
              base64Data: p.base64Data,
              mimeType: p.mimeType,
              filename: p.filename,
              altText: p.altText,
              title: p.altText
            });
            uploadedImagePayload.push({ id: media.id, alt: p.altText });
            appendLog(`Đã upload Media #${media.id} (${media.filename})`);
          }
        }
      }

      const spec = getVariantSpec();
      const wcProduct = {
        name: state.parsed.title,
        slug: state.parsed.slug,
        type: spec.productType,
        status: 'draft',
        description: state.parsed.contentHtml,
        images: uploadedImagePayload
      };

      let variations = [];
      if (spec.productType === 'variable') {
        const attributes = [];
        const defaultAttributes = [];
        if (spec.colors.length > 0) {
          attributes.push({
            name: 'Color',
            position: 0,
            visible: true,
            variation: true,
            options: spec.colors
          });
          defaultAttributes.push({ name: 'Color', option: spec.colors[0] });
        }
        if (spec.sizes.length > 0) {
          attributes.push({
            name: 'Size',
            position: 1,
            visible: true,
            variation: true,
            options: spec.sizes
          });
          defaultAttributes.push({ name: 'Size', option: spec.sizes[0] });
        }
        wcProduct.attributes = attributes;
        if (defaultAttributes.length > 0) {
          wcProduct.default_attributes = defaultAttributes;
        }
        variations = buildWooCommerceVariations(spec.colors, spec.sizes, state.parsed.regularPrice);
        appendLog(`Đang tạo Variable Product (Global Color/Size) kèm ${variations.length} biến thể...`);
      } else {
        if (state.parsed.regularPrice) {
          wcProduct.regular_price = String(state.parsed.regularPrice);
        }
        appendLog('Đang tạo bản nháp Simple Product WooCommerce...');
      }

      const created = await sendBg('WC_CREATE_PRODUCT', {
        siteUrl: state.settings.siteUrl,
        wcKey: state.settings.wcKey,
        wcSecret: state.settings.wcSecret,
        wpUser: state.settings.wpUser,
        wpAppPass: state.settings.wpAppPass,
        product: wcProduct,
        variations
      });

      const varText = created.variationsCount > 0 ? ` và ${created.variationsCount} biến thể (Color × Size)` : '';
      appendLog(`THÀNH CÔNG! Đã tạo bản nháp #${created.id}${varText}.`);
      const box = $('apiSuccessBox');
      box.innerHTML = `Đã tạo Bản nháp <strong>#${created.id}</strong> (${created.type}) kèm ${uploadedImagePayload.length} ảnh${varText}! <a href="${created.editUrl}" target="_blank" style="color:inherit;font-weight:700;">Mở trong WP Admin ↗</a>`;
      box.classList.remove('hidden');
      showToast(`Đã tạo bản nháp WooCommerce #${created.id}!`);
    } catch (err) {
      appendLog(`LỖI: ${err.message}`);
      showToast(`Đẩy dữ liệu thất bại: ${err.message}`, 4500);
    } finally {
      btn.disabled = false;
    }
  }

  async function handleAutoPasteWpAdmin(includeSessionImages) {
    syncStateFromStep3Inputs();
    if (!state.parsed.title && !state.parsed.contentHtml) {
      showToast('Chưa có nội dung để dán. Hãy hoàn thành Bước 2 & 3 trước.');
      return;
    }

    const btnFull = $('btnAutoPasteFull');
    const btnText = $('btnAutoPasteTextOnly');
    btnFull.disabled = true;
    btnText.disabled = true;

    try {
      const tab = await getActiveTab();
      const spec = getVariantSpec();
      appendLog(
        `Đang Auto-Paste (${spec.productType}) | Color: [${spec.colors.join(', ')}] | Size: [${spec.sizes.join(', ')}] | Giá: ${state.parsed.regularPrice || '(trống)'}...`
      );

      const pasteRes = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        world: 'MAIN',
        func: window.TabActions.autoPasteToWooCommerce,
        args: [
          {
            title: state.parsed.title,
            slug: state.parsed.slug,
            contentHtml: state.parsed.contentHtml,
            regularPrice: state.parsed.regularPrice,
            productType: spec.productType,
            colors: spec.colors,
            sizes: spec.sizes
          }
        ]
      });

      const outcome = pasteRes?.[0]?.result;
      if (!outcome?.ok) {
        throw new Error(outcome?.error || 'Auto-Paste thất bại.');
      }

      appendLog(`Đã điền: ${outcome.filled.join(' | ') || 'không có'}`);
      if (outcome.debug?.length) {
        appendLog(`Chi tiết Attributes: ${outcome.debug.join(' ; ')}`);
      }
      if (outcome.warnings?.length) {
        outcome.warnings.forEach((w) => appendLog(`Lưu ý: ${w}`));
      }

      if (includeSessionImages && getSelectedImages().length > 0) {
        if (!outcome.hasSessionNonce) {
          appendLog('Lưu ý: Tab WP Admin không có wpApiSettings nonce. Hãy bấm "Tải ảnh WebP chuẩn SEO" hoặc dùng Cách 1 (REST API).');
          showToast('Đã điền chữ & thuộc tính! Bấm "Tải ảnh WebP chuẩn SEO" để kéo thả ảnh.');
          return;
        }

        const prepared = await prepareSelectedImagesForUpload();
        appendLog(`Đang upload ${prepared.length} ảnh qua phiên đăng nhập WP Admin...`);

        const uploadRes = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          world: 'MAIN',
          func: window.TabActions.uploadImagesViaWpAdminSession,
          args: [
            prepared.map((p) => ({
              filename: p.filename,
              altText: p.altText,
              mimeType: p.mimeType,
              base64Data: p.base64Data,
              isFeatured: p.isFeatured
            }))
          ]
        });

        const imgOutcome = uploadRes?.[0]?.result;
        if (!imgOutcome?.ok) {
          throw new Error(imgOutcome?.error || 'Upload ảnh qua phiên WP thất bại.');
        }

        appendLog(
          `Đã upload ${imgOutcome.uploaded.length} ảnh! Ảnh đại diện: ${imgOutcome.boundFeatured ? 'Đã gắn' : 'Chưa'}, Thư viện ảnh: +${imgOutcome.boundGalleryCount}.`
        );
        showToast('Đã Auto-Paste Variable (Color & Size) + upload toàn bộ ảnh!');
      } else {
        showToast(`Đã điền: ${outcome.filled.slice(0, 3).join(', ')}`);
      }
    } catch (err) {
      appendLog(`LỖI: ${err.message}`);
      showToast(err.message, 4200);
    } finally {
      btnFull.disabled = false;
      btnText.disabled = false;
    }
  }

  async function handleDownloadProcessedImages() {
    syncStateFromStep3Inputs();
    const sel = getSelectedImages();
    if (sel.length === 0) {
      showToast('Chưa chọn ảnh nào để tải về.');
      return;
    }

    const btn = $('btnDownloadImages');
    btn.disabled = true;
    try {
      const folder = slugify(state.parsed.slug || state.parsed.title || 'product');
      const prepared = await prepareSelectedImagesForUpload();
      for (const p of prepared) {
        const filepath = `wp-products/${folder}/${p.filename}`;
        await sendBg('DOWNLOAD_DATA_URL', { dataUrl: p.dataUrl, filepath });
        appendLog(`Đã tải: Downloads/${filepath}`);
      }
      showToast(`Đã tải ${prepared.length} ảnh về Downloads/wp-products/${folder}/`);
    } catch (err) {
      appendLog(`Lỗi tải ảnh: ${err.message}`);
      showToast(`Lỗi tải ảnh: ${err.message}`, 4000);
    } finally {
      btn.disabled = false;
    }
  }

  // ---------- Bảng Cài đặt ----------
  function openSettingsModal() {
    $('setSiteUrl').value = state.settings.siteUrl;
    $('setWpUser').value = state.settings.wpUser;
    $('setWpAppPass').value = state.settings.wpAppPass;
    $('setWcKey').value = state.settings.wcKey;
    $('setWcSecret').value = state.settings.wcSecret;
    $('setImgFormat').value = state.settings.imgFormat;
    $('setImgQuality').value = state.settings.imgQuality;
    $('setImgMaxWidth').value = state.settings.imgMaxWidth;
    $('setMinCapturePx').value = state.settings.minCapturePx;
    $('setDefaultPrice').value = state.settings.defaultPrice || '';
    $('testResultBox').classList.add('hidden');
    $('settingsModal').classList.remove('hidden');
  }

  function closeSettingsModal() {
    $('settingsModal').classList.add('hidden');
  }

  function readSettingsFromModal() {
    return {
      ...state.settings,
      siteUrl: $('setSiteUrl').value.trim().replace(/\/+$/, ''),
      wpUser: $('setWpUser').value.trim(),
      wpAppPass: $('setWpAppPass').value.trim(),
      wcKey: $('setWcKey').value.trim(),
      wcSecret: $('setWcSecret').value.trim(),
      imgFormat: $('setImgFormat').value,
      imgQuality: Math.max(0.5, Math.min(1, parseFloat($('setImgQuality').value) || 0.85)),
      imgMaxWidth: Math.max(0, parseInt($('setImgMaxWidth').value, 10) || 0),
      minCapturePx: Math.max(0, parseInt($('setMinCapturePx').value, 10) || 0),
      defaultPrice: $('setDefaultPrice').value.trim().replace(/[^0-9.]/g, '')
    };
  }

  // ---------- Gắn sự kiện ----------
  function bindEvents() {
    document.querySelectorAll('.step-btn').forEach((btn) => {
      btn.addEventListener('click', () => goToStep(Number(btn.dataset.step)));
    });

    // Bước 1
    $('btnCaptureTab').addEventListener('click', () => captureActiveTab(false));
    $('btnCaptureSelection').addEventListener('click', () => captureActiveTab(true));
    $('btnClearCapture').addEventListener('click', () => {
      state.captured = { url: '', title: '', price: '', color: '', rawText: '' };
      state.images = [];
      state.userEditedColor = false;
      state.userEditedPrice = false;
      $('rawInputText').value = '';
      $('sourceUrlBadge').textContent = 'Chưa quét tab';
      $('sourceUrlBadge').classList.add('muted');
      renderImageGrid();
      showToast('Đã xóa dữ liệu vừa lấy.');
    });

    $('rawInputText').addEventListener('input', (e) => {
      state.captured.rawText = e.target.value;
    });

    $('chkHideJunk').addEventListener('change', renderImageGrid);

    $('btnSelectTop5').addEventListener('click', () => {
      let count = 0;
      state.images.forEach((img) => {
        if (!img.isJunk && count < 5) {
          count += 1;
          img.selected = true;
          img.isFeatured = count === 1;
          img.order = count;
        } else {
          img.selected = false;
          img.isFeatured = false;
          img.order = 999;
        }
      });
      renderImageGrid();
    });

    $('btnClearImages').addEventListener('click', () => {
      state.images.forEach((img) => {
        img.selected = false;
        img.isFeatured = false;
        img.order = 999;
      });
      renderImageGrid();
    });

    $('btnAddImageUrl').addEventListener('click', () => {
      const url = $('manualImageUrl').value.trim();
      if (!/^https?:\/\//i.test(url)) {
        showToast('Vui lòng nhập link ảnh bắt đầu bằng http:// hoặc https://.');
        return;
      }
      const nextOrder = getSelectedImages().length + 1;
      state.images.unshift({
        id: `manual_${Date.now()}`,
        url,
        alt: state.captured.title || '',
        width: 0,
        height: 0,
        isJunk: false,
        selected: true,
        isFeatured: nextOrder === 1,
        order: nextOrder,
        filename: '',
        seoAlt: ''
      });
      $('manualImageUrl').value = '';
      normalizeSelectedOrder();
      renderImageGrid();
      showToast('Đã thêm link ảnh.');
    });

    $('btnToStep2').addEventListener('click', () => goToStep(2));

    // Bước 2 + Bước 3 đồng bộ Phân loại Nam/Nữ, Giá, Màu sắc, Size
    document.querySelectorAll('.gender-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        applyGenderPreset(btn.dataset.gender, true);
      });
    });

    $('step2Price').addEventListener('input', (e) => {
      state.userEditedPrice = true;
      state.parsed.regularPrice = e.target.value.trim();
      $('previewPrice').value = state.parsed.regularPrice;
    });

    $('step2Color').addEventListener('input', (e) => {
      state.userEditedColor = true;
      state.parsed.color = e.target.value;
      $('previewColor').value = state.parsed.color;
      updatePromptPreview();
    });

    $('step2Sizes').addEventListener('input', (e) => {
      state.parsed.sizes = e.target.value;
      $('previewSizes').value = state.parsed.sizes;
    });

    $('previewPrice').addEventListener('input', (e) => {
      state.userEditedPrice = true;
      state.parsed.regularPrice = e.target.value.trim();
      $('step2Price').value = state.parsed.regularPrice;
    });

    $('previewColor').addEventListener('input', (e) => {
      state.userEditedColor = true;
      state.parsed.color = e.target.value;
      $('step2Color').value = state.parsed.color;
    });

    $('previewSizes').addEventListener('input', (e) => {
      state.parsed.sizes = e.target.value;
      $('step2Sizes').value = state.parsed.sizes;
    });

    // Bước 2: Form & Prompt
    $('templateSelect').addEventListener('change', async (e) => {
      state.selectedTemplateId = e.target.value;
      await saveTemplatesToStorage();
      if (!$('templateEditorBox').classList.contains('hidden')) {
        loadTemplateIntoEditor(getCurrentTemplate());
      }
      updatePromptPreview();
    });

    $('outputLanguageSelect').addEventListener('change', async (e) => {
      state.settings.outputLanguage = e.target.value;
      await saveSettingsToStorage();
      updatePromptPreview();
    });

    $('chkRemoveBrand').addEventListener('change', async (e) => {
      state.settings.removeBrand = e.target.checked;
      await saveSettingsToStorage();
      updatePromptPreview();
    });

    $('btnToggleTemplateEditor').addEventListener('click', () => {
      const box = $('templateEditorBox');
      box.classList.toggle('hidden');
      if (!box.classList.contains('hidden')) {
        loadTemplateIntoEditor(getCurrentTemplate());
      }
    });

    $('btnCloseTemplateEditor').addEventListener('click', () => {
      $('templateEditorBox').classList.add('hidden');
    });

    $('btnNewTemplate').addEventListener('click', () => {
      state.editingTemplateId = null;
      $('tplNameInput').value = '';
      $('tplStructureInput').value = 'Overview\n...\n\nKey Features\n- ...';
      $('tplInstructionsInput').value = 'Write natural WooCommerce HTML using <h3>, <p>, <strong>, and <ul><li>.';
      $('tplNameInput').focus();
    });

    $('btnSaveTemplate').addEventListener('click', async () => {
      const name = $('tplNameInput').value.trim();
      const structure = $('tplStructureInput').value.trim();
      const instructions = $('tplInstructionsInput').value.trim();
      if (!name || !structure) {
        showToast('Cần nhập Tên Form và Cấu trúc Form.');
        return;
      }

      if (state.editingTemplateId) {
        const existing = state.templates.find((t) => t.id === state.editingTemplateId);
        if (existing) {
          existing.name = name;
          existing.structure = structure;
          existing.instructions = instructions;
        }
      } else {
        const newTpl = {
          id: `custom_${Date.now()}`,
          name,
          type: 'custom',
          structure,
          instructions
        };
        state.templates.push(newTpl);
        state.selectedTemplateId = newTpl.id;
        state.editingTemplateId = newTpl.id;
      }

      await saveTemplatesToStorage();
      renderTemplateSelect();
      updatePromptPreview();
      showToast('Đã lưu Form chuyển đổi!');
    });

    $('btnDeleteTemplate').addEventListener('click', async () => {
      if (state.templates.length <= 1) {
        showToast('Phải giữ lại ít nhất 1 Form mẫu.');
        return;
      }
      const id = state.selectedTemplateId;
      state.templates = state.templates.filter((t) => t.id !== id);
      state.selectedTemplateId = state.templates[0].id;
      await saveTemplatesToStorage();
      renderTemplateSelect();
      loadTemplateIntoEditor(getCurrentTemplate());
      updatePromptPreview();
      showToast('Đã xóa Form.');
    });

    $('btnCopyPrompt').addEventListener('click', async () => {
      const prompt = getGeneratedPrompt();
      updatePromptPreview();
      try {
        await navigator.clipboard.writeText(prompt);
        showToast('Đã copy Prompt! Hãy dán sang Web Gemini.');
      } catch (_) {
        showToast('Không thể copy tự động — hãy mở xem Prompt và copy thủ công.');
      }
    });

    $('btnOpenGemini').addEventListener('click', () => {
      chrome.tabs.create({ url: 'https://gemini.google.com/app' });
    });

    $('btnPasteClipboard').addEventListener('click', async () => {
      try {
        const txt = await navigator.clipboard.readText();
        $('geminiOutputInput').value = txt;
        showToast('Đã dán từ Clipboard.');
      } catch (_) {
        showToast('Hãy bấm vào ô nhập liệu và nhấn Ctrl+V.');
      }
    });

    $('btnParseGemini').addEventListener('click', () => {
      try {
        const parsed = parseGeminiResponse($('geminiOutputInput').value, state.captured.title);
        state.parsed.title = parsed.title;
        state.parsed.slug = parsed.slug;
        state.parsed.contentHtml = parsed.contentHtml;

        if (!state.userEditedPrice) {
          state.parsed.regularPrice = parsed.regularPrice || state.captured.price || state.settings.defaultPrice || state.parsed.regularPrice || '';
        }
        if (!state.userEditedColor) {
          state.parsed.color = parsed.color || state.captured.color || state.parsed.color || '';
        }

        const sel = getSelectedImages();
        const usedNames = new Set();
        if (parsed.images?.length) {
          sel.forEach((img, idx) => {
            const match = parsed.images.find((m) => Number(m.index) === idx + 1) || parsed.images[idx];
            if (match) {
              const rawName = String(match.filename || '').trim();
              if (/^image-[a-z0-9]{6}(\.[a-z0-9]+)?$/i.test(rawName)) {
                img.filename = ensureExtension(rawName.toLowerCase(), state.settings.imgFormat);
              } else {
                let candidate = makeRandomImageFilename(state.settings.imgFormat);
                while (usedNames.has(candidate)) {
                  candidate = makeRandomImageFilename(state.settings.imgFormat);
                }
                img.filename = candidate;
              }
              usedNames.add(img.filename);
              if (match.alt) img.seoAlt = String(match.alt).trim();
            }
          });
        }
        syncDefaultImageSeoNames();
        syncVariantInputsToDom();
        goToStep(3);
        showToast('Đã phân tích kết quả Gemini thành công!');
      } catch (err) {
        showToast(err.message, 4500);
      }
    });

    // Bước 3
    $('btnModeVisual').addEventListener('click', () => {
      state.previewMode = 'visual';
      $('btnModeVisual').classList.add('active');
      $('btnModeHtml').classList.remove('active');
      $('visualPreviewBox').innerHTML = $('htmlPreviewEditor').value;
      $('visualPreviewBox').classList.remove('hidden');
      $('htmlPreviewEditor').classList.add('hidden');
    });

    $('btnModeHtml').addEventListener('click', () => {
      state.previewMode = 'html';
      $('btnModeHtml').classList.add('active');
      $('btnModeVisual').classList.remove('active');
      $('htmlPreviewEditor').classList.remove('hidden');
      $('visualPreviewBox').classList.add('hidden');
    });

    $('previewTitle').addEventListener('input', (e) => {
      state.parsed.title = e.target.value;
    });
    $('previewSlug').addEventListener('input', (e) => {
      state.parsed.slug = e.target.value;
    });
    $('htmlPreviewEditor').addEventListener('input', (e) => {
      state.parsed.contentHtml = e.target.value;
      $('visualPreviewBox').innerHTML = e.target.value;
    });

    $('btnToStep4').addEventListener('click', () => goToStep(4));

    // Bước 4
    $('btnOpenSettingsInline').addEventListener('click', openSettingsModal);
    $('btnPushWcApi').addEventListener('click', handlePushWooCommerceApi);
    $('btnAutoPasteFull').addEventListener('click', () => handleAutoPasteWpAdmin(true));
    $('btnAutoPasteTextOnly').addEventListener('click', () => handleAutoPasteWpAdmin(false));
    $('btnDownloadImages').addEventListener('click', handleDownloadProcessedImages);

    $('btnCopyAltTexts').addEventListener('click', async () => {
      syncDefaultImageSeoNames();
      const lines = getSelectedImages().map((img, i) => `${i + 1}. ${img.filename} | ALT: ${img.seoAlt}`);
      if (!lines.length) {
        showToast('Chưa có ảnh nào được chọn.');
        return;
      }
      await navigator.clipboard.writeText(lines.join('\n'));
      showToast('Đã copy danh sách tên file & Alt Text!');
    });

    $('btnClearLog').addEventListener('click', () => {
      $('activityLog').textContent = 'Sẵn sàng.';
    });

    // Cài đặt
    $('btnOpenSettings').addEventListener('click', openSettingsModal);
    $('btnCloseSettings').addEventListener('click', closeSettingsModal);
    $('settingsModal').addEventListener('click', (e) => {
      if (e.target.id === 'settingsModal') closeSettingsModal();
    });

    $('btnTestWp').addEventListener('click', async () => {
      const tempSettings = readSettingsFromModal();
      const box = $('testResultBox');
      box.className = 'alert';
      box.textContent = 'Đang kiểm tra kết nối...';
      box.classList.remove('hidden');

      try {
        const res = await sendBg('WP_TEST_CONNECTION', tempSettings);
        const ok = res.wpMediaOk && res.wcOk;
        box.className = `alert ${ok ? 'success' : 'warn'}`;
        box.innerHTML = `
          <div><strong>WP Media API:</strong> ${res.wpMediaOk ? '✅' : '⚠️'} ${res.wpMessage}</div>
          <div><strong>WooCommerce API:</strong> ${res.wcOk ? '✅' : '⚠️'} ${res.wcMessage}</div>
        `;
      } catch (err) {
        box.className = 'alert error';
        box.textContent = err.message;
      }
    });

    $('btnSaveSettings').addEventListener('click', async () => {
      state.settings = readSettingsFromModal();
      await saveSettingsToStorage();
      closeSettingsModal();
      renderStep4();
      showToast('Đã lưu cài đặt!');
    });
  }

  // ---------- Khởi chạy ----------
  async function init() {
    await loadStorage();
    renderTemplateSelect();
    bindEvents();
    updatePromptPreview();
  }

  init();
})();
