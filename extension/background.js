// Background Service Worker (Manifest V3)
// Handles CORS-safe image fetching, WordPress Media uploads, WooCommerce Draft creation, and local image downloads.

chrome.runtime.onInstalled.addListener(() => {
  if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  }
});

// Helper: normalize WordPress site URL (strip trailing slashes)
function normalizeSiteUrl(url) {
  return String(url || '').trim().replace(/\/+$/, '');
}

// Helper: UTF-8 safe Basic Auth header
function makeBasicAuth(username, password) {
  const raw = `${username}:${password}`;
  const bytes = new TextEncoder().encode(raw);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return 'Basic ' + btoa(binary);
}

// Helper: ArrayBuffer -> Base64 string
function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, chunk);
  }
  return btoa(binary);
}

// Helper: Base64 string -> Uint8Array
function base64ToUint8Array(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

// Helper: safe ASCII filename for Content-Disposition
function sanitizeFilename(filename) {
  const cleaned = String(filename || 'product-image.webp')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return cleaned || 'product-image.webp';
}

async function handleFetchImageDataUrl({ url }) {
  if (!url) throw new Error('Thiếu đường dẫn ảnh (URL)');
  let resp;
  try {
    resp = await fetch(url, {
      method: 'GET',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      headers: {
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8'
      }
    });
  } catch (err) {
    resp = await fetch(url, { method: 'GET', credentials: 'include', referrerPolicy: 'no-referrer' });
  }

  if (!resp.ok) {
    throw new Error(`Lỗi HTTP ${resp.status} khi tải ảnh: ${url}`);
  }

  const contentType = (resp.headers.get('content-type') || 'image/jpeg').split(';')[0].trim();
  const buffer = await resp.arrayBuffer();
  const base64 = arrayBufferToBase64(buffer);
  return {
    dataUrl: `data:${contentType};base64,${base64}`,
    mimeType: contentType,
    byteLength: buffer.byteLength
  };
}

async function handleWpTestConnection({ siteUrl, wpUser, wpAppPass, wcKey, wcSecret }) {
  const base = normalizeSiteUrl(siteUrl);
  if (!base) throw new Error('Vui lòng nhập URL website WordPress.');

  const result = {
    wpMediaOk: false,
    wpMessage: '',
    wcOk: false,
    wcMessage: ''
  };

  if (wpUser && wpAppPass) {
    try {
      const resp = await fetch(`${base}/wp-json/wp/v2/users/me`, {
        method: 'GET',
        headers: {
          Authorization: makeBasicAuth(wpUser, wpAppPass)
        }
      });
      if (resp.ok) {
        const user = await resp.json();
        result.wpMediaOk = true;
        result.wpMessage = `Kết nối thành công (${user.name || wpUser})`;
      } else {
        const txt = await resp.text();
        result.wpMessage = `Xác thực WP thất bại (HTTP ${resp.status}): ${txt.slice(0, 140)}`;
      }
    } catch (err) {
      result.wpMessage = `Lỗi kết nối WP: ${err.message}`;
    }
  } else {
    result.wpMessage = 'Chưa nhập WP Username / Application Password (cần để upload ảnh).';
  }

  try {
    let wcUrl = `${base}/wp-json/wc/v3/products?per_page=1`;
    const headers = {};
    if (wcKey && wcSecret) {
      if (base.startsWith('https://')) {
        headers.Authorization = makeBasicAuth(wcKey, wcSecret);
      } else {
        wcUrl += `&consumer_key=${encodeURIComponent(wcKey)}&consumer_secret=${encodeURIComponent(wcSecret)}`;
      }
    } else if (wpUser && wpAppPass) {
      headers.Authorization = makeBasicAuth(wpUser, wpAppPass);
    } else {
      result.wcMessage = 'Chưa nhập WooCommerce Consumer Key & Secret.';
      return result;
    }

    const wcResp = await fetch(wcUrl, { method: 'GET', headers });
    if (wcResp.ok) {
      result.wcOk = true;
      result.wcMessage = 'Kết nối WooCommerce REST API v3 thành công!';
    } else {
      const txt = await wcResp.text();
      result.wcMessage = `WooCommerce API thất bại (HTTP ${wcResp.status}): ${txt.slice(0, 140)}`;
    }
  } catch (err) {
    result.wcMessage = `Lỗi kết nối WooCommerce: ${err.message}`;
  }

  return result;
}

async function handleWpUploadMedia({
  siteUrl,
  wpUser,
  wpAppPass,
  base64Data,
  mimeType,
  filename,
  altText,
  title
}) {
  const base = normalizeSiteUrl(siteUrl);
  if (!base || !wpUser || !wpAppPass) {
    throw new Error('Cần nhập Site URL, WP Username và Application Password để upload ảnh.');
  }

  const safeName = sanitizeFilename(filename);
  const bytes = base64ToUint8Array(base64Data);
  const authHeader = makeBasicAuth(wpUser, wpAppPass);

  const uploadResp = await fetch(`${base}/wp-json/wp/v2/media`, {
    method: 'POST',
    headers: {
      Authorization: authHeader,
      'Content-Disposition': `attachment; filename="${safeName}"`,
      'Content-Type': mimeType || 'image/webp'
    },
    body: bytes
  });

  if (!uploadResp.ok) {
    const errText = await uploadResp.text();
    throw new Error(`Upload ảnh thất bại (HTTP ${uploadResp.status}): ${errText.slice(0, 200)}`);
  }

  const media = await uploadResp.json();

  if (media.id && (altText || title)) {
    try {
      await fetch(`${base}/wp-json/wp/v2/media/${media.id}`, {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          alt_text: altText || '',
          title: title || altText || safeName
        })
      });
    } catch (_) {}
  }

  return {
    id: media.id,
    source_url: media.source_url,
    filename: safeName,
    alt_text: altText || ''
  };
}

