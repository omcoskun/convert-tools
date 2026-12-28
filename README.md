# Convert Tools

Koordinat ve birim dönüşümleri için bir **kütüphane**. Aynı kod iki dilde var:
JavaScript (`@omcoskun/convert-tools`) ve Java 17 (`io.github.omcoskun:convert-tools`).
İkisi aynı test vektörlerini geçer. CI ayrıca iki dili 40.000 rastgele ve bozuk girdide
karşılaştırır: hata kodu aynıdır, sayılar birkaç nanometre içinde aynıdır, metinler de aynıdır.
Yalnız tam bir hücre çizgisine veya yuvarlama sınırına düşen değerde son hane, `NaN` ve
`Infinity` için de hata kodu ayrılabilir ([bilinen sınırlar](docs/KNOWN_LIMITATIONS.md)).
Referans GeographicLib 2.7'dir: beklenen değerler test edilen koddan değil, GeographicLib'den ve
bağımsız veri setlerinden gelir.

Kütüphaneyi kullanan harita uygulaması ayrı bir repodadır:
[omcoskun/map](https://github.com/omcoskun/map).

## Ne işe yarar?

- **Koordinat biçimleri (WGS 84):** DD, DMS, DDM, NMEA 0183, MGRS/USNG, UTM/UPS, GARS, GEOREF;
  hepsi arasında okuma ve yazma.
- **ECEF (X, Y, Z):** enlem/boylam/elipsoit yüksekliği ile yer merkezli koordinat arasında dönüşüm.
- **Koordinat sistemleri:** EPSG:4326, EPSG:3857, WGS 84 UTM zonları (326xx, 327xx), UPS (5041, 5042);
  yükseklikli EPSG:4979 ve ECEF (EPSG:4978).
- **Türkiye koordinat sistemleri:** TUREF ve ED50'nin TM, 3° dilim ve UTM kodları; ayrı bir alt
  yolda. ED50'den WGS 84'e geçiş yoktur ([CRS desteği](docs/CRS_SUPPORT.md)).
- **Yerel çerçeve ve grid:** bir noktaya göre doğu-kuzey-yukarı (ENU, NED) metreleri; UTM/UPS'te
  meridyen yakınsaması ve ölçek.
- **Mesafe:** WGS 84 üzerinde en kısa yol (geodezik) mesafesi ve yönü, çok parçalı çizgi uzunluğu;
  üç eksenli elipsoitte geodezik.
- **Birimler:** uzunluk (metrik, inç, ayak, yarda, kara mili, deniz mili, kulaç…) ve açı (derece,
  NATO milyemi, gon…); oranlar kesin kesirdir (`1 NM = 1852 m`).
- **Hatalar:** tek hata tipi ve sabit hata kodları (JS `ConvertToolsError`, Java
  `ConvertToolsException`).

Çalışma zamanında hiçbir bağımlılığı yoktur. TypeScript tipleri npm paketinin içindedir.

## Kurulum

Paketler GitHub Packages'ta yayımlanır. Kurmak için `read:packages` yetkili bir GitHub token'ı
(classic PAT) gerekir. Güncel sürüm **1.2.0**'dır. 1.1.0'dan geçerken
[değişiklik günlüğünün 1.2.0 bölümüne](packages/core-js/CHANGELOG.md#120--2026-12-27) bakın:
belirsiz bazı girdiler artık reddedilir, bazı çıktılar değişti.

**Bu belge 1.2.0'dan sonraki kodu anlatır.** Adlı nokta, `transformPoint`, yerel çerçeve,
yakınsama, açı birimleri ve Türkiye modülü 1.2.0'da yoktur; tam liste
[JavaScript](packages/core-js/README.md#kurulum) ve [Java](packages/core-java/README.md#kurulum)
belgelerindedir.

Paketler şu an herkese açıktır; repo gizli yapılınca kurulum için repoya erişim de gerekecek.

**JavaScript (npm).** Node.js 20 veya üstü.

```text
# projenizin .npmrc dosyası
@omcoskun:registry=https://npm.pkg.github.com

# kendi ~/.npmrc dosyanız (token repoya girmez)
//npm.pkg.github.com/:_authToken=TOKEN
```

```bash
npm install @omcoskun/convert-tools
```

**Java (Maven).** Java 17 veya üstü. `~/.m2/settings.xml` içine `github` kimlikli bir sunucu
(kullanıcı adı ve token) ekleyin, sonra `pom.xml`'e:

```xml
<repositories>
  <repository>
    <id>github</id>
    <url>https://maven.pkg.github.com/omcoskun/convert-tools</url>
  </repository>
</repositories>
<dependencies>
  <dependency>
    <groupId>io.github.omcoskun</groupId>
    <artifactId>convert-tools</artifactId>
    <version>1.2.0</version>
  </dependency>
</dependencies>
```

**Token olmadan.** Her sürümün GitHub Release sayfasında `omcoskun-convert-tools-<sürüm>.tgz` ve
`convert-tools-<sürüm>.jar` vardır: `npm install ./omcoskun-convert-tools-1.2.0.tgz` ile kurulur,
jar classpath'e eklenir. İndirdiğiniz dosyayı aynı sayfadaki `SHA256SUMS` ile denetleyin:
`sha256sum --check --ignore-missing SHA256SUMS`.

## Kısa örnek

```js
import { convertLength, encodeMgrs, inverseGeodesic, transformPoint } from "@omcoskun/convert-tools";

const ankara = { latitude: 39.933365, longitude: 32.859742 };
const istanbul = { latitude: 41.008238, longitude: 28.978359 };

convertLength("1", "nautical-mile", "metre").value;          // "1852"
encodeMgrs(ankara);                                          // "36SVK8801520370"
inverseGeodesic(ankara, istanbul).distanceMetres;            // 350091.704…
transformPoint({ crs: "EPSG:4326", ...ankara }, "EPSG:32636");
// { crs: "EPSG:32636", easting: 488015.987…, northing: 4420370.843… }
```

```java
GeodesicResult result = Geodesic.inverse(
        new GeoPoint(39.933365, 32.859742), new GeoPoint(41.008238, 28.978359));
CoordinateResult formats = Coordinates.results(Coordinates.fromMgrs("38SLC3918701405"), 5);
CrsPoint utm = CrsTransformer.transform(
        CrsPoint.geographic("EPSG:4326", 39.933365, 32.859742), "EPSG:32636");
```

Kurallar ve örnekler: [JavaScript](packages/core-js/README.md),
[Java](packages/core-java/README.md). Bütün fonksiyonlar tek tabloda:
[JavaScript](packages/core-js/README.md#bütün-fonksiyonlar),
[Java](packages/core-java/README.md#bütün-sınıflar).
[Değişiklikler](packages/core-js/CHANGELOG.md) iki dil için ortaktır.

## Hangi verilerle test edildi?

**Her pull request'te ve `main`'e her push'ta** (JS ve Java, CI): GeographicLib 2.7 ile üretilmiş
sözleşme vektörleri ([`contracts/`](contracts/README.md)). Metin çıktıları (MGRS, DMS, NMEA, GARS…)
birebir aynı; bu vektörlerde ölçülen en büyük sayısal farklar: UTM/UPS 4,7 nm, ECEF 7,5 nm,
EPSG:3857 4,2 nm, yerel çerçeve 3,5 nm, geodezik mesafe 7,5 nm, doğrudan geodezik konumu 7,1 nm.
PROJ 9.9.0'a göre en büyük fark WGS 84 UTM, UPS ve ECEF'te 4,7 nm, TUREF ve ED50
projeksiyonlarında 3,4 nm'dir. Vektörlerin dışındaki aralıklar:
[doğruluk tablosu](packages/core-js/README.md#doğruluk).

**Bağımsız veri setleriyle.** Aşağıdaki satırlar 27 Aralık 2026'da 1.2.0 koduyla (`be369a4`)
JavaScript'te yeniden çalıştırıldı; `GeodTest` Java'da da çalıştırıldı, `Geod3Test` iki dilde
27 Aralık'ta aynı çözücüyle ölçüldü. Veri dosyaları lisans ve boyut nedeniyle depoda değildir.
`GeodTest` ve `Geod3Test` için doğrulama aracı depodadır (`contracts/tools/`); öbür satırların
betikleri depoda olmadığı için o satırlar yalnız depodan yeniden üretilemez.

| Veri seti | Ne test edildi | Sonuç |
|---|---|---|
| Karney TM test seti (`TMcoords.dat`) | UTM ileri/ters | UTM ızgarasına düşen 79.072 ileri ve 79.072 ters karşılaştırmanın hepsi geçti; en büyük fark 4,8 nm. Izgaranın dışına düşen 952.928 deneme `OUTSIDE_UTM_DOMAIN` ile reddedildi |
| Karney `GeodTest` (500.000 satır) | Geodezik mesafe ve yön | Hepsi geçti; mesafede en büyük fark 11 nm |
| Karney `Geod3Test` (500.000 satır) | Üç eksenli elipsoitte geodezik | 0 başarısız satır |
| EPSG GIGS test verisi ve IOGP 7-2 örnekleri | UTM, UPS, EPSG:3857, ECEF | UTM/UPS/3857'de 55 karşılaştırma geçti, UTM alanı dışındaki 18 deneme reddedildi; ECEF'te 81 kontrolün hepsi geçti |
| IOGP 7-2 kılavuz örneği | ECEF | Geçti |
| GEOTRANS 3.7 ile üretilmiş 40.000 satırlık tablo (`tzneal/coordconv`, GEOTRANS'ın Go portu) ve mgrs-js örnekleri | UPS, MGRS | 81.165 karşılaştırmanın 81.089'u aynı; kalan 76 fark kaynağın kendi yuvarlama, kırpma ve zon yazımı kuralından |
| GARS / GEOREF test örnekleri | GARS, GEOREF | Aralık içindeki 74'ün 73'ü aynı; 1 fark kaynağın kendi tanımıyla çelişen 90°K örneği |
| NGS veri sayfaları (ABD, Alaska dahil 24.411 istasyon) | UTM, USNG, DMS, ECEF | UTM'de en fazla 0,65 mm, ECEF'te en fazla 1,1 mm fark; 2 USNG kodu kare sınırında. Hepsi NGS'nin milimetre yuvarlamasından |
| PROJ ve proj4js test verileri | UTM, UPS, EPSG:3857, ECEF | 24 karşılaştırmanın hepsi geçti; UTM alanı dışındaki 20 deneme reddedildi |
| proj4js/mgrs ve Apache SIS testleri | MGRS | 69 vakada kütüphane hatası yok; farklar kaynakların kendi kurallarından (kare merkezi, kırpma) |
| GeographicLib'in kendi regresyon testleri | DMS, MGRS, UTM/UPS metinleri | Eşlenebilen 16 testin hepsi geçti |
| gpsd NMEA kayıtları | NMEA okuma ve yazma | 830 konum ve 4.338 alan birebir |
| pynmea2 testleri | NMEA okuma ve yazma | 22 değer ve 23 alan birebir |
| 150.000 rastgele açı metni, GeoConvert'e karşı | DD, DMS, DDM okuma | Farklı okunan metin yok: 103.499'u aynı değer, 35.482'sini ikisi de reddetti. 11.019'unu yalnız bu kütüphane reddeder: 180°'yi aşan boylam, işaretle harf bir arada, toplam biçimi (`39+30`), `39°.5` |

**Milimetre altı farklar neden var?** NGS gibi kaynaklar konumu saniyenin 5. ondalığına,
X/Y/Z ve UTM değerlerini milimetreye yuvarlayarak yayımlar. Yuvarlanmış sayılardan yapılan her
doğru hesap bu kadar farklı çıkar; kütüphanenin GeographicLib'e göre kendi hatası nanometre
düzeyindedir.

**Bilerek farklı olanlar (hata değil):**
- MGRS'te zon her zaman iki hanedir (`04QFJ…`); okurken `4QFJ…` da kabul edilir.
- Tam yarıda kalan değerler GeographicLib gibi yuvarlanır; ondalık "yarım yukarı" yuvarlayan bir
  sistemle son basamakta 1 fark olabilir.

Ayrıntılı raporlar: [UTM/MGRS](docs/UTM_MGRS_VALIDATION.md), [geodezik](docs/GEODESIC_VALIDATION.md),
[üç eksenli](docs/TRIAXIAL_VALIDATION.md). Doğruluğun ve kapsamın bittiği yerler, girdi örnekleriyle:
[bilinen sınırlar](docs/KNOWN_LIMITATIONS.md).

## Bilmeniz gerekenler

- Mesafe, WGS 84 elipsoidi üzerindeki yüzey mesafesidir; harita (EPSG:3857) üzerindeki düz çizgi
  veya küre üzerindeki mesafe değildir.
- MGRS, GARS ve GEOREF bir kareyi adlandırır: okunduğunda karenin merkezi döner, özgün nokta değil.
- UTM'de `36S` iki anlama gelir. Haritadan okunan `36S 500000 4420370` enlem bandıdır (Türkiye S
  ve T bantlarındadır) ve `fromUtmBand` ile okunur. Güney yarım küre için `fromUtmUps`'a `"south"`
  yazın; iki anlama da uyan tek `S` harfi hata verir (1.2.0'dan sonra; 1.2.0 yalnız harf alır ve
  hata vermeden güney okur).
- Belirsiz metin tahmin edilmez, hata verir: metre olarak `500,000`, işaretle harf bir arada
  (`-39S`), `39 .5`. Kurallar: [JavaScript](packages/core-js/README.md#girdi-kuralları),
  [Java](packages/core-java/README.md#girdi-kuralları).
- Yükseklik her yerde elipsoit yüksekliğidir, deniz seviyesinden yükseklik değildir.
- ED50 koordinatı WGS 84 gibi verilirse uyarı çıkmaz; konum Türkiye'de 100–200 m kayar.
- Hesap doğruluğu, ölçülen koordinatın veya cihazın doğruluğunu artırmaz.

## Geliştirme

Node.js 22.15 veya üstü gerekir.

```bash
npm ci --ignore-scripts
npm test               # JavaScript testleri ve sözleşme vektörleri
npm run test:java      # Java testleri (Maven gerekmez)
npm run lint
```

Güvenlik: [`SECURITY.md`](SECURITY.md)

## Üçüncü taraf bildirimleri

Geodezik, açı, projeksiyon, MGRS, ECEF, yerel çerçeve ve üç eksenli koordinat kodunun bir bölümü
GeographicLib'den (Charles Karney, MIT) port edildi; koordinat sistemi adları ve parametreleri
EPSG veri setinden gelir. Ayrıntı ve lisans metni: [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
Aynı dosya npm paketinin ve jar'ın içindedir.
