# دستور پیاده‌سازی فیلتر و مرتب‌سازی محصولات در Android Agent

این سند مبنای پیاده‌سازی دیالوگ فیلتر و مرتب‌سازی جست‌وجوی محصول در اپ
Android است. قرارداد سرور نهایی و پیاده‌سازی‌شده است؛ چیزی از سمت سرور
برای این قابلیت باقی نمانده و Android فقط باید از آن استفاده کند.

```text
Endpoint:  GET /mobile/products/search   (همان endpoint قبلی، توسعه‌یافته)
Auth:      JWT — نقش‌های seller / warehouse / accountant
Backend:   branch arena/957068c5-salimvand (قرارداد در f8de523، اصلاحات بازبینی در f4dcef5 و پس از آن روی همین برنچ)
Base URL:  https://api.salimvand.ir/api/v1
```

قرارداد کامل و مثال پاسخ در `docs/android-product-search-guide.md` است؛
این سند فقط تغییرات سمت Android را مشخص می‌کند.

---

## ۱. قانون طلایی سازگاری

- پارامترهای جدید همگی **اختیاری**‌اند. اگر Android آن‌ها را نفرستد، مسیر
  کوئری و همهٔ فیلدهای قبلی با همان مقادیر برمی‌گردند و پاسخ فقط
  **additive** است: فیلدهای nullable جدید (`matchedItems` و جای قفسه روی
  اقلام) اضافه شده‌اند که کلاینت‌های قدیمی نادیده می‌گیرند — پس هیچ
  force-updateای لازم نیست. (ادعای «پاسخ بایت‌به‌بایت یکی است» درست
  نیست؛ قرارداد همین additive بودن است.)
- به `GET /products` یا `GET /inventory/items` مهاجرت نکنید؛ نقش
  `seller` به آن مسیرها دسترسی ندارد. همه‌چیز از همان
  `/mobile/products/search` می‌آید.

## ۲. پارامترهای جدید

| پارامتر      | نوع   | پیش‌فرض  | توضیح |
| ------------ | ----- | -------- | ----- |
| `stock`      | string | `all`   | `all` \| `low` \| `out`. روی قلم‌های فعال انبار: `out` = محصول هیچ قلم فعالی با `quantity>0` ندارد؛ `low` = حداقل یک قلم فعال با `0 < quantity <= minStock` که **همان قلم** هم‌زمان `brandId`/`locationId` درخواستی را هم دارد (پس با `stock=low`، `matchedItems` خالی نیست). |
| `locationId` | uuid  | —        | شناسهٔ قفسه/سبد/انبار (از bootstrap). پوشش: قفسه ← قلم‌های خودش + سبدهایش؛ سبد ← فقط خودش؛ انبار ← همهٔ قفسه/سبدهای زیرش. مقدار غیر UUID ← خطای ۴۰۰. |
| `nameQuery`  | string | —       | فیلتر تکمیلی فقط روی نام محصول؛ همهٔ توکن‌ها باید در نام باشند و با `q` اصلی AND می‌شود (max ‏۱۰۰ کاراکتر). مقدار غیرخالیِ بدون توکن (مثل `!!!`) نتیجهٔ خالی می‌دهد، نه لیست بدون فیلتر. |
| `minPrice`   | string | —       | حداقل قیمت ریال (رشتهٔ عددی) روی ارزان‌ترین `salePrice` بین قلم‌های فعال؛ شامل مرز. |
| `maxPrice`   | string | —       | حداکثر قیمت ریال روی همان مبنا؛ شامل مرز. محصول بدون قیمت با فعال بودن هر کران حذف می‌شود. |
| `sort`       | string | `server` | `server` \| `name` \| `stock-desc` \| `stock-asc` \| `price-desc` \| `price-asc`. |

پارامترهای قبلی (`q`، `page`، `pageSize` بین ۱ تا ۵۰، `inStock`،
`categoryId`، `brandId`، `status`) با پارامترهای جدید **AND** می‌شوند.

معنای مرتب‌سازی:

- `server` (یا ارسال‌نشدن): با `q` مرتبط‌ترین اول، بدون `q` جدیدترین اول
  — رفتار فعلی، دست نزنید.
- `name`: الفبایی فارسی صعودی. `stock-*`: بر اساس جمع موجودی قلم‌های فعال
  محصول. `price-*`: بر اساس ارزان‌ترین قیمت فعال؛ محصول بدون قیمت در هر
  دو جهت **انتهای** لیست می‌ماند.
