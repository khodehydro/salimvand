# راهنمای اتصال اندروید — API جست‌وجوی هوشمند محصولات

این راهنما قرارداد کامل API جدید جست‌وجوی محصول برای اپلیکیشن اندروید است:
توکن‌محور، مستقل از ترتیب کلمات، با نرمال‌سازی فارسی/عربی/ارقام و رتبه‌بندی
مرتبط‌ترین نتیجه اول. همان موتوری که در سایت فروشگاه و پنل ادمین هم استفاده
می‌شود، پس رفتار هر سه جا یکسان است.

مثلاً این دو عبارت دقیقاً **یک مجموعه نتیجه** برمی‌گردانند:

```text
دستگیره سقف سمند راست بژ روشن
سقف سمند دستگیره بژ روشن راست
```

- سرچ با حروف عربی («يدكي» به‌جای «یدکی»)، نیم‌فاصله («می‌رود»/«می رود») و
  ارقام فارسی/عربی/لاتین («۲۰۶» = «206» = «٢٠٦») یکسان کار می‌کند.
- کلمه چسبیده هم پیدا می‌شود: «برفپاکن» ← «تیغه برف پاک کن».
- غلط یک‌حرفی در کلمات بلندتر از ۳ حرف تحمل می‌شود: «دستگره سقف سمند» ←
  «دستگیره سقف سمند» (در جست‌وجوی تک‌کلمه‌ایِ صرف روی سرور، تطابق لفظی لازم
  است؛ در پنل ادمین فیلتر کلاینتی غلط تک‌کلمه‌ای را هم تحمل می‌کند).
- مترادف‌های حوزه قطعات شناخته می‌شوند: «شاگرد» ≡ «راست»، «راننده» ≡ «چپ».
- تطابق دقیق کد/شماره فنی/بارکد همیشه بالاتر از تطابق صرفاً اسمی می‌نشیند.

---

## ۱) مشخصات اتصال

```text
Base URL: https://api.salimvand.ir/api/v1
Content-Type: application/json
Authorization: Bearer <access-token>      (همهٔ endpointهای این راهنما)
x-device-id: <device-id>                  (برای endpointهای sync؛ برای search لازم نیست ولی بفرستید)
```

دامنه را با دامنهٔ واقعی سرور جایگزین کنید. همهٔ پاسخ‌های موفق این ساختار را
دارند:

```json
{ "ok": true, "data": {}, "meta": {} }
```

پاسخ خطا (قالب استاندارد NestJS):

```json
{ "statusCode": 401, "message": "نیاز به ورود دارید", "error": "Unauthorized" }
```

| کد  | معنی                                                                            | رفتار پیشنهادی در اپ                                                                          |
| --- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| 400 | عبارت جست‌وجو بیش از ۱۰۰ کاراکتر است                                            | پیام خطای سرور را نشان دهید                                                                   |
| 401 | توکن وجود ندارد/منقضی شده                                                       | یک بار refresh کنید و درخواست را تکرار کنید؛ اگر refresh هم ناموفق بود، برگردید به صفحهٔ ورود |
| 403 | نقش کاربر مجاز نیست (فقط `seller`،‏ `warehouse`،‏ `accountant` و مدیران مجازند) | پیام «دسترسی ندارید»                                                                          |
| 429 | سقف نرخ درخواست                                                                 | چند ثانیه صبر و debounce بیشتر                                                                |

---

## ۲) احراز هویت (JWT)

```http
POST /auth/login
Content-Type: application/json

{ "username": "seller1", "password": "••••••••" }
```

```json
{
  "ok": true,
  "data": {
    "accessToken": "eyJhbGciOi...",
    "refreshToken": "eyJhbGciOi...",
    "user": { "id": "…", "username": "seller1", "name": "…", "role": "seller" }
  }
}
```

- اکسس‌توکن **۱۵ دقیقه** عمر دارد؛ روی هر درخواست خصوصی هدر
  `Authorization: Bearer <accessToken>` را بفرستید.
