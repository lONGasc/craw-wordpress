// Bộ Template chuyển đổi mặc định, trình tạo Prompt (Cách 1 - Không cần API Key),
// trình phân tích phản hồi JSON từ Gemini và bộ tối ưu ảnh Canvas (WebP/JPEG).

window.ConverterLib = (() => {
  const TEMPLATES_VERSION = 2;

  const GENDER_SIZE_PRESETS = {
    women: ['XS', 'S', 'M', 'L', 'XL'],
    men: ['S', 'M', 'L', 'XL', '2XL'],
    onesize: ['One Size'],
    simple: []
  };

  function parseListValues(str) {
    return Array.from(
      new Set(
        String(str || '')
          .split(/[,|;\n]+/)
          .map((s) => s.trim())
          .filter(Boolean)
      )
    );
  }

  const DEFAULT_TEMPLATES = [
    {
      id: 'product-description-en',
      name: 'Mô tả sản phẩm (Product Description)',
      type: 'product',
      structure: `Overview
Write 1 engaging paragraph (2-3 sentences). Introduce the product with the **Product Name** (bolded with <strong>), describe its key pieces/features, aesthetic and comfort, and list versatile occasions where it shines.

Design Details
Write 1 detailed paragraph (2-3 sentences). Describe the neckline, fabric texture, closure/construction highlights, movement/finish, and overall silhouette or seasonality.

Material & Construction
List accurate key-value specs extracted from the source (adapt keys to the product type; for apparel use these exact keys when available):
- Material: ...
- Composition: ...
- Color: ...
- Style: ...
- Neckline: ...
- Sleeve Length: ...
- Design: ...

Care Instructions
Write 1 practical paragraph (2-3 sentences) covering washing method, dry-clean guidance, washing with similar colors, and low-heat ironing or drying tips to maintain texture and shape.

Usage Notes & Precautions
- Styling Tips: 1-2 sentences suggesting concrete outfit pairings, footwear, accessories, and layering ideas.
- Care Precautions: 1-2 sentences with storage tips (e.g., folding vs. hanging, cool dry place) to preserve fabric shape and details.`,
      instructions: `Match the exact tone, length, and formatting of the REFERENCE EXAMPLE below:
- Write clean, polished, natural US English e-commerce copy (friendly, editorial, practical — never robotic or keyword-stuffed).
- Preserve 100% of factual specs from the source data (composition %, fabric, color, style, neckline, sleeve length, design details, care notes). Never invent fake fiber percentages; omit a spec line only if completely absent and not applicable to the product type.
- Do NOT mention the source website name (e.g. SHEIN) or source store policies.
- Exact HTML formatting for content_html:
  1. Use <h3>Overview</h3>, <h3>Design Details</h3>, <h3>Material &amp; Construction</h3>, <h3>Care Instructions</h3>, <h3>Usage Notes &amp; Precautions</h3>.
  2. In Overview, wrap the product name in <strong>...</strong> inside a single <p>...</p>.
  3. In Design Details, write a single <p>...</p>.
  4. In Material &amp; Construction, format each spec as a clean list item inside <ul>: <li><strong>Material:</strong> ...</li><li><strong>Composition:</strong> ...</li><li><strong>Color:</strong> ...</li><li><strong>Style:</strong> ...</li><li><strong>Neckline:</strong> ...</li><li><strong>Sleeve Length:</strong> ...</li><li><strong>Design:</strong> ...</li> (or matching product-specific spec keys if non-apparel).
  5. In Care Instructions, write a single <p>...</p>.
  6. In Usage Notes &amp; Precautions, write two paragraphs: <p><strong>Styling Tips:</strong> ...</p> and <p><strong>Care Precautions:</strong> ...</p>.

REFERENCE EXAMPLE (follow this exact style and structure):
<h3>Overview</h3>
<p>Refresh your everyday wardrobe with the <strong>Grey V-Neck Pleated Skirt Set</strong>. Featuring a button-front long-sleeve knit top paired with a pleated mini skirt, this coordinated two-piece outfit combines a polished preppy aesthetic with effortless comfort. Its timeless grey tone makes it a versatile choice for school days, casual outings, weekend dates, and autumn gatherings.</p>
<h3>Design Details</h3>
<p>The knit top features a classic V-neckline, ribbed texture, and single-breasted button-front design for a clean, structured look. Long sleeves add a refined touch, while the matching pleated mini skirt brings playful movement and a feminine finish. Together, the pieces create a balanced silhouette that is easy to style throughout the transitional seasons.</p>
<h3>Material &amp; Construction</h3>
<ul>
  <li><strong>Material:</strong> Knitted Fabric</li>
  <li><strong>Composition:</strong> 100% Polyester</li>
  <li><strong>Color:</strong> Grey</li>
  <li><strong>Style:</strong> Casual</li>
  <li><strong>Neckline:</strong> V-Neck</li>
  <li><strong>Sleeve Length:</strong> Long Sleeve</li>
  <li><strong>Design:</strong> Rib-Knit, Button Front, Pleated Skirt</li>
</ul>
<h3>Care Instructions</h3>
<p>Machine wash gently according to the garment care instructions. Do not dry clean. Wash with similar colors and iron on low heat when needed to maintain the knit texture and pleated appearance.</p>
<h3>Usage Notes &amp; Precautions</h3>
<p><strong>Styling Tips:</strong> Pair with loafers and crew socks for a classic preppy look, or style with ankle boots and a structured shoulder bag for a more polished outfit. Add a trench coat or cropped jacket when the weather gets cooler.</p>
<p><strong>Care Precautions:</strong> Fold the knit top neatly and store both pieces in a cool, dry place. Avoid hanging the skirt for extended periods if doing so may stretch the fabric or affect its pleats.</p>`
    },
    {
      id: 'blog-post-en',
      name: 'Bài viết Blog (Blog Article)',
      type: 'blog',
      structure: `Introduction
Hook the reader and summarize what they will learn.

Key Highlights
Break down the main takeaways in structured subsections.

Practical Tips
Actionable recommendations and examples.

Conclusion
Concise wrap-up with a natural call to action.`,
      instructions: `Write engaging, SEO-friendly blog content using <h2>, <h3>, <p>, and <ul><li> tags. Keep factual details accurate while rewriting completely.`
    },
    {
      id: 'category-content-en',
      name: 'Nội dung danh mục (Category Content)',
      type: 'category',
      structure: `Category Overview
Introduce the collection with **collection name in bold** and its core appeal.

Why Choose This Collection
Highlight quality, versatility, and standout styles using bullet points.

Styling & Buying Guide
Help shoppers choose the right option for their needs.`,
      instructions: `Write concise, SEO-optimized category copy suitable for WooCommerce category descriptions using <h3>, <p>, <strong>, and <ul><li> tags.`
    },
    {
      id: 'about-us-en',
      name: 'Giới thiệu thương hiệu (About Us)',
      type: 'about',
      structure: `Our Story
Introduce the brand mission and origin.

Craftsmanship & Quality
Explain material standards and attention to detail.

Our Promise
Highlight customer commitment and core values.`,
      instructions: `Write warm, trustworthy brand storytelling copy using <h3> and <p> tags.`
    }
  ];

  function slugify(text) {
    return String(text || 'product')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 80) || 'product';
  }

  function randomAlnum(len = 6) {
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    let out = '';
    for (let i = 0; i < len; i++) {
      out += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return out;
  }

  function makeRandomImageFilename(format) {
    return ensureExtension(`image-${randomAlnum(6)}`, format);
  }

  function buildGeminiPrompt({
    template,
    rawText,
    selectedImages,
    removeBrand = true,
    overrideColor = '',
    extraNotes = '',
    imageFormat,
    outputLanguage = 'en'
  }) {
    const ext = imageFormat === 'jpeg' ? 'jpg' : imageFormat === 'original' ? 'jpg' : 'webp';
    const isVi = outputLanguage === 'vi';
    const langLabel = isVi ? 'Vietnamese (Tiếng Việt tự nhiên, chuẩn SEO)' : 'English (US English, natural e-commerce tone)';

    const brandRule = removeBrand
      ? '- REMOVE BRAND / VENDOR NAMES (STRICT): Completely strip ALL source brand names, sub-brand labels, designer/shop names, and marketplace names (e.g., SHEIN, Ure Wave, DAZY, ROMWE, etc.) from title, slug, content_html, image filenames, and alt texts. Use clean, unbranded descriptive naming instead.'
      : '- KEEP BRAND NAME: You may retain the product brand name naturally if relevant, while still omitting source store policies or marketplace references.';

    const colorRule = overrideColor
      ? `- COLOR OVERRIDE: The user specified the target product color(s) as "${overrideColor}". Use "${overrideColor}" consistently in the product title, overview, Material & Construction ("Color:"), and JSON "color" field.`
      : '- Extract the accurate main product color in English into the JSON "color" field (e.g., "White", "Grey", "Black").';

    const imageListText = selectedImages.length
      ? selectedImages
          .map((img, i) => `  ${i + 1}. [${img.isFeatured ? 'Featured Image' : 'Gallery Image'}] original_alt="${img.alt || 'none'}"`)
          .join('\n')
      : '  (No images selected)';

    return `You are an expert e-commerce copywriter and WooCommerce SEO specialist.

TASK:
Analyze the RAW PRODUCT DATA below, rewrite and standardize it into clean, natural **${langLabel}** following the CONVERSION TEMPLATE strictly, and generate filenames ("image-<6 random lowercase letters or digits>.${ext}") & Alt Texts in **${langLabel}** for the selected images.

CONVERSION TEMPLATE:
${template.structure}

FORMATTING & REWRITE RULES:
${template.instructions}
- Output language: ${langLabel}.
${isVi ? '- Translate section headings naturally into Vietnamese if appropriate, or keep clean e-commerce Vietnamese headings.' : '- Keep section headings in clean English matching the template.'}
${brandRule}
${colorRule}
- Keep all important product facts accurate; never invent fake materials or false claims. If a detail is not provided in the source data, write a sensible neutral note or omit that bullet cleanly.
${extraNotes ? `- Extra user instructions: ${extraNotes}` : ''}

SELECTED IMAGES (${selectedImages.length} total):
${imageListText}

OUTPUT FORMAT (CRITICAL):
Return ONLY a single valid JSON block wrapped in \`\`\`json ... \`\`\` with NO extra commentary before or after.
Use this exact schema:
\`\`\`json
{
  "title": "${isVi ? 'Tên sản phẩm chuẩn SEO Tiếng Việt' : 'Clean SEO English product title'}",
  "slug": "clean-seo-product-slug",
  "color": "${overrideColor || 'White'}",
  "regular_price": "Numeric price only if present in source (e.g. 49.99), otherwise empty string",
  "content_html": "<h3>Overview</h3><p>Refresh your everyday wardrobe with the <strong>Product Name</strong> ...</p><h3>Design Details</h3><p>...</p><h3>Material &amp; Construction</h3><ul><li><strong>Material:</strong> ...</li><li><strong>Composition:</strong> ...</li><li><strong>Color:</strong> ...</li><li><strong>Style:</strong> ...</li><li><strong>Neckline:</strong> ...</li><li><strong>Sleeve Length:</strong> ...</li><li><strong>Design:</strong> ...</li></ul><h3>Care Instructions</h3><p>...</p><h3>Usage Notes &amp; Precautions</h3><p><strong>Styling Tips:</strong> ...</p><p><strong>Care Precautions:</strong> ...</p>",
  "images": [
    {
      "index": 1,
      "filename": "image-a7k92m.${ext}",
      "alt": "${isVi ? 'Mô tả ảnh chuẩn SEO Tiếng Việt cho ảnh 1' : 'Descriptive English SEO alt text for image 1'}"
    }
  ]
}
\`\`\`

Generate exactly ${selectedImages.length} entries inside "images" matching indices 1..${selectedImages.length}. Every image "filename" MUST follow the format "image-<6 random lowercase letters or digits>.${ext}" (each image must have a unique 6-character random code).

RAW SOURCE DATA:
"""
${rawText.trim()}
"""`;
  }

  function parseGeminiResponse(rawResponse, fallbackTitle) {
    const text = String(rawResponse || '').trim();
    if (!text) {
      throw new Error('Vui lòng dán kết quả từ web Gemini trước.');
    }

    let candidate = '';
    const fencedMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fencedMatch && fencedMatch[1]) {
      candidate = fencedMatch[1].trim();
    } else {
      const firstBrace = text.indexOf('{');
      const lastBrace = text.lastIndexOf('}');
      if (firstBrace !== -1 && lastBrace > firstBrace) {
        candidate = text.slice(firstBrace, lastBrace + 1);
      }
    }

    if (candidate) {
      try {
        const parsed = JSON.parse(candidate);
        const title = String(parsed.title || fallbackTitle || 'Sản phẩm chưa đặt tên').trim();
        const slug = slugify(parsed.slug || title);
        return {
          title,
          slug,
          color: String(parsed.color || '').trim(),
          regularPrice: String(parsed.regular_price || parsed.regularPrice || '').replace(/[^0-9.]/g, ''),
          contentHtml: String(parsed.content_html || parsed.contentHtml || parsed.description || '').trim(),
          images: Array.isArray(parsed.images) ? parsed.images : []
        };
      } catch (jsonErr) {
        throw new Error(`JSON dán vào không hợp lệ: ${jsonErr.message}. Hãy đảm bảo bạn đã copy đủ khối JSON từ Gemini.`);
      }
    }

    // Fallback: dán HTML hoặc Markdown thuần
    const isHtml = /<(h[1-6]|p|ul|li|div|strong)/i.test(text);
    const contentHtml = isHtml
      ? text
      : text
          .split(/\n{2,}/)
          .map((block) => {
            const b = block.trim();
            if (/^#{1,3}\s+/.test(b)) {
              return `<h3>${b.replace(/^#{1,3}\s+/, '')}</h3>`;
            }
            if (b.includes('\n- ') || b.startsWith('- ')) {
              const items = b
                .split('\n')
                .map((l) => l.replace(/^-\s*/, '').trim())
                .filter(Boolean)
                .map((l) => `<li>${l.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')}</li>`)
                .join('');
              return `<ul>${items}</ul>`;
            }
            return `<p>${b.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\n/g, '<br>')}</p>`;
          })
          .join('\n');

    const title = String(fallbackTitle || 'Sản phẩm chưa đặt tên').trim();
    return {
      title,
      slug: slugify(title),
      color: '',
      regularPrice: '',
      contentHtml,
      images: []
    };
  }

  async function processImageDataUrl(dataUrl, { format = 'webp', quality = 0.85, maxWidth = 1200 }) {
    if (format === 'original' && (!maxWidth || maxWidth <= 0)) {
      const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
      if (!match) throw new Error('Dữ liệu ảnh không hợp lệ');
      return {
        dataUrl,
        mimeType: match[1],
        base64Data: match[2]
      };
    }

    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Không thể giải mã ảnh trên Canvas'));
      el.src = dataUrl;
    });

    let targetW = img.naturalWidth || img.width;
    let targetH = img.naturalHeight || img.height;
    if (maxWidth > 0 && targetW > maxWidth) {
      const ratio = maxWidth / targetW;
      targetW = Math.round(maxWidth);
      targetH = Math.round(targetH * ratio);
    }

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, targetW);
    canvas.height = Math.max(1, targetH);
    const ctx = canvas.getContext('2d');

    const outMime = format === 'jpeg' ? 'image/jpeg' : 'image/webp';
    if (outMime === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const outDataUrl = canvas.toDataURL(outMime, Math.max(0.3, Math.min(1, Number(quality) || 0.85)));
    const match = outDataUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (!match) throw new Error('Chuyển đổi ảnh trên Canvas thất bại');
    return {
      dataUrl: outDataUrl,
      mimeType: match[1],
      base64Data: match[2],
      width: canvas.width,
      height: canvas.height
    };
  }

  function ensureExtension(filename, format) {
    const ext = format === 'jpeg' ? '.jpg' : format === 'webp' ? '.webp' : '';
    const base = String(filename || 'product-image')
      .replace(/\.(webp|jpe?g|png|gif|avif)$/i, '')
      .trim();
    const safeBase = slugify(base);
    if (!ext) {
      const origExt = (String(filename || '').match(/\.(webp|jpe?g|png|gif|avif)$/i) || ['.webp'])[0].toLowerCase();
      return `${safeBase}${origExt}`;
    }
    return `${safeBase}${ext}`;
  }

  return {
    TEMPLATES_VERSION,
    GENDER_SIZE_PRESETS,
    DEFAULT_TEMPLATES,
    parseListValues,
    slugify,
    randomAlnum,
    makeRandomImageFilename,
    buildGeminiPrompt,
    parseGeminiResponse,
    processImageDataUrl,
    ensureExtension
  };
})();
