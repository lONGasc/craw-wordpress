# Dự án: AI Product Copy – Convert – Push to WooCommerce

> **Mục đích file này:** Tài liệu tổng hợp duy nhất (Single Source of Truth) lưu toàn bộ yêu cầu, quyết định kỹ thuật, cấu trúc mã nguồn, hướng dẫn cài đặt & sử dụng và lịch sử thay đổi của dự án. Có thể copy hoặc tải trực tiếp file này sang tài khoản Gemini khác để tiếp tục phát triển mà không mất ngữ cảnh.

---

## 1. Bối cảnh & Trạng thái dự án

- **Mục tiêu:** Copy nhanh dữ liệu (nội dung + ảnh cần lấy) từ **bất kỳ tab sản phẩm ngẫu nhiên nào trên trình duyệt**, chuẩn hóa và viết lại sang **Tiếng Anh** bằng **web Gemini (không cần API Key)** theo form cố định, sau đó đưa trực tiếp vào **WooCommerce** (hỗ trợ cả **REST API** lẫn **Auto-Paste trực tiếp trên WP Admin**).
- **Thư mục làm việc:** `d:\craw`
- **Thư mục Chrome Extension (cài trực tiếp vào Chrome):** `d:\craw\extension`
- **Trạng thái hiện tại:** **Đã hoàn thiện bản v1.0 Chrome Extension (Manifest V3 + Side Panel)**, đã kiểm tra cú pháp JS/JSON và chạy unit test bộ tạo Prompt & parse JSON đạt 100%.

---

## 2. Các quyết định kỹ thuật đã chốt

- [x] **Nền tảng website đích:** WordPress + **WooCommerce (WoodMart / Global Attributes `pa_color` & `pa_size`)** — mặc định tạo **Variable Product** với 2 **Global Attributes (`Color` & `Size`)**, tự sinh biến thể, tự đặt **Default Form Values** và tự điền giá biến thể.
  - **Phân loại Nam / Nữ / One Size (tự gán Size):**
    - **Nam:** `S, M, L, XL, 2XL`
    - **Nữ:** `XS, S, M, L, XL`
    - **One Size:** `One Size`
    - **Đơn (Simple):** Sản phẩm đơn không chia biến thể
  - **Màu sắc (`Color`):** Tự lấy màu mặc định từ trang nguồn / Gemini JSON, tự tìm hoặc tạo mới Global term trong `pa_color`, cho phép **thay màu mới** (1 màu hoặc nhiều màu ngăn cách dấu phẩy).
  - **Giá (`Regular Price`):** Tự lấy giá từ trang nguồn (hoặc từ **Giá mặc định** trong Cài đặt), tự áp đồng loạt vào tất cả biến thể (`Color × Size`).
- [x] **Phương thức đẩy dữ liệu & ảnh:** **Làm cả 2 cách**:
  1. **Cách A – WooCommerce + WordPress REST API:** Upload ảnh WebP/JPG (kèm tên file & Alt Text chuẩn SEO) lên Media Library và tạo thẳng sản phẩm `Draft` trên WooCommerce từ bất kỳ tab nào.
  2. **Cách B – Auto-Paste trên tab WP Admin đang mở (`Products → Add New`):** Tự điền Title, Description (TinyMCE & HTML), Short Description, Price; hỗ trợ thêm **Upload ảnh qua phiên đăng nhập WP Admin (`wpApiSettings.nonce`) + tự gắn Featured Image & Product Gallery** (không cần cài API key!), kèm nút dự phòng **Download SEO WebP Images** vào `Downloads/wp-products/<slug>/`.
- [x] **Phương án AI Rewrite:** **Cách 1 – Không dùng API Key (1-Click Copy Prompt ↔ Web Gemini)**.
- [x] **Giao diện Extension (Môi trường làm việc):** **100% Tiếng Việt** (tất cả nút bấm, 4 bước thao tác, Image Picker, Cài đặt, nhật ký & thông báo lỗi).
- [x] **Ngôn ngữ bài viết đầu ra:** Mặc định **Tiếng Anh (English)** (có thêm dropdown chuyển nhanh sang **Tiếng Việt** ngay trong Bước 2 nếu cần).
- [x] **Xử lý ảnh cần lấy:** Quét ảnh độ phân giải cao (JSON-LD, `og:image`, `data-zoom-image`, `srcset`, DOM), lọc ảnh rác/icon/nhỏ (`< 300px`), lưới Image Picker chọn ảnh cần lấy, gắn sao **Featured Image**, sắp xếp thứ tự **Product Gallery**, chuyển đổi sang **WebP/JPG** (mặc định WebP 85%, max-width 1200px), đặt tên file theo chuẩn `image-{6 ký tự ngẫu nhiên chữ/số}.{ext}` (VD: `image-a7k92m.webp`) & gắn `Alt Text` do Gemini viết.

