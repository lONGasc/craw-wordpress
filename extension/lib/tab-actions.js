// Các hàm tự chứa (self-contained) để inject vào tab trình duyệt qua chrome.scripting.executeScript.
// LƯU Ý QUAN TRỌNG: Phải khai báo bằng `function(...)` tường minh (KHÔNG dùng method shorthand)
// để Chrome serialize func.toString() thành hàm hợp lệ khi thực thi trên tab đích.

window.TabActions = {
  extractProductFromTab: function (options) {
    try {
      const opts = options || {};
      const onlySelection = Boolean(opts.onlySelection);

      function absUrl(raw) {
        if (!raw || typeof raw !== 'string') return '';
        const trimmed = raw.trim().replace(/^["']|["']$/g, '');
        if (
          !trimmed ||
          trimmed.startsWith('data:') ||
          trimmed.startsWith('blob:') ||
          trimmed.startsWith('javascript:')
        ) {
          return '';
        }
        try {
          return new URL(trimmed, window.location.href).href;
        } catch (_) {
          return '';
        }
      }

      function pickBestFromSrcset(srcset) {
        if (!srcset || typeof srcset !== 'string') return '';
        let bestUrl = '';
        let bestScore = -1;
        const parts = srcset.split(',');
        for (const part of parts) {
          const tokens = part.trim().split(/\s+/);
          if (!tokens[0]) continue;
          let score = 1;
          if (tokens[1]) {
            const val = parseFloat(tokens[1]);
            if (!Number.isNaN(val)) {
              score = tokens[1].endsWith('w') ? val : val * 1000;
            }
          }
          if (score > bestScore) {
            bestScore = score;
            bestUrl = tokens[0];
          }
        }
        return absUrl(bestUrl);
      }

      function canonicalImageKey(url) {
        try {
          const u = new URL(url);
          // Chuẩn hóa bỏ hậu tố _thumbnail_xxx của Shein/CDN để gom trùng ảnh nhỏ & ảnh lớn
          const cleanPath = u.pathname.replace(/_thumbnail_\d+x\d*(?=\.[a-z0-9]+$)/i, '');
          return (u.origin + cleanPath).toLowerCase();
        } catch (_) {
          return url.toLowerCase();
        }
      }

      function isPlaceholderUrl(url) {
        if (!url) return true;
        return /(blank\.gif|spacer\.gif|loading\.gif|bg-grey|placeholder|1x1\.|transparent\.png|default_img)/i.test(url);
      }

      function isLikelyJunkImage(url, alt, w, h) {
        const lower = (url + ' ' + (alt || '')).toLowerCase();
        if (isPlaceholderUrl(url)) return true;
        if (/\.svg(\?|$)/i.test(url)) return true;
        if (
          /(logo|favicon|sprite|spinner|loading|placeholder|spacer|pixel|tracking|avatar|payment|visa|mastercard|paypal|amex|klarna|trust-?badge|social-?icon|icon[-_/]|\/icons\/|app-store|google-play|qr-?code)/i.test(
            lower
          )
        ) {
          return true;
        }
        if (w > 0 && h > 0 && (w < 160 || h < 160)) return true;
        return false;
      }

      const imageMap = new Map();

      function addCandidate(url, info) {
        const full = absUrl(url);
        if (!full || isPlaceholderUrl(full)) return;
        const key = canonicalImageKey(full);
        const existing = imageMap.get(key);
        const width = Number(info.width || 0);
        const height = Number(info.height || 0);
        const priority = Number(info.priority || 0);
        const junk = isLikelyJunkImage(full, info.alt || '', width, height);

        // Ưu tiên bản không có _thumbnail_ nhỏ hơn
        const isThumbVariant = /_thumbnail_\d+x\d*/i.test(full);

        if (!existing) {
          imageMap.set(key, {
            url: full,
            alt: (info.alt || '').trim(),
            width,
            height,
            priority,
            source: info.source || 'dom',
            isJunk: junk,
            isThumbVariant
          });
        } else {
          const existingArea = existing.width * existing.height;
          const newArea = width * height;
          const preferNewUrl =
            (!isThumbVariant && existing.isThumbVariant) ||
            priority > existing.priority ||
            newArea > existingArea;

          if (preferNewUrl) {
            existing.url = full;
            existing.isThumbVariant = isThumbVariant;
          }
          existing.width = Math.max(existing.width, width);
          existing.height = Math.max(existing.height, height);
          existing.priority = Math.max(existing.priority, priority);
          if (!existing.alt && info.alt) existing.alt = info.alt.trim();
          existing.isJunk = existing.isJunk && junk;
        }
      }

      // 1. Kiểm tra dữ liệu chuyên biệt của SHEIN (khi chạy ở world: MAIN)
      let sheinData = null;
      try {
        const intro =
          (window.gbRawData && window.gbRawData.productIntroData) ||
          window.productIntroData ||
          null;
        if (intro && typeof intro === 'object') {
          const detail = intro.detail || {};
          const imgsObj = intro.goods_imgs || {};
          const attrList = Array.isArray(detail.productDetails)
            ? detail.productDetails
                .map((d) => {
                  const k = d.attr_name || d.attr_name_en || '';
                  const v = d.attr_value || d.attr_value_en || '';
                  return k && v ? `- ${k}: ${v}` : '';
                })
                .filter(Boolean)
            : [];

          const sheinImgs = [];
          if (imgsObj.main_image && imgsObj.main_image.origin_image) {
            sheinImgs.push(imgsObj.main_image.origin_image);
          }
          if (Array.isArray(imgsObj.detail_image)) {
            for (const di of imgsObj.detail_image) {
              if (di && di.origin_image) sheinImgs.push(di.origin_image);
            }
          }

          const priceObj = intro.getPrice || {};
          const salePrice =
            (priceObj.salePrice && (priceObj.salePrice.amountWithSymbol || priceObj.salePrice.amount)) ||
            (priceObj.retailPrice && (priceObj.retailPrice.amountWithSymbol || priceObj.retailPrice.amount)) ||
            '';

          let sheinColor = '';
          if (Array.isArray(detail.productDetails)) {
            const colorRow = detail.productDetails.find((d) => {
              const k = `${d.attr_name_en || ''} ${d.attr_name || ''}`.toLowerCase();
              return /\bcolor\b|màu/.test(k);
            });
            if (colorRow) {
              sheinColor = colorRow.attr_value_en || colorRow.attr_value || '';
            }
          }

          sheinData = {
            name: detail.goods_name || detail.goods_url_name || '',
            sku: detail.goods_sn || '',
            color: String(sheinColor || '').trim(),
            price: String(salePrice || ''),
            attributes: attrList,
            images: sheinImgs
          };

          sheinImgs.forEach((u, idx) => {
            addCandidate(u, {
              alt: sheinData.name,
              width: 1200,
              height: 1600,
              priority: 130 - idx,
              source: 'shein-origin'
            });
          });
        }
      } catch (_) {}

      // 2. Parse JSON-LD Product data (chuẩn chung cho Shopify, WooCommerce, Amazon, Shein, v.v.)
      let jsonLdProduct = null;
      const ldScripts = document.querySelectorAll('script[type="application/ld+json"]');
      for (const s of ldScripts) {
        try {
          const parsed = JSON.parse(s.textContent || '');
          const queue = Array.isArray(parsed) ? [...parsed] : [parsed];
          while (queue.length > 0) {
            const item = queue.shift();
            if (!item || typeof item !== 'object') continue;
            if (Array.isArray(item['@graph'])) {
              queue.push(...item['@graph']);
            }
            const t = item['@type'];
            const isProd = t === 'Product' || (Array.isArray(t) && t.includes('Product'));
            if (isProd) {
              const offers = Array.isArray(item.offers) ? item.offers[0] : item.offers;
              let imgs = [];
              if (typeof item.image === 'string') imgs = [item.image];
              else if (Array.isArray(item.image)) {
                imgs = item.image.map((x) => (typeof x === 'string' ? x : (x && x.url) || '')).filter(Boolean);
              } else if (item.image && typeof item.image === 'object' && item.image.url) {
                imgs = [item.image.url];
              }
              jsonLdProduct = {
                name: item.name || '',
                description: item.description || '',
                sku: item.sku || '',
                color: typeof item.color === 'string' ? item.color : '',
                brand: typeof item.brand === 'string' ? item.brand : (item.brand && item.brand.name) || '',
                price: (offers && (offers.price || offers.lowPrice)) || '',
                currency: (offers && offers.priceCurrency) || '',
                images: imgs.map(absUrl).filter(Boolean)
              };
              break;
            }
          }
          if (jsonLdProduct) break;
        } catch (_) {}
      }

      if (jsonLdProduct && jsonLdProduct.images && jsonLdProduct.images.length) {
        jsonLdProduct.images.forEach((u, idx) => {
          addCandidate(u, {
            alt: jsonLdProduct.name || '',
            width: 1000,
            height: 1000,
            priority: 100 - idx,
            source: 'json-ld'
          });
        });
      }

      // 3. Thẻ Meta / OpenGraph
      function getMeta(sel) {
        const el = document.querySelector(sel);
        return el ? (el.getAttribute('content') || '').trim() : '';
      }
      const meta = {
        ogTitle: getMeta('meta[property="og:title"]'),
        ogDescription: getMeta('meta[property="og:description"]'),
        ogImage: absUrl(getMeta('meta[property="og:image"]')),
        description: getMeta('meta[name="description"]'),
        price: getMeta('meta[property="product:price:amount"]') || getMeta('meta[property="og:price:amount"]')
      };

      const h1El = document.querySelector('h1');
      const h1Text = h1El ? (h1El.innerText || '').trim() : '';
      const selectedText = (window.getSelection ? window.getSelection().toString() : '').trim();

      if (meta.ogImage) {
        addCandidate(meta.ogImage, {
          alt: meta.ogTitle || h1Text,
          width: 800,
          height: 800,
          priority: 75,
          source: 'og:image'
        });
      }

      // 4. Quét toàn bộ thẻ <img> & <picture> trên DOM (hỗ trợ Shein data-before-crop-src & lazy-load)
      const domImgs = Array.from(document.querySelectorAll('img'));
      for (const img of domImgs) {
        const rect = img.getBoundingClientRect();
        const natW = img.naturalWidth || Math.round(rect.width) || 0;
        const natH = img.naturalHeight || Math.round(rect.height) || 0;

        const highResCandidates = [
          img.getAttribute('data-before-crop-src'),
          img.getAttribute('data-zoom-image'),
          img.getAttribute('data-large_image'),
          img.getAttribute('data-full-src'),
          img.getAttribute('data-original'),
          img.getAttribute('data-hi-res-src'),
          img.getAttribute('data-old-hires'),
          pickBestFromSrcset(img.getAttribute('srcset') || img.getAttribute('data-srcset')),
          img.getAttribute('data-src'),
          img.getAttribute('data-lazy-src'),
          img.getAttribute('data-lazyload'),
          img.currentSrc,
          img.getAttribute('src')
        ];

        let bestUrl = '';
        for (const c of highResCandidates) {
          const u = absUrl(c);
          if (u && !isPlaceholderUrl(u)) {
            bestUrl = u;
            break;
          }
        }
        if (!bestUrl) continue;

        const inGallery = Boolean(
          img.closest(
            '[class*="product-intro"], [class*="crop-image"], [class*="gallery"], [class*="product"], [id*="product"], [class*="media"], [class*="slider"], [class*="carousel"], main'
          )
        );
        const inRecommendOrHeader = Boolean(
          img.closest(
            'header, footer, nav, [class*="recommend"], [class*="similar"], [class*="related"], [class*="infoflow"], [class*="also-like"]'
          )
        );
        let prio = inGallery ? 65 : 30;
        if (inRecommendOrHeader) prio = 10;
        if (img.getAttribute('data-before-crop-src') || img.getAttribute('data-zoom-image')) {
          prio += 20;
        }

        addCandidate(bestUrl, {
          alt: img.alt || img.title || '',
          width: natW,
          height: natH,
          priority: prio,
          source: inGallery ? 'gallery' : 'dom'
        });
      }

      const sources = Array.from(document.querySelectorAll('picture source[srcset]'));
      for (const srcEl of sources) {
        const best = pickBestFromSrcset(srcEl.getAttribute('srcset'));
        if (best) {
          const parentImg = srcEl.parentElement ? srcEl.parentElement.querySelector('img') : null;
          addCandidate(best, {
            alt: (parentImg && parentImg.alt) || '',
            width: (parentImg && parentImg.naturalWidth) || 0,
            height: (parentImg && parentImg.naturalHeight) || 0,
            priority: 45,
            source: 'picture'
          });
        }
      }

      // Quét thêm CSS background-image trong khu vực ảnh sản phẩm
      const bgNodes = Array.from(
        document.querySelectorAll('[class*="product"] [style*="background-image"], [class*="gallery"] [style*="background-image"], [class*="crop-image"][style*="background-image"]')
      ).slice(0, 40);
      for (const node of bgNodes) {
        const bg = node.style && node.style.backgroundImage;
        if (!bg) continue;
        const m = bg.match(/url\(([^)]+)\)/i);
        if (m && m[1]) {
          const rect = node.getBoundingClientRect();
          addCandidate(m[1], {
            alt: h1Text,
            width: Math.round(rect.width) || 0,
            height: Math.round(rect.height) || 0,
            priority: 55,
            source: 'css-bg'
          });
        }
      }

      const images = Array.from(imageMap.values())
        .sort((a, b) => {
          if (a.isJunk !== b.isJunk) return a.isJunk ? 1 : -1;
          if (b.priority !== a.priority) return b.priority - a.priority;
          return b.width * b.height - a.width * a.height;
        })
        .slice(0, 60)
        .map(({ isThumbVariant, ...rest }) => rest);

      // 5. Trích xuất văn bản sạch từ vùng nội dung sản phẩm chính
      function extractCleanText() {
        if (onlySelection && selectedText) return selectedText;
        const candidates = [
          '.product-intro',
          '[class*="product-intro"]',
          'main',
          '[role="main"]',
          '[itemtype*="Product"]',
          '#product',
          '.product-main',
          '.product-single',
          '.product-detail',
          '.product',
          'article'
        ];
        let root = null;
        for (const sel of candidates) {
          const el = document.querySelector(sel);
          if (el && (el.innerText || '').trim().length > 150) {
            root = el;
            break;
          }
        }
        if (!root) root = document.body;

        const clone = root.cloneNode(true);
        const removeSelectors = [
          'script', 'style', 'noscript', 'svg', 'iframe', 'nav', 'header', 'footer',
          '[role="navigation"]', '[aria-hidden="true"]',
          '.cookie-banner', '#cookie-banner', '.cart-drawer', '.site-header', '.site-footer',
          '.related-products', '.upsells', '.recommendations', '#reviews', '.reviews',
          '[class*="recommend"]', '[class*="infoflow"]'
        ];
        for (const sel of removeSelectors) {
          clone.querySelectorAll(sel).forEach((n) => n.remove());
        }

        return (clone.innerText || '')
          .replace(/\r/g, '')
          .replace(/[ \t]+\n/g, '\n')
          .replace(/\n{3,}/g, '\n\n')
          .trim()
          .slice(0, 12000);
      }

      const titleVal =
        (sheinData && sheinData.name) ||
        (jsonLdProduct && jsonLdProduct.name) ||
        h1Text ||
        meta.ogTitle ||
        document.title;

      const priceVal =
        (sheinData && sheinData.price) ||
        (jsonLdProduct && jsonLdProduct.price) ||
        meta.price ||
        '';

      const lines = [];
      lines.push(`SOURCE URL: ${window.location.href}`);
      if (titleVal) lines.push(`PRODUCT TITLE: ${titleVal}`);
      if (jsonLdProduct && jsonLdProduct.brand) lines.push(`BRAND: ${jsonLdProduct.brand}`);
      if ((sheinData && sheinData.sku) || (jsonLdProduct && jsonLdProduct.sku)) {
        lines.push(`SKU: ${(sheinData && sheinData.sku) || jsonLdProduct.sku}`);
      }
      if (priceVal) {
        lines.push(`PRICE: ${priceVal} ${(jsonLdProduct && jsonLdProduct.currency) || ''}`.trim());
      }
      if (sheinData && sheinData.attributes && sheinData.attributes.length > 0) {
        lines.push('\n--- PRODUCT SPECIFICATIONS ---');
        lines.push(sheinData.attributes.join('\n'));
      }
      if (jsonLdProduct && jsonLdProduct.description) {
        lines.push('\n--- STRUCTURED DESCRIPTION ---');
        lines.push(jsonLdProduct.description);
      }
      if (selectedText && onlySelection) {
        lines.push('\n--- SELECTED TEXT ---');
        lines.push(selectedText);
      } else {
        lines.push('\n--- PAGE CONTENT ---');
        lines.push(extractCleanText());
      }

      const colorVal =
        (sheinData && sheinData.color) ||
        (jsonLdProduct && jsonLdProduct.color) ||
        '';

      return {
        url: window.location.href,
        title: titleVal,
        price: String(priceVal || '').replace(/[^0-9.,]/g, ''),
        color: String(colorVal || '').trim(),
        rawText: lines.join('\n'),
        images
      };
    } catch (err) {
      return { __error: err && err.message ? err.message : String(err) };
    }
  },

  // Chạy ở world: 'MAIN' trên tab WordPress / WooCommerce Admin đang mở
  // Tự động hóa trọn gói 5 bước WooCommerce 8/9:
  // 1) Chọn Variable product + thêm Global Attributes (Color / Size)
  // 2) Chọn giá trị Color & Size (tự tạo term mới nếu chưa có) + Save attributes
  // 3) Sang tab Variations → Generate variations (tự xác nhận popup)
  // 4) Chọn Default Form Values (Color đầu tiên & Size đầu tiên)
  // 5) Điền giá đồng loạt (Add price / Bulk actions) + bấm Save changes
  autoPasteToWooCommerce: async function (payload) {
    try {
      const filled = [];
      const warnings = [];
      const debug = [];

      const isWpAdmin = Boolean(
        (document.body && document.body.classList.contains('wp-admin')) ||
          document.querySelector('#title') ||
          document.querySelector('#woocommerce-product-data') ||
          (window.wp && window.wp.data)
      );

      if (!isWpAdmin) {
        return {
          ok: false,
          error:
            'Tab đang mở không phải trang chỉnh sửa sản phẩm WordPress Admin. Hãy mở "Sản phẩm → Thêm mới" (Products → Add New) trước.'
        };
      }

      const $jq = window.jQuery || null;

      function sleep(ms) {
        return new Promise((r) => setTimeout(r, ms));
      }

      function isUiBlocked() {
        return Boolean(
          document.querySelector(
            '#woocommerce-product-data .blockUI, #variable_product_options .blockUI, #product_attributes .blockUI, .woocommerce_variations .blockUI'
          )
        );
      }

      async function waitNotBlocked(timeoutMs) {
        const limit = Date.now() + (timeoutMs || 12000);
        await sleep(220);
        while (Date.now() < limit) {
          if (!isUiBlocked()) break;
          await sleep(180);
        }
        await sleep(200);
      }

      // Chờ đúng chu kỳ AJAX của WooCommerce: đợi .blockUI xuất hiện (tối đa 1.2s) rồi đợi nó biến mất
      async function waitAjaxCycle(timeoutMs) {
        const appearLimit = Date.now() + 1200;
        while (Date.now() < appearLimit) {
          if (isUiBlocked()) break;
          await sleep(80);
        }
        await waitNotBlocked(timeoutMs || 14000);
      }

      function setInputValue(el, value) {
        if (!el) return false;
        el.focus();
        el.value = value;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        el.dispatchEvent(new Event('blur', { bubbles: true }));
        if ($jq) {
          try {
            $jq(el).val(value).trigger('input').trigger('change');
          } catch (_) {}
        }
        return true;
      }

      // 1. Tên sản phẩm
      if (payload.title) {
        const titleInput = document.querySelector('#title');
        if (titleInput) {
          setInputValue(titleInput, payload.title);
          const promptLabel = document.querySelector('#title-prompt-text');
          if (promptLabel) promptLabel.classList.add('screen-reader-text');
          filled.push('Tên sản phẩm');
        } else if (window.wp && window.wp.data && window.wp.data.dispatch) {
          try {
            window.wp.data.dispatch('core/editor').editPost({ title: payload.title });
            filled.push('Tên sản phẩm (Block Editor)');
          } catch (_) {}
        }
      }

      // 2. Mô tả chi tiết
      if (payload.contentHtml) {
        let descDone = false;
        const contentArea = document.querySelector('#content');
        if (contentArea) {
          setInputValue(contentArea, payload.contentHtml);
          descDone = true;
        }
        if (window.tinymce) {
          const ed = window.tinymce.get('content');
          if (ed) {
            ed.setContent(payload.contentHtml);
            if (typeof ed.save === 'function') ed.save();
            descDone = true;
          }
        }
        if (!descDone && window.wp && window.wp.data && window.wp.data.dispatch) {
          try {
            window.wp.data.dispatch('core/editor').editPost({ content: payload.contentHtml });
            descDone = true;
          } catch (_) {}
        }
        if (descDone) filled.push('Mô tả chi tiết');
        else warnings.push('Không tìm thấy khung nhập Mô tả chi tiết.');
      }

      // 3. Slug
      if (payload.slug) {
        const slugInput = document.querySelector('#post_name');
        if (slugInput) {
          setInputValue(slugInput, payload.slug);
          filled.push('Đường dẫn tĩnh (Slug)');
        }
      }

      // Giá dự phòng cho sản phẩm đơn
      if (payload.regularPrice) {
        const priceInput = document.querySelector('#_regular_price');
        if (priceInput) {
          setInputValue(priceInput, String(payload.regularPrice));
          if (payload.productType !== 'variable') {
            filled.push(`Giá (${payload.regularPrice})`);
          }
        }
      }

      // 5. Xử lý Variable Product (ưu tiên Global Attributes pa_color & pa_size như lumariu.com)
      const isVariable =
        payload.productType === 'variable' &&
        ((Array.isArray(payload.colors) && payload.colors.length > 0) ||
          (Array.isArray(payload.sizes) && payload.sizes.length > 0));

      if (isVariable) {
        const typeSelect = document.querySelector('#product-type');
        if (typeSelect) {
          setInputValue(typeSelect, 'variable');
          filled.push('Loại: Variable product');
          await sleep(260);
        }

        const attrTabLink = document.querySelector('li.attribute_options a, a[href="#product_attributes"]');
        if (attrTabLink) {
          attrTabLink.click();
          await sleep(220);
        }

        const wcMeta = window.woocommerce_admin_meta_boxes || {};
        const ajaxUrl = wcMeta.ajax_url || window.ajaxurl || '/wp-admin/admin-ajax.php';
        const enhancedParams = window.wc_enhanced_select_params || {};

        // Dọn dẹp dòng "New attribute" trống nếu đang mở sẵn (tránh lỗi khi Save attributes)
        const attrsContainer = document.querySelector('#product_attributes .product_attributes');
        if (attrsContainer) {
          attrsContainer.querySelectorAll('.woocommerce_attribute').forEach((r) => {
            const nameInp = r.querySelector('input[name^="attribute_names"]');
            const isTax = r.classList.contains('taxonomy');
            if (!isTax && nameInp && !nameInp.value.trim()) {
              r.remove();
            }
          });
        }

        // Tự động dò đúng taxonomy slug (bắt đầu bằng pa_) từ dropdown "Add global" của WP Admin
        async function discoverGlobalTaxonomySlug(labelName, fallbackSlug) {
          const lower = labelName.toLowerCase();
          const selects = document.querySelectorAll(
            '#product_attributes select.attribute_taxonomy, #product_attributes select.wc-attribute-search'
          );
          for (const sel of selects) {
            for (const opt of Array.from(sel.options)) {
              const txt = String(opt.textContent || '').trim().toLowerCase();
              const val = String(opt.value || '').trim();
              if (val && val.startsWith('pa_') && (txt === lower || txt.includes(lower))) {
                return val;
              }
            }
          }

          const searchSel = document.querySelector('#product_attributes select.wc-attribute-search');
          const searchNonce =
            (searchSel && searchSel.getAttribute('data-security')) ||
            enhancedParams.search_taxonomy_attributes_nonce ||
            '';
          if (searchNonce) {
            try {
              const action =
                (searchSel && searchSel.getAttribute('data-action')) ||
                'woocommerce_json_search_taxonomy_attributes';
              const q = new URLSearchParams({
                action,
                term: labelName,
                security: searchNonce
              });
              const r = await fetch(`${ajaxUrl}?${q.toString()}`, { credentials: 'same-origin' });
              if (r.ok) {
                const raw = await r.json();
                const entries = Array.isArray(raw)
                  ? raw.map((x) => ({
                      slug: String((x && (x.slug || x.taxonomy || x.id)) || '').trim(),
                      text: String((x && (x.text || x.name || x.label)) || '').trim()
                    }))
                  : raw && typeof raw === 'object'
                  ? Object.entries(raw).map(([k, v]) => ({
                      slug: String(
                        typeof v === 'object' && v ? v.slug || v.taxonomy || v.id || k : k
                      ).trim(),
                      text: String(
                        typeof v === 'object' && v ? v.text || v.name || v.label || '' : v || ''
                      ).trim()
                    }))
                  : [];
                const hit = entries.find(
                  (e) =>
                    e.slug.startsWith('pa_') &&
                    (e.text.toLowerCase() === lower || e.slug.toLowerCase() === fallbackSlug.toLowerCase())
                );
                if (hit && hit.slug) return hit.slug;
              }
            } catch (_) {}
          }

          return fallbackSlug;
        }

        function getNextAttributeIndex(container) {
          let maxIdx = -1;
          container.querySelectorAll('input[name^="attribute_names["]').forEach((inp) => {
            const m = String(inp.name || '').match(/\[(\d+)\]/);
            if (m) {
              const n = parseInt(m[1], 10);
              if (!Number.isNaN(n) && n > maxIdx) maxIdx = n;
            }
          });
          return Math.max(maxIdx + 1, container.querySelectorAll('.woocommerce_attribute').length);
        }

        function findAttrRow(taxonomySlug, labelName) {
          const container = document.querySelector('#product_attributes .product_attributes');
          if (!container) return null;
          const rows = Array.from(container.querySelectorAll('.woocommerce_attribute'));
          return (
            rows.find((r) => {
              const dt = (r.getAttribute('data-taxonomy') || '').trim().toLowerCase();
              if (taxonomySlug && (r.classList.contains(taxonomySlug) || dt === taxonomySlug.toLowerCase())) {
                return true;
              }
              const nameInp = r.querySelector('input[name^="attribute_names"]');
              if (nameInp) {
                const v = nameInp.value.trim().toLowerCase();
                if (v === taxonomySlug.toLowerCase() || v === labelName.toLowerCase()) return true;
              }
              const h3Strong = r.querySelector('h3 strong.attribute_name');
              if (h3Strong && h3Strong.textContent.trim().toLowerCase() === labelName.toLowerCase()) {
                return true;
              }
              return false;
            }) || null
          );
        }

        async function resolveGlobalTerm(taxonomy, termName) {
          const targetLower = termName.trim().toLowerCase();
          const targetSlug = targetLower
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '');

          // 1) Tìm term có sẵn qua WooCommerce AJAX search (hỗ trợ cả Array, Object<id,obj> và Object<id,string>)
          if (enhancedParams.search_taxonomy_terms_nonce) {
            try {
              const q = new URLSearchParams({
                action: 'woocommerce_json_search_taxonomy_terms',
                taxonomy,
                term: termName,
                security: enhancedParams.search_taxonomy_terms_nonce
              });
              const r = await fetch(`${ajaxUrl}?${q.toString()}`, { credentials: 'same-origin' });
              if (r.ok) {
                const raw = await r.json();
                const items = [];
                if (Array.isArray(raw)) {
                  for (const t of raw) {
                    if (t && (t.term_id || t.id)) {
                      items.push({
                        id: String(t.term_id || t.id),
                        name: String(t.name || t.text || '').trim(),
                        slug: String(t.slug || '').trim().toLowerCase()
                      });
                    }
                  }
                } else if (raw && typeof raw === 'object') {
                  for (const [k, v] of Object.entries(raw)) {
                    if (typeof v === 'string') {
                      items.push({ id: String(k), name: v.trim(), slug: '' });
                    } else if (v && typeof v === 'object') {
                      items.push({
                        id: String(v.term_id || v.id || k),
                        name: String(v.name || v.text || '').trim(),
                        slug: String(v.slug || '').trim().toLowerCase()
                      });
                    }
                  }
                }

                const exact = items.find(
                  (t) => t.name.toLowerCase() === targetLower || (t.slug && t.slug === targetSlug)
                );
                if (exact && exact.id) {
                  return { id: exact.id, name: exact.name || termName };
                }
              }
            } catch (_) {}
          }

          // 2) Nếu chưa có term, tạo mới bằng woocommerce_add_new_attribute (giống nút Create value)
          if (wcMeta.add_attribute_nonce) {
            try {
              const body = new URLSearchParams({
                action: 'woocommerce_add_new_attribute',
                taxonomy,
                term: termName,
                security: wcMeta.add_attribute_nonce
              });
              const r = await fetch(ajaxUrl, {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
                body: body.toString()
              });
              if (r.ok) {
                const data = await r.json();
                if (data && data.term_id) {
                  return { id: String(data.term_id), name: data.name || termName };
                }
              }
            } catch (_) {}
          }

          // 3) Fallback cuối: thử tìm qua WP REST API nếu taxonomy public
          if (window.wpApiSettings && window.wpApiSettings.root && window.wpApiSettings.nonce) {
            try {
              const root = window.wpApiSettings.root.replace(/\/+$/, '');
              const r = await fetch(`${root}/wp/v2/${encodeURIComponent(taxonomy)}?search=${encodeURIComponent(termName)}&per_page=20`, {
                credentials: 'same-origin',
                headers: { 'X-WP-Nonce': window.wpApiSettings.nonce }
              });
              if (r.ok) {
                const arr = await r.json();
                if (Array.isArray(arr)) {
                  const found = arr.find(
                    (t) =>
                      String(t.name || '').trim().toLowerCase() === targetLower ||
                      String(t.slug || '').trim().toLowerCase() === targetSlug
                  );
                  if (found && found.id) {
                    return { id: String(found.id), name: found.name || termName };
                  }
                }
              }
            } catch (_) {}
          }

          return null;
        }

        async function upsertAttribute(fallbackTaxSlug, labelName, valuesArr) {
          const container = document.querySelector('#product_attributes .product_attributes');
          if (!container) return false;

          const taxonomySlug = await discoverGlobalTaxonomySlug(labelName, fallbackTaxSlug);
          let row = findAttrRow(taxonomySlug, labelName);
          debug.push(`${labelName}: slug=${taxonomySlug}, existed=${Boolean(row)}`);

          // Ưu tiên thêm Global Attribute bằng WooCommerce AJAX chính chủ (chống trùng chỉ số i)
          if (!row && wcMeta.add_attribute_nonce) {
            try {
              const idx = getNextAttributeIndex(container);
              const body = new URLSearchParams({
                action: 'woocommerce_add_attribute',
                taxonomy: taxonomySlug,
                i: String(idx),
                security: wcMeta.add_attribute_nonce
              });
              const resp = await fetch(ajaxUrl, {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
                body: body.toString()
              });
              if (resp.ok) {
                const html = await resp.text();
                debug.push(`${labelName}: idx=${idx}, ajax_len=${html.length}`);
                if (html && html.includes('woocommerce_attribute') && html.includes('attribute_values')) {
                  if ($jq) {
                    $jq(container).append(html);
                    $jq(document.body).trigger('wc-enhanced-select-init');
                  } else {
                    container.insertAdjacentHTML('beforeend', html);
                  }
                  await sleep(260);
                  row = findAttrRow(taxonomySlug, labelName);
                }
              }
            } catch (e) {
              debug.push(`${labelName}: ajax_add err=${e.message}`);
            }
          }

          // Fallback sang Custom Attribute nếu store không có Global attribute này
          if (!row) {
            const beforeCount = container.querySelectorAll('.woocommerce_attribute').length;
            const addBtn =
              document.querySelector('#product_attributes button.add_custom_attribute') ||
              document.querySelector('#product_attributes button.add_attribute');
            if (addBtn) {
              addBtn.click();
              const deadline = Date.now() + 4000;
              while (Date.now() < deadline) {
                await sleep(150);
                const rows = container.querySelectorAll('.woocommerce_attribute');
                if (rows.length > beforeCount) {
                  row = rows[rows.length - 1];
                  break;
                }
              }
            }
          }

          if (!row) {
            debug.push(`${labelName}: failed to create row`);
            return false;
          }

          if (row.classList.contains('closed')) {
            const h3 = row.querySelector('h3');
            if (h3) h3.click();
          }

          const realTax = (row.getAttribute('data-taxonomy') || taxonomySlug || '').trim();
          const selectEl = row.querySelector('select.attribute_values');
          if (selectEl) {
            // Global Attribute dùng Select2 multi-select
            Array.from(selectEl.options).forEach((o) => {
              o.selected = false;
            });

            const selectedValues = [];
            const selectedOpts = [];
            for (const rawVal of valuesArr) {
              const val = String(rawVal || '').trim();
              if (!val) continue;
              const valLower = val.toLowerCase();
              const valSlug = valLower
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
                .replace(/[^a-z0-9]+/g, '-')
                .replace(/^-|-$/g, '');

              // Lớp 1: tìm trong <option> đã có sẵn trên DOM
              let opt = Array.from(selectEl.options).find((o) => {
                const txt = o.textContent.trim().toLowerCase();
                const ov = String(o.value || '').trim().toLowerCase();
                return txt === valLower || ov === valLower || ov === valSlug;
              });

              // Lớp 2 & 3: tìm qua AJAX search hoặc tạo mới qua woocommerce_add_new_attribute
              if (!opt) {
                const resolved = await resolveGlobalTerm(realTax, val);
                if (resolved) {
                  opt = Array.from(selectEl.options).find((o) => String(o.value) === resolved.id);
                  if (!opt) {
                    opt = new Option(resolved.name, resolved.id, true, true);
                    selectEl.appendChild(opt);
                  }
                }
              }

              // Lớp 4 (dự phòng mạnh nhất): bấm thẳng nút "Create value" (button.add_new_attribute) của WooCommerce
              if (!opt) {
                const createValBtn = row.querySelector('button.add_new_attribute');
                if (createValBtn) {
                  const origPrompt = window.prompt;
                  const origAlert = window.alert;
                  try {
                    window.prompt = function () {
                      return val;
                    };
                    window.alert = function () {};
                    createValBtn.click();
                    await waitAjaxCycle(8000);
                  } finally {
                    window.prompt = origPrompt;
                    window.alert = origAlert;
                  }
                  opt = Array.from(selectEl.options).find((o) => {
                    const txt = o.textContent.trim().toLowerCase();
                    return txt === valLower || o.selected;
                  });
                }
              }

              if (opt) {
                opt.selected = true;
                if (!selectedValues.includes(String(opt.value))) {
                  selectedValues.push(String(opt.value));
                  selectedOpts.push(opt);
                }
              }
            }

            // Lớp 5 (lưới an toàn): không bao giờ để 0 giá trị khiến Save attributes xóa mất dòng Color
            if (selectedValues.length === 0 && selectEl.options.length > 0) {
              const fallbackOpt = selectEl.options[0];
              fallbackOpt.selected = true;
              selectedValues.push(String(fallbackOpt.value));
              selectedOpts.push(fallbackOpt);
              warnings.push(
                `Không tìm/tạo được giá trị "${valuesArr.join(', ')}" trong ${labelName}; đã tạm chọn "${fallbackOpt.textContent.trim()}" để giữ lại thuộc tính ${labelName}.`
              );
            }

            // Sắp xếp lại đúng thứ tự <option> trong DOM (VD: XS, S, M, L, XL cho Nữ; S, M, L, XL, 2XL cho Nam)
            // để Select2 tại mục Attributes hiển thị đúng thứ tự mong muốn thay vì xếp theo ABC
            if (selectedOpts.length > 1) {
              const anchor = selectEl.firstChild;
              for (const opt of selectedOpts) {
                selectEl.insertBefore(opt, anchor);
              }
            }

            if ($jq) {
              // Tái đồng bộ Select2 để thẻ hiển thị theo đúng thứ tự mới
              $jq(selectEl).val(selectedValues).trigger('change');
            } else {
              selectEl.dispatchEvent(new Event('change', { bubbles: true }));
            }

            const sampleOpts = Array.from(selectEl.options)
              .slice(0, 5)
              .map((o) => `${o.value}:${o.textContent.trim()}`)
              .join('|');
            debug.push(
              `${labelName}: realTax=${realTax}, opts=${selectEl.options.length} (${sampleOpts}), selected=[${selectedValues.join(',')}]`
            );
          } else {
            // Custom Attribute dùng input + textarea
            const nameInp = row.querySelector('input[name^="attribute_names"]');
            const valArea = row.querySelector('textarea[name^="attribute_values"]');
            if (nameInp) setInputValue(nameInp, labelName);
            if (valArea) setInputValue(valArea, valuesArr.join(' | '));
            debug.push(`${labelName}: custom values=${valuesArr.join(' | ')}`);
          }

          // Đảm bảo nhóm show_if_variable được bật hiển thị rồi tích Visible & Used for variations
          if ($jq) {
            $jq('#product-type').trigger('change');
          }
          const visChk = row.querySelector('input[name^="attribute_visibility"]');
          const varChk = row.querySelector('input[name^="attribute_variation"]');
          if (visChk) {
            visChk.checked = true;
            if ($jq) $jq(visChk).prop('checked', true).trigger('change');
            else visChk.dispatchEvent(new Event('change', { bubbles: true }));
          }
          if (varChk) {
            varChk.checked = true;
            if ($jq) $jq(varChk).prop('checked', true).trigger('change');
            else varChk.dispatchEvent(new Event('change', { bubbles: true }));
          }

          if ($jq) {
            $jq('#product_attributes').trigger('change');
          }
          return true;
        }

        const addedAttrs = [];
        if (Array.isArray(payload.colors) && payload.colors.length > 0) {
          const okColor = await upsertAttribute('pa_color', 'Color', payload.colors);
          if (okColor) addedAttrs.push(`Color (${payload.colors.join(', ')})`);
        }
        if (Array.isArray(payload.sizes) && payload.sizes.length > 0) {
          const okSize = await upsertAttribute('pa_size', 'Size', payload.sizes);
          if (okSize) addedAttrs.push(`Size (${payload.sizes.join(', ')})`);
        }

        if (addedAttrs.length > 0) {
          filled.push(`Thuộc tính: ${addedAttrs.join(' & ')}`);

          // Chuẩn hóa lại attribute_position tuần tự 0, 1, ... trước khi Save attributes
          const allRowsBeforeSave = document.querySelectorAll('#product_attributes .product_attributes .woocommerce_attribute');
          allRowsBeforeSave.forEach((r, pos) => {
            const posInp = r.querySelector('input.attribute_position, input[name^="attribute_position"]');
            if (posInp) posInp.value = String(pos);
          });

          // Bấm Save attributes và chờ ĐÚNG chu kỳ AJAX lưu xong hoàn toàn
          const saveAttrBtn = document.querySelector('#product_attributes button.save_attributes');
          if (saveAttrBtn) {
            saveAttrBtn.disabled = false;
            saveAttrBtn.classList.remove('disabled');
            saveAttrBtn.click();
            await waitAjaxCycle(14000);
            filled.push('Đã lưu Attributes');
          }

          // CỔNG XÁC NHẬN BẮT BUỘC: Kiểm tra lại DOM thực tế sau khi Save attributes
          // Chỉ sang tab Variations khi đã xác nhận thành công cả Color (nếu có) và Size (nếu có)
          function inspectSavedAttributeRow(fallbackSlug, labelName) {
            const r = findAttrRow(fallbackSlug, labelName);
            if (!r) return { exists: false, count: 0, varChecked: false };
            const sel = r.querySelector('select.attribute_values');
            const ta = r.querySelector('textarea[name^="attribute_values"]');
            const varChk = r.querySelector('input[name^="attribute_variation"]');
            let count = 0;
            if (sel) {
              count = Array.from(sel.options).filter((o) => o.selected).length;
            } else if (ta) {
              count = ta.value.split('|').map((s) => s.trim()).filter(Boolean).length;
            }
            return {
              exists: true,
              count,
              varChecked: Boolean(varChk && varChk.checked)
            };
          }

          const needColor = Array.isArray(payload.colors) && payload.colors.length > 0;
          const needSize = Array.isArray(payload.sizes) && payload.sizes.length > 0;
          const savedColor = inspectSavedAttributeRow('pa_color', 'Color');
          const savedSize = inspectSavedAttributeRow('pa_size', 'Size');
          debug.push(
            `AfterSave => Color(ok=${savedColor.exists},vals=${savedColor.count},var=${savedColor.varChecked}) | Size(ok=${savedSize.exists},vals=${savedSize.count},var=${savedSize.varChecked})`
          );

          const attributesVerified =
            (!needColor || (savedColor.exists && savedColor.count > 0)) &&
            (!needSize || (savedSize.exists && savedSize.count > 0));

          if (!attributesVerified) {
            warnings.push(
              `DỪNG TẠI [Attributes] vì chưa xác nhận đủ thuộc tính sau khi lưu (Color: ${
                savedColor.exists ? `${savedColor.count} giá trị` : 'KHÔNG CÓ'
              }, Size: ${savedSize.exists ? `${savedSize.count} giá trị` : 'KHÔNG CÓ'}). Hãy gửi dòng "Chi tiết Attributes" trong Nhật ký để sửa dứt điểm.`
            );
          }

          // Bước 3 trong ảnh: CHỈ sang tab Variations khi [Attributes] đã xác nhận thành công!
          const varTabLink = attributesVerified
            ? document.querySelector('li.variations_options a, a[href="#variable_product_options"]')
            : null;
          if (varTabLink) {
            varTabLink.click();
            await sleep(350);
            await waitNotBlocked(12000);

            const origConfirm = window.confirm;
            const origAlert = window.alert;
            const origPrompt = window.prompt;

            try {
              const genBtn =
                document.querySelector('#variable_product_options button.generate_variations') ||
                Array.from(document.querySelectorAll('#variable_product_options button')).find((b) =>
                  /generate variations/i.test(b.textContent || '')
                );

              if (genBtn) {
                window.confirm = function () {
                  return true;
                };
                window.alert = function () {};
                genBtn.click();

                // Chờ cả 2 AJAX hoàn tất (link_all_variations + load_variations) cho tới khi có dòng .woocommerce_variation
                const genDeadline = Date.now() + 18000;
                await sleep(600);
                while (Date.now() < genDeadline) {
                  const hasVarRows = document.querySelector('#variable_product_options .woocommerce_variation');
                  const hasDefaults = document.querySelector('#variable_product_options select[name^="default_attribute_"]');
                  const isBlocked = document.querySelector(
                    '#woocommerce-product-data .blockUI, #variable_product_options .blockUI, .woocommerce_variations .blockUI'
                  );
                  if ((hasVarRows || hasDefaults) && !isBlocked) {
                    await sleep(350);
                    break;
                  }
                  await sleep(220);
                }
                filled.push('Đã bấm Generate variations');
              }

              // Bước 4 & 5: Đồng bộ 1 giá duy nhất (giá bạn đã nhập/sửa) cho TOÀN BỘ biến thể,
              // sắp xếp thứ tự Variations theo đúng thứ tự Size (XS→XL hoặc S→2XL), chọn Default Form Values và bấm Save changes
              const priceStr = String(payload.regularPrice || '').trim();
              if (priceStr) {
                let priceMethod = 'none';

                window.prompt = function () {
                  return priceStr;
                };
                window.alert = function () {};

                // Cách 1: Dùng Bulk actions → Set regular prices (áp cùng 1 giá cho MỌI biến thể, kể cả khi bạn sửa giá mới)
                const bulkSelect = document.querySelector(
                  '#variable_product_options select#field_to_edit, #variable_product_options select.variation_actions'
                );
                if (bulkSelect) {
                  setInputValue(bulkSelect, 'variable_regular_price');
                  const goBtn = document.querySelector('#variable_product_options a.do_variation_action');
                  if (goBtn) goBtn.click();
                  await waitAjaxCycle(14000);
                  priceMethod = 'bulk_set_regular_price';
                } else {
                  const addPriceBtn =
                    document.querySelector('#variable_product_options button.add_price_for_variations') ||
                    document.querySelector('#variable_product_options .add-price-for-variations button') ||
                    Array.from(
                      document.querySelectorAll('#variable_product_options button, #variable_product_options a')
                    ).find((el) => /^add price$/i.test((el.textContent || '').trim()));

                  if (addPriceBtn) {
                    addPriceBtn.click();
                    await waitAjaxCycle(14000);
                    priceMethod = 'add_price_btn';
                  }
                }

                // Kiểm tra lại TẤT CẢ ô giá biến thể trong DOM: nếu ô nào khác giá vừa nhập/sửa thì ghi đè toàn bộ
                function inspectVarPrices() {
                  const inputs = Array.from(
                    document.querySelectorAll('#variable_product_options input[name^="variable_regular_price"]')
                  );
                  const matchedCount = inputs.filter((i) => String(i.value || '').trim() === priceStr).length;
                  return { inputs, total: inputs.length, matchedCount };
                }

                let priceCheck = inspectVarPrices();
                if (priceCheck.total > 0 && priceCheck.matchedCount < priceCheck.total) {
                  priceCheck.inputs.forEach((inp) => {
                    if (String(inp.value || '').trim() !== priceStr) {
                      setInputValue(inp, priceStr);
                      const varRow = inp.closest('.woocommerce_variation');
                      if (varRow) varRow.classList.add('variation-needs-update');
                    }
                  });
                  priceMethod = priceMethod === 'none' ? 'direct_overwrite' : `${priceMethod}+direct_overwrite`;
                  priceCheck = inspectVarPrices();
                }

                debug.push(
                  `Price => target=${priceStr}, method=${priceMethod}, matched=${priceCheck.matchedCount}/${priceCheck.total}`
                );

                if (priceCheck.matchedCount > 0 || priceMethod !== 'none') {
                  filled.push(`Đã áp giá (${priceStr}) cho ${priceCheck.matchedCount || 'toàn bộ'} biến thể`);
                } else {
                  warnings.push(`Chưa tự điền được giá (${priceStr}). Hãy chọn Bulk actions → Set regular prices.`);
                }
              } else {
                warnings.push('Chưa nhập Giá sản phẩm ở Bước 2/3 nên bỏ qua bước điền giá biến thể.');
              }

              // Sắp xếp lại thứ tự các dòng biến thể theo đúng thứ tự Size (Nữ: XS,S,M,L,XL | Nam: S,M,L,XL,2XL)
              if (Array.isArray(payload.sizes) && payload.sizes.length > 1) {
                const varWrap = document.querySelector('#variable_product_options .woocommerce_variations');
                if (varWrap) {
                  const sizeOrder = payload.sizes.map((s) => String(s).trim().toLowerCase());
                  const varRows = Array.from(varWrap.querySelectorAll(':scope > .woocommerce_variation'));
                  if (varRows.length > 1) {
                    function getRowSizeRank(row) {
                      const sizeSel = row.querySelector('select[name*="size"]');
                      if (!sizeSel) return 999;
                      const opt = sizeSel.options[sizeSel.selectedIndex];
                      const txt = opt ? opt.textContent.trim().toLowerCase() : '';
                      const val = String(sizeSel.value || '').trim().toLowerCase();
                      const idx = sizeOrder.findIndex((s) => s === txt || s === val || s.replace(/\s+/g, '-') === val);
                      return idx >= 0 ? idx : 999;
                    }
                    varRows.sort((a, b) => getRowSizeRank(a) - getRowSizeRank(b));
                    varRows.forEach((row, pos) => {
                      varWrap.appendChild(row);
                      const orderInp = row.querySelector('input.variation_menu_order, input[name^="variable_menu_order"]');
                      if (orderInp && orderInp.value !== String(pos)) {
                        orderInp.value = String(pos);
                        row.classList.add('variation-needs-update');
                      }
                    });
                    filled.push(`Đã xếp thứ tự Size (${payload.sizes.join(', ')})`);
                  }
                }
              }

              // Chọn Default Form Values (Color đầu tiên & Size đầu tiên: XS cho Nữ / S cho Nam)
              const defaultSelects = Array.from(
                document.querySelectorAll('#variable_product_options select[name^="default_attribute_"]')
              );
              let defaultsSet = 0;
              for (const sel of defaultSelects) {
                const nameAttr = (sel.getAttribute('name') || '').toLowerCase();
                const targetVal = nameAttr.includes('color')
                  ? (payload.colors && payload.colors[0]) || ''
                  : nameAttr.includes('size')
                  ? (payload.sizes && payload.sizes[0]) || ''
                  : '';

                let chosenOpt = null;
                if (targetVal) {
                  const tLow = targetVal.toLowerCase();
                  const tSlug = tLow.replace(/\s+/g, '-');
                  chosenOpt = Array.from(sel.options).find(
                    (o) =>
                      o.value &&
                      (o.textContent.trim().toLowerCase() === tLow ||
                        o.value.trim().toLowerCase() === tSlug ||
                        o.value.trim().toLowerCase() === tLow)
                  );
                }
                if (!chosenOpt) {
                  chosenOpt = Array.from(sel.options).find((o) => Boolean(o.value));
                }
                if (chosenOpt) {
                  setInputValue(sel, chosenOpt.value);
                  defaultsSet += 1;
                }
              }
              if (defaultsSet > 0) {
                filled.push('Đã chọn Default Form Values');
              }

              // Bật và bấm Save changes để lưu chắc chắn giá, thứ tự Size & Default Form Values
              const saveVarBtn = document.querySelector('#variable_product_options button.save-variation-changes');
              if (saveVarBtn) {
                saveVarBtn.disabled = false;
                saveVarBtn.removeAttribute('disabled');
                saveVarBtn.classList.remove('disabled');
                saveVarBtn.click();
                await waitAjaxCycle(12000);
                filled.push('Đã bấm Save changes');
              }
            } finally {
              window.confirm = origConfirm;
              window.alert = origAlert;
              window.prompt = origPrompt;
            }
          }
        }
      }

      return {
        ok: true,
        filled,
        warnings,
        debug,
        hasSessionNonce: Boolean(window.wpApiSettings && window.wpApiSettings.nonce && window.wpApiSettings.root)
      };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : String(err) };
    }
  },

  // Chạy ở world: 'MAIN' trên tab WP Admin để upload ảnh qua phiên đăng nhập hiện có
  // và tự gắn Ảnh đại diện (#_thumbnail_id) + Thư viện ảnh (#product_image_gallery)
  uploadImagesViaWpAdminSession: async function (imagesPayload) {
    try {
      if (!window.wpApiSettings || !window.wpApiSettings.nonce || !window.wpApiSettings.root) {
        return {
          ok: false,
          error:
            'Tab WP Admin này không có wpApiSettings nonce. Hãy dùng Cách 1 (REST API) hoặc bấm "Tải ảnh WebP chuẩn SEO".'
        };
      }

      const root = window.wpApiSettings.root.replace(/\/+$/, '');
      const nonce = window.wpApiSettings.nonce;

      function base64ToUint8(b64) {
        const bin = atob(b64);
        const arr = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        return arr;
      }

      function safeFile(name) {
        return (
          String(name || 'product-image.webp')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-zA-Z0-9._-]+/g, '-')
            .replace(/-+/g, '-')
            .replace(/^-|-$/g, '') || 'product-image.webp'
        );
      }

      const uploaded = [];
      for (const img of imagesPayload) {
        const filename = safeFile(img.filename);
        const bytes = base64ToUint8(img.base64Data);

        const resp = await fetch(`${root}/wp/v2/media`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'X-WP-Nonce': nonce,
            'Content-Disposition': `attachment; filename="${filename}"`,
            'Content-Type': img.mimeType || 'image/webp'
          },
          body: bytes
        });

        if (!resp.ok) {
          const txt = await resp.text();
          return {
            ok: false,
            error: `Upload thất bại cho ảnh ${filename} (HTTP ${resp.status}): ${txt.slice(0, 160)}`,
            uploaded
          };
        }

        const media = await resp.json();
        if (media.id && img.altText) {
          try {
            await fetch(`${root}/wp/v2/media/${media.id}`, {
              method: 'POST',
              credentials: 'same-origin',
              headers: {
                'X-WP-Nonce': nonce,
                'Content-Type': 'application/json'
              },
              body: JSON.stringify({
                alt_text: img.altText,
                title: img.altText
              })
            });
          } catch (_) {}
        }

        uploaded.push({
          id: media.id,
          url: media.source_url,
          filename,
          isFeatured: Boolean(img.isFeatured)
        });
      }

      const featured = uploaded.find((u) => u.isFeatured) || uploaded[0];
      const gallery = uploaded.filter((u) => !featured || u.id !== featured.id);

      let boundFeatured = false;
      let boundGalleryCount = 0;

      if (featured) {
        if (window.wp && window.wp.media && window.wp.media.featuredImage && window.wp.media.featuredImage.set) {
          try {
            window.wp.media.featuredImage.set(featured.id);
            boundFeatured = true;
          } catch (_) {}
        }
        const thumbInput = document.querySelector('#_thumbnail_id');
        if (thumbInput) {
          thumbInput.value = String(featured.id);
          thumbInput.dispatchEvent(new Event('change', { bubbles: true }));
          boundFeatured = true;
        }
      }

      if (gallery.length > 0) {
        const galleryInput = document.querySelector('#product_image_gallery');
        const galleryUl = document.querySelector('#product_images_container ul.product_images');
        if (galleryInput) {
          const existingIds = galleryInput.value
            ? galleryInput.value
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean)
            : [];
          const newIds = gallery.map((g) => String(g.id));
          const merged = Array.from(new Set([...existingIds, ...newIds]));
          galleryInput.value = merged.join(',');
          galleryInput.dispatchEvent(new Event('change', { bubbles: true }));

          if (galleryUl) {
            for (const g of gallery) {
              if (galleryUl.querySelector(`li[data-attachment_id="${g.id}"]`)) continue;
              const li = document.createElement('li');
              li.className = 'image';
              li.setAttribute('data-attachment_id', String(g.id));
              li.innerHTML = `<img src="${g.url}" style="width:100%;height:100%;object-fit:cover;" /><ul class="actions"><li><a href="#" class="delete" title="Xóa ảnh">Xóa</a></li></ul>`;
              galleryUl.appendChild(li);
            }
          }
          boundGalleryCount = gallery.length;
        }
      }

      return {
        ok: true,
        uploaded,
        boundFeatured,
        boundGalleryCount
      };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : String(err) };
    }
  }
};