- رفرش‌توکن **۷ روز** عمر دارد و **چرخشی** است (هر بار استفاده، باطل و یک
  توکن تازه صادر می‌شود). جریان پیشنهادی: روی 401 یک‌بار با
  `POST /auth/refresh` و بدنهٔ `{ "refreshToken": "…" }` توکن تازه بگیرید،
  هر دو توکن را در ذخیره‌ساز امن نگه دارید و درخواست اصلی را یک بار دیگر
  بزنید. هم‌زمان نشدن چند refresh روی یک رفرش‌توکن مهم است (قفل/صف ساده در
  اینترسپتور کافی است — مثال در بخش ۸).
- توکن‌ها را در **EncryptedSharedPreferences** (کتابخانهٔ
  `androidx.security:security-crypto`) یا Keystore نگه دارید، هرگز در
  SharedPreferences معمولی یا لاگ.
- خروج: `POST /auth/logout` (رفرش‌توکن سمت سرور باطل می‌شود). بررسی کاربر
  جاری: `GET /auth/me`.

ثبت دستگاه (برای همگام‌سازی آفلاین لازم است، برای search صرف لازم نیست):

```http
POST /sync/devices
Authorization: Bearer <access-token>
x-device-id: <device-id>

{ "deviceId": "android-<uuid>", "name": "گوشی انبار" }
```

---

## ۳) جست‌وجوی محصول — `GET /mobile/products/search`

```http
GET /mobile/products/search?q=سقف%20سمند%20دستگیره&page=1&pageSize=24&inStock=true
Authorization: Bearer <access-token>
```

### پارامترها

| پارامتر      | نوع        | پیش‌فرض  | توضیح                                                                                                                                                                       |
| ------------ | ---------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `q`          | string     | —        | عبارت جست‌وجو؛ حداکثر ۱۰۰ کاراکتر. توکن‌ها با فاصله/علائم جدا می‌شوند، نرمال‌سازی فارسی/عربی/ارقام اعمال می‌شود و **ترتیب کلمات مهم نیست**. خالی = لیست همه (جدیدترین اول). |
| `page`       | int ≥ 1    | 1        | شماره صفحه                                                                                                                                                                  |
| `pageSize`   | int        | 24       | بین ۱ تا **۵۰** محدود می‌شود                                                                                                                                                |
| `inStock`    | `true`/`1` | —        | فقط کالاهای با موجودی بالاتر از صفر                                                                                                                                         |
| `categoryId` | uuid       | —        | فیلتر دسته                                                                                                                                                                  |
| `brandId`    | uuid       | —        | فیلتر برند (روی قلم‌های انبار)                                                                                                                                              |
| `status`     | string     | `active` | وضعیت محصول؛ برای دیدن کالاهای پنهان `hidden` بدهید                                                                                                                         |
| `stock`      | `all`\|`low`\|`out` | `all` | فیلتر موجودی روی قلم‌های فعال: `out` یعنی هیچ قلم فعال با `quantity>0` ندارد؛ `low` یعنی حداقل یک قلم فعال با `0<quantity<=minStock` که **همان قلم** هم‌زمان فیلترهای قلمی دیگر (`brandId`/`locationId`) را هم داشته باشد — پس با `stock=low`، `matchedItems` محصول هرگز خالی نیست. توجه: `inStock=false` معادل `out` نیست — برای ناموجودها فقط از `stock=out` استفاده کنید. |
| `locationId` | uuid       | —        | شناسهٔ قفسه/سبد/انبار. معنای پوشش مثل پنل: قفسه = قلم‌های قفسه + سبدهایش، سبد = فقط خودش، انبار = همهٔ زیردسته‌ها. مقدار نامعتبر (غیر UUID) ← خطای ۴۰۰. |
| `nameQuery`  | string     | —        | فیلتر تکمیلی فقط روی نام محصول؛ همهٔ توکن‌ها (با نرمال‌سازی فارسی/عربی/ارقام) باید در نام باشند و با `q` به‌صورت AND ترکیب می‌شود. مقدار غیرخالیِ بدون توکن (مثل `!!!`) نتیجهٔ خالی می‌دهد، نه لیست بدون فیلتر. |
| `minPrice`   | string     | —        | حداقل قیمت (ریال، رشتهٔ عددی؛ ارقام فارسی هم قبول است) روی ارزان‌ترین `salePrice` بین قلم‌های فعال؛ شامل مرز (`>=`). |
| `maxPrice`   | string     | —        | حداکثر قیمت (ریال) روی همان مبنا؛ شامل مرز (`<=`). اگر `minPrice>maxPrice` باشد سرور ۴۰۰ می‌دهد. محصول بدون قیمت با فعال بودن هر کران حذف می‌شود. |
| `sort`       | string     | `server` | `server`\|`name`\|`stock-desc`\|`stock-asc`\|`price-desc`\|`price-asc` — جزئیات پایین. |