---

## 3. Quy trình hoạt động 4 bước trong Extension

1. **Bước 1 – Capture & Image Picker (Copy + Lấy ảnh cần lấy)**
   - Mở tab sản phẩm ngẫu nhiên → bấm icon Extension để mở Side Panel → bấm **Capture Active Tab** (hoặc **Selection Only** nếu chỉ muốn lấy đoạn bôi đen).
   - Hệ thống trích xuất nội dung + quét ảnh trên trang, tự lọc ảnh rác/icon và chọn sẵn tối đa 5 ảnh tốt nhất.
   - Trong lưới **Image Picker**, người dùng tick chọn/bỏ chọn ảnh cần lấy, bấm **★** để chọn ảnh đại diện (**Featured Image**), dùng nút `◀ / ▶` để đổi thứ tự **Product Gallery**, hoặc dán thêm link ảnh thủ công.
2. **Bước 2 – Template & Copy Prompt (Gemini Web – Không cần API Key)**
   - Chọn **Conversion Template** (mặc định có sẵn 4 mẫu Tiếng Anh: `Product Description (English)`, `Blog Article (English)`, `Category Content (English)`, `About Us / Brand Story (English)`; hỗ trợ tạo/sửa/xóa mẫu tùy chỉnh).
   - Bấm **1. Copy Prompt for Gemini** → bấm **Open Gemini ↗** → dán Prompt vào web Gemini.
   - Copy khối JSON Gemini trả về → dán vào ô **Step 2B** (hoặc bấm **Paste from Clipboard**) → bấm **2. Parse & Open Preview**.
3. **Bước 3 – Preview & Chỉnh sửa SEO**
   - Xem trước và chỉnh sửa: `Product Title`, `Slug`, `Regular Price`, `Short Description`, `Product Description` (chuyển đổi qua lại giữa **Visual Preview** và **HTML Editor**).
   - Kiểm tra/sửa `Filename` (`.webp`) và `Alt Text` của từng ảnh đã chọn, đổi thứ tự hoặc xóa bớt ảnh.
4. **Bước 4 – Đưa sang WooCommerce (Chọn 1 trong 2 cách)**
   - **Method 1 (WooCommerce REST API):** Bấm **Upload Images & Create WooCommerce Draft** → tự nén WebP, upload lên WordPress Media Library, tạo sản phẩm Draft và hiện link mở thẳng trang sửa sản phẩm trên WP Admin.
   - **Method 2 (Auto-Paste trên WP Admin):** Mở tab `Products → Add New` trên WordPress → bấm **Auto-Paste Text + Upload Images (WP Session)** (hoặc **Auto-Paste Text Only** + **Download SEO WebP Images**).

---

## 4. Form chuyển đổi mặc định (`Product Description` – Đã chuẩn hóa theo mẫu thực tế)

Cấu trúc chuẩn 5 mục (kèm mẫu tham chiếu tích hợp trực tiếp trong Prompt gửi sang Gemini):

```html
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
<p><strong>Care Precautions:</strong> Fold the knit top neatly and store both pieces in a cool, dry place. Avoid hanging the skirt for extended periods if doing so may stretch the fabric or affect its pleats.</p>
```

### Định dạng JSON chuẩn giữa Tool và Web Gemini
```json
{
  "title": "Clean SEO English product title",
  "slug": "clean-seo-product-slug",
  "color": "White",
  "regular_price": "49.99",
  "content_html": "<h3>Overview</h3><p><strong>Product Name</strong> ...</p>...",
  "images": [
    {
      "index": 1,
      "filename": "image-a7k92m.webp",
      "alt": "Descriptive English SEO alt text for image 1"
    }
  ]
}
```
*(Nếu người dùng dán HTML hoặc Markdown thuần thay vì JSON, parser vẫn có cơ chế fallback tự chuyển sang HTML).*

---