- ترتیب کامل پس از کلید اصلی (همهٔ سورت‌های صریح): نام فارسی ← `score`
  (فقط وقتی `q` هست) ← `id`. در `sort=name` کلید اصلی همان نام است و پس از
  آن `score` (با `q`) سپس `id` می‌آید. اگر `q` و `sort` صریح هم‌زمان
  باشند، `sort` اصلی است و relevance فقط همین tie-break (بعد از نام) است.
  فیلد `score` مثل قبل در ردیف‌ها هست.

## ۳. خطاهای ۴۰۰ (پیام‌ها دقیقاً همین متن‌اند)

```text
عبارت جست‌وجو بیش از حد مجاز است                                  (q یا nameQuery > 100)
پارامتر locationId باید یک UUID معتبر باشد                        (locationId نامعتبر)
پارامتر stock نامعتبر است؛ مقادیر مجاز: all, low, out
پارامتر sort نامعتبر است؛ مقادیر مجاز: server, name, stock-desc, stock-asc, price-desc, price-asc
پارامتر minPrice باید رشته عددی ریال باشد                          (و همین‌طور maxPrice)
minPrice نمی‌تواند از maxPrice بزرگ‌تر باشد
```

در UI، قبل از ارسال هم `minPrice <= maxPrice` را چک کنید و ورودی قیمت را
به ارقام محدود کنید تا کاربر به این خطا نرسد؛ ولی پیام سرور را هم عیناً
نمایش دهید (بدون کرش).

## ۴. تغییرات Retrofit

فقط `@Query`های جدید را به همان متد قبلی اضافه کنید (همه nullable با
پیش‌فرض `null`):

```kotlin
@GET("mobile/products/search")
suspend fun searchProducts(
    @Query("q") q: String? = null,
    @Query("page") page: Int? = null,
    @Query("pageSize") pageSize: Int? = null,
    @Query("inStock") inStock: Boolean? = null,
    @Query("categoryId") categoryId: String? = null,
    @Query("brandId") brandId: String? = null,
    @Query("status") status: String? = null,
    // --- جدید: دیالوگ فیلتر ---
    @Query("stock") stock: String? = null,          // all|low|out
    @Query("locationId") locationId: String? = null,
    @Query("nameQuery") nameQuery: String? = null,
    @Query("minPrice") minPrice: String? = null,    // رشته ریال
    @Query("maxPrice") maxPrice: String? = null,    // رشته ریال
    @Query("sort") sort: String? = null,            // server|name|stock-*|price-*
): Response<SearchResponse>
```

## ۵. تغییرات DTO / مدل

ساختار `ok/data/meta` و فیلدهای قبلی بدون تغییر می‌مانند. فقط روی هر
قلم در `items[]` این فیلدهای nullable اضافه شده است:

```kotlin
data class ProductItemDto(
    val id: String,
    val barcode: String,
    val quantity: Int,
    val minStock: Int?,
    val salePrice: String,        // همچنان رشته ریال — به Double/Int تبدیل نکنید
    val purchasePrice: String,
    val brandId: String?,
    val brand: BrandRef?,
    val locationId: String? = null,   // جدید
    val basketId: String? = null,     // جدید
    val location: LocationRef? = null, // جدید: {id, code, name, type, parentId}
    val basket: LocationRef? = null,   // جدید
)

data class LocationRef(
    val id: String,
    val code: String,
    val name: String,
    val type: String,      // shelf | basket | warehouse
    val parentId: String?,
    val parent: LocationRef? = null, // فقط روی basket پر می‌شود (قفسهٔ والد)
)
```

و روی خود محصول یک فیلد جدید:

```kotlin
data class ProductDto(
    // ... فیلدهای قبلی بدون تغییر ...
    val matchedItems: List<ProductItemDto> = emptyList(), // جدید — قرارداد پایین
)
```

نکته‌ها:

- قیمت محصول (`price`) همچنان **رشتهٔ ریال** است و معنایش ارزان‌ترین
  `salePrice` بین قلم‌های فعال است؛ برای نمایش گروه‌بندی عددی کنید، ولی
  در DTO رشته نگهش دارید (BigInt سرور دقت دارد).
- اگر در Room این فیلدها را کش می‌کنید، ستون‌های nullable اضافه کنید و
  migration بنویسید؛ دادهٔ قبلی نباید پاک شود.
- نام قفسه/سبد روی ردیف قلم را از همین `location`/`basket` بگیرید؛ دیگر
  برای نمایش جای محصول وابستگی به bootstrap ندارید. برای قلمی که فقط در
  سبد است (`location` خالی)، نام قفسه از `basket.parent.name` بیاید.
  (خودِ فیلتر
  `locationId` همچنان شناسه می‌خواهد و از درخت مکان‌های bootstrap
  می‌آید.)