### دیالوگ فیلتر و مرتب‌سازی (نسخهٔ جدید اندروید)

- همهٔ پارامترها (قدیمی و جدید) با AND ترکیب می‌شوند؛ نفرستادن پارامتر جدید
  مسیر کوئری و فیلدهای قبلی را بدون تغییر نگه می‌دارد و پاسخ فقط
  **additive** است (فیلدهای nullable جدید مثل `matchedItems` و جای قفسه روی
  اقلام اضافه شده‌اند و کلاینت قدیمی آن‌ها را نادیده می‌گیرد).
- `sort=server` یا نبودن آن: با `q` رتبه‌بندی مرتبطی فعلی، بدون `q` جدیدترین اول.
- `sort=name`: الفبایی فارسی صعودی. `stock-*`: بر اساس جمع موجودی قلم‌های
  فعال. `price-*`: بر اساس ارزان‌ترین قیمت فعال؛ محصول بدون قیمت در هر دو
  جهت **انتهای** لیست می‌ماند. ترتیب کامل tie-break پس از کلید اصلی:
  نام فارسی ← `score` (فقط وقتی `q` هست) ← `id`؛ در `sort=name` کلید اصلی
  همان نام است و پس از آن `score` (با `q`) سپس `id` می‌آید.
- `brandId` و `locationId` را با **شناسه** بفرستید، نه نام. با تغییر هر
  فیلتر، جست‌وجو را مجدد از سرور بگیرید (`total`/`totalPages` همیشه مال
  نتایج فیلترشده است و ترتیب صفحهٔ دوم ادامهٔ ترتیب سراسری است).
- هر قلم در `items[]` حالا `locationId`/`basketId` (nullable) و در صورت
  نیاز رفرنس `location`/`basket` با `{id,code,name,type,parentId}` دارد تا
  نام قفسه را بدون bootstrap نشان دهید. رفرنس `basket` علاوه بر این،
  `parent` (رفرنس کامل قفسهٔ والد با همان شکل) دارد تا برای قلم‌هایی که
  فقط در سبدند (`locationId` خالی) نام قفسه هم از همان‌جا خوانده شود.
- **قرارداد `matchedItems`:** پاسخ همچنان product-level است؛ `items[]`
  همیشه همهٔ اقلام فعال محصول را دارد و `totalQuantity`/`price`/`brands`
  کل محصول را توصیف می‌کنند. علاوه بر آن، `matchedItems[]` فقط اقلام
  منطبق با فیلترهای قلمی درخواست (`brandId`، `inStock`، پوشش `locationId`
  و — برای `stock=low` — شرط قلمی کم‌موجودی) را دارد. بازهٔ قیمت روی
  قیمت مؤثر **محصول** اعمال می‌شود و `matchedItems` را تنگ نمی‌کند. برای
  نمایش برند/قفسهٔ «قلم مرتبط با فیلتر» از `matchedItems[0]` استفاده کنید
  و اگر خالی بود به `items[0]` برگردید. عدم‌تقارن عمدی: `low` روی همان
  قلمِ scoped اعمال می‌شود (پس با `stock=low`، `matchedItems` خالی نیست)،
  اما `out` تعریفاً product-wide است (هیچ قلم فعالِ مثبتی در کل محصول
  نیست)؛ در `stock=out`، `matchedItems` اقلام صفرِ scoped را دارد و فقط
  وقتی محصول هیچ قلم فعالی ندارد خالی است.
- دستور پیاده‌سازی سمت Android (Retrofit/DTO/UI و چک‌لیست تست):
  `docs/android-filter-dialog-agent-guide.md`

### رفتار مرتب‌سازی

- با `q`: مرتبط‌ترین اول — تطابق دقیق کد/شماره فنی/بارکد ≫ نام ≫ سازگاری
  خودرو ≫ دسته/برند ≫ کلمات کلیدی سئو ≫ توضیحات. تساوی با جدیدترین محصول
  شکسته می‌شود. فیلد `score` هر ردیف امتیاز تطابق است (فقط وقتی `q` هست).