## 5. Cấu trúc mã nguồn (`d:\craw\extension\`)

| Đường dẫn file | Vai trò |
| :--- | :--- |
| `extension/manifest.json` | Cấu hình Chrome Extension Manifest V3 (`sidePanel`, `scripting`, `storage`, `downloads`, `<all_urls>`). |
| `extension/background.js` | Service Worker xử lý tải ảnh gốc vượt CORS (`FETCH_IMAGE_DATA_URL`), test kết nối WP (`WP_TEST_CONNECTION`), upload ảnh lên `/wp-json/wp/v2/media` kèm `alt_text` (`WP_UPLOAD_MEDIA`), tạo Draft WooCommerce `/wp-json/wc/v3/products` (`WC_CREATE_PRODUCT`), và tải ảnh về máy (`DOWNLOAD_DATA_URL`). |
| `extension/lib/tab-actions.js` | Chứa 3 hàm tự chứa để inject vào tab: `extractProductFromTab` (lấy text + JSON-LD + ảnh chất lượng cao), `autoPasteToWooCommerce` (chạy ở `world: 'MAIN'` điền Title/TinyMCE/Excerpt/Price/Gutenberg), và `uploadImagesViaWpAdminSession` (upload ảnh qua `wpApiSettings.nonce` và tự gắn `#_thumbnail_id` + `#product_image_gallery`). |
| `extension/lib/templates.js` | Chứa 4 Template Tiếng Anh mặc định, hàm `buildGeminiPrompt`, `parseGeminiResponse` (có fallback Markdown/HTML), và `processImageDataUrl` (nén/đổi ảnh sang WebP/JPEG & resize bằng Canvas). |
| `extension/sidepanel.html` | Giao diện Side Panel 4 bước + Modal Cấu hình Settings. |
| `extension/sidepanel.css` | CSS gọn nhẹ tối ưu cho chiều rộng Side Panel Chrome. |
| `extension/sidepanel.js` | Logic điều phối 4 bước, Image Picker, quản lý Template lưu trong `chrome.storage.local`, Preview và đẩy sang WooCommerce. |
| `extension/icons/icon{16,48,128}.png` | Bộ icon PNG cho Extension. |

---

## 6. Hướng dẫn cài đặt & kết nối WordPress

### A. Cài Chrome Extension (mất 15 giây)
1. Mở Chrome, truy cập: `chrome://extensions`
2. Bật **Developer mode** (Chế độ dành cho nhà phát triển) ở góc trên bên phải.
3. Bấm **Load unpacked** (Tải tiện ích đã giải nén) → chọn thư mục **`d:\craw\extension`**.
4. Ghim icon **AI Product Converter for WooCommerce** lên thanh công cụ Chrome.

### B. Cấu hình WordPress / WooCommerce REST API (cho Method 1)
1. **Tạo WP Application Password** (để upload ảnh lên Media Library):
   - Vào WP Admin → **Users → Profile** → kéo xuống mục **Application Passwords** → đặt tên (ví dụ `ProductConverter`) → bấm **Add New Application Password** → copy mật khẩu tạo ra.
2. **Tạo WooCommerce REST API Key** (để tạo sản phẩm Draft):
   - Vào WP Admin → **WooCommerce → Settings → Advanced → REST API** → **Add key** → chọn quyền **Read/Write** → copy `Consumer Key (ck_...)` và `Consumer Secret (cs_...)`.
3. Mở Side Panel của Extension → bấm biểu tượng **⚙️ Settings** → điền `Site URL`, `WP Username`, `WP Application Password`, `Consumer Key`, `Consumer Secret` → bấm **Test Connection** → **Save Settings**.

*(Lưu ý: Nếu chưa muốn tạo API key ngay, bạn vẫn dùng được ngay **Method 2 – Auto-Paste** khi đang đăng nhập sẵn WP Admin).*

---

## 7. Hướng dẫn chuyển ngữ cảnh sang tài khoản Gemini khác

Khi chuyển sang tài khoản Gemini mới, hãy gửi kèm toàn bộ file `PROJECT_SPEC.md` này kèm câu lệnh:
> *"Đây là file đặc tả và nhật ký thay đổi dự án của tôi (`d:\craw\PROJECT_SPEC.md`). Mã nguồn Chrome Extension nằm ở `d:\craw\extension`. Hãy đọc toàn bộ file này, giữ nguyên cấu trúc và tiếp tục cập nhật mọi thay đổi mới vào chính `PROJECT_SPEC.md`."*