async function handleWcCreateProduct({ siteUrl, wcKey, wcSecret, wpUser, wpAppPass, product, variations }) {
  const base = normalizeSiteUrl(siteUrl);
  if (!base) throw new Error('Vui lòng nhập URL website WordPress.');

  function buildWcRequest(endpoint) {
    let url = `${base}/wp-json/wc/v3/${endpoint}`;
    const headers = { 'Content-Type': 'application/json' };
    if (wcKey && wcSecret) {
      if (base.startsWith('https://')) {
        headers.Authorization = makeBasicAuth(wcKey, wcSecret);
      } else {
        const sep = url.includes('?') ? '&' : '?';
        url += `${sep}consumer_key=${encodeURIComponent(wcKey)}&consumer_secret=${encodeURIComponent(wcSecret)}`;
      }
    } else if (wpUser && wpAppPass) {
      headers.Authorization = makeBasicAuth(wpUser, wpAppPass);
    } else {
      throw new Error('Cần nhập WooCommerce Consumer Key & Secret (hoặc WP Application Password).');
    }
    return { url, headers };
  }

  // Nếu là Variable Product, tự tìm Global Attributes (Color / Size) để gắn đúng ID (hỗ trợ WoodMart swatches & filter)
  if (product.type === 'variable' && Array.isArray(product.attributes) && product.attributes.length > 0) {
    try {
      const attrsReq = buildWcRequest('products/attributes');
      const attrsResp = await fetch(attrsReq.url, { method: 'GET', headers: attrsReq.headers });
      if (attrsResp.ok) {
        const globalAttrs = await attrsResp.json();
        if (Array.isArray(globalAttrs)) {
          const idByName = {};
          for (const ga of globalAttrs) {
            const nameKey = String(ga.name || '').trim().toLowerCase();
            const slugKey = String(ga.slug || '').trim().toLowerCase().replace(/^pa_/, '');
            if (nameKey) idByName[nameKey] = ga.id;
            if (slugKey) idByName[slugKey] = ga.id;
          }

          product.attributes = product.attributes.map((attr) => {
            const key = String(attr.name || '').trim().toLowerCase();
            if (idByName[key]) {
              const { name, ...rest } = attr;
              return { id: idByName[key], ...rest };
            }
            return attr;
          });

          if (Array.isArray(product.default_attributes)) {
            product.default_attributes = product.default_attributes.map((da) => {
              const key = String(da.name || '').trim().toLowerCase();
              if (idByName[key]) {
                return { id: idByName[key], option: da.option };
              }
              return da;
            });
          }

          if (Array.isArray(variations)) {
            variations = variations.map((v) => ({
              ...v,
              attributes: (v.attributes || []).map((va) => {
                const key = String(va.name || '').trim().toLowerCase();
                if (idByName[key]) {
                  return { id: idByName[key], option: va.option };
                }
                return va;
              })
            }));
          }
        }
      }
    } catch (_) {
      // Nếu không tra cứu được Global Attributes thì vẫn dùng Custom Attributes bình thường
    }
  }

  const req = buildWcRequest('products');
  const resp = await fetch(req.url, {
    method: 'POST',
    headers: req.headers,
    body: JSON.stringify(product)
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Tạo sản phẩm WooCommerce thất bại (HTTP ${resp.status}): ${errText.slice(0, 260)}`);
  }

  const created = await resp.json();
  let createdVariationsCount = 0;

  // Nếu là Variable Product và có danh sách biến thể (Color x Size), tạo đồng loạt qua batch API
  if (product.type === 'variable' && Array.isArray(variations) && variations.length > 0 && created.id) {
    const batchReq = buildWcRequest(`products/${created.id}/variations/batch`);
    const batchResp = await fetch(batchReq.url, {
      method: 'POST',
      headers: batchReq.headers,
      body: JSON.stringify({ create: variations })
    });
    if (!batchResp.ok) {
      const errText = await batchResp.text();
      throw new Error(
        `Đã tạo sản phẩm cha #${created.id} nhưng tạo biến thể (Variations) thất bại (HTTP ${batchResp.status}): ${errText.slice(0, 200)}`
      );
    }
    const batchData = await batchResp.json();
    createdVariationsCount = Array.isArray(batchData.create) ? batchData.create.length : variations.length;
  }

  return {
    id: created.id,
    name: created.name,
    type: created.type || product.type || 'simple',
    status: created.status,
    variationsCount: createdVariationsCount,
    permalink: created.permalink,
    editUrl: `${base}/wp-admin/post.php?post=${created.id}&action=edit`
  };
}