- بدون `q`: جدیدترین اول (`createdAt desc`) مثل کاتالوگ سایت.

### پاسخ نمونه

```json
{
  "ok": true,
  "data": [
    {
      "id": "8f2c…",
      "code": "SAM-0042",
      "slug": "dastgire-samand-rast",
      "name": "دستگیره سقف سمند راست بژ روشن",
      "partNumber": "98012345",
      "status": "active",
      "category": { "id": "…", "name": "داخلی", "slug": "dakheli" },
      "brands": [{ "id": "…", "name": "ایساکو" }],
      "compatibilities": [
        { "model": { "name": "سمند", "make": { "name": "ایران خودرو" } }, "trim": null }
      ],
      "totalQuantity": 3,
      "availability": "in_stock",
      "price": "1500000",
      "wholesalePrice": "900000",
      "priceUpdatedAt": "2025-01-15T00:00:00.000Z",
      "items": [
        {
          "id": "…",
          "barcode": "6260000000042",
          "quantity": 3,
          "minStock": 1,
          "salePrice": "1500000",
          "purchasePrice": "1200000",
          "brandId": "…",
          "brand": { "id": "…", "name": "ایساکو" },
          "locationId": "…",
          "basketId": null,
          "location": { "id": "…", "code": "A1", "name": "قفسه ۱", "type": "shelf", "parentId": "…" },
          "basket": null
        }
      ],
      "images": [
        {
          "id": "…",
          "path": "/uploads/…/large.webp",
          "alt": null,
          "isPrimary": true,
          "imageUrl": "https://salimvand.ir/uploads/…/large.webp",
          "thumbUrl": "https://salimvand.ir/uploads/…/small.webp"
        }
      ],
      "updatedAt": "2025-02-02T00:00:00.000Z",
      "score": 512
    }
  ],
  "meta": {
    "page": 1,
    "pageSize": 24,
    "total": 1,
    "totalPages": 1,
    "q": "سقف سمند دستگیره بژ روشن راست",
    "tokens": ["سقف", "سمند", "دستگیره", "بژ", "روشن", "راست"]
  }
}
```

### فیلدهای پاسخ محصول

| فیلد                                                 | توضیح                                                                                                     |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `id`, `code`, `slug`, `name`, `partNumber`, `status` | مشخصات پایه                                                                                               |
| `category`                                           | `{id, name, slug}` یا `null`                                                                              |
| `brands`                                             | برندهای یکتای قلم‌های فعال: `[{id, name}]`                                                                |
| `compatibilities`                                    | سازگاری خودرو: `[{model:{name, make:{name}}, trim:{name}\|null}]`                                         |
| `totalQuantity`                                      | مجموع موجودی قلم‌ها                                                                                       |
| `availability`                                       | یکی از `in_stock`،‏ `low_stock` (رسیده به حداقل موجودی)،‏ `out_of_stock`،‏ `coming_soon`،‏ `discontinued` |
| `price`                                              | ارزان‌ترین قیمت فروش قلم‌های فعال، **رشتهٔ عددی ریال**؛ بدون قلم فعال `null`                              |
| `wholesalePrice`                                     | قیمت عمدهٔ محصول (رشته) یا `null`                                                                         |
| `priceUpdatedAt`                                     | تاریخ آخرین تغییر قیمت فروش (ISO-8601 UTC) یا `null`                                                      |
| `items[]`                                            | قلم‌های انبار فعال: بارکد، تعداد، حداقل موجودی، قیمت فروش/خرید (**رشته**)، برند                           |
| `images[]`                                           | `imageUrl` و `thumbUrl` مطلق و آمادهٔ لودر تصویر (thumb نسخهٔ کوچک ۴۰۰px است)                             |
| `score`                                              | فقط با `q` — امتیاز تطابق برای مرتب‌سازی/دیباگ                                                            |

> مبلغ‌ها عمداً **رشته** هستند (مقادیر BigInt سرور). در کلاینت به `Long`
> پارس کنید؛ واحد پول **ریال** است.