---

## 8. Lịch sử thay đổi (Changelog)

### v2.13 – 2026-12-07
- **Gỡ bỏ hoàn toàn `Product short description` (`v1.3.6`):**
  - Bỏ trường `short_description` khỏi Prompt JSON gửi Gemini (`lib/templates.js`), bỏ ô nhập ở Bước 3 (`sidepanel.html`, `sidepanel.js`), bỏ gửi `short_description` khi tạo Draft REST API và bỏ tự điền `#excerpt` khi Auto-Paste vào WP Admin (`lib/tab-actions.js`).

### v2.12 – 2026-12-07
- **Sắp xếp đúng thứ tự Size & đồng bộ 1 giá duy nhất cho toàn bộ biến thể (`v1.3.5`):**
  - **Thứ tự Size tại `[Attributes]` & `[Variations]`:** Sắp xếp lại `<option>` trong Select2 `Size [Global]` và sắp xếp `variation_menu_order` của các dòng biến thể theo đúng thứ tự chuẩn: **Nữ (`XS, S, M, L, XL`)** và **Nam (`S, M, L, XL, 2XL`)** thay vì thứ tự bảng chữ cái (`L, M, S, XL, XS`).
  - **Đồng bộ 1 giá duy nhất (giá đã nhập hoặc vừa sửa):** Ưu tiên gọi **`Bulk actions → Set regular prices`** (`variable_regular_price`) và kiểm tra ghi đè mọi ô `variable_regular_price` có giá khác với giá mục tiêu (kể cả biến thể đã có giá cũ), sau đó bấm **`Save changes`**.

### v2.11 – 2026-12-07
- **Hoàn thiện bước cuối cùng tự add giá tiền cho toàn bộ biến thể (`v1.3.4`):**
  - Ưu tiên bấm thẳng nút **`Add price`** chính chủ của WooCommerce 8/9 (tự điền popup `Enter a value` và chờ đúng `waitAjaxCycle`).
  - Kiểm tra lại trực tiếp tất cả ô `input[name^="variable_regular_price"]` trên DOM: nếu biến thể nào còn trống giá thì tự điền và gắn class `variation-needs-update`.
  - Chọn **Default Form Values** sau khi áp giá rồi mở khóa và bấm nút **`Save changes`** (`button.save-variation-changes`) để lưu chắc chắn toàn bộ giá biến thể & mặc định.
  - Ghi log xác nhận `Price => method=..., priced=X/Y` trong Nhật ký Bước 4.

### v2.10 – 2026-12-07
- **Thêm cổng xác nhận bắt buộc tại tab `[Attributes]` trước khi chuyển xuống `[Variations]` (`v1.3.3`):**
  - Chống trùng chỉ số `attribute_names[i]` / `attribute_values[i][]` bằng `getNextAttributeIndex()` (tránh PHP `parse_str` ghi đè làm mất `Color`).
  - Sửa `discoverGlobalTaxonomySlug` ưu tiên trường `slug` (`pa_*`) thay vì `id` dạng số.
  - Chuẩn hóa `attribute_position` trước khi bấm `Save attributes`.
  - Sau khi `Save attributes` hoàn tất, quét lại DOM thực tế (`AfterSave => Color(...) | Size(...)`): **chỉ chuyển sang tab `Variations` khi cả `Color` và `Size` đều đã lưu thành công**, nếu chưa thì dừng ngay tại `[Attributes]` và in chẩn đoán chi tiết trong Nhật ký Bước 4.

### v2.9 – 2026-12-07
- **Sửa triệt để lỗi mất Global `Color` sau khi bấm `Save attributes` (`v1.3.2`):**
  - Tự động dò đúng taxonomy slug từ dropdown `Add global` (`select.wc-attribute-search` / `select.attribute_taxonomy`) thay vì chỉ giả định cứng `pa_color`.
  - Bổ sung cơ chế chọn/tạo giá trị màu **5 lớp**: (1) khớp `<option>` sẵn có, (2) tìm qua `woocommerce_json_search_taxonomy_terms`, (3) tạo qua `woocommerce_add_new_attribute`, (4) bấm thẳng nút **`Create value`** (`button.add_new_attribute`) của WooCommerce, và (5) lưới an toàn không bao giờ để 0 giá trị khiến `Save attributes` tự xóa mất dòng `Color`.
  - Bổ sung hàm `waitAjaxCycle` chờ đúng chu kỳ `.blockUI` xuất hiện rồi biến mất sau khi bấm `Save attributes` để tránh chuyển sang tab `Variations` quá sớm.
  - Ghi dòng log chi tiết `Chi tiết Attributes` vào Nhật ký Bước 4 để chẩn đoán tức thì nếu cần.