- **قرارداد `matchedItems` (صریح):** پاسخ product-level می‌ماند؛ `items[]`
  همیشه **همهٔ** اقلام فعال محصول است و `totalQuantity`/`price`/`brands`
  کل محصول را توصیف می‌کنند. `matchedItems[]` فقط اقلام منطبق با
  فیلترهای قلمی درخواست را دارد: `brandId`، `inStock`، پوشش `locationId`
  و — وقتی `stock=low` است — شرط قلمی `0<quantity<=minStock`. بازهٔ قیمت
  روی قیمت مؤثر **محصول** اعمال می‌شود و `matchedItems` را تنگ نمی‌کند؛
  پس برای نمایش برند/قفسهٔ «قلم مرتبط با فیلتر» از `matchedItems.firstOrNull()`
  استفاده کنید و اگر خالی بود به `items.firstOrNull()` برگردید. هرگز فرض
  نکنید `items[0]` همان قلم فیلترشده است. عدم‌تقارن عمدی: `low` روی همان
  قلمِ scoped است (با `stock=low`، `matchedItems` خالی نیست)، اما `out`
  تعریفاً product-wide است (هیچ قلم فعالِ مثبتی در کل محصول نیست)؛ در
  `stock=out`، `matchedItems` اقلام صفرِ scoped را دارد و فقط با نبودن
  هیچ قلم فعالی خالی است.

## ۶. مدل وضعیت فیلتر در Android

یک state واحد برای دیالوگ بسازید تا با هر جست‌وجو/پیجینیشن از نو ساخته
نشود. مقادیر پیش‌فرض یعنی «بدون فیلتر» و نباید به سرور ارسال شوند
(یا همان پیش‌فرض‌های سرور را بفرستید؛ هر دو درست است):

```kotlin
enum class StockFilter(val serverValue: String?) {
    ALL(null),
    LOW("low"),
    OUT("out"),
}

enum class ProductSort(val serverValue: String?) {
    SERVER(null),            // پیش‌فرض سرور: relevance با q، وگرنه جدیدترین
    NAME("name"),            // نام: الفبا
    STOCK_DESC("stock-desc"),// بیشترین موجودی
    STOCK_ASC("stock-asc"),  // کمترین موجودی
    PRICE_DESC("price-desc"),// گران‌ترین
    PRICE_ASC("price-asc"),  // ارزان‌ترین
}

data class ProductFilterState(
    val stock: StockFilter = StockFilter.ALL,
    val brandId: String? = null,        // شناسه از bootstrap، نه نام برند
    val locationId: String? = null,     // شناسه قفسه/سبد/انبار، نه نام
    val nameQuery: String = "",         // جدا از q اصلی سرچ
    val minPriceRial: String = "",      // فقط ارقام
    val maxPriceRial: String = "",
    val sort: ProductSort = ProductSort.SERVER,
)
```

## ۷. رفتار UI و جریان داده

1. دکمهٔ «فیلتر» دیالوگ را باز می‌کند: سگمنت موجودی (همه/کم‌موجودی/
   ناموجود)، انتخاب برند (لیست bootstrap با نام برای نمایش، مقدار ارسالی
   فقط `id`)، انتخاب درخت مکان (انبار ← قفسه ← سبد؛ مقدار ارسالی فقط
   `id` گره انتخاب‌شده)، فیلد «نام محصول»، دو فیلد قیمت (ریال)، و لیست
   تکی مرتب‌سازی. دکمه‌های «پاک کردن» (برگرداندن پیش‌فرض‌ها) و «اعمال».
2. با «اعمال»: لیست را روی `page=1` ریست کنید و با ترکیب
   `q` فعلی + همهٔ پارامترهای فیلتر از سرور بگیرید. **مرجع نهایی سرور
   است**؛ فیلتر محلی (اگر برای سرعت دارید) فقط تا آماده‌شدن پاسخ سرور
   نگهش دارید و بعد با نتیجهٔ سرور جایگزین کنید. به‌خصوص مرتب‌سازی
   قیمت/موجودی را محلی و نهایی نکنید — ترتیب سراسری و `total` مال سرور
   است.
3. پیجینیشن (صفحهٔ بعد) باید با **همان snapshot فیلتر** ادامه یابد؛
   `meta.total`/`totalPages` همیشه مال نتایج فیلترشده است.
4. روی هر قلم، جای محصول را از `location.name` و `basket?.name` نشان
   دهید (مثلاً «قفسه A۱ · سبد B۲»؛ اگر سبد null بود فقط قفسه؛ اگر
   `location` خالی ولی سبد بود، قفسه از `basket.parent?.name`). برای
   «قلم مرتبط با فیلتر فعلی» از `matchedItems` استفاده کنید (بند ۵)، نه
   از اولین قلم `items`.
5. `nameQuery` کنار `q` اصلی است، نه جایگزینش: مثلاً سرچ «لنت» +
   نام شامل «جلو».