سقف نرخ: ۳۰۰ درخواست در دقیقه روی این endpoint. تایپ‌به‌تایپ سرچ کنید ولی
با debounce حدود ۳۰۰ میلی‌ثانیه (مثال در بخش ۸).

---

## ۴) جست‌وجو با بارکد اسکن‌شده — `GET /mobile/products/barcode/{barcode}`

```http
GET /mobile/products/barcode/6260000000042
Authorization: Bearer <access-token>
```

- پاسخ موفق: `{ "ok": true, "data": { …همان ساختار محصول… } }`
- بارکد ناشناخته خطا نیست؛ `{ "ok": true, "data": null }` با HTTP 200
  برمی‌گردد تا اپ خودش حالت «پیدا نشد» را نشان دهد.
- ارقام فارسی/عربی اسکنر هم پذیرفته می‌شوند («۶۲۶…» = «626…»).

---

## ۵) APIهای مرتبط

| endpoint                                  | احراز                             | کاربرد                                                                                                                   |
| ----------------------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `GET /public/products?q=&page=&pageSize=` | ندارد                             | کاتالوگ عمومی سایت (قیمت‌ها طبق تنظیمات نمایش قیمت فروشگاه)؛ برای اپ مشتری‌محور. متا: `{page,pageSize,total,totalPages}` |
| `GET /search?q=`                          | JWT (seller/warehouse/accountant) | سرچ سراسری پنل: گروه‌های `products/customers/invoices/brands/locations` هرکدام حداکثر ۸ ردیف، محصولات امتیازبندی‌شده     |
| `GET /sync/bootstrap` + `GET /sync/pull`  | JWT + ‏`x-device-id`              | کش آفلاین (Room) و همگام‌سازی تغییرات؛ جزئیات در `docs/android-offline-first-integration.md`                             |
| `GET /inventory/barcode/{barcode}`        | JWT                               | API قدیمی بارکد (قلم انبار)؛ برای نمایش محصولی از endpoint جدید بخش ۴ استفاده کنید                                       |

---

## ۶) مثال‌های Kotlin (Retrofit + OkHttp + kotlinx.serialization)

وابستگی‌ها (build.gradle):

```kotlin
implementation("com.squareup.retrofit2:retrofit:2.11.0")
implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.7.3")
implementation("com.jakewharton.retrofit:retrofit2-kotlinx-serialization-converter:1.0.0")
implementation("androidx.security:security-crypto:1.1.0-alpha06")
```

مدل‌ها:

```kotlin
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
data class LoginRequest(val username: String, val password: String)

@Serializable
data class RefreshRequest(val refreshToken: String)

@Serializable
data class LoginData(
    val accessToken: String,
    val refreshToken: String,
    val user: ApiUser,
)

@Serializable
data class ApiUser(val id: String, val username: String, val name: String, val role: String)

@Serializable
data class MobileProduct(
    val id: String,
    val code: String,
    val slug: String,
    val name: String,
    val partNumber: String? = null,
    val status: String,
    val category: CategoryRef? = null,
    val brands: List<BrandRef> = emptyList(),
    val compatibilities: List<Compatibility> = emptyList(),
    val totalQuantity: Int,
    val availability: String,          // in_stock | low_stock | out_of_stock | coming_soon | discontinued
    val price: String? = null,         // Rial, decimal string — parse with toLongOrNull()
    val wholesalePrice: String? = null,
    val priceUpdatedAt: String? = null,
    val items: List<InventoryItem> = emptyList(),
    val matchedItems: List<InventoryItem> = emptyList(), // additive: اقلام منطبق با فیلترهای قلمی
    val images: List<ProductImage> = emptyList(),
    val updatedAt: String,
    val score: Int? = null,            // present only when q was sent
)

@Serializable data class CategoryRef(val id: String, val name: String, val slug: String)
@Serializable data class BrandRef(val id: String, val name: String)

@Serializable
data class Compatibility(val model: VehicleModel, val trim: VehicleTrim? = null)

@Serializable
data class VehicleModel(val name: String, val make: VehicleMake)

@Serializable
data class VehicleMake(val name: String)

@Serializable
data class VehicleTrim(val name: String)

@Serializable
data class InventoryItem(
    val id: String,
    val barcode: String,
    val quantity: Int,
    val minStock: Int? = null,
    @SerialName("salePrice") val salePrice: String,
    @SerialName("purchasePrice") val purchasePrice: String,
    val brandId: String? = null,
    val brand: BrandRef? = null,
    val locationId: String? = null,
    val basketId: String? = null,
    val location: LocationRef? = null,
    val basket: LocationRef? = null,
)

@Serializable
data class LocationRef(
    val id: String,
    val code: String,
    val name: String,
    val type: String, // shelf | basket | warehouse
    val parentId: String? = null,
    val parent: LocationRef? = null, // فقط روی basket: قفسهٔ والد
)

@Serializable
data class ProductImage(
    val id: String,
    val path: String,
    val alt: String? = null,
    val isPrimary: Boolean,
    val imageUrl: String,
    val thumbUrl: String,
)

@Serializable
data class SearchMeta(
    val page: Int,
    val pageSize: Int,
    val total: Int,
    val totalPages: Int,
    val q: String = "",
    val tokens: List<String> = emptyList(),
)

@Serializable
data class SearchResponse(
    val ok: Boolean,
    val data: List<MobileProduct>,
    val meta: SearchMeta,
)

@Serializable
data class LoginResponse(val ok: Boolean, val data: LoginData)

@Serializable
data class BarcodeResponse(val ok: Boolean, val data: MobileProduct?)
```