### v2.8 – 2026-12-07
- **Sửa 2 lỗi thực tế khi Auto-Paste vào WooCommerce (`lumariu.com`) trong `extension/lib/tab-actions.js` (`v1.3.1`):**
  1. **Sửa lỗi thiếu Variations `Color`:** `woocommerce_json_search_taxonomy_terms` trả về Object (không phải Array), dẫn đến không tìm thấy term màu có sẵn trong `pa_color`. Đã hỗ trợ parse cả Array, Object<id, obj> và Object<id, string>, kèm fallback tìm qua WP REST API, chọn bằng Select2 API `$jq(selectEl).val(selectedValues).trigger('change')` và kích hoạt `$jq('#product-type').trigger('change')` trước khi tích `Used for variations`.
  2. **Sửa lỗi chưa tự nhập Price cho biến thể:**
     - Chờ đủ 2 nhịp AJAX sau khi bấm `Generate variations` (chờ tới khi dòng `.woocommerce_variation` thực sự xuất hiện trong DOM).
     - Gọi trực tiếp AJAX chính chủ `woocommerce_bulk_edit_variations` (`bulk_action: 'variable_regular_price'`) để ghi thẳng giá vào toàn bộ biến thể rồi `$jq('#variable_product_options').trigger('reload')`, kèm phương án dự phòng bấm nút `Add price` / `Bulk actions` và chọn lại **Default Form Values** trước khi bấm `Save changes`.
- Bổ sung log hiển thị rõ `Color`, `Size`, `Giá` đang gửi sang WP Admin ở Bước 4 (`sidepanel.js`).

### v2.7 – 2026-12-07
- **Tự động hóa trọn gói luồng 5 bước WooCommerce 8/9 + WoodMart (`lumariu.com`) theo ảnh chụp WP Admin thực tế:**
  - **Auto-Paste (`extension/lib/tab-actions.js`):**
    1. Chuyển sang `Variable product`, tự dọn dòng `New attribute` trống, ưu tiên thêm đúng **Global Attributes (`pa_color` / `pa_size`)** qua WooCommerce AJAX chính chủ (fallback sang Custom attribute nếu store không có Global).
    2. Chọn giá trị trong Select2 `select.attribute_values`, tự tìm qua `woocommerce_json_search_taxonomy_terms` hoặc tự tạo Global term mới (`woocommerce_add_new_attribute`) nếu màu/size chưa tồn tại, tích sẵn `Visible` & `Used for variations`, bấm **Save attributes** và chờ lưu xong.
    3. Tự chuyển sang tab **Variations**, bấm **Generate variations** (tự động xác nhận popup `confirm`).
    4. Tự chọn **Default Form Values** (màu đầu tiên & size đầu tiên).
    5. Tự điền giá đồng loạt qua nút **Add price** / **Bulk actions → Set regular prices** (tự động điền popup `prompt("Enter a value")`) và bấm **Save changes**.
  - **WooCommerce REST API (`extension/background.js`, `sidepanel.js`):** Tự tra cứu `/products/attributes` để gắn đúng ID của Global `Color` & `Size` cùng `default_attributes` và tạo hàng loạt biến thể có giá.
  - **UI (`sidepanel.html`, `templates.js`):** Thêm nút chọn nhanh **`One Size`** cạnh **Nữ (XS–XL)**, **Nam (S–2XL)** và **Đơn (Simple)**.

### v2.6 – 2026-12-07
- **Kéo thả sắp xếp thứ tự ảnh (Drag & Drop):**
  - Cho phép kéo thả trực tiếp các ảnh đã chọn trong lưới **Chọn ảnh cần lấy (Bước 1)** và danh sách ảnh ở **Bước 3** để đổi thứ tự trước/sau (Ảnh vị trí `#1` tự động là **Ảnh đại diện ★**).