## ۸. نبایدها

- `inStock=false` معادل ناموجود نیست و سرور هم چنین معنایی به آن
  نمی‌دهد؛ برای «ناموجودها» حتماً `stock=out` بفرستید.
- برند و قفسه را با **نام** نفرستید؛ همیشه `id`.
- قیمت‌ها را به `Double`/`Float` تبدیل نکنید (رشتهٔ ریال می‌مانند).
- برای این قابلیت به endpoint دیگری (`/products` یا `/inventory/items`)
  سوئیچ نکنید؛ دسترسی `seller` آن‌ها را ندارد.
- وقتی فیلتری فعال است، ترتیب یا تعداد را از کش محلی حدس نزنید؛
  `meta.total` سرور مرجع است.
- `matchedItems[0]` را قلم فیلترشده فرض نکنید وقتی خالی است؛ و برعکس،
  `items[0]` را هم قلم مرتبط با فیلتر فرض نکنید وقتی `matchedItems`
  پر است.

## ۹. چک‌لیست تست دستی پذیرش

- [ ] بدون هیچ پارامتر جدیدی، نتیجه و فیلدهای قبلی مثل نسخهٔ قبل است
      (فیلدهای additive جدید nullable‌اند و اپ قدیمی آن‌ها را نادیده
      می‌گیرد).
- [ ] `stock=out` فقط محصولات بدون هیچ قلم فعالِ دارای موجودی را می‌آورد
      (محصول با یک قلم صفر و یک قلم >۰ ناموجود نیست).
- [ ] `stock=low` محصول با `quantity=0` یا `minStock=null` را نمی‌آورد؛
      `quantity == minStock` می‌آید.
- [ ] فیلتر قفسه، اقلام سبدهای همان قفسه را هم می‌آورد؛ فیلتر سبد فقط
      همان سبد؛ فیلتر انبار همهٔ زیردسته‌ها.
- [ ] `brandId` با شناسهٔ واقعی برند کار می‌کند و ترکیب چند قلمِ برندهای
      مختلف درست است.
- [ ] بازهٔ قیمت شامل مرزهای برابر است؛ محصول بدون قیمت با کران فعال
      حذف می‌شود؛ `minPrice > maxPrice` پیام ۴۰۰ بالا را نشان می‌دهد.
- [ ] `price-asc` و `price-desc` در هر دو جهت بی‌قیمت را آخر می‌گذارند و
      ترتیب صفحهٔ دوم ادامهٔ ترتیب سراسری است (نه شروع دوباره).
- [ ] `stock-asc/desc` روی صفحهٔ دوم هم سراسری می‌ماند.
- [ ] `q` + `sort=price-asc`: ارزان‌ترین اول است حتی اگر مرتبط‌ترین
      نباشد.
- [ ] غلط تایپی در `q` (مثل «دستگره») مثل قبل fallback دارد.
- [ ] تغییر فیلتر، لیست را از صفحهٔ ۱ تازه می‌کند؛ پیجینیشن بعدی همان
      فیلتر را نگه می‌دارد.
- [ ] روی قلم‌ها نام قفسه/سبد از `location`/`basket` نمایش داده می‌شود.
- [ ] `locationId` نامعتبر (غیر UUID) پیام ۴۰۰ «پارامتر locationId باید یک
      UUID معتبر باشد» می‌دهد و کرش نمی‌کند.
- [ ] `nameQuery=!!!` لیست خالی می‌دهد (نه کل کاتالوگ).
- [ ] با فیلتر برند+قفسه+low، نمایش قلم مرتبط از `matchedItems` می‌آید،
      نه از `items[0]`؛ و با بازهٔ قیمت، `matchedItems` به‌خاطر قیمت تنگ
      نمی‌شود.
- [ ] محصولی که قلم کم‌موجودی‌اش برند/قفسهٔ دیگری است با
      `brandId+locationId+stock=low` وارد نتیجه نمی‌شود (low روی همان قلم
      scoped است و `matchedItems` خالی نمی‌ماند).
- [ ] ورود با هر سه نقش seller/warehouse/accountant برای سرچ فیلتردار
      کار می‌کند.

## ۱۰. مثال درخواست

```bash
TOKEN="<access-token>"

curl -s "$BASE/mobile/products/search?stock=low&locationId=<shelf-uuid>&sort=price-asc&page=1&pageSize=24" \
  -H "Authorization: Bearer $TOKEN"

curl -s "$BASE/mobile/products/search?q=سمند&nameQuery=دستگیره&minPrice=100000&maxPrice=900000&brandId=<brand-uuid>&inStock=true" \
  -H "Authorization: Bearer $TOKEN"
```

(در مثال‌ها `BASE=https://api.salimvand.ir/api/v1` است.)