سرویس و اینترسپتور احراز + رفرش خودکار:

```kotlin
import okhttp3.Authenticator
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.Route
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import java.io.IOException

interface SalimvandApi {
    @POST("auth/login")
    suspend fun login(@Body body: LoginRequest): LoginResponse

    @POST("auth/refresh")
    suspend fun refresh(@Body body: RefreshRequest): LoginResponse

    @GET("mobile/products/search")
    suspend fun searchProducts(
        @Query("q") q: String? = null,
        @Query("page") page: Int = 1,
        @Query("pageSize") pageSize: Int = 24,
        @Query("inStock") inStock: Boolean? = null,
        @Query("categoryId") categoryId: String? = null,
        @Query("brandId") brandId: String? = null,
        @Query("status") status: String? = null,
    ): SearchResponse

    @GET("mobile/products/barcode/{barcode}")
    suspend fun productByBarcode(@Path("barcode") barcode: String): BarcodeResponse
}

/** Persists tokens in EncryptedSharedPreferences — implement with Jetpack Security. */
interface TokenStore {
    fun accessToken(): String?
    fun refreshToken(): String?
    fun save(access: String, refresh: String)
    fun clear()
}

class TokenAuthenticator(
    private val tokenStore: TokenStore,
    private val refresher: () -> LoginData?,   // synchronous blocking refresh call
) : Authenticator {

    override fun authenticate(route: Route?, response: Response): Request? {
        // Refresh at most once per failed request, and never loop.
        if (responseCount(response) >= 2) return null
        val usedToken = response.request.header("Authorization")?.removePrefix("Bearer ")
        synchronized(this) {
            val current = tokenStore.accessToken()
            if (current != null && current != usedToken) {
                // Another thread already refreshed — retry with the new token.
                return response.request.newBuilder()
                    .header("Authorization", "Bearer $current").build()
            }
            val refreshed = refresher() ?: run { tokenStore.clear(); return null }
            tokenStore.save(refreshed.accessToken, refreshed.refreshToken)
            return response.request.newBuilder()
                .header("Authorization", "Bearer ${refreshed.accessToken}").build()
        }
    }

    private fun responseCount(response: Response): Int {
        var count = 1
        var prior = response.priorResponse
        while (prior != null) { count++; prior = prior.priorResponse }
        return count
    }
}

fun buildApi(baseUrl: String, tokenStore: TokenStore): SalimvandApi {
    val json = Json { ignoreUnknownKeys = true }
    // A second, unauthenticated client is used only by the refresher to avoid recursion.
    val refreshClient = OkHttpClient()
    val refreshApi = Retrofit.Builder()
        .baseUrl(baseUrl)
        .client(refreshClient)
        .addConverterFactory(json.asConverterFactory("application/json".toMediaType()))
        .build()
        .create(SalimvandApi::class.java)

    val client = OkHttpClient.Builder()
        .authenticator(TokenAuthenticator(tokenStore) {
            val refresh = tokenStore.refreshToken() ?: return@TokenAuthenticator null
            runCatching { kotlinx.coroutines.runBlocking { refreshApi.refresh(RefreshRequest(refresh)).data } }
                .getOrNull()
        })
        .addInterceptor { chain ->
            val token = tokenStore.accessToken()
            val request = if (token != null) {
                chain.request().newBuilder().header("Authorization", "Bearer $token").build()
            } else chain.request()
            chain.proceed(request)
        }
        .build()

    return Retrofit.Builder()
        .baseUrl(baseUrl)
        .client(client)
        .addConverterFactory(json.asConverterFactory("application/json".toMediaType()))
        .build()
        .create(SalimvandApi::class.java)
}
```