async function handleDownloadDataUrl({ dataUrl, filepath }) {
  const downloadId = await chrome.downloads.download({
    url: dataUrl,
    filename: filepath,
    conflictAction: 'uniquify',
    saveAs: false
  });
  return { downloadId, filepath };
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    try {
      switch (msg?.type) {
        case 'FETCH_IMAGE_DATA_URL':
          sendResponse({ ok: true, data: await handleFetchImageDataUrl(msg.payload) });
          break;
        case 'WP_TEST_CONNECTION':
          sendResponse({ ok: true, data: await handleWpTestConnection(msg.payload) });
          break;
        case 'WP_UPLOAD_MEDIA':
          sendResponse({ ok: true, data: await handleWpUploadMedia(msg.payload) });
          break;
        case 'WC_CREATE_PRODUCT':
          sendResponse({ ok: true, data: await handleWcCreateProduct(msg.payload) });
          break;
        case 'DOWNLOAD_DATA_URL':
          sendResponse({ ok: true, data: await handleDownloadDataUrl(msg.payload) });
          break;
        default:
          sendResponse({ ok: false, error: `Unknown message type: ${msg?.type}` });
      }
    } catch (err) {
      sendResponse({ ok: false, error: err?.message || String(err) });
    }
  })();
  return true; // keep async message channel open
});
