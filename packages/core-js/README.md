# @omcoskun/convert-tools

Çalışma zamanı bağımlılığı olmayan kesin uzunluk ve açı dönüşümü, koordinat
biçimleri (DD, DMS, DDM, NMEA 0183, UTM/UPS, MGRS, GARS, GEOREF), EPSG
dönüşümleri, yerel çerçeve (ENU, NED) ve WGS 84 geodezi çekirdeği. Java eşi `packages/core-java` aynı
algoritmaları kullanır; iki çekirdek de `contracts/` altındaki aynı dosyaları
geçer. Bu belgede adı geçen `docs/` ve `contracts/` dosyaları
[depodadır](https://github.com/omcoskun/convert-tools), npm paketinde yoktur.

## Kurulum

Paketler GitHub Packages'ta yayımlanır. Kurmak için `read:packages` yetkili
bir classic kişisel erişim token'ı (PAT) gerekir; repo gizli yapıldıktan sonra
repoya erişim de gerekir. Paketler şu an herkese açıktır; kütüphane gizli
yapılınca paketler gizli olarak yeniden yayımlanacak.

**npm.** Projenin `.npmrc` dosyasına paketin nereden geleceğini, kendi
`~/.npmrc` dosyanıza token'ı, `ghp_X…` yerine kendi token'ınızı işaretsiz
yazarak ekleyin (token hiçbir zaman repoya girmez):

```text
# proje/.npmrc
@omcoskun:registry=https://npm.pkg.github.com

# ~/.npmrc
//npm.pkg.github.com/:_authToken=ghp_XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX
```

```bash
npm install @omcoskun/convert-tools
```

**GitHub erişimi olmadan.** Her sürümün GitHub Release'ında
`omcoskun-convert-tools-<sürüm>.tgz` ve `convert-tools-<sürüm>.jar` dosyaları
vardır. Tarball `npm install ./omcoskun-convert-tools-1.2.0.tgz` ile kurulur;
jar classpath'e eklenir. İkisi de hesap ve ağ gerektirmez.

**Sürüm.** Bu belge 1.2.0'dan sonraki kodu anlatır. 1.2.0'da şunlar yoktur:
`transformPoint`, `fromUtmText`, `gridFactors`, `createLocalFrame`, `getCrs`, `isSupportedCrs`,
`SUPPORTED_CRS_CODES`, `/turkiye` alt yolu, [adlı nokta](#adlı-nokta), açı
birimleri, `us-survey-foot`, `fathom`, `data-mile` ve TypeScript tipleri.
1.2.0'da `fromUtmUps` yalnız `N` ve `S` alır ve iki anlama uyan `S`'yi hata vermeden
güney okur; `utmUps` güneyi `21S` diye yazar.

## Kullanım

```js
// ESM
import { convertLength } from "@omcoskun/convert-tools/length";
import { encodeMgrs, decodeMgrs, inverseGeodesic } from "@omcoskun/convert-tools/geodesy";

// CommonJS
const { convertLength } = require("@omcoskun/convert-tools/length");
```

```js
const nm = convertLength("1", "nautical-mile", "metre");
nm.exactValue;            // { numerator: "1852", denominator: "1" } — zincirleme için
nm.value;                 // "1852" — yalnız gösterim için, HALF_UP yuvarlanmış

encodeMgrs(39.933365, 32.859742);   // "36SVK8801520370"
decodeMgrs("36SVK8801520370");      // karenin merkezi + zone, easting, northing, cellMetres
```

UTM/UPS değerinden MGRS, enlem/boylama uğramadan yazılır; girilen metrenin
haneleri korunur (zon 0 = UPS):

```js
import { coordinateResults, encodeMgrsFromUtmUps, fromUtmUps } from "@omcoskun/convert-tools/geodesy";

encodeMgrsFromUtmUps(35, true, 491359, 3990835);                // "35SMV9135990835"
coordinateResults(fromUtmUps(35, "N", 491359, 3990835)).mgrs;   // "35 S MV 91359 90835"
```

Haritadaki veya GPS alıcısındaki bant harfli yazım:

```js
import { fromUtmBand } from "@omcoskun/convert-tools/geodesy";

fromUtmBand(36, "S", 500000, 4420370);      // 39.9334° K; güney için fromUtmUps(36, "south", …)
```

Tek parça UTM metni; `utmUps` çıktısını da geri okur:

```js
import { fromUtmText } from "@omcoskun/convert-tools/geodesy";

fromUtmText("36N 304024 4085894");          // 36.8987° K, 30.8005° D
fromUtmText("36N  304024.000 E  4085894.000 N");   // aynı nokta
fromUtmText("36S 304024 4085894");          // AMBIGUOUS_HEMISPHERE: S bandı mı, güney mi?
```

NMEA 0183 konum alanları (`ddmm.mmmm` + N/S, `dddmm.mmmm` + E/W):

```js
import { formatNmea, parseNmea, fromNmea } from "@omcoskun/convert-tools/geodesy";

formatNmea(39.933365, "latitude");          // "3956.0019N"
formatNmea(32.859742, "longitude", 4);      // "03251.5845E"
parseNmea("3956.0019N", "latitude");        // 39.933365
parseNmea("3956.0019,N", "latitude");       // virgülle ayrılmış iki NMEA alanı da kabul edilir
fromNmea("3956.0019N", "03251.5845E");      // { latitude, longitude, sourceKind: "point" }
```

`formatNmea` basamak sayısı 0–9 arasındadır ve `formatDdm` ile aynı
`encodeParts` yuvarlamasını kullanır; `parseNmea` enlemde tam iki, boylamda
tam üç derece hanesi ister, işareti ve yanlış yarım küre harfini
`INVALID_ANGLE` ile reddeder.

Genel alt yollar ([bütün fonksiyonların listesi](#bütün-fonksiyonlar) sondadır):

| Alt yol | İçerik |
|---|---|
| `@omcoskun/convert-tools` | `/turkiye` dışında hepsi |
| `@omcoskun/convert-tools/length` | uzunluk ve açı dönüşümü, kesin rasyonel aritmetik |
| `@omcoskun/convert-tools/units` | `length` ile aynı (geçiş uyumluluğu için korunur) |
| `@omcoskun/convert-tools/geodesy` | koordinat biçimleri, EPSG, yakınsama ve ölçek, yerel çerçeve, geodezik |
| `@omcoskun/convert-tools/turkiye` | TUREF ve ED50 koordinat sistemleri |

`import` koşulu `src/` altındaki ESM kaynağını, `require` koşulu
`dist/cjs/` altındaki CommonJS kopyasını yükler. CommonJS kopyası Babel ile
yalnız modül sözdizimi dönüştürülerek üretilir; BigInt ve diğer sözdizimi
aşağı çevrilmez.

## Birimler

| Kategori | Birimler |
|---|---|
| `length` | `millimetre`, `centimetre`, `metre`, `kilometre`, `inch`, `foot`, `yard`, `mile`, `nautical-mile`, `us-survey-foot` (1200/3937 m), `fathom` (kulaç, 1,8288 m), `data-mile` (1828,8 m) |
| `angle` | `degree`, `arcminute`, `arcsecond`, `nato-mil` (tam tur 6400), `gon` (tam tur 400), `turn` |

```js
import { convertToAll, convertUnits } from "@omcoskun/convert-tools/units";

convertUnits("45", "angle", "degree", "nato-mil").value;             // "800"
convertUnits("1", "angle", "nato-mil", "degree").value;              // "0.05625"
convertUnits("1000", "length", "us-survey-foot", "metre", 6).value;  // "304.80061"
convertToAll("1", "length", "fathom").length;                        // 11: öbür bütün birimler
```

Her oran tam kesirdir. Radyan bu yüzden yoktur: derece karşılığı irrasyoneldir.
NATO milyemi miliradyan değildir (tam tur 6283,19 miliradyandır).
`exactMetres` uzunluk dışında `null`'dır.

## Adlı nokta

`encodeMgrs(enlem, boylam)` önce enlemi, `encodeGars(boylam, enlem)` ve
`encodeGeoref(boylam, enlem)` önce boylamı alır. Türkiye'de iki sayı yer
değiştirse de geçerli bir koordinat çıkar ve hata oluşmaz. Sırayı düşünmemek
için bu fonksiyonlara tek bir nesne verin:

```js
import {
  encodeGars, encodeGeoref, encodeMgrs, fromUtmUps, geodeticToEcef, utmUpsForward,
} from "@omcoskun/convert-tools/geodesy";

const ankara = { latitude: 39.933365, longitude: 32.859742 };

encodeMgrs(ankara);         // "36SVK8801520370"
encodeMgrs(ankara, 3);      // "36SVK880203"; ikinci değer hassasiyettir
encodeGars(ankara);         // "426LV22"
encodeGeoref(ankara);       // "QJCK51585600"
utmUpsForward(ankara);      // { zone: 36, north: true, easting: 488015.987…, northing: 4420370.843… }
geodeticToEcef({ ...ankara, height: 938.25 });   // yükseklik yazılmazsa 0

encodeMgrs(fromUtmUps(36, "N", 500000, 4420370));   // "36SWK0000020370"
encodeMgrs({ ...ankara, crs: "EPSG:4230" });        // UNSUPPORTED_CRS: nokta ED50'dir
```

`fromUtmUps`, `fromUtmBand`, `fromUtmText`, `fromMgrs` ve `decodeMgrs` sonucunu olduğu gibi
verin: kod, nesnenin taşıdığı metrelerden yazılır. Yalnız enlem ve boylamı
aktarılırsa komşu kare çıkabilir. Yukarıdaki örnek `36SWK0000020369` olur;
`encodeMgrs(decodeMgrs("36SVK82"), 2)` `36SVK8525` verir, yalnız enlem ve
boylamla `36SVK8424`.

Noktada `crs` yazılıysa EPSG:4326 veya EPSG:4979 olmalıdır, değilse
`UNSUPPORTED_CRS` verir. `coordinateResults`, `gridFactors` ve
`createLocalFrame` de buna bakar; geodezik fonksiyonları
[bakmaz](../../docs/KNOWN_LIMITATIONS.md#kütüphanenin-fark-edemediği-girdi-hataları).

`latitude` veya `longitude` eksikse ya da nesneden sonra fazladan değer varsa
(`encodeGars(ankara, 32)`) sonuç `INVALID_ARGUMENT`'tır. Bu yüzden
`noktalar.map(encodeGars)` yerine `noktalar.map((nokta) => encodeGars(nokta))`
yazın.

## Koordinat sistemleri arasında dönüşüm

`transformPoint` koordinatları adlarıyla alır ve verir. Sonuç aynı biçimdedir,
yeniden girdi olarak kullanılabilir:

```js
import { getCrs, isSupportedCrs, SUPPORTED_CRS_CODES, transformPoint } from "@omcoskun/convert-tools/geodesy";

transformPoint({ crs: "EPSG:4326", latitude: 39.933365, longitude: 32.859742 }, "EPSG:32636");
// { crs: "EPSG:32636", easting: 488015.98778223846, northing: 4420370.843637543 }

transformPoint({ crs: "EPSG:4979", latitude: 39.933365, longitude: 32.859742, height: 938.25 }, "EPSG:4978");
// { crs: "EPSG:4978", x: 4114477.257703843, y: 2657675.675788284, z: 4072917.295754749 }
```

| Tür (`kind`) | Kodlar | Alanlar |
|---|---|---|
| `geographic` | 4326 | `latitude`, `longitude` |
| `geographic3D` | 4979 | `latitude`, `longitude`, `height` (elipsoit yüksekliği) |
| `geocentric` | 4978 (ECEF) | `x`, `y`, `z` |
| `projected` | 3857, 326xx, 327xx, 5041, 5042 | `easting`, `northing` |

- Türün bütün alanları yazılmalıdır; başka türün alanı `INVALID_ARGUMENT` verir.
  Örneğin EPSG:4326 noktasındaki `height` sessizce atılmaz.
- Sayı olan `zone` ve `boolean` olan `north` koda uymalıdır; değilse
  `INVALID_ARGUMENT` verir. Örneğin `utmUpsForward` 29,9° D için zon 35 verir;
  sonucu `EPSG:32636` ile etiketlemek noktayı 6° doğuya taşırdı. UTM ve UPS
  olmayan EPSG:3857 bu iki alanı hiç kabul etmez.
- Üç boyuttan iki boyuta geçerken yükseklik atılır. Nokta elipsoidin 100 km'den
  fazla altındaysa `OUTSIDE_CRS_DOMAIN` verir: kilometre yazılmış ECEF değerleri
  ve konumu olmayan alıcının `0, 0, 0`'ı böyledir. İki boyuttan üç boyuta geçiş
  reddedilir, çünkü noktanın yüksekliği yoktur; 0 demek istiyorsanız EPSG:4979
  ile `height: 0` yazın.
- Eski `transformCrs(kaynak, hedef, x, y)` değişmedi. EPSG:4326 için x boylamdır;
  EPSG:4978 ve EPSG:4979'u almaz.

Desteklenen sistemlerin listesi ve EPSG'deki (v13.102) bilgileri:

```js
SUPPORTED_CRS_CODES.length;      // 126
isSupportedCrs("EPSG:4230");     // false; hiçbir değerde hata fırlatmaz
getCrs("EPSG:32636");
// { code: "EPSG:32636", name: "WGS 84 / UTM zone 36N", kind: "projected",
//   axes: ["easting", "northing"], unit: "metre",
//   datum: "World Geodetic System 1984 ensemble",
//   areaOfUse: { west: 30, south: 0, east: 36, north: 84 } }
```

`areaOfUse` EPSG'nin önerdiği alandır; dönüşümler kendi sınırlarını uygular.

### Türkiye: TUREF ve ED50

Ayrı alt yoldadır; bu kodları `transformPoint` ve `transformCrs` kabul etmez.
Nokta biçimi `transformPoint` ile aynıdır:

```js
import { getTurkiyeCrs, transformTurkiyePoint, TURKIYE_CRS_CODES } from "@omcoskun/convert-tools/turkiye";

const tm33 = transformTurkiyePoint(
  { crs: "EPSG:4326", latitude: 39.933365, longitude: 32.859742 }, "EPSG:5255");
// { crs: "EPSG:5255", northing: 4422139.699…, easting: 488011.192…,
//   operation: "EPSG:5261", accuracyMetres: 1 }

transformTurkiyePoint(tm33, "EPSG:5271");
// { crs: "EPSG:5271", northing: 4422139.699…, easting: 11488011.192…,
//   operation: null, accuracyMetres: 0 }

getTurkiyeCrs("EPSG:5255").name;   // "TUREF / TM33"
TURKIYE_CRS_CODES.length;          // 39
```

| Datum | Kodlar |
|---|---|
| TUREF | 5250 (x, y, z), 5251 (yükseklikli), 5252, 5253–5259 (TM27–TM45), 5269–5275 (3° dilim 9–15) |
| ED50 | 4230, 2319–2325 (TM27–TM45), 2206–2212 (3° dilim 9–15), 23035–23038 (UTM) |
| WGS 84 | 4326, 4979, 4978 |

- **TUREF ile WGS 84 eşit sayılır** (EPSG:5261). Bu kabulün doğruluğu 1 m'dir;
  sonuçta `operation` ve `accuracyMetres` olarak yazar. Aynı datum içinde
  `operation` `null`, `accuracyMetres` 0'dır. İki alan yalnız o çağrıyı anlatır:
  yukarıdaki ikinci sonuç da WGS 84'ten geldiği için 1 m doğruluktadır. Art arda
  dönüşümlerde en büyük `accuracyMetres` değerini kendiniz saklayın.
- **ED50 başka datuma çevrilmez**, `UNSUPPORTED_CRS` verir. Nedeni ve öbür
  desteklenmeyenler: [CRS desteği](../../docs/CRS_SUPPORT.md).
- Nokta 34,2–43,45° K ve 25,62–44,83° D arasında olmalıdır; değilse
  `OUTSIDE_CRS_DOMAIN`.
- `zone` ve `north` kuralı `transformPoint`'teki gibidir. TM ve 3° dilim kodları
  bu alanları hiç kabul etmez; dilim numarasını `zone: 11` diye yazmayın.
- 3° dilimlerin sağa değeri dilim numarasıyla başlar (`11488011`: dilim 11).
  Başka numara ve dilimin orta boylamından 500 km'den uzak nokta
  `OUTSIDE_CRS_DOMAIN` verir. TM kodlarında (5253–5259, 2319–2325) numara yoktur;
  yanlış kod fark edilmez
  ([örnekler](../../docs/KNOWN_LIMITATIONS.md#kütüphanenin-fark-edemediği-girdi-hataları)).

## TypeScript

Tipler paketin içindedir, ek paket gerekmez. Birim kimlikleri ve hata kodları
sabit listedir; yanlış yazılan kimlik derlemede yakalanır:

```ts
import { convertLength, inverseGeodesic, type GeoPoint } from "@omcoskun/convert-tools";

convertLength("1", "metre", "foot");
// @ts-expect-error: birimin adı "metre"
convertLength("1", "meter", "foot");

const ankara: GeoPoint = { latitude: 39.933365, longitude: 32.859742 };
const line = inverseGeodesic(ankara, { latitude: 41.008238, longitude: 28.978359 });
if (line.azimuthDefined) {
  const bearing: number = line.initialBearingDegrees;   // aynı noktalarda null olurdu
}
```

`/length`, `/units`, `/geodesy` ve `/turkiye` alt yollarının tipleri için `moduleResolution`
ayarı `node16`, `nodenext` veya `bundler` olmalıdır.

`crs` alanına bakan fonksiyonların nokta tipi `Wgs84Point`'tir (`GeoPoint` ve
isteğe bağlı `crs`); yerel çerçevenin ECEF alan yöntemlerinde `EcefInput`'tur.

## Çalışma ortamı

- Node.js 20 veya üstü.
- Tarayıcılar: **Chrome 67, Firefox 68, Safari 14** ve üstü (BigInt'i
  destekleyen ilk sürümler). `test/browser-baseline.test.mjs`, `src/`
  içinde bu sürümlerden yeni sözdizimi (`??`, `?.`, sayı ayırıcıları, sınıf
  alanları, yeni RegExp bayrakları vb.) ve yerleşik fonksiyon
  (`Object.fromEntries`, `.flat()`, `.at()` vb.) kullanılmadığını denetler.

## Hatalar

Geçersiz girdi `ConvertToolsError` fırlatır; yerine `NaN` ya da en yakın geçerli
değer döndürülmez. Bilinen istisnalar (akıl dışı elipsoit eksenleri)
[bilinen sınırlardadır](../../docs/KNOWN_LIMITATIONS.md#hata-kodu-yerine-başka-sonuç-veren-girdiler).

```js
import { ConvertToolsError, decodeMgrs } from "@omcoskun/convert-tools/geodesy";

try {
  decodeMgrs("32NQQ7070975688");
} catch (error) {
  if (error.code === "MGRS_SQUARE_NOT_IN_BAND") {
    // kullanıcıya yerelleştirilmiş mesaj göster
  }
}
```

`code` sabittir ve Java çekirdeğinin `ConvertToolsException.code()` değeriyle
aynıdır; birkaç fonksiyonda `NaN` ve `Infinity` için iki dilin kodu
[ayrılır](../../docs/KNOWN_LIMITATIONS.md#hata-kodu-yerine-başka-sonuç-veren-girdiler).
Kodların listesi `ERROR_CODES` olarak dışa aktarılır, anlamları
`contracts/error-codes.json`'dadır. `message` geliştirici için İngilizce
metindir ve sürümler arasında değişebilir.

ESM ve CommonJS kopyaları aynı uygulamada birlikte yüklenirse iki ayrı
`ConvertToolsError` sınıfı olur; bu durumda `instanceof` yerine
`error.name === "ConvertToolsError"` ve `error.code` kullanın.

## Doğruluk

| Ne | Referans | En büyük fark |
|---|---|---:|
| UTM/UPS ileri ve ters | GeoConvert 2.7 | 4,7 nm |
| UTM, UPS ve ECEF (800 nokta) | PROJ 9.9.0 | 4,2 nm / 4,7 nm (ileri/ters) |
| MGRS kodlama (birebir metin) / kare merkezi | GeoConvert 2.7 | 0 / 3,2 nm |
| EPSG:326xx, 327xx, 5041, 5042 | GeoConvert, PolarStereographic | 3,3 nm |
| EPSG:3857 | tanım formülü (60 basamaklı aritmetik) | 4,2 nm |
| WGS 84 geodetik ↔ ECEF | CartConvert 2.7 | 7,5 nm (ileri/ters) |
| Yakınsama / ölçek (UTM ve UPS, 2.912 nokta) | GeoConvert, TransverseMercatorProj, ConicProj 2.7 | 5,1e-14° / 1,4e-15 |
| Yerel çerçeve, 1.000 km'ye kadar | CartConvert 2.7 | 2,6 nm / 3,5 nm (ileri/ters) |
| TUREF ve ED50 projeksiyonları | PROJ 9.9.0 | 3,4 nm / 3,3 nm (ileri/ters) |
| Geodezik ters (mesafe) / doğrudan (konum) | GeodSolve 2.7, GeodTest 500.000 satır | 1,1e-8 m / 1,0e-8 m |
| GARS, GEOREF (birebir metin) / hücre merkezi | GeographicLib | 0 / 2,8e-14° |

Geodezik satırı dışındaki sayılar `contracts/test-vectors` satırlarında
ölçülmüştür. Aşağıdakiler ise 28 Aralık 2026'da 1.2.0'dan sonraki kodla rastgele
noktalarda, 48 basamaklı aritmetiğe karşı bulundu. İki dilin büyük olanı yazılıdır.
**Bunlar ölçülen en büyük farklardır, üst sınır değildir:** daha çok nokta
denenirse biraz daha büyüğü çıkabilir.

| Ne | Aralık | Nokta | İleri | Ters |
|---|---|---:|---:|---:|
| UTM | noktanın zonu ve iki komşusu, gridin içi | 25.232 | 4,3 nm | 4,8 nm |
| UPS | 60° enleminden kutba | 48.000 | 2,0 nm | 1,7 nm |
| EPSG:3857 | ±85,0511287798066° içi | 48.000 | 4,7 nm | 3,8 nm |
| ECEF | yükseklik −6.300 … 2.000 km | 240.000 | 2,8 nm | 3,7 nm |
| ECEF | 2.000 … 36.000 km | 80.000 | 14,1 nm | 17,7 nm |
| ECEF | 36.000 … 100.000 km | 80.000 | 32,2 nm | 41,9 nm |
| Yerel çerçeve | 1.000 km'ye kadar | 50.000 | 3,3 nm | 4,3 nm |
| TUREF ve ED50 projeksiyonları | Türkiye modülünün alanı | 23.702 | 3,5 nm | 3,2 nm |

Projeksiyonlarda ters fark yeryüzündeki uzaklıktır. Aynı gün geodezikler 6. derece
seri yerine tam hassasiyetli `GeodSolve -E` ile karşılaştırıldı: ters mesafede
80.000 çizgide 18,6 nm, doğrudan konumda 66.877 çizgide 23,8 nm. EPSG:3857'nin tam
sınır enleminde Y 14 nm ayrılır.

Daha uzak noktalar, büyük basıklık ve kare çizgisindeki noktalar:
[bilinen sınırlar](../../docs/KNOWN_LIMITATIONS.md).

Transverse Mercator, Karney (2011) 6. derece Krüger serisidir. Ayrıntılar:
`docs/UTM_MGRS_VALIDATION.md`, `docs/GEODESIC_VALIDATION.md`,
`contracts/README.md`.

## Geodetik / ECEF

WGS 84 elipsoidi üzerinde geodetik enlem, boylam ve elipsoit yüksekliği ile
Earth-Centred Earth-Fixed (ECEF) kartezyen koordinatları arasında dönüşüm:

```js
import { geodeticToEcef, ecefToGeodetic } from "@omcoskun/convert-tools/geodesy";

geodeticToEcef(39.933365, 32.859742, 0);
// { x: 4113872.9253864344, y: 2657285.317742906, z: 4072315.036583756 }

ecefToGeodetic(4113872.9253864344, 2657285.317742906, 4072315.036583756);
// { latitude: 39.933365, longitude: 32.859742000000004, height: 0 }
```

İleri dönüşüm EPSG Guidance Note 7-2 §2.2.1'in kapalı formudur; 90° ve 180°
katlarında sinüs/kosinüs tam sıfırdır. Ters dönüşüm GeographicLib 2.7
`Geocentric::IntReverse` portudur (Vermeille 2011, Karney'nin merkez ve kutup
düzeltmeleriyle); sonuç |yükseklik| en küçük çözümdür. Girdiler derece ve
metredir; enlem ±90°, boylam ±180° dışında reddedilir, sonlu olmayan sayı
`INVALID_NUMBER` verir. ECEF'in tersinde X=Y=Z=0 merkezi kuzey kutbu ve
h = −b olarak döner (GeographicLib ile aynı).

## Yerel çerçeve: ENU ve NED

`createLocalFrame` bir başlangıç noktasına göre doğu, kuzey, yukarı (ENU) veya
kuzey, doğu, aşağı (NED) metrelerini verir:

```js
import { createLocalFrame } from "@omcoskun/convert-tools/geodesy";

const frame = createLocalFrame({ latitude: 39.933365, longitude: 32.859742, height: 938.25 });

frame.toEnu({ latitude: 40, longitude: 33, height: 1000 });
// { east: 11979.034…, north: 7409.322…, up: 46.204… }
frame.fromEnu({ east: 1000, north: 0, up: 0 });
// { latitude: 39.933364…, longitude: 32.871439…, height: 938.328… }
frame.toNed({ latitude: 40, longitude: 33, height: 1000 });
// { north: 7409.322…, east: 11979.034…, down: -46.204… }
```

- Öbür yöntemler: `fromNed`; ECEF ile çalışan `ecefToEnu`, `enuToEcef`,
  `ecefToNed`, `nedToEcef`. Hepsi tek nesne alır; `noktalar.map(frame.toEnu)`
  çalışır.
- Doğu-kuzey düzlemi düzdür, yeryüzü ise eğridir: başlangıçla aynı yükseklikteki
  bir nokta 1 km uzakta 8 cm, 100 km uzakta 785 m aşağıda çıkar.
- `height` elipsoit yüksekliğidir ve zorunludur; eksikse veya adı farklıysa
  (`altitude`) `INVALID_ARGUMENT` verir.
- `ecefToEnu` ve `ecefToNed`'e verilen nesnede `crs` yazılıysa EPSG:4978
  olmalıdır; TUREF'in x, y, z'si (EPSG:5250) `UNSUPPORTED_CRS` verir.

## Yakınsama ve ölçek

Harita (grid) kuzeyi ile gerçek kuzey arasındaki açı ve haritadaki uzunluğun
gerçek uzunluğa oranı:

```js
import { gridFactors } from "@omcoskun/convert-tools/geodesy";

gridFactors({ latitude: 39.933365, longitude: 32.859742 });
// { zone: 36, north: true, convergenceDegrees: -0.09003…, scale: 0.999601… }
gridFactors({ latitude: 39.9, longitude: 31.5 }, { zone: 35 });
// { zone: 35, north: true, convergenceDegrees: 2.89006…, scale: 1.001422… }
```

- **Grid açısı = gerçek açı − yakınsama.** Grid kuzeyi gerçek kuzeyin
  doğusundaysa yakınsama artıdır, batısındaysa eksidir.
- Yalnız WGS 84 UTM ve UPS içindir. TUREF ve ED50 gridlerinin yakınsamasını ve
  ölçeğini kütüphane vermez: 39,9° K, 31° D noktasında yakınsama UTM'de −1,28°,
  TM30'da +0,64°'dir. Manyetik sapma da yoktur.
- `zone` yazılmazsa noktanın standart zonu kullanılır; `0` UPS'tir. Nokta
  istenen zonun gridine düşmüyorsa `OUTSIDE_UTM_DOMAIN` veya
  `OUTSIDE_UPS_DOMAIN` verir.
- Kutupta yön, noktanın yazıldığı boylama bağlıdır.
- Uzunluk elipsoit yüzeyindedir. Yükseklik düzeltmesi yapılmaz.

## Geodezik çözücü

Ters ve doğrudan geodezik problemler Karney'nin algoritmasıyla
("Algorithms for geodesics", J. Geodesy 87:43–55, 2013; GeographicLib'in
`Geodesic` ve `GeodesicLine` sınıflarının 6. derece serisi) çözülür. Eski
yedek çözücüler kaldırılmıştır; tek çözücü budur. Sonuç etiketleri:

| Alan | Değer |
|---|---|
| `inverseGeodesic().solver` | `"karney-inverse"`; çakışık noktalarda `"identity"` |
| `inverseGeodesic().algorithm` | `"ellipsoidal"` |
| `directGeodesic().algorithm` | `"karney-direct"` |
| `iterations` | ters: Newton/bisection döngüsünün yaptığı boylam değerlendirmesi (kapalı form yollarında 0); doğrudan: 0 |
| `arcDegrees`, `reducedLengthMetres`, `geodesicScale12`, `geodesicScale21`, `areaSquareMetres` | ters ve doğrudan sonuçta a12 (°), m12 (m), M12, M21 ve S12 (m², geodezik ile ekvator arasındaki alan, GeographicLib tanımı); çakışık noktada ve sıfır mesafede 0, 0, 1, 1, 0; tam antipotta kuzey kutbu rotasının değerleri (a12 = 180, S12 = c²π). `sampleGeodesicPath` ve `measureGeodesicPolyline` segmentleri aynı alanları taşır |
| `bearingUncertaintyDegrees`, `areaUncertaintySquareMetres` | yalnız ters sonuçta (rota segmentleri dahil): azimutların ve S12'nin kesin değerden en fazla ne kadar uzak olabileceği, `max(1e-11°, 1e-7 m / \|m12\|)` (en çok 180°) ve `rad(azimut belirsizliği) · min(2 c², s12² / 2) + 1e-14 c²` (iki geodezik arasında kalan alan). Neredeyse antipodal noktalarda büyür; gösterimde anlamlı basamağı seçmek içindir. Azimut tanımsızken `null` |

`ambiguous`, `lat1 + lat2 == 0` tam olarak sağlandığında ve şu koşullardan
biri varsa `true` olur: iki nokta kutupsa, `|lon12|` tam olarak 180° ise veya
`f > 0` iken `|lon12|`, `lonCut = 180 (1 − f A3(eps) cos(beta1))` sınırını
1e-9°'den fazla aşıyorsa. `f < 0` için yalnız ilk iki koşul geçerlidir. Yakın
antipodal ama tek rotalı çiftler `false` döndürür. Tam antipodlarda rota
kuzey kutbu üzerinden alınır (ilk azimut 0°, son azimut 180°). `f < 0` iken
kutup rotası en kısa rota olmadığından, kutup çifti dışındaki tam antipodlarda
çözülen azimutlar döner.

`tolerance` ve `maxIterations` seçenekleri **kullanımdan kaldırılmıştır**:
geriye dönük uyumluluk için kabul edilir (ters problemde eskisi gibi
doğrulanır), çözücü tarafından yok sayılır. `f = 0` küre ve negatif `f`
(prolate) elipsoit desteklenir.

## Üç eksenli elipsoit

`X²/a² + Y²/b² + Z²/c² = 1` (a ≥ b ≥ c > 0) üzerinde geodezik, ayrı bir
modüldür; konumlar elipsoidal enlem β ve boylam ω (derece), azimut sabit-ω
çizgisinden saat yönünde, uzunluklar yarı eksenlerin biriminde:

```js
import { inverseTriaxialGeodesic, directTriaxialGeodesic } from "@omcoskun/convert-tools/geodesy";

const ellipsoid = { a: Math.SQRT2, b: 1, c: Math.SQRT1_2 };
inverseTriaxialGeodesic({ beta: 10, omega: 20 }, { beta: -30, omega: 100 }, { ellipsoid });
// { distance: 1.81831357413698…, initialAzimuthDegrees: 115.365…, finalAzimuthDegrees: 91.142…,
//   reducedLength: 0.842…, geodesicScale12: -0.973…, geodesicScale21: -0.091…, ambiguous: false }
directTriaxialGeodesic({ beta: 10, omega: 20 }, 45, 1.5, { ellipsoid });
```

Ters problem en kısa geodeziği döndürür; nokta çifti için aynı uzunlukta
birden çok en kısa jeodezik varsa (örneğin iki nokta da β = 0 elipsindeyken
düzlemden ayrılan bir çizgi ya da antipodal umbilikler) sonuçtaki `ambiguous`
alanı `true`'dur ve döndürülen yollardan yalnızca biridir; çakışık noktalarda
`false`'dur. GeographicLib'in eş uzunluktaki jeodezikler ve umbilik noktalardaki
azimut etiketi arasındaki seçimi uygulanır (bkz. doğrulama belgesi).
`triaxialToCartesian` ve `cartesianToTriaxial` koordinat dönüşümüdür. Jeodezik
çözücüler a/c ≤ 10 olan elipsoitleri ve en çok 20 000 integrasyon adımı (adım
0,4 c²/a) uzunluğundaki doğrudan hatları kabul eder; ötesi
`INPUT_LIMIT_EXCEEDED` verir. Yöntem ve doğrulama:
[docs/TRIAXIAL_VALIDATION.md](../../docs/TRIAXIAL_VALIDATION.md).

## Girdi kuralları

Yanlış okunan bir girdi, hesap hatasından çok daha büyük sapma üretir. Bu
yüzden belirsiz metin ve yanlış tür tahmin edilmez, hata koduyla reddedilir.
İki dil aynı metni aynı biçimde okur; kuralların tamamı satır satır
`contracts/angle-cases.csv`, `input-cases.csv` ve `error-cases.csv`
dosyalarındadır.

- **UTM'de S harfi.** `S` hem güney hem 32°–40° kuzeydeki enlem bandıdır.
  Haritadaki `36S 500000 4420370` yazımında banttır ve `fromUtmBand` ile okunur;
  nokta verilen bantta değilse (yaklaşık 1 m pay ile) `INVALID_BAND` verir.
  `fromUtmUps` yarım küre alır: `"north"` veya `"south"`. Kısaca `N` ve `S` de
  yazılabilir, ama sayılar S bandına da uyuyorsa tek `S` tahmin edilmez,
  `AMBIGUOUS_HEMISPHERE` verir. `utmUps` metni güneyi bu yüzden `21south` diye yazar.
- **Tek parça UTM metni.** `fromUtmText` zonu, yarım küreyi, doğu ve kuzey değerini bu
  sırayla tek metinden okur: `36N 304024 4085894`, `21south 400357 4257699`,
  `UPS N 2000000 1500000`. Metrelerin ikisi de etiketli olabilir (`304024 E  4085894 N`
  veya `304024mE 4085894mN`). Tek anlamlı bant harfi de okunur (`35T 666000 4540000`);
  `S` iki anlama uyuyorsa `AMBIGUOUS_HEMISPHERE` verir. Harf yoksa, zon sondaysa,
  sayılar boşlukla bölünmüşse (`304 024`), virgül sayının önündeyse (`304024 ,4085894`)
  veya etiketsiz doğu değeri 1000 m'nin altındaysa (binlik noktayla yazılmış `304.024`)
  `INVALID_UTM` verir. Geçersiz zon, harf veya sayı, `fromUtmUps` ve `fromUtmBand` ile
  aynı kodu verir.
- **Virgül.** Ondalık ayırıcı olarak kabul edilir (`39,93`). Metre alanlarında
  `500,000` biçimi (üçlü gruplar) reddedilir: hem 500 m hem 500 km
  okunabilir. `500000,123` ve `0,123` kabul edilir. **Nokta her zaman ondalık
  ayırıcıdır:** `500.000` beş yüz metredir. Birim dönüşümünde virgül de her
  zaman ondalıktır: `1,852` = 1.852.
- **Boşluk.** Baştaki ve sondaki boşluk (kopyalanan belgelerdeki bölünmez
  boşluk dahil) atılır. Sayının içinde yalnız birim dönüşümünde ve yalnız
  üçlü gruplar arasında kabul edilir (`1 852 000`, `1.609 344`).
- **Açılar.** Sayının birimini işareti belirler: `39°30"` 39 derece 30
  saniyedir, `39'` 39 dakikadır. İşaretsiz sayılar sırayla derece, dakika,
  saniyedir. Birimler büyükten küçüğe ve birer kez yazılır; ondalık kısım
  yalnız son sayıda olabilir. İşaret ile yarım küre harfi bir arada
  reddedilir (`-39S`), `+` ile `N`/`E` dışında. `39°.5` ve `39 .5`
  reddedilir: 39,5° ya da 39° 0,5' okunabilir. Belge düzenleyicilerin koyduğu
  `’ ” ´ −` gibi işaretler kabul edilir.
- **Kare kodları.** MGRS ve GEOREF basamakları boşlukla ayrılmışsa iki eşit
  grup olmalıdır. `36S VK 88015 370` reddedilir; birleştirilseydi 53 km
  ötedeki kareyi gösterirdi. Doğrusu `36S VK 88015 00370`.
  Zon numarası da bölünemez (`3 6SVK8800`).
- **Türler.** Sayı alanları `number` veya metin ister; `null`, `""`, dizi,
  `boolean` ve `BigInt` sıfıra ya da bire çevrilmez, `INVALID_NUMBER` verir
  (birim dönüşümü `BigInt` de alır). `encodeMgrs(enlem, boylam)`,
  `utmUpsForward(enlem, boylam)`, `formatDms`, `formatDdm` ve `formatNmea`
  yalnız `number` alır; metin dahil başka her tür `LATITUDE_OUT_OF_RANGE` veya
  `LONGITUDE_OUT_OF_RANGE` verir. `encodeMgrs(nokta)`, `utmUpsForward(nokta)` ve
  `gridFactors` metni okur, ama `null`, dizi, `boolean` ve `BigInt` için yine bu
  iki kodu verir.
  `north` gerçek bir `boolean` olmalıdır (`"S"` verilirse
  `INVALID_HEMISPHERE`). `codes.map(decodeMgrs)` dizi sırasını ikinci
  parametre olarak geçireceği için hata verir; `codes.map((code) =>
  decodeMgrs(code))` yazın. Aynı durum `coordinateResults` için sessizdir:
  dizi sırası MGRS hassasiyeti sayılır.

## Biçim kuralları

- MGRS'ten okunan nokta karenin ızgara koordinatlarını (`sourceGrid`) ve zonunu
  taşır; `coordinateResults` aynı haneleri geri yazar. Kaynaktan daha ince
  hassasiyet istenirse yazılan ek haneler kare merkezinindir ve sonuçtaki
  `mgrsFinerThanSource` `true` olur. `decodeMgrs` sonucu verilirse haneler
  aynıdır, ama kaynağın boyu bilinmediği için bu değer `false` kalır.
- Bant harfi kare merkezinin enlemine göre yazılır (GeoConvert gibi). Kodun
  harfi başka bir bandınsa düzelir: `36SVK88` karesi T bandındadır, `36TVK88`
  olarak yazılır.
- Merkezi 80°G–84°K dışına düşen iri karenin (`48XWU`) `utmUps` metni UPS'tir.

- MGRS basamakları yuvarlanmaz, kesilir: kod noktayı içeren kareyi adlandırır.
  Zon her zaman iki haneyle yazılır (`01HEU`); tek haneli girdi de çözülür.
- Boylam +180° standart zonda zon 1'e, GARS'ta bant `001`'e düşer
  (GeographicLib ile aynı).
- EPSG:327xx'te ekvator 10 000 000 m northing ile yazılır.
- UTM alanı ızgarayla tanımlıdır: ileri dönüşüm, projeksiyonu zonun
  0…1 000 000 m doğu ve 0…10 000 000 m kuzey aralığına düşmeyen noktayı
  reddeder (merkez meridyene 6° kuralı yoktur); ters dönüşüm 80°G–84°K
  dışındaki ızgara noktalarını reddeder. MGRS çözmede enlem denetimi
  yapılmaz.
- UPS ters dönüşümü 60° enlem çemberi içindeki grid koordinatlarını kabul
  eder.
- Üç bileşenli güney DMS yazımında dakika birimi `m`/`M` ile yazılıyorsa
  `S` öncesinde `"` veya `″` saniye işareti gerekir; belirsiz
  `39d56m00.114s` reddedilir. `05:01:52S` ve `39d56'00s` gibi m'siz
  yazımlarda son `S`/`s` güney yarım küresidir.
- NMEA 0183 alanları `ddmm.mmmm` + N/S ve `dddmm.mmmm` + E/W yazılır;
  enlemde tam iki, boylamda tam üç derece hanesi zorunludur. `formatNmea`
  basamak sayısı 0–9'dur ve `formatDdm` ile aynı yuvarlamayı kullanır.
- Girdiler derece, geodezik mesafeler metredir. GeoJSON `[longitude,
  latitude]` dizileri `{ latitude, longitude }` nesnelerine çevrilmelidir.

## Haritada geodezik hat

```js
import { sampleGeodesicPath } from "@omcoskun/convert-tools/geodesy";

const path = sampleGeodesicPath(start, end, { maxSegmentMetres: 25000, maxPoints: 2049 });
```

`path.distanceMetres` ölçüm sonucudur; `path.points` yalnız çizim
köşeleridir. Paket harita motoru içermez.

## Bütün fonksiyonlar

`=` ile yazılan değer, verilmezse kullanılan değerdir. `eksen` `"latitude"` veya
`"longitude"`'dur. Girdi ve sonuç alanlarının tamamı tip dosyalarındadır
(`src/types.d.ts`).

| Fonksiyon | Ne yapar | Sonuç |
|---|---|---|
| **Okuma** (`/geodesy`) | | |
| `fromDecimalDegrees(enlem, boylam)`, `fromDms(enlem, boylam)`, `fromDdm(enlem, boylam)`, `fromNmea(enlem, boylam)` | DD, DMS, DDM ve NMEA okur | Nokta: `latitude`, `longitude`, `sourceKind` |
| `fromUtmUps(zon, yarım küre, doğu, kuzey)` | UTM veya UPS (zon 0) okur; yarım küre `"north"` veya `"south"` | Nokta ve `sourceGrid` |
| `fromUtmBand(zon, bant, doğu, kuzey)` | Bant harfli UTM okur | Nokta ve `sourceGrid` |
| `fromUtmText(metin)` | Tek parça UTM veya UPS metni okur (`"36N 304024 4085894"`) | Nokta ve `sourceGrid` |
| `fromMgrs(kod)` | Kareyi okur; nokta karenin merkezidir | Nokta, `sourceCellMetres` ve `sourceGrid` |
| `fromGars(kod)`, `fromGeoref(kod)` | Hücreyi okur; nokta hücrenin merkezidir | Nokta ve `sourceCellDegrees` |
| `parseNmea(metin, eksen)` | Tek NMEA alanını okur | Derece |
| **Yazma** (`/geodesy`) | | |
| `coordinateResults(nokta, hassasiyet = 5)` | Noktayı bütün biçimlerde yazar; hassasiyet MGRS içindir | `dd`, `dms`, `ddm`, `mgrs`, `utmUps`, `gars`, `georef` metinleri, `resolution` ve kaynağın kare boyu |
| `formatDms(derece, eksen, basamak = 5)`, `formatDdm(derece, eksen, basamak = 7)`, `formatNmea(derece, eksen, basamak = 4)` | Tek açıyı yazar | Metin |
| **Kare kodları** (`/geodesy`) | | |
| `encodeMgrs(nokta, hassasiyet = 5)` veya `encodeMgrs(enlem, boylam, hassasiyet = 5)` | MGRS kodu; hassasiyet 0 (100 km) … 5 (1 m) | Metin |
| `encodeMgrsFromUtmUps(zon, north, doğu, kuzey, hassasiyet = 5)` | Aynısı, UTM/UPS değerinden | Metin |
| `decodeMgrs(kod, center = true)` | Kareyi çözer. `center: false` merkez yerine güneybatı köşesini verir | `latitude`, `longitude`, `zone`, `north`, `easting`, `northing`, `precision`, `cellMetres` |
| `encodeGars(nokta)` veya `encodeGars(boylam, enlem)` | 5 dakikalık GARS kodu | Metin |
| `encodeGeoref(nokta, hassasiyet = 4)` veya `encodeGeoref(boylam, enlem, hassasiyet = 4)` | GEOREF kodu; hassasiyet 0 … 5 | Metin |
| `decodeGars(kod)`, `decodeGeoref(kod)` | Hücrenin merkezi | `latitude`, `longitude`, `precision`, `cellDegrees` |
| **İzdüşüm ve ECEF** (`/geodesy`) | | |
| `utmUpsForward(nokta)` veya `utmUpsForward(enlem, boylam)` | Standart zonda UTM, kutuplarda UPS (zon 0) | `zone`, `north`, `easting`, `northing` |
| `utmUpsInverse(zon, north, doğu, kuzey, { latitudeLimit = true })` | Tersi. `latitudeLimit: false` 80°G–84°K denetimini kaldırır | `latitude`, `longitude` |
| `gridFactors(nokta, { zone })` | [Yakınsama ve ölçek](#yakınsama-ve-ölçek) | `zone`, `north`, `convergenceDegrees`, `scale` |
| `geodeticToEcef(nokta)` veya `geodeticToEcef(enlem, boylam, yükseklik = 0)` | ECEF'e çevirir | `x`, `y`, `z` |
| `ecefToGeodetic(x, y, z)` | ECEF'ten çevirir | `latitude`, `longitude`, `height` |
| `createLocalFrame(başlangıç)` | [ENU ve NED](#yerel-çerçeve-enu-ve-ned) | Yöntemleri olan nesne |
| **Koordinat sistemleri** (`/geodesy`) | | |
| `transformPoint(nokta, hedef)` | [Adlı alanlarla dönüşüm](#koordinat-sistemleri-arasında-dönüşüm) | Hedefin alanları ve `crs` |
| `transformCrs(kaynak, hedef, x, y)` | İki boyutlu dönüşüm, önce x | `source`, `target`, `x`, `y`, `formattedX`, `formattedY` |
| `getCrs(kod)` | Kodun adı, eksenleri, datumu, alanı | Nesne |
| `isSupportedCrs(kod)` | `transformPoint` bu kodu alır mı | `true` / `false` |
| `normalizeEpsg(kod)` | `4326` → `"EPSG:4326"`; yalnız `transformCrs`'in kodları | Metin |
| `SUPPORTED_CRS_CODES` | `transformPoint`'in 126 kodu | Dizi |
| `SUPPORTED_CRS` | `transformCrs`'in kodları, gösterim için; UTM zonları aralık olarak yazılır | Dizi |
| **Geodezik** (`/geodesy`) | | |
| `inverseGeodesic(başlangıç, bitiş, { ellipsoid })` | En kısa yol | `distanceMetres`, azimutlar, [öbür alanlar](#geodezik-çözücü) |
| `directGeodesic(başlangıç, azimut, metre, { ellipsoid })` | Azimut ve mesafeden varış noktası | `latitude`, `longitude`, `finalBearingDegrees`, öbür alanlar |
| `measureGeodesicPolyline(noktalar, { ellipsoid })` | Çok parçalı çizginin uzunluğu | `distanceMetres`, `segmentCount`, `segments` |
| `sampleGeodesicPath(başlangıç, bitiş, { maxSegmentMetres = 25000, maxPoints = 2049 })` | En kısa yol üzerinde çizim noktaları | `inverseGeodesic` alanları, `points`, `segmentCount`, `sampledMaximumSegmentMetres` |
| `WGS84` | Elipsoidin ve gridlerin sabitleri | `a`, `f`, `b`, `utmScale`, `upsScale` |
| **Üç eksenli elipsoit** (`/geodesy`), hepsi `{ ellipsoid: { a, b, c } }` ister | | |
| `inverseTriaxialGeodesic(başlangıç, bitiş, seçenekler)` | En kısa yol | `distance`, azimutlar, `ambiguous` … |
| `directTriaxialGeodesic(başlangıç, azimut, uzunluk, seçenekler)` | Varış noktası | `beta`, `omega`, `finalAzimuthDegrees` … |
| `triaxialToCartesian(nokta, seçenekler)`, `cartesianToTriaxial(nokta, seçenekler)` | `beta`, `omega` ile `x`, `y`, `z` arasında | Koordinatlar |
| **Birimler** (`/length`, `/units`) | | |
| `convertLength(değer, birim, hedef, basamak = 24)` | Uzunluk | `value`, `exactValue`, `exactMetres`, `exactFactor`, `rounded` … |
| `convertUnits(değer, kategori, birim, hedef, basamak = 24)` | Uzunluk veya açı | Aynı alanlar |
| `convertToAll(değer, kategori, birim, basamak = 24)` | Kategorinin öbür bütün birimleri | Bu sonuçların dizisi |
| `UNIT_CATEGORIES`, `getCategory(kimlik)` | Kategoriler; bilinmeyen kimlik `undefined` verir | `id`, `label`, `units` … |
| `getUnit(getCategory(kategori), birim)` | Birimin tanımı | `id`, `label`, `symbol`, `scale` … |
| `parseDecimal(değer)`, `toRational(değer)` | Kesin kesir; ikincisi `{ numerator, denominator }` de alır | `{ n, d }`, `BigInt` |
| `rationalToJson(kesir)` | JSON'a yazılabilen kesir | `{ numerator, denominator }`, metin |
| `formatRational(kesir, basamak = 24)` | Kesri ondalık yazar | Metin |
| **Türkiye** (`/turkiye`) | | |
| `transformTurkiyePoint(nokta, hedef)`, `getTurkiyeCrs(kod)`, `TURKIYE_CRS_CODES` | [TUREF ve ED50](#türkiye-turef-ve-ed50) | Hedefin alanları, `operation`, `accuracyMetres`; bilgi nesnesi; 39 kod |
| **Hatalar** (her alt yolda) | | |
| `ConvertToolsError`, `ERROR_CODES` | [Hata tipi](#hatalar) ve 26 kodun listesi | |

## Geliştirme

```bash
npm test                 # node:test, sözleşme vektörleri dahil
npm run build            # dist/cjs
npm run test:pack        # npm pack + boş projede import/require denemesi
```

Değişiklikler: `CHANGELOG.md`. GeographicLib'den port edilen kodun listesi, MIT
lisans metni ve EPSG veri seti kaynağı: `THIRD_PARTY_NOTICES.md` (paketin
içindedir).