- **Tự động add Giá, Thay màu (Color), Chọn phân loại Nam / Nữ (Size):**
  - `extractProductFromTab` tự trích xuất thêm `color` từ Shein / JSON-LD và `price` từ trang nguồn; bổ sung mục **Giá mặc định** trong Cài đặt nếu nguồn không có giá.
  - Thêm bộ chọn nhanh **Nữ (`XS, S, M, L, XL`)** / **Nam (`S, M, L, XL, 2XL`)** / **Đơn (Simple)** cùng ô nhập Giá & Màu sắc đồng bộ giữa Bước 2 và Bước 3. Khi người dùng nhập màu mới ở Bước 2, Prompt gửi Gemini cũng tự cập nhật theo màu mới.
- **Đẩy Variable Product (`Color` + `Size`) vào WordPress / WooCommerce (cả 2 cách):**
  - **Cách 1 (REST API):** Tạo sản phẩm `type: "variable"` với 2 thuộc tính `Color` & `Size` (`variation: true`), sau đó tự động gọi `/products/{id}/variations/batch` để tạo toàn bộ biến thể (`Color × Size`) có gắn sẵn `regular_price`.
  - **Cách 2 (Auto-Paste WP Admin):** Tự chuyển dropdown `#product-type` sang `variable`, mở tab Attributes, tự thêm/cập nhật 2 thuộc tính `Color` & `Size` (tích sẵn `Used for variations`), bấm `Save attributes` và điền giá vào biến thể nếu có sẵn.

### v2.5 – 2026-12-07
- **Đổi quy tắc đặt tên file ảnh sang `image-{random 6 chữ hoặc số}.{ext}`** (VD: `image-a7k92m.webp`, `image-4x8b1q.jpg`):
  - Cập nhật `makeRandomImageFilename` và Prompt trong `extension/lib/templates.js`.
  - Cập nhật `sidepanel.js` để tự sinh tên ngẫu nhiên không trùng cho từng ảnh đã chọn (kể cả khi Gemini trả về tên khác định dạng, vẫn chuẩn hóa về `image-{6 ký tự ngẫu nhiên}.{ext}` và vẫn cho phép chỉnh tay ở Bước 3).

### v2.4 – 2026-12-07
- **Thay ô `Ghi chú thêm (Tùy chọn)` ở Bước 2 (AI Prompt) bằng tích chọn `Xóa tên brand nguồn` (`#chkRemoveBrand`, bật mặc định và tự lưu trạng thái):**
  - Khi tick chọn: Prompt yêu cầu Gemini xóa sạch toàn bộ tên brand/sub-brand/shop nguồn (VD: SHEIN, Ure Wave, DAZY, ROMWE...) khỏi `title`, `slug`, `short_description`, `content_html`, tên file ảnh và `alt text`.
  - Khi bỏ tick: Cho phép giữ tên brand gốc của sản phẩm nếu phù hợp (vẫn loại bỏ chính sách/tên sàn thương mại nguồn).

### v2.3 – 2026-12-07
- **Cập nhật Form chuyển đổi mặc định (`product-description-en`)** trong `extension/lib/templates.js` theo đúng mẫu & giọng văn thực tế người dùng cung cấp:
  - `Overview` (1 đoạn 2–3 câu giới thiệu + tên sản phẩm in đậm + dịp sử dụng).
  - `Design Details` (1 đoạn 2–3 câu chi tiết phom dáng, cổ áo, chất bề mặt, điểm nhấn thiết kế).
  - `Material & Construction` (danh sách thông số chuẩn `Material`, `Composition`, `Color`, `Style`, `Neckline`, `Sleeve Length`, `Design` — tự thích nghi theo loại sản phẩm).
  - `Care Instructions` (1 đoạn ngắn gọn hướng dẫn giặt, không giặt khô, giặt cùng màu, ủi nhiệt thấp).
  - `Usage Notes & Precautions` (tách đúng 2 mục `Styling Tips:` và `Care Precautions:`).
- Nhúng trực tiếp **Few-Shot Reference Example** vào Prompt để Gemini luôn xuất đúng văn phong và cấu trúc HTML nhất quán.
- Thêm cơ chế tự động nâng cấp Form mặc định (`TEMPLATES_VERSION = 2`) trong `sidepanel.js` khi Reload Extension mà vẫn giữ nguyên các Form tùy chỉnh của người dùng.