سرچ تایپ‌به‌تایپ با debounce و صفحه‌بندی ساده:

```kotlin
data class SearchUiState(
    val query: String = "",
    val items: List<MobileProduct> = emptyList(),
    val page: Int = 1,
    val totalPages: Int = 1,
    val loading: Boolean = false,
    val error: String? = null,
)

class ProductSearchViewModel(private val api: SalimvandApi) : ViewModel() {
    private val queryFlow = MutableStateFlow("")
    val state = MutableStateFlow(SearchUiState())

    init {
        viewModelScope.launch {
            queryFlow
                .debounce(300)                       // wait for a pause in typing
                .distinctUntilChanged()
                .flatMapLatest { q ->
                    flow {
                        emit(SearchUiState(query = q, loading = true))
                        try {
                            val res = api.searchProducts(q = q.ifBlank { null }, page = 1, pageSize = 24)
                            emit(
                                SearchUiState(
                                    query = q,
                                    items = res.data,
                                    page = res.meta.page,
                                    totalPages = res.meta.totalPages,
                                )
                            )
                        } catch (e: HttpException) {
                            emit(SearchUiState(query = q, error = e.message()))
                        } catch (e: IOException) {
                            emit(SearchUiState(query = q, error = "خطا در اتصال"))
                        }
                    }
                }
                .collect { state.value = it }
        }
    }

    fun onQueryChange(value: String) { queryFlow.value = value }

    fun loadMore() {
        val s = state.value
        if (s.loading || s.page >= s.totalPages) return
        viewModelScope.launch {
            state.value = s.copy(loading = true)
            val res = api.searchProducts(
                q = s.query.ifBlank { null },
                page = s.page + 1,
                pageSize = 24,
            )
            state.value = s.copy(
                items = s.items + res.data,
                page = res.meta.page,
                totalPages = res.meta.totalPages,
                loading = false,
            )
        }
    }
}
```

نکته: `flatMapLatest` نیازمند
`kotlinx-coroutines-android` و opt-in به
`ExperimentalCoroutinesApi` است؛ در غیر این صورت با `collectLatest` هم
می‌شود همان رفتار را گرفت.

---

## ۷) جست‌وجوی آفلاین روی کش محلی (Room)

اگر لیست از `sync/bootstrap` + `sync/pull` کش شده (حالت آفلاین‌اول)، سرچ را
روی همان کش با همین منطق توکنی اجرا کنید تا رفتار آفلاین و آنلاین یکی شود:
«هر توکن باید جایی در نام/کد/شماره فنی/بارکد باشد».

```kotlin
/** Mirrors the server normalization (packages/shared product-search). */
fun normalizeFa(input: String): String {
    val digits = StringBuilder()
    val mapped = input.map { ch ->
        when {
            ch in '۰'..'۹' -> ('0' + (ch - '۰'))          // Persian digits
            ch in '٠'..'٩' -> ('0' + (ch - '٠'))          // Arabic digits
            ch == 'ي' || ch == 'ى' -> 'ی'                 // Arabic yeh -> Persian yeh
            ch == 'ك' -> 'ک'                              // Arabic kaf -> Persian kaf
            ch == 'ة' -> 'ه'
            ch == 'أ' || ch == 'إ' -> 'ا'
            ch == '\u200C' -> ' '                         // ZWNJ / half-space
            ch in '\u064B'..'\u065F' -> null              // diacritics
            else -> ch
        }
    }.filterNotNull().joinToString("")
    return mapped
        .replace(Regex("[^\\u0621-\\u064A\\u066E-\\u06D3a-zA-Z0-9\\s]"), " ")
        .replace(Regex("\\s+"), " ")
        .trim()
        .lowercase()
}

fun matchesAllTokens(query: String, vararg fields: String?): Boolean {
    val tokens = normalizeFa(query).split(' ').filter { it.isNotEmpty() }
    if (tokens.isEmpty()) return true
    val haystack = normalizeFa(fields.filterNotNull().joinToString(" "))
    return tokens.all { haystack.contains(it) }
}

// Usage over a cached product row:
// val hits = cached.filter { p ->
//     matchesAllTokens(q, p.name, p.code, p.partNumber, p.barcode)
// }
```

