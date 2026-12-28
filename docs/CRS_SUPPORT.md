# Koordinat sistemi (CRS) desteği

Hangi kodların desteklendiği, aralarındaki dönüşümlerin doğruluğu, nelerin
desteklenmediği ve nedeni. Adlar ve parametreler EPSG veri setinin v13.102
sürümündendir. Bu belge 1.2.0'dan sonraki kodu anlatır; ölçümler 28 Aralık
2026'da yapıldı. Kütüphanenin sertifikası veya resmî onayı yoktur.

## Hangi fonksiyon hangi kodu alır?

| Fonksiyon (JavaScript / Java) | Kodlar |
|---|---|
| `transformCrs` / `CrsTransformer.transform(kaynak, hedef, x, y)` | WGS 84, iki boyutlu: 4326, 3857, 326xx, 327xx, 5041, 5042 |
| `transformPoint` / `CrsTransformer.transform(CrsPoint, hedef)` | Yukarıdakiler ve üç boyutlu 4979, 4978 |
| `transformTurkiyePoint` / `TurkiyeCrs.transform` | TUREF, ED50 ve WGS 84'ün 4326, 4979, 4978 kodları; yalnız Türkiye içinde |

JavaScript'te noktada sayı olan `zone` veya `boolean` olan `north` varsa kodunkiyle aynı
olmalıdır ([kural](../packages/core-js/README.md#koordinat-sistemleri-arasında-dönüşüm)).

Başka bir kod `UNSUPPORTED_CRS` verir. Kodların adı, eksen sırası, birimi, datumu
ve kullanım alanı: `getCrs`, `getTurkiyeCrs`; Java'da `CrsTransformer.describe`,
`TurkiyeCrs.describe`.

## WGS 84

| EPSG | Ad | Alanlar | Kabul edilen alan |
|---|---|---|---|
| 4326 | WGS 84 | `latitude`, `longitude` | ±90°, ±180° |
| 4979 | WGS 84 (yükseklikli) | `latitude`, `longitude`, `height` | ±90°, ±180° |
| 4978 | WGS 84 (yer merkezli, ECEF) | `x`, `y`, `z` | sınır yok |
| 3857 | WGS 84 / Pseudo-Mercator | `easting`, `northing` | ±85,0511287798066° enlem |
| 32601–32660 | WGS 84 / UTM zone 1N–60N | `easting`, `northing` | 80°G–84°K ve zonun gridi: doğu 0–1.000 km, kuzey 0–10.000 km |
| 32701–32760 | WGS 84 / UTM zone 1S–60S | `easting`, `northing` | aynı |
| 5041, 5042 | WGS 84 / UPS North, South (E,N) | `easting`, `northing` | kutba 30° (60° enlemine) kadar |

Yükseklik her yerde elipsoit yüksekliğidir. Üç boyuttan iki boyuta geçerken
atılır; iki boyuttan üç boyuta geçiş reddedilir.

## Türkiye modülü

| Tür | TUREF (GRS 80) | ED50 (International 1924) | Alanlar |
|---|---|---|---|
| Yer merkezli | 5250 | — | `x`, `y`, `z` |
| Enlem, boylam, yükseklik | 5251 | — | `latitude`, `longitude`, `height` |
| Enlem, boylam | 5252 | 4230 | `latitude`, `longitude` |
| TM27, TM30 … TM45 | 5253–5259 | 2319–2325 | `northing`, `easting` |
| 3° dilim 9, 10 … 15 | 5269–5275 | 2206–2212 | `northing`, `easting` |
| UTM 35N–38N | kodu yoktur | 23035–23038 | `easting`, `northing` |

Projeksiyonların hepsi transverse Mercator'dür:

| Projeksiyon | Merkez meridyenleri | Ölçek | Sağa değerin başlangıcı |
|---|---|---:|---|
| TM27–TM45 | 27°, 30° … 45° | 1 | 500.000 m |
| 3° dilim 9–15 | 27°, 30° … 45° | 1 | dilim numarası + 500.000 m (dilim 11: 11.500.000) |
| UTM 35–38 | 27°, 33°, 39°, 45° | 0,9996 | 500.000 m |

- **Eksen sırası.** EPSG, TM ve 3° dilim kodlarında önce kuzeyi (yukarı değer,
  Türkiye'de X), sonra doğuyu (sağa değer, Y) yazar; `axes` bu sırayı gösterir.
  JavaScript değerleri adıyla alır. Java'da `CrsPoint.projected(kod, doğu, kuzey)`
  her kodda önce doğuyu, sonra kuzeyi alır; TM ve 3° dilim kodlarında da böyledir.
- **Alan.** Nokta 34,2–43,45° K ve 25,62–44,83° D arasında olmalıdır. Bu, EPSG'nin
  TUREF için verdiği dikdörtgendir; deniz ve komşu ülkelerin yakın yerleri de
  içindedir. Sınırda yuvarlama için 1e-8° (yaklaşık 1 mm) pay vardır. TM ve UTM
  kodları bütün bu alanda kullanılabilir. 3° dilim kodlarında (5269–5275,
  2206–2212) nokta ayrıca dilimin orta boylamından en çok 500 km uzakta olmalıdır;
  değilse `OUTSIDE_CRS_DOMAIN` verir. 39° K, 33,5° D noktası EPSG:5253'te yazılır,
  EPSG:5269'da reddedilir.

## Dönüşümler ve doğrulukları

| Nereden nereye | EPSG işlemi | Doğruluk |
|---|---|---|
| Aynı datum içinde | datum değişmez | Hesap hatası nanometre düzeyindedir ([tablo](../packages/core-js/README.md#doğruluk)) |
| TUREF ↔ WGS 84 | 5261, sıfır kayma | **1 m.** Sonuçta `operation: "EPSG:5261"`, `accuracyMetres: 1` yazar |
| ED50 ↔ TUREF veya WGS 84 | yok | `UNSUPPORTED_CRS` |

5261'de enlem, boylam ve yükseklik olduğu gibi kopyalanır; 5250 ile 4978 arasında
x, y, z kopyalanır. x, y, z ile öbür biçimler arasındaki geçiş, x, y, z'nin ait
olduğu datumun elipsoidiyle yapılır. PROJ 9.9.0 5250 → 4979 ve 4978 → 5251'de
hedefin elipsoidini kullanır; Ankara'daki örnekte yükseklik farkı 0,04 mm'dir.

`accuracyMetres` yalnız o çağrıdaki datum geçişini anlatır. Önceki dönüşümlerin
ve girdideki ölçümün hatasını içermez.

## Desteklenmeyenler ve nedenleri

| Ne | Neden |
|---|---|
| ED50 → WGS 84 veya TUREF | Yayımlanmış kayma (EPSG:1784) Türkiye'de 2 m doğruluktadır. Kendiliğinden uygulanırsa sonuç olduğundan kesin görünür; bilerek seçilmesi gerekir |
| TUREF / UTM | EPSG kodu yoktur. 32635–32638 WGS 84'tür; TUREF değeri bu kodlarla etiketlenmez |
| TUREF / LAEA Europe (5636), TUREF / LCC Europe (5637) ve öbür ED50 projeksiyonları (örneğin 23028–23034) | İlk ikisi başka projeksiyon türüdür; öbürleri Türkiye dışı içindir |
| Jeoit modelleri (EGM96, EGM2008, TG-20) ve deniz seviyesinden yükseklik | Izgara veri dosyası gerekir. Kütüphane veri dosyası taşımaz ve eksik veriyle yaklaşık sonuç üretmez |
| Epoch, hız modeli, zamana bağlı dönüşüm, ITRF çerçeveleri | Hız modeli gerekir. EPSG:5261 bu hareketi yok sayan bir yaklaşımdır; 1 m doğruluk bu yaklaşım içindir |
| Izgara tabanlı datum dönüşümü | Kurumun ızgara dosyası gerekir |
| WKT okuma ve yazma | Kütüphane sabit bir kod listesiyle çalışır; genel bir CRS motoru değildir. WKT için PROJ kullanın |
| CCG, GK, GEOREFS ve GEOREFD adlı yazımlar | Elimizde yayımlanmış tanımları yoktur. Tahminle uygulanmaz |
| Toplu dönüşüm fonksiyonu | Döngü aynı sonucu verir: `noktalar.map((n) => transformPoint(n, hedef))`. Bir milyon nokta JavaScript'te 0,2–0,5 s sürer; ayrı bir fonksiyon bunu nokta başına en çok 0,2 µs kısaltırdı |

## Özelliklerin sınıflandırılması

Sınıflar: gerekli, yüksek fayda, opsiyonel, gereksiz, mimariye uygun değil,
harici veri gerektiriyor. "Var" yazan her özellik iki dilde de vardır; TypeScript
tipleri yalnız JavaScript içindir.

| Özellik | Sınıf | Durum |
|---|---|---|
| Çözünürlüğün taşınması | Gerekli | Var: `sourceCellMetres`, `mgrsFinerThanSource` |
| TypeScript tipleri | Gerekli | Var |
| EPSG:4978, EPSG:4979 | Yüksek fayda | Var: `transformPoint` |
| Elipsoit yüksekliği | Yüksek fayda | Var: 4979, 5251, ECEF, yerel çerçeve |
| CRS bilgisi (metadata) | Yüksek fayda | Var: `getCrs`, `getTurkiyeCrs` |
| Meridyen yakınsaması, nokta ölçeği | Yüksek fayda | Var: `gridFactors`, yalnız WGS 84 UTM ve UPS için |
| ENU, NED, yerel kartezyen koordinat | Yüksek fayda | Var: `createLocalFrame` |
| TUREF | Opsiyonel | Var, ayrı modülde |
| ED50 | Opsiyonel | Koordinatları var, ayrı modülde; başka datuma geçiş yok |
| Türkiye 3° TM projeksiyonları | Opsiyonel | Var, ayrı modülde |
| Türkiye 6° UTM projeksiyonları | Opsiyonel | ED50 ve WGS 84 için var; TUREF / UTM'nin kodu yok |
| Kesin askerî ve ölçme birimleri (NATO milyemi, veri mili, kulaç, ABD ölçme ayağı) | Opsiyonel | Var: `convertUnits` |
| Helmert, 7 parametre | Opsiyonel | Yok. Türkiye için aday EPSG:1784'tür (2 m); proje sahibinin kararını bekliyor |
| Helmert, 3 parametre | Opsiyonel | Yok. ED50'nin yaygın 3 parametreli kaymalarından EPSG:1133 (10 m) Türkiye'yi kapsamaz; EPSG:1075 (10 m) Türkiye'de yalnız Karadeniz açıklarını kapsar ve EPSG onun yerine 1784'ü koymuştur |
| ETRS89 | Opsiyonel | Yok. Türkiye'de TUREF kullanılır |
| Koordinat belirsizliği | Opsiyonel | Kısmen: datum geçişinde `accuracyMetres`, geodezikte `bearingUncertaintyDegrees`. Ölçüm hatası taşınmaz |
| Toplu dönüşüm | Gereksiz | Yok |
| 1 m'den ince MGRS | Gereksiz | Yok. MGRS en çok 5+5 basamaktır; daha ince değer için UTM kullanın |
| WKT | Mimariye uygun değil | Yok |
| ITRF, zamana bağlı Helmert, koordinat epoch'u | Harici veri gerektiriyor | Yok |
| Izgara tabanlı datum dönüşümü | Harici veri gerektiriyor | Yok |
| Ortometrik yükseklik, jeoit ondülasyonu, EGM96, EGM2008, TG-20 | Harici veri gerektiriyor | Yok; gerekirse ayrı ve isteğe bağlı bir paket olur |