### v2.2 – 2026-12-07
- **Sửa lỗi nghiêm trọng khi quét tab (`Không trích xuất được dữ liệu từ tab này`):** Đổi toàn bộ hàm trong `extension/lib/tab-actions.js` từ ES6 method shorthand sang `function(...)` / `async function(...)` tường minh để `chrome.scripting.executeScript` serialize hợp lệ khi chạy trên tab đích, đồng thời bọc `try/catch` trả về lỗi rõ ràng.
- **Nâng cấp quét dữ liệu & ảnh cho Shein (`shein.com.vn` / `shein.com`) và các sàn TMĐT:**
  - Chạy `extractProductFromTab` ở `world: 'MAIN'` (có fallback) để đọc trực tiếp dữ liệu sản phẩm gốc của Shein (`gbRawData.productIntroData`: tên sản phẩm, SKU, giá, bảng thông số chất liệu/chi tiết và toàn bộ ảnh gốc `origin_image`).
  - Hỗ trợ thuộc tính ảnh lazy-load (`data-before-crop-src`, `data-src`, `srcset`, CSS `background-image`), gom trùng bản `_thumbnail_xxx` để ưu tiên ảnh độ phân giải cao.
  - Thêm `no-referrer` cho ảnh xem trước trong Side Panel và khi tải ảnh ở `background.js` để ảnh từ CDN (như Shein) luôn hiển thị đầy đủ trong lưới **Chọn ảnh cần lấy**.

### v2.1 – 2026-12-07
- **Việt hóa toàn bộ môi trường làm việc (UI Chrome Extension)** sang Tiếng Việt (`manifest.json` v1.1.0, `sidepanel.html`, `sidepanel.js`, thông báo trạng thái & lỗi trong `background.js`, `lib/tab-actions.js`, `lib/templates.js`).
- Bổ sung bộ chọn **Ngôn ngữ bài viết xuất ra** (`Tiếng Anh` mặc định / `Tiếng Việt`) ngay tại Bước 2 và cải tiến hàm `slugify` hỗ trợ chuyển chữ `đ` → `d`.
- Đã kiểm tra lại cú pháp toàn bộ file JS/JSON và unit test đạt 100%.

### v2.0 – 2026-12-07
- **Chốt đầy đủ yêu cầu:** WooCommerce, hỗ trợ cả 2 phương thức đẩy (REST API + Auto-Paste WP Admin), ngôn ngữ đầu ra Tiếng Anh, AI Rewrite theo Cách 1 (không cần API Key).
- **Hoàn thiện mã nguồn Chrome Extension Manifest V3** trong `d:\craw\extension\`:
  - Trích xuất dữ liệu & quét ảnh thông minh từ tab sản phẩm ngẫu nhiên (JSON-LD, meta, `srcset`, `data-zoom-image`, lọc ảnh rác).
  - Lưới Image Picker chọn ảnh cần lấy, gắn Featured Image, sắp xếp Gallery, nén WebP/JPG và đổi tên file + Alt Text chuẩn SEO.
  - 4 Conversion Template Tiếng Anh mặc định + trình quản lý Template tùy chỉnh.
  - Prompt Bridge 1-Click Copy Prompt → Web Gemini → Parse JSON → Visual/HTML Preview.
  - Đẩy WooCommerce Draft + tự upload Media qua REST API **VÀ** Auto-Paste trực tiếp vào WP Admin Editor (kèm tính năng upload & gắn ảnh bằng phiên đăng nhập WP Admin + tải WebP về máy).
- **Kiểm thử:** `node --check` qua toàn bộ 4 file JS, `manifest.json` hợp lệ, và unit test `ConverterLib` & `TabActions` pass 100%.

### v1.2 – 2026-12-07
- Chốt phương án AI Rewrite: Dùng **Cách 1 (Không dùng API Key)** — 1-Click Copy Prompt sang web Gemini rồi dán kết quả JSON ngược lại.
- Bổ sung cấu trúc JSON đầu ra chuẩn cho văn bản & hình ảnh.

### v1.1 – 2026-12-07
- Ghi nhận người dùng chưa có Gemini API Key và bổ sung các phương án thay thế.

### v1.0 – 2026-12-07
- Khởi tạo tài liệu `PROJECT_SPEC.md`, tích hợp quy trình 3 bước Copy → AI Convert → Paste kèm mục **lấy ảnh cần lấy**.
