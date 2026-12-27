# Convert Tools

Koordinat ve uzunluk dönüşümleri için bir **kütüphane**. Aynı kod iki dilde var:
JavaScript (`@omcoskun/convert-tools`) ve Java 17 (`io.github.omcoskun:convert-tools`).
İkisi aynı test vektörlerini geçer, aynı sonucu ve aynı hata kodlarını verir.
Referans GeographicLib 2.7'dir: beklenen değerler test edilen koddan değil, GeographicLib'den ve
bağımsız veri setlerinden gelir.

Kütüphaneyi kullanan harita uygulaması ayrı bir repodadır:
[omcoskun/map](https://github.com/omcoskun/map).

## Ne işe yarar?

- **Koordinat biçimleri (WGS 84):** DD, DMS, DDM, NMEA 0183, MGRS/USNG, UTM/UPS, GARS, GEOREF;
  hepsi arasında okuma ve yazma.
- **ECEF (X, Y, Z):** enlem/boylam/elipsoit yüksekliği ile yer merkezli koordinat arasında dönüşüm.
- **Koordinat sistemleri:** EPSG:4326, EPSG:3857, WGS 84 UTM zonları (326xx, 327xx), UPS (5041, 5042).
- **Mesafe:** WGS 84 üzerinde en kısa yol (geodezik) mesafesi ve yönü, çok parçalı çizgi uzunluğu;
  üç eksenli elipsoitte geodezik.
- **Uzunluk birimleri:** mm, cm, m, km, inç, ayak, yarda, kara mili, deniz mili; oranlar kesin
  kesirdir (`1 NM = 1852 m`).
- **Hatalar:** tek hata tipi ve sabit hata kodları (JS `ConvertToolsError`, Java
  `ConvertToolsException`).

Çalışma zamanında hiçbir bağımlılığı yoktur.

## Kurulum

Paketler GitHub Packages'ta yayımlanır. Kurmak için `read:packages` yetkili bir GitHub token'ı
(classic PAT) gerekir. Güncel sürüm **1.2.0**'dır. 1.1.0'dan geçerken
[değişiklik günlüğünün](packages/core-js/CHANGELOG.md) başına bakın: belirsiz bazı girdiler artık
reddedilir, bazı çıktılar değişti.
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
jar classpath'e eklenir.

## Kısa örnek

```js
import { convertLength, encodeMgrs, inverseGeodesic } from "@omcoskun/convert-tools";

convertLength("1", "nautical-mile", "metre").value; // "1852"
encodeMgrs(39.933365, 32.859742);                   // "36SVK8801520370"
inverseGeodesic(
  { latitude: 39.933365, longitude: 32.859742 },   // Ankara
  { latitude: 41.008238, longitude: 28.978359 },   // İstanbul
).distanceMetres;                                    // 350091.704…
```

```java
GeodesicResult result = Geodesic.inverse(
        new GeoPoint(39.933365, 32.859742), new GeoPoint(41.008238, 28.978359));
CoordinateResult formats = Coordinates.results(Coordinates.fromMgrs("38SLC3918701405"), 5);
```

Bütün fonksiyonlar ve kurallar: [JavaScript](packages/core-js/README.md),
[Java](packages/core-java/README.md), [değişiklikler](packages/core-js/CHANGELOG.md).

## Hangi verilerle test edildi?

**Her commit'te** (JS ve Java, CI): GeographicLib 2.7 ile üretilmiş sözleşme vektörleri
([`contracts/`](contracts/README.md)). Metin çıktıları (MGRS, DMS, NMEA, GARS…) birebir aynı;
sayısal farklar nanometre düzeyinde (UTM/UPS 4,8 nm, ECEF 7,5 nm, geodezik 11 nm,
EPSG:3857 4,2 nm).

**Bağımsız veri setleriyle** (Kasım–Aralık 2026; veri dosyaları lisans ve boyut nedeniyle depoya
konmadı):

| Veri seti | Ne test edildi | Sonuç |
|---|---|---|
| Karney TM test seti (`TMcoords.dat`) | UTM ileri/ters | 158.144 noktanın hepsi aynı; en büyük fark 4,8 nm |
| Karney `GeodTest` (500.000 satır) | Geodezik mesafe ve yön | Hepsi geçti; mesafede en büyük fark 11 nm |
| Karney `Geod3Test` (500.000 satır) | Üç eksenli elipsoitte geodezik | 0 başarısız satır |
| EPSG GIGS test verisi | UTM, EPSG:3857, ECEF | UTM/3857'de 55 nokta geçti, UTM alanı dışındaki 18 nokta reddedildi; ECEF'te 81 kontrolün hepsi geçti |
| IOGP 7-2 kılavuz örneği | ECEF | Geçti |
| NGA GEOTRANS test verisi | UTM, UPS, MGRS | 81.165 karşılaştırmanın 81.089'u aynı; kalan 76 fark kaynağın kendi yuvarlama, kırpma ve zon yazımı kuralından |
| GARS / GEOREF test örnekleri | GARS, GEOREF | 74'ün 73'ü aynı; 1 fark kaynağın kendi tanımıyla çelişen 90°K örneği |
| NGS veri sayfaları (ABD, Alaska dahil 24.411 istasyon) | UTM, USNG, DMS, ECEF | UTM'de en fazla 0,65 mm, ECEF'te en fazla 1,1 mm fark; 2 USNG kodu kare sınırında. Hepsi NGS'nin milimetre yuvarlamasından |
| PROJ ve proj4js test verileri | UTM, UPS, EPSG:3857, ECEF | 24 karşılaştırmanın hepsi geçti |
| proj4js/mgrs ve Apache SIS testleri | MGRS | 69 vakada kütüphane hatası yok; farklar kaynakların kendi kurallarından (kare merkezi, kırpma) |
| GeographicLib'in kendi regresyon testleri | DMS, MGRS, UTM/UPS metinleri | Eşlenebilen 16 testin hepsi geçti |
| gpsd NMEA kayıtları | NMEA okuma ve yazma | 830 konum ve 4.338 alan birebir |
| pynmea2 testleri | NMEA okuma ve yazma | 22 değer ve 23 alan birebir |
| 6.000 rastgele DMS metni, GeographicLib'e karşı | DMS okuma | Hepsi aynı |

**Milimetre altı farklar neden var?** NGS gibi kaynaklar konumu saniyenin 5. ondalığına,
X/Y/Z ve UTM değerlerini milimetreye yuvarlayarak yayımlar. Yuvarlanmış sayılardan yapılan her
doğru hesap bu kadar farklı çıkar; kütüphanenin GeographicLib'e göre kendi hatası nanometre
düzeyindedir.

**Bilerek farklı olanlar (hata değil):**
- MGRS'te zon her zaman iki hanedir (`04QFJ…`); okurken `4QFJ…` da kabul edilir.
- Tam yarıda kalan değerler GeographicLib gibi yuvarlanır; ondalık "yarım yukarı" yuvarlayan bir
  sistemle son basamakta 1 fark olabilir.

Ayrıntılı raporlar: [UTM/MGRS](docs/UTM_MGRS_VALIDATION.md), [geodezik](docs/GEODESIC_VALIDATION.md),
[üç eksenli](docs/TRIAXIAL_VALIDATION.md).

## Bilmeniz gerekenler

- Mesafe, WGS 84 elipsoidi üzerindeki yüzey mesafesidir; harita (EPSG:3857) üzerindeki düz çizgi
  veya küre üzerindeki mesafe değildir.
- MGRS, GARS ve GEOREF bir kareyi adlandırır: okunduğunda karenin merkezi döner, özgün nokta değil.
- UTM'de `36S` iki anlama gelir. `fromUtmUps` içindeki `S` **güney yarım küredir**; haritadan
  okunan `36S 500000 4420370` ise enlem bandıdır (Türkiye S ve T bantlarındadır) ve
  `fromUtmBand` ile okunmalıdır.
- Belirsiz metin tahmin edilmez, hata verir: metre olarak `500,000`, işaretle harf bir arada
  (`-39S`), `39 .5`. Kurallar: [JavaScript](packages/core-js/README.md#girdi-kuralları),
  [Java](packages/core-java/README.md#girdi-kuralları).
- ECEF yüksekliği elipsoit yüksekliğidir (WGS 84), deniz seviyesinden yükseklik değildir.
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