مرز دقت آفلاین: رتبه‌بندی امتیازیِ سرور (سینونیم، غلط یک‌حرفی، کلمه چسبیده)
روی کلاینت ساده‌سازی شده است و فقط «همهٔ توکن‌ها جایی باشند» را تضمین
می‌کند؛ برای نتایج دقیق، وقتی اینترنت هست از API سرور استفاده کنید.

---

## ۸) تست دستی با curl

```bash
BASE=https://api.salimvand.ir/api/v1

# 1) ورود و گرفتن توکن
curl -s -X POST $BASE/auth/login -H 'Content-Type: application/json' \
  -d '{"username":"seller1","password":"…"}'

TOKEN=…   # مقدار accessToken

# 2) دو ترتیب متفاوت — باید هر دو همان محصول را اول برگردانند
curl -s "$BASE/mobile/products/search?q=دستگیره%20سقف%20سمند%20راست%20بژ%20روشن" \
  -H "Authorization: Bearer $TOKEN"
curl -s "$BASE/mobile/products/search?q=سقف%20سمند%20دستگیره%20بژ%20روشن%20راست" \
  -H "Authorization: Bearer $TOKEN"

# 3) ارقام فارسی و حروف عربی
curl -s "$BASE/mobile/products/search?q=۲۰۶" -H "Authorization: Bearer $TOKEN"

# 4) بارکد
curl -s "$BASE/mobile/products/barcode/6260000000042" -H "Authorization: Bearer $TOKEN"

# 5) بدون توکن باید 401 بگیرید
curl -s "$BASE/mobile/products/search?q=لنت"
```

چک‌لیست پذیرش:

- [ ] دو ترتیب کلمهٔ بخش ۲ یک `id` اول یکسان می‌دهند.
- [ ] «۲۰۶» و «206» نتایج یکسان می‌دهند.
- [ ] کوئری بدون توکن ۴۰۱ و کوئری بالای ۱۰۰ کاراکتر ۴۰۰ می‌دهد.
- [ ] `page=2` ردیف‌های صفحهٔ بعد را می‌دهد و `meta.totalPages` درست است.
- [ ] بارکد ناشناخته `{ok:true,data:null}` می‌دهد، نه خطای HTTP.

---

## ۹) محدودیت‌ها و نکات کارایی

- `q` حداکثر ۱۰۰ کاراکتر؛ `pageSize` حداکثر ۵۰؛ سقف نرخ ۳۰۰ درخواست/دقیقه روی
  این endpoint (با debounce ۳۰۰ms در کلاینت عملاً مشکلی پیش نمی‌آید).
- سرچ متنی روی دیتابیس با فیلتر توکنی (AND) + امتیازدهی در سرور انجام
  می‌شود. سقف ۲۰۰۰ ردیف نامزد فقط در مسیر legacyِ جست‌وجوی متنی است؛
  مسیر extended (وقتی پارامتر فیلتر/سورت صریح دارید) سقف نامزد ندارد:
  شناسه‌ها در دسته‌های ۱۰۰۰تایی و تجمیع‌ها با `groupBy` خوانده می‌شوند تا
  `total` و ترتیب سراسری دقیق بماند. حافظهٔ نگه‌داشته‌شده به تعداد
  محصولاتِ match (ردیف‌های سبک) محدود است، نه اندازهٔ کامل ردیف‌ها.
- تاریخ‌ها ISO-8601 در UTC هستند؛ برای نمایش شمسی در کلاینت تبدیل کنید.
- قیمت‌ها ریال و به‌صورت رشته‌اند — با `Long` پارس کنید و موقع نمایش با
  جداکنندهٔ هزارگان و رقم فارسی نشان دهید.
